import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';

import type { CampaignNote } from '@/demo/fixture-registry';
import { MentionChip } from '@/features/mentions/MentionText';
import { MentionTextarea } from '@/features/mentions/MentionTextarea';
import { EmptyState } from '@/features/section-shell/EmptyState';
import {
  AddRow,
  EditableSection,
} from '@/features/section-shell/EditableSection';
import { EntityList } from '@/features/section-shell/EntityList';
import { FilterBar } from '@/features/section-shell/FilterBar';
import { useSectionBundle } from '@/features/section-shell/SectionContext';
import { SectionLayout } from '@/features/section-shell/SectionLayout';
import { SectionSummary } from '@/features/section-shell/SectionSummary';
import { StatusBadge } from '@/features/section-shell/StatusBadge';
import { useSectionQuery } from '@/features/section-shell/useSectionQuery';
import { usePlayerView } from '@/features/player-view';

import { SecretsPane } from '@/features/secrets/SecretsPane';
import { InboxPane } from '@/features/inbox/InboxPane';
import { countUnfiled } from '@/features/inbox/inboxModel';
import layoutStyles from '@/features/section-shell/SectionLayout.module.css';
import tabStyles from '@/features/section-shell/SectionTabs.module.css';

import { MarkdownBody } from './MarkdownBody';
import styles from './NotesSection.module.css';
import {
  anchorFromKey,
  anchorLabel,
  anchorOptions,
  audienceStatusLabel,
  audienceSummary,
  buildNotesModel,
  isShared,
  noteAudienceStatus,
  noteDraftToPatch,
  noteToDraft,
  type NoteDraft,
  type NoteRow,
  type ShareMode,
} from './notesModels';

function NoteRowContent({ row }: { row: NoteRow }) {
  return (
    <>
      <span className={styles.rowText}>
        <span className={styles.rowTitle}>{row.title}</span>
        {row.preview ? (
          <span className={styles.rowPreview}>{row.preview}</span>
        ) : null}
      </span>
      <span className={styles.anchorChip}>{row.anchorLabel}</span>
      {row.audienceStatus !== 'private' ? (
        <StatusBadge
          tone={
            row.audienceStatus === 'sent'
              ? 'positive'
              : row.audienceStatus === 'ready'
                ? 'info'
                : 'neutral'
          }
        >
          {row.audienceStatusLabel}
        </StatusBadge>
      ) : null}
    </>
  );
}

function NoteDetail({ note }: { note: CampaignNote }) {
  const { bundle } = useSectionBundle();
  const characters =
    bundle.campaign.playerCharacters ?? bundle.catalog.playerCharacters ?? [];
  const draft = useMemo(() => noteToDraft(note), [note]);
  const shared = isShared(note);

  const options = anchorOptions(bundle);
  const optionsFor = (selected: string) =>
    options.some((option) => option.value === selected)
      ? options
      : [
          ...options,
          {
            value: selected,
            label: anchorLabel(bundle, anchorFromKey(selected)),
          },
        ];

  return (
    <EditableSection
      listPath="notes"
      heading={note.title}
      id={note.id}
      initialDraft={draft as unknown as Record<string, unknown>}
      kind="note"
      renderForm={(current, setDraft) => {
        const value = current as unknown as NoteDraft;
        const update = (next: Partial<NoteDraft>) =>
          setDraft({ ...value, ...next } as unknown as Record<string, unknown>);
        return (
          <>
            <label>
              Title
              <input
                onChange={(event) => update({ title: event.target.value })}
                value={value.title}
              />
            </label>
            <label>
              Note
              <MentionTextarea
                className={styles.bodyInput}
                onChange={(body) => update({ body })}
                placeholder="Write your note (supports **bold**, *italic*, - lists, and @ to mention anything in the campaign)"
                rows={10}
                value={value.body}
              />
            </label>
            <label>
              Anchor
              <select
                onChange={(event) => update({ anchor: event.target.value })}
                value={value.anchor}
              >
                {optionsFor(value.anchor).map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Share with players
              <select
                onChange={(event) =>
                  update({ share: event.target.value as ShareMode })
                }
                value={value.share}
              >
                <option value="none">Private</option>
                <option value="all">All players</option>
                <option value="selected">Selected characters</option>
              </select>
            </label>
            {value.share === 'selected' ? (
              <fieldset className={styles.characters}>
                <legend>Characters</legend>
                {characters.length === 0 ? (
                  <p className={styles.empty}>No player characters yet.</p>
                ) : (
                  characters.map((character) => (
                    <label key={character.id}>
                      <input
                        checked={value.characterIds.includes(character.id)}
                        onChange={(event) =>
                          update({
                            characterIds: event.target.checked
                              ? [...value.characterIds, character.id]
                              : value.characterIds.filter(
                                  (id) => id !== character.id,
                                ),
                          })
                        }
                        type="checkbox"
                      />
                      {character.name}
                    </label>
                  ))
                )}
              </fieldset>
            ) : null}
          </>
        );
      }}
      toPatch={(current, initial) =>
        noteDraftToPatch(
          current as unknown as NoteDraft,
          initial as unknown as NoteDraft,
        )
      }
    >
      <p className={styles.meta}>{anchorLabel(bundle, note.anchor)}</p>
      {shared ? (
        <p className={styles.sharedNote} role="note">
          <strong>
            {audienceSummary(note.audience, characters)} —{' '}
            {audienceStatusLabel(noteAudienceStatus(note))}.
          </strong>{' '}
          {note.audience === 'all'
            ? note.body.trim()
              ? 'The table owner can reveal this handout during live VTT play.'
              : 'Add text before preparing a handout.'
            : 'Selected-character audience targeting is stored for prep only and cannot be broadcast live to specific players yet.'}
        </p>
      ) : (
        <p className={styles.meta}>Private — DM prep only.</p>
      )}
      {note.body.trim() ? (
        <MarkdownBody
          renderMention={(id, label) => <MentionChip id={id} label={label} />}
          source={note.body}
        />
      ) : (
        <p className={styles.empty}>Nothing written yet.</p>
      )}
    </EditableSection>
  );
}

export function NotesSection() {
  const { bundle, basePath, store } = useSectionBundle();
  const [reorderError, setReorderError] = useState<string>();
  const { noteId } = useParams<{ noteId?: string }>();
  const { get, set, clear } = useSectionQuery();
  const { isPlayerView } = usePlayerView();

  const tabParam = get('tab');
  const currentTab =
    !isPlayerView && tabParam === 'secrets'
      ? 'secrets'
      : !isPlayerView && tabParam === 'inbox'
        ? 'inbox'
        : 'notes';
  const secretsCount = (bundle.secrets ?? []).length;
  const unrevealedCount = (bundle.secrets ?? []).filter((s) => !s.revealed).length;
  const inboxNotes = bundle.inboxNotes ?? [];
  const unfiledInboxCount = countUnfiled(inboxNotes);

  const model = useMemo(
    () =>
      buildNotesModel(bundle, {
        q: get('q'),
        anchor: get('anchor'),
        isPlayerView,
      }),
    [bundle, get, isPlayerView],
  );

  const tabsElement = (
    <div aria-label="Notes tabs" className={tabStyles.tablist} role="tablist">
      <button
        aria-selected={currentTab === 'notes'}
        className={`${tabStyles.tab} ${currentTab === 'notes' ? tabStyles.selected : ''}`}
        onClick={() => clear()}
        role="tab"
        type="button"
      >
        <span>Notes</span>
        <span className={tabStyles.count}>{model.total}</span>
      </button>
      {!isPlayerView ? (
        <>
          <button
            aria-selected={currentTab === 'secrets'}
            className={`${tabStyles.tab} ${currentTab === 'secrets' ? tabStyles.selected : ''}`}
            onClick={() => {
              clear();
              set('tab', 'secrets');
            }}
            role="tab"
            type="button"
          >
            <span>Secrets & Clues</span>
            <span className={tabStyles.count}>
              {secretsCount} ({unrevealedCount} unrevealed)
            </span>
          </button>
          <button
            aria-selected={currentTab === 'inbox'}
            className={`${tabStyles.tab} ${currentTab === 'inbox' ? tabStyles.selected : ''}`}
            onClick={() => {
              clear();
              set('tab', 'inbox');
            }}
            role="tab"
            type="button"
          >
            <span>Inbox</span>
            <span className={tabStyles.count}>
              {inboxNotes.length}
              {unfiledInboxCount > 0 ? ` (${unfiledInboxCount} unfiled)` : ''}
            </span>
          </button>
        </>
      ) : null}
    </div>
  );

  if (currentTab === 'secrets') {
    return (
      <section className={layoutStyles.section} data-section="secrets">
        <header className={layoutStyles.header}>
          <div className={layoutStyles.titleRow}>
            <h1>Notes & Secrets</h1>
          </div>
          <div className={layoutStyles.tabs}>{tabsElement}</div>
        </header>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
          <SecretsPane />
        </div>
      </section>
    );
  }

  if (currentTab === 'inbox') {
    return (
      <section className={layoutStyles.section} data-section="inbox">
        <header className={layoutStyles.header}>
          <div className={layoutStyles.titleRow}>
            <h1>Notes & Secrets</h1>
          </div>
          <div className={layoutStyles.tabs}>{tabsElement}</div>
        </header>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
          <InboxPane />
        </div>
      </section>
    );
  }

  const rawSelected = noteId
    ? bundle.notes.find((note) => note.id === noteId)
    : undefined;
  const isSelectedPrivate =
    Boolean(rawSelected) &&
    (rawSelected?.audience === 'none' ||
      (rawSelected as { audience?: string })?.audience === 'hidden' ||
      (rawSelected as { visibility?: string })?.visibility === 'dm-only');
  const selected = isPlayerView && isSelectedPrivate ? undefined : rawSelected;
  const readOnlyEmpty = model.total === 0 && !store.editable;

  const handleMoveNote = (index: number, delta: -1 | 1) => {
    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex >= model.rows.length) return;
    const ids = model.rows.map((r) => r.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(nextIndex, 0, moved!);
    setReorderError(undefined);
    void store.reorderNotes(ids).then((res) => {
      if (!res.ok) setReorderError(res.error || 'Could not reorder notes.');
    });
  };

  const list =
    model.total === 0 ? (
      <p className={styles.emptyList}>No notes yet.</p>
    ) : model.rows.length === 0 ? (
      <p className={styles.emptyList}>No notes match these filters.</p>
    ) : (
      <>
        {reorderError ? <p role="alert">{reorderError}</p> : null}
        <EntityList
          ariaLabel="Note list"
          getHref={(row) => `${basePath}/notes/${encodeURIComponent(row.id)}`}
          getId={(row) => row.id}
          groups={[{ id: 'notes', items: model.rows }]}
          renderRow={(row) => {
            const index = model.rows.findIndex((r) => r.id === row.id);
            return (
              <>
                <NoteRowContent row={row} />
                {store.editable && model.rows.length > 1 ? (
                  <span
                    style={{ display: 'inline-flex', gap: '2px', marginLeft: '4px' }}
                  >
                    <button
                      aria-label={`Move ${row.title} up`}
                      disabled={index <= 0}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        handleMoveNote(index, -1);
                      }}
                      title="Move up"
                      type="button"
                    >
                      ↑
                    </button>
                    <button
                      aria-label={`Move ${row.title} down`}
                      disabled={index >= model.rows.length - 1}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        handleMoveNote(index, 1);
                      }}
                      title="Move down"
                      type="button"
                    >
                      ↓
                    </button>
                  </span>
                ) : null}
              </>
            );
          }}
          selectedId={noteId}
        />
      </>
    );

  return (
    <SectionLayout
      count={model.total}
      tabs={tabsElement}
      detail={selected ? <NoteDetail note={selected} /> : undefined}
      empty={
        readOnlyEmpty ? (
          <EmptyState
            description="Notes you add will appear here."
            title="No notes yet."
          />
        ) : undefined
      }
      filters={
        <FilterBar
          facets={[
            {
              key: 'anchor',
              label: 'Show',
              allLabel: 'All',
              options: model.anchorOptions,
            },
          ]}
          plural="notes"
          resultCount={model.rows.length}
          searchLabel="Search notes"
          singular="note"
        />
      }
      list={list}
      listFooter={
        !isPlayerView ? (
          <AddRow
            defaults={{
              anchor: anchorFromKey(get('anchor')),
              audience: 'none',
              body: '',
            }}
            kind="note"
            label="Add note"
            nameField="title"
            sectionPath="notes"
          />
        ) : undefined
      }
      notFound={Boolean(noteId) && !selected}
      sectionPath="notes"
      selectedId={noteId}
      summary={
        <SectionSummary
          stats={[
            { label: 'Notes', value: model.total },
            {
              label: 'Ready for reveal',
              value: isPlayerView
                ? model.total
                : bundle.notes.filter(isShared).length,
            },
          ]}
          title="Notes overview"
        >
          <p className={styles.hint}>
            Select a note to read it. Notes are private unless you share them
            with players.
          </p>
        </SectionSummary>
      }
      title="Notes"
    />
  );
}
