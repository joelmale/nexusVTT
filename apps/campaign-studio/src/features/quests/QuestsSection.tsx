import { useEffect, useMemo } from 'react';
import { useLocation, useParams } from 'react-router-dom';

import CheckSquare from 'lucide-react/dist/esm/icons/check-square';

import type { CampaignQuest } from '@/demo/fixture-registry';
import { resolveEntity } from '@/demo/fixture-registry';
import { MentionTextarea } from '@/features/mentions/MentionTextarea';
import { MentionText } from '@/features/mentions/MentionText';
import { isItemVisibleToPlayers, usePlayerView } from '@/features/player-view';
import { AddRow, EditableSection } from '@/features/section-shell/EditableSection';
import { useEditableCommit } from '@/features/section-shell/EditableCommitContext';
import { EmptyState } from '@/features/section-shell/EmptyState';
import { EntityLink } from '@/features/section-shell/EntityLink';
import { EntityList } from '@/features/section-shell/EntityList';
import { FilterBar } from '@/features/section-shell/FilterBar';
import { RelatedGroups } from '@/features/section-shell/RelatedGroups';
import { RichEntityRow } from '@/features/section-shell/RichEntityRow';
import { useSectionBundle } from '@/features/section-shell/SectionContext';
import { SectionLayout } from '@/features/section-shell/SectionLayout';
import { SectionSummary } from '@/features/section-shell/SectionSummary';
import { StatusBadge } from '@/features/section-shell/StatusBadge';
import { humanize } from '@/features/section-shell/statusTones';
import { sortByPinned } from '@/features/section-shell/entityMeta';
import { UseInNextSessionButton } from '@/features/section-shell/UseInNextSessionButton';
import { useSectionQuery } from '@/features/section-shell/useSectionQuery';

import styles from './QuestsSection.module.css';
import {
  OBJECTIVE_STATUSES,
  QUEST_GROUP_LABELS,
  QUEST_STATUSES,
  buildQuestPatch,
  buildQuestsModel,
  isOpenThread,
  objectiveProgress,
  objectivesFor,
  questStatusCounts,
  questsInNextSession,
  toQuestDraft,
  type ObjectiveDraft,
  type QuestDraft,
} from './questsModels';

const PRIORITIES = ['high', 'medium', 'low'];

export function QuestsSection() {
  const { bundle, basePath, store } = useSectionBundle();
  const { questId } = useParams();
  const { get, set } = useSectionQuery();

  const selected = questId
    ? bundle.quests.find((quest) => quest.id === questId)
    : undefined;

  const query = {
    q: get('q'),
    priority: get('priority'),
    faction: get('faction'),
    sort: get('sort'),
    showComplete: get('done') === '1',
    selectedId: questId,
  };
  const model = useMemo(
    () => buildQuestsModel(bundle, query),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bundle, query.q, query.priority, query.faction, query.sort, query.showComplete, query.selectedId],
  );

  const addRow = (
    <AddRow
      kind="quest"
      label="Add quest"
      nameField="title"
      sectionPath="quests"
    />
  );

  if (bundle.quests.length === 0) {
    return (
      <SectionLayout
        empty={
          <EmptyState
            action={addRow}
            description={
              store.editable
                ? 'Add the first quest to start tracking objectives.'
                : 'Quests you track will appear here, grouped by status.'
            }
            title="No quests yet."
          />
        }
        list={null}
        sectionPath="quests"
        title="Quests"
      />
    );
  }

  const factions = bundle.factions.filter((faction) =>
    bundle.quests.some((quest) => quest.factionIds.includes(faction.id)),
  );

  const listFooter = (
    <>
      {model.collapsedCompleteCount > 0 ? (
        <button
          className={styles.toggle}
          onClick={() => set('done', '1')}
          type="button"
        >
          Show completed ({model.collapsedCompleteCount})
        </button>
      ) : null}
      {addRow}
    </>
  );

  const inNext = questsInNextSession(bundle);

  return (
    <SectionLayout
      count={bundle.quests.length}
      detail={selected ? <QuestDetail quest={selected} /> : undefined}
      filters={
        <FilterBar
          facets={[
            {
              key: 'priority',
              label: 'Priority',
              options: PRIORITIES.map((value) => ({
                value,
                label: humanize(value),
              })),
            },
            ...(factions.length > 0
              ? [
                  {
                    key: 'faction',
                    label: 'Faction',
                    options: factions.map((faction) => ({
                      value: faction.id,
                      label: faction.name,
                    })),
                  },
                ]
              : []),
          ]}
          plural="quests"
          resultCount={model.filteredCount}
          searchLabel="Search quests"
          singular="quest"
          sortOptions={[
            { value: 'priority', label: 'Priority' },
            { value: 'title', label: 'Title' },
          ]}
        />
      }
      list={
        <EntityList
          ariaLabel="Quest list"
          getHref={(row) => `${basePath}/quests/${encodeURIComponent(row.quest.id)}`}
          getId={(row) => row.quest.id}
          groups={model.groups.map((group) => ({
            id: group.id,
            label: `${group.label}${group.items.length ? ` (${group.items.length})` : ''}`,
            items: sortByPinned(
              group.items,
              (item) => item.quest.id,
              bundle.pinnedObjectIds,
            ),
          }))}
          renderRow={(row) => {
            const metaParts: Array<{ key: string; content: React.ReactNode }> = [];
            if (row.quest.giverNpcId) {
              const giver = resolveEntity(bundle, row.quest.giverNpcId);
              if (giver) {
                metaParts.push({ key: 'giver', content: `Giver: ${giver.label}` });
              }
            }
            if (row.quest.locationIds.length > 0) {
              const loc = resolveEntity(bundle, row.quest.locationIds[0]);
              if (loc) {
                metaParts.push({ key: 'loc', content: loc.label });
              }
            }
            if (row.total > 0) {
              metaParts.push({
                key: 'progress',
                content: (
                  <span
                    aria-label={`${row.done} of ${row.total} objectives complete`}
                    className={styles.progress}
                  >
                    {row.done}/{row.total}
                  </span>
                ),
              });
            }

            const badges = (
              <>
                <StatusBadge value={row.quest.priority}>
                  {humanize(row.quest.priority)}
                </StatusBadge>
                {row.openThread ? (
                  <StatusBadge tone="warning">Open thread</StatusBadge>
                ) : null}
              </>
            );

            return (
              <RichEntityRow
                id={row.quest.id}
                badges={badges}
                icon={<CheckSquare size={14} />}
                pinned={Boolean(bundle.pinnedObjectIds?.includes(row.quest.id))}
                onTogglePin={
                  store.editable && store.togglePin
                    ? () => void store.togglePin?.(row.quest.id)
                    : undefined
                }
                metaParts={metaParts}
                title={row.quest.title}
              />
            );
          }}
          selectedId={questId}
        />
      }
      listFooter={listFooter}
      notFound={Boolean(questId) && !selected}
      sectionPath="quests"
      selectedId={questId}
      summary={
        <SectionSummary
          stats={questStatusCounts(bundle)}
          title="Quests at a glance"
        >
          {inNext.length > 0 ? (
            <div className={styles.nextBlock}>
              <h3>In next session</h3>
              <ul className={styles.chips}>
                {inNext.map((quest) => (
                  <li key={quest.id}>
                    <EntityLink id={quest.id} />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </SectionSummary>
      }
      title="Quests"
    />
  );
}

function QuestDetail({ quest }: { quest: CampaignQuest }) {
  const { bundle, store } = useSectionBundle();
  const { isPlayerView } = usePlayerView();
  const { hash } = useLocation();
  const objectives = objectivesFor(bundle, quest);
  const { done, total } = objectiveProgress(objectives);
  const openThread = isOpenThread(bundle, quest);
  const rewardItems =
    bundle.items?.filter(
      (item) =>
        item.questIds?.includes(quest.id) &&
        (!isPlayerView || isItemVisibleToPlayers(item)),
    ) ?? [];
  const isClueVisibleInView = (clueId: string): boolean => {
    if (!isPlayerView) return true;
    const secret = bundle.secrets?.find(
      (s) => s.id === clueId || s.id === `secret-${clueId}`,
    );
    if (secret) return secret.revealed === true;
    const clue = bundle.clues?.find((c) => c.id === clueId);
    if (clue) return clue.status === 'resolved';
    const note = bundle.notes.find((n) => n.id === clueId);
    if (note) return note.audience !== 'none';
    return true;
  };

  useEffect(() => {
    if (!hash) return;
    const target = document.getElementById(decodeURIComponent(hash.slice(1)));
    target?.scrollIntoView?.({ block: 'center' });
  }, [hash, quest.id]);

  return (
    <EditableSection
      listPath="quests"
      headerExtras={
        <span className={styles.badges}>
          <StatusBadge value={quest.status}>
            {QUEST_GROUP_LABELS[quest.status]}
          </StatusBadge>
          <StatusBadge value={quest.priority}>
            {humanize(quest.priority)} priority
          </StatusBadge>
          {openThread ? (
            <StatusBadge tone="warning">Open thread</StatusBadge>
          ) : null}
        </span>
      }
      heading={quest.title}
      headerActions={<UseInNextSessionButton kind="quest" id={quest.id} />}
      id={quest.id}
      pinned={Boolean(bundle.pinnedObjectIds?.includes(quest.id))}
      onTogglePin={
        store.editable && store.togglePin
          ? () => void store.togglePin?.(quest.id)
          : undefined
      }
      initialDraft={toQuestDraft(bundle, quest)}
      kind="quest"
      renderForm={(draft, setDraft) => (
        <QuestForm draft={draft as QuestDraft} setDraft={setDraft} />
      )}
      toPatch={buildQuestPatch}
    >
      <div className={styles.body}>
        {quest.summary ? (
          <p>
            <MentionText text={quest.summary} />
          </p>
        ) : null}
        {quest.giverNpcId ? (
          <p className={styles.giver}>
            <span className={styles.label}>Quest giver</span>
            <EntityLink id={quest.giverNpcId} />
          </p>
        ) : null}
        {quest.resolution && (!isPlayerView || quest.status === 'complete') ? (
          <section className={styles.resolution}>
            <h3>Resolution</h3>
            <p>{quest.resolution}</p>
          </section>
        ) : null}
        <section aria-label="Objectives">
          <h3 className={styles.objectivesHeading}>
            Objectives
            {total > 0 ? (
              <span className={styles.progress}>
                {done}/{total} complete
              </span>
            ) : null}
          </h3>
          {objectives.length === 0 ? (
            <p className={styles.muted}>No objectives yet.</p>
          ) : (
            <ol className={styles.objectives}>
              {objectives.map((objective) => {
                const visibleClueIds = objective.clueIds.filter(
                  isClueVisibleInView,
                );
                const visibleLinks = [
                  ...objective.locationIds,
                  ...visibleClueIds,
                ];
                return (
                <li
                  className={styles.objective}
                  id={`objective-${objective.id}`}
                  key={objective.id}
                >
                  <div className={styles.objectiveHead}>
                    <span
                      className={
                        objective.status === 'complete'
                          ? styles.objectiveDone
                          : undefined
                      }
                    >
                      {objective.title}
                    </span>
                    <StatusBadge value={objective.status} />
                  </div>
                  {visibleLinks.length > 0 ? (
                    <ul className={styles.chips}>
                      {visibleLinks.map((id) => (
                        <li key={id}>
                          <EntityLink id={id} />
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
                );
              })}
            </ol>
          )}
        </section>
        {rewardItems.length > 0 && (
          <section aria-label="Reward items">
            <h3 className={styles.objectivesHeading}>Reward Items</h3>
            <ul className={styles.chips}>
              {rewardItems.map((item) => (
                <li key={item.id}>
                  <EntityLink id={item.id} />
                </li>
              ))}
            </ul>
          </section>
        )}
        <RelatedGroups
          entityId={quest.id}
          forwardIds={[
            ...quest.factionIds,
            ...quest.locationIds,
            ...quest.sessionIds,
            ...rewardItems.map((item) => item.id),
          ]}
          kinds={['faction', 'location', 'session', 'item']}
        />
      </div>
    </EditableSection>
  );
}

function QuestForm({
  draft,
  setDraft,
}: {
  draft: QuestDraft;
  setDraft: (next: Record<string, unknown>) => void;
}) {
  const { bundle } = useSectionBundle();
  const commit = useEditableCommit();
  const update = (patch: Partial<QuestDraft>) => setDraft({ ...draft, ...patch });
  const setObjective = (index: number, patch: Partial<ObjectiveDraft>) =>
    update({
      objectives: draft.objectives.map((objective, i) =>
        i === index ? { ...objective, ...patch } : objective,
      ),
    });
  const addObjective = () => {
    update({
      objectives: [
        ...draft.objectives,
        {
          key: `new-${draft.objectives.length}-${Date.now()}`,
          title: '',
          status: 'pending',
          locationIds: [],
          clueIds: [],
        },
      ],
    });
    commit();
  };

  const clues = bundle.clues ?? [];

  return (
    <>
      <label>
        Title
        <input
          onChange={(event) => update({ title: event.target.value })}
          value={draft.title}
        />
      </label>
      <label>
        Priority
        <select
          aria-label="Quest priority"
          onChange={(event) =>
            update({ priority: event.target.value as QuestDraft['priority'] })
          }
          value={draft.priority}
        >
          {PRIORITIES.map((priority) => (
            <option key={priority} value={priority}>
              {humanize(priority)}
            </option>
          ))}
        </select>
      </label>
      <label>
        Status
        <select
          onChange={(event) =>
            update({ status: event.target.value as QuestDraft['status'] })
          }
          value={draft.status}
        >
          {QUEST_STATUSES.map((status) => (
            <option key={status} value={status}>
              {QUEST_GROUP_LABELS[status]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Summary
        <MentionTextarea
          onChange={(summary) => update({ summary })}
          rows={4}
          value={draft.summary}
        />
      </label>
      <label>
        Quest giver
        <select
          onChange={(event) => update({ giverNpcId: event.target.value })}
          value={draft.giverNpcId}
        >
          <option value="">No giver</option>
          {bundle.npcs.map((npc) => (
            <option key={npc.id} value={npc.id}>
              {npc.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Resolution
        <textarea
          onChange={(event) => update({ resolution: event.target.value })}
          rows={3}
          value={draft.resolution}
        />
      </label>
      {bundle.factions.length > 0 && (
        <div className={styles.multiSelectSection}>
          <span className={styles.subHeading}>Quest Factions</span>
          <div className={styles.chipSelectGrid}>
            {bundle.factions.map((faction) => {
              const checked = (draft.factionIds ?? []).includes(faction.id);
              return (
                <label key={faction.id} className={styles.checkboxLabel}>
                  <input
                    aria-label={`Quest faction ${faction.name}`}
                    checked={checked}
                    onChange={(e) => {
                      const factionIds = e.target.checked
                        ? [...(draft.factionIds ?? []), faction.id]
                        : (draft.factionIds ?? []).filter(
                            (id) => id !== faction.id,
                          );
                      update({ factionIds });
                    }}
                    type="checkbox"
                  />
                  <span>{faction.name}</span>
                </label>
              );
            })}
          </div>
        </div>
      )}
      {bundle.locations.length > 0 && (
        <div className={styles.multiSelectSection}>
          <span className={styles.subHeading}>Quest Locations</span>
          <div className={styles.chipSelectGrid}>
            {bundle.locations.map((loc) => {
              const checked = (draft.locationIds ?? []).includes(loc.id);
              return (
                <label key={loc.id} className={styles.checkboxLabel}>
                  <input
                    aria-label={`Quest location ${loc.name}`}
                    checked={checked}
                    onChange={(e) => {
                      const locationIds = e.target.checked
                        ? [...(draft.locationIds ?? []), loc.id]
                        : (draft.locationIds ?? []).filter(
                            (id) => id !== loc.id,
                          );
                      update({ locationIds });
                    }}
                    type="checkbox"
                  />
                  <span>{loc.name}</span>
                </label>
              );
            })}
          </div>
        </div>
      )}
      <fieldset className={styles.fieldset}>
        <legend>Objectives</legend>
        {draft.objectives.length === 0 ? (
          <p className={styles.muted}>No objectives yet.</p>
        ) : null}
        {draft.objectives.map((objective, index) => (
          <div className={styles.objectiveEdit} key={objective.key}>
            <label>
              Objective {index + 1} title
              <input
                onChange={(event) =>
                  setObjective(index, { title: event.target.value })
                }
                value={objective.title}
              />
            </label>
            <label>
              Objective {index + 1} status
              <select
                onChange={(event) =>
                  setObjective(index, {
                    status: event.target.value as ObjectiveDraft['status'],
                  })
                }
                value={objective.status}
              >
                {OBJECTIVE_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {humanize(status)}
                  </option>
                ))}
              </select>
            </label>
            <button
              aria-label={`Remove objective ${index + 1}`}
              onClick={() => {
                update({
                  objectives: draft.objectives.filter((_, i) => i !== index),
                });
                commit();
              }}
              type="button"
            >
              Remove
            </button>
            {bundle.locations.length > 0 && (
              <div className={styles.multiSelectSection}>
                <span className={styles.subHeading}>
                  Objective {index + 1} Locations
                </span>
                <div className={styles.chipSelectGrid}>
                  {bundle.locations.map((loc) => {
                    const checked = objective.locationIds.includes(loc.id);
                    return (
                      <label key={loc.id} className={styles.checkboxLabel}>
                        <input
                          aria-label={`Objective ${index + 1} location ${loc.name}`}
                          checked={checked}
                          onChange={(e) => {
                            const locationIds = e.target.checked
                              ? [...objective.locationIds, loc.id]
                              : objective.locationIds.filter(
                                  (id) => id !== loc.id,
                                );
                            setObjective(index, { locationIds });
                          }}
                          type="checkbox"
                        />
                        <span>{loc.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
            {clues.length > 0 && (
              <div className={styles.multiSelectSection}>
                <span className={styles.subHeading}>
                  Objective {index + 1} Clues
                </span>
                <div className={styles.chipSelectGrid}>
                  {clues.map((clue) => {
                    const checked = objective.clueIds.includes(clue.id);
                    return (
                      <label key={clue.id} className={styles.checkboxLabel}>
                        <input
                          aria-label={`Objective ${index + 1} clue ${clue.title}`}
                          checked={checked}
                          onChange={(e) => {
                            const clueIds = e.target.checked
                              ? [...objective.clueIds, clue.id]
                              : objective.clueIds.filter(
                                  (id) => id !== clue.id,
                                );
                            setObjective(index, { clueIds });
                          }}
                          type="checkbox"
                        />
                        <span>{clue.title}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ))}
        <button onClick={addObjective} type="button">
          Add objective
        </button>
      </fieldset>
    </>
  );
}
