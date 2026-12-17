import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Swords from 'lucide-react/dist/esm/icons/swords';

import type { CampaignEncounter, CampaignFixtureBundle } from '@/demo/fixture-registry';
import { resolveEntity } from '@/demo/fixture-registry';
import { useCapabilityNotice } from '@/features/capability-notice';
import {
  AddRow,
  EditableSection,
} from '@/features/section-shell/EditableSection';
import { diffDraft } from '@/features/section-shell/draftUtils';
import { EmptyState } from '@/features/section-shell/EmptyState';
import { EntityList } from '@/features/section-shell/EntityList';
import { FilterBar } from '@/features/section-shell/FilterBar';
import { HeldItems } from '@/features/items/HeldItems';
import { RelatedGroups } from '@/features/section-shell/RelatedGroups';
import { RichEntityRow } from '@/features/section-shell/RichEntityRow';
import { useSectionBundle } from '@/features/section-shell/SectionContext';
import { SectionLayout } from '@/features/section-shell/SectionLayout';
import { SectionSummary } from '@/features/section-shell/SectionSummary';
import { DmOnlyBadge, StatusBadge } from '@/features/section-shell/StatusBadge';
import { humanize } from '@/features/section-shell/statusTones';
import { sortByPinned } from '@/features/section-shell/entityMeta';
import { UseInNextSessionButton } from '@/features/section-shell/UseInNextSessionButton';
import { useSectionQuery } from '@/features/section-shell/useSectionQuery';
import { usePlayerView } from '@/features/player-view';
import { buildSessionPlanModel } from '@/features/session-plan/buildSessionPlanModel';

import layoutStyles from '@/features/section-shell/SectionLayout.module.css';
import tabStyles from '@/features/section-shell/SectionTabs.module.css';
import { HomebrewMonstersPane } from './HomebrewMonstersPane';
import { compositionOf, useDraftRating } from './encounterDraft';
import { DifficultyHint, EncounterEditor } from './EncounterEditor';
import styles from './EncountersSection.module.css';
import {
  buildMonsterCatalog,
  editionOfBundle,
  partyLevelsOf,
  rateComposition,
  storedDifficulty,
} from './monsterCatalog';
import {
  ENCOUNTER_KIND_LABELS,
  RULESET_LABELS,
  TRAP_COMPLEXITY_LABELS,
  buildEncountersModel,
  canDeploy,
  encounterSummaryStats,
  isInNextSession,
  nextSessionId,
  participantTotal,
} from './encountersModels';

const DIFFICULTIES = ['low', 'moderate', 'high'];

export function EncountersSection() {
  const { bundle, basePath, store } = useSectionBundle();
  const { encounterId } = useParams();
  const { get, set, clear } = useSectionQuery();

  const tabParam = get('tab');
  const currentTab = tabParam === 'bestiary' ? 'bestiary' : 'encounters';
  const homebrewCount = (bundle.homebrewMonsters ?? []).length;

  const q = get('q');
  const kind = get('kind');
  const difficulty = get('difficulty');
  const sort = get('sort');
  const rows = useMemo(
    () => buildEncountersModel(bundle, { q, kind, difficulty, sort }),
    [bundle, q, kind, difficulty, sort],
  );
  const pinnedIds = bundle.pinnedObjectIds;
  const sortedRows = useMemo(
    () => sortByPinned(rows, (r) => r.encounter.id, pinnedIds),
    [rows, pinnedIds],
  );

  const tabsElement = (
    <div aria-label="Encounter tabs" className={tabStyles.tablist} role="tablist">
      <button
        aria-selected={currentTab === 'encounters'}
        className={`${tabStyles.tab} ${currentTab === 'encounters' ? tabStyles.selected : ''}`}
        onClick={() => clear()}
        role="tab"
        type="button"
      >
        <span>Encounters</span>
        <span className={tabStyles.count}>{bundle.encounters.length}</span>
      </button>
      <button
        aria-selected={currentTab === 'bestiary'}
        className={`${tabStyles.tab} ${currentTab === 'bestiary' ? tabStyles.selected : ''}`}
        onClick={() => {
          clear();
          set('tab', 'bestiary');
        }}
        role="tab"
        type="button"
      >
        <span>Homebrew Bestiary</span>
        <span className={tabStyles.count}>{homebrewCount}</span>
      </button>
    </div>
  );

  if (currentTab === 'bestiary') {
    return (
      <section className={layoutStyles.section} data-section="bestiary">
        <header className={layoutStyles.header}>
          <div className={layoutStyles.titleRow}>
            <h1>Encounters</h1>
          </div>
          {tabsElement}
        </header>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
          <HomebrewMonstersPane />
        </div>
      </section>
    );
  }

  const addRow = (
    <AddRow
      defaults={{
        composition: [],
        difficulty: 'moderate',
        intendedUse: '',
        kind: 'combat',
        tactics: '',
        trigger: '',
      }}
      kind="encounter"
      label="Add encounter"
      nameField="title"
      sectionPath="encounters"
    />
  );

  if (bundle.encounters.length === 0) {
    return (
      <SectionLayout
        empty={
          store.editable ? undefined : (
            <EmptyState
              description="Prepared fights and social scenes will appear here."
              title="No encounters prepared."
            />
          )
        }
        list={
          store.editable ? (
            <p className={styles.muted}>No encounters yet.</p>
          ) : null
        }
        listFooter={addRow}
        sectionPath="encounters"
        tabs={tabsElement}
        title="Encounters"
      />
    );
  }

  const selected = encounterId
    ? bundle.encounters.find((encounter) => encounter.id === encounterId)
    : undefined;
  const kinds = Array.from(new Set(bundle.encounters.map((item) => item.kind)));
  const hasNext = Boolean(nextSessionId(bundle));

  const list = (
    <EntityList
      ariaLabel="Encounter list"
      getHref={(row) =>
        `${basePath}/encounters/${encodeURIComponent(row.encounter.id)}`
      }
      getId={(row) => row.encounter.id}
      groups={[{ id: 'all', items: sortedRows }]}
      renderRow={(row) => {
        const metaParts: Array<{ key: string; content: React.ReactNode }> = [];
        if (row.encounter.locationIds?.[0]) {
          const loc = resolveEntity(bundle, row.encounter.locationIds[0]);
          if (loc) {
            metaParts.push({ key: 'loc', content: loc.label });
          }
        }
        metaParts.push({
          key: 'participants',
          content: (
            <span
              aria-label={`${row.total} participants`}
              className={styles.total}
            >
              {row.total} participants
            </span>
          ),
        });

        const badges = (
          <>
            {row.inNextSession ? (
              <StatusBadge tone="info">Next session</StatusBadge>
            ) : null}
            <StatusBadge value={row.encounter.difficulty} />
          </>
        );

        return (
          <RichEntityRow
            badges={badges}
            icon={<Swords size={15} />}
            isPinned={pinnedIds?.includes(row.encounter.id)}
            metaParts={metaParts}
            subtitle={ENCOUNTER_KIND_LABELS[row.encounter.kind]}
            title={row.encounter.title}
          />
        );
      }}
      selectedId={encounterId}
    />
  );

  return (
    <SectionLayout
      count={bundle.encounters.length}
      detail={selected ? <EncounterDetail encounter={selected} /> : undefined}
      filters={
        <FilterBar
          facets={[
            {
              key: 'kind',
              label: 'Kind',
              options: kinds.map((value) => ({
                value,
                label: ENCOUNTER_KIND_LABELS[value],
              })),
            },
            {
              key: 'difficulty',
              label: 'Difficulty',
              options: DIFFICULTIES.map((value) => ({
                value,
                label: humanize(value),
              })),
            },
          ]}
          plural="encounters"
          resultCount={rows.length}
          searchLabel="Search encounters"
          singular="encounter"
          sortOptions={[
            { value: 'title', label: 'Title' },
            { value: 'difficulty', label: 'Difficulty' },
            ...(hasNext ? [{ value: 'next', label: 'Next session' }] : []),
          ]}
        />
      }
      list={list}
      listFooter={addRow}
      notFound={Boolean(encounterId) && !selected}
      sectionPath="encounters"
      selectedId={encounterId}
      summary={
        <SectionSummary
          stats={encounterSummaryStats(bundle)}
          title="Encounters at a glance"
        />
      }
      tabs={tabsElement}
      title="Encounters"
    />
  );
}

function EncounterDetail({ encounter }: { encounter: CampaignEncounter }) {
  const { bundle, exampleSlug, store } = useSectionBundle();
  const { notifyCapability } = useCapabilityNotice();
  const [deployModalOpen, setDeployModalOpen] = useState(false);
  const total = participantTotal(encounter);
  const next = isInNextSession(bundle, encounter);
  const draft = useMemo(
    () => ({
      title: encounter.title,
      kind: encounter.kind,
      trigger: encounter.trigger,
      intendedUse: encounter.intendedUse,
      tactics: encounter.tactics,
      rulesetNotes: encounter.rulesetNotes,
      composition: encounter.composition,
      trapDetails: encounter.trapDetails,
      hpPolicy: encounter.hpPolicy ?? 'average',
      initiativePolicy: encounter.initiativePolicy ?? 'individual',
    }),
    [encounter],
  );
  const { catalog, rating, party, edition } = useDraftRating(bundle, draft);

  return (
    <>
      <EditableSection
        listPath="encounters"
        headerExtras={
          <span className={styles.badges}>
            <StatusBadge tone="neutral">
              {ENCOUNTER_KIND_LABELS[encounter.kind]}
            </StatusBadge>
            <StatusBadge value={encounter.difficulty}>
              {humanize(encounter.difficulty)} difficulty
            </StatusBadge>
            {next ? <StatusBadge tone="info">Next session</StatusBadge> : null}
            {canDeploy(bundle) ? (
              <button
                className={styles.deploy}
                onClick={() => {
                  if (store.editable) {
                    setDeployModalOpen(true);
                  } else {
                    notifyCapability(
                      exampleSlug ? 'encounter.deploy.demo' : 'encounter.deploy',
                    );
                  }
                }}
                type="button"
              >
                Add to session plan
              </button>
            ) : null}
          </span>
        }
        playerHeaderExtras={
          <span className={styles.badges}>
            <StatusBadge tone="neutral">
              {ENCOUNTER_KIND_LABELS[encounter.kind]}
            </StatusBadge>
          </span>
        }
        heading={encounter.title}
        headerActions={
          <UseInNextSessionButton kind="encounter" id={encounter.id} />
        }
        id={encounter.id}
        initialDraft={draft}
        kind="encounter"
        renderForm={(current, setDraft) => (
          <EncounterEditor draft={current} setDraft={setDraft} />
        )}
        toPatch={(current, initial) => {
          const patch = diffDraft(current, initial);
          if ('composition' in patch) {
            patch.composition = compositionOf(current).map((part) => {
              const trimmedCustomName = part.customName?.trim();
              return {
                ...part,
                ...(trimmedCustomName
                  ? { customName: trimmedCustomName }
                  : { customName: undefined }),
                count: Math.max(1, part.count),
              };
            });
            const rated = rateCompositionFor(bundle, current);
            if (rated) patch.difficulty = storedDifficulty(rated);
          }
          return patch;
        }}
      >
        <EncounterDetailContent
          catalog={catalog}
          draft={draft}
          edition={edition}
          encounter={encounter}
          party={party}
          rating={rating}
          total={total}
        />
      </EditableSection>

      {deployModalOpen ? (
        <DeployEncounterModal
          bundle={bundle}
          encounter={encounter}
          isOpen={deployModalOpen}
          onClose={() => setDeployModalOpen(false)}
        />
      ) : null}
    </>
  );
}

interface DeployEncounterModalProps {
  isOpen: boolean;
  onClose: () => void;
  encounter: CampaignEncounter;
  bundle: CampaignFixtureBundle;
}

export function DeployEncounterModal({ isOpen, onClose, encounter, bundle }: DeployEncounterModalProps) {
  const { store, basePath } = useSectionBundle();
  const sessions = bundle.sessions.filter((session) => session.status !== 'complete');
  const [sessionId, setSessionId] = useState(() => nextSessionId(bundle) || sessions[0]?.id || '');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [savedSession, setSavedSession] = useState('');
  const model = buildSessionPlanModel(bundle, sessionId, basePath);
  const revisions = store.getSessionRevisions?.(sessionId);
  const plan = model?.authoring;
  if (!isOpen) return null;
  async function append() {
    if (!plan || pending) return;
    setPending(true);
    setMessage('');
    try {
      if (!plan.steps.some((step) => step.kind === 'encounter' && step.objectId === encounter.id)) {
        const result = await store.updateItem('session', sessionId, {
          expectedSessionRevision: revisions?.sessionRevision,
          expectedPlanRevision: revisions?.planRevision,
          plan: { ...plan, steps: [...plan.steps, {
            id: crypto.randomUUID(), kind: 'encounter', objectId: encounter.id,
            order: plan.steps.length + 1, track: 'main', title: encounter.title,
            durationMinutes: 0, visibility: 'dm-only',
          }] },
        });
        if (!result.ok) throw new Error(result.conflict ? 'The session changed. Review the latest draft and try again.' : result.error || 'Could not save this beat.');
      }
      setSavedSession(sessionId);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not save this beat.');
    } finally {
      setPending(false);
    }
  }
  return <section role="dialog" aria-label="Add encounter to a session plan">
    <h2>Add {encounter.title} to a session plan</h2>
    {sessions.length > 0 ? <label>Session
      <select value={sessionId} disabled={pending} onChange={(event) => {setSessionId(event.target.value); setSavedSession(''); setMessage('');}}>
        {sessions.map((session) => <option key={session.id} value={session.id}>{session.title}</option>)}
      </select></label> : <Link to={`${basePath}/sessions`}>Create a session</Link>}
    {savedSession ? <Link to={`${basePath}/sessions/${savedSession}/plan`}>Open saved run sheet</Link> :
      <button type="button" disabled={!plan || pending} onClick={() => void append()}>Add encounter beat</button>}
    {message && <p role="alert">{message}</p>}
    <button type="button" disabled={pending} onClick={onClose}>Close</button>
  </section>;
}

function EncounterDetailContent({
  catalog,
  draft,
  edition,
  encounter,
  party,
  rating,
  total,
}: {
  catalog: ReturnType<typeof useDraftRating>['catalog'];
  draft: Record<string, unknown>;
  edition: ReturnType<typeof useDraftRating>['edition'];
  encounter: CampaignEncounter;
  party: ReturnType<typeof useDraftRating>['party'];
  rating: ReturnType<typeof useDraftRating>['rating'];
  total: number;
}) {
  const { isPlayerView } = usePlayerView();

  return (
    <div className={styles.body}>
      {encounter.kind === 'trap' || encounter.trapDetails ? (
        <section aria-label="Trap specification" className={styles.trapCard}>
          <h3>Trap & Puzzle Specification</h3>
          <div className={styles.trapPills}>
            <StatusBadge tone="neutral">
              {TRAP_COMPLEXITY_LABELS[encounter.trapDetails?.complexity ?? 'simple']}
            </StatusBadge>
            {encounter.trapDetails?.detectionDc ? (
              <span className={styles.statPill}>
                Detection: DC {encounter.trapDetails.detectionDc}
              </span>
            ) : null}
            {encounter.trapDetails?.disarmDc ? (
              <span className={styles.statPill}>
                Disarm: DC {encounter.trapDetails.disarmDc}
              </span>
            ) : null}
            {encounter.trapDetails?.initiativeOrTimer ? (
              <span className={styles.statPill}>
                Timer/Initiative: {encounter.trapDetails.initiativeOrTimer}
              </span>
            ) : null}
            {encounter.trapDetails?.saveOrAttack ? (
              <span className={styles.statPill}>
                Attack/Save: {encounter.trapDetails.saveOrAttack}
              </span>
            ) : null}
          </div>
          {encounter.trapDetails?.trigger ? (
            <div className={styles.trapField}>
              <strong>Trigger:</strong>
              <p>{encounter.trapDetails.trigger}</p>
            </div>
          ) : null}
          {encounter.trapDetails?.effect ? (
            <div className={styles.trapField}>
              <strong>Harm / Effect:</strong>
              <p>{encounter.trapDetails.effect}</p>
            </div>
          ) : null}
          {encounter.trapDetails?.countermeasures && !isPlayerView ? (
            <div className={styles.trapField}>
              <strong>Countermeasures & Puzzle Solution:</strong>
              <p>{encounter.trapDetails.countermeasures}</p>
            </div>
          ) : null}
          {encounter.trapDetails?.reset && !isPlayerView ? (
            <div className={styles.trapField}>
              <strong>Reset:</strong>
              <p>{encounter.trapDetails.reset}</p>
            </div>
          ) : null}
        </section>
      ) : null}

      {encounter.trigger ? (
        <section>
          <h3>Trigger</h3>
          <p>{encounter.trigger}</p>
        </section>
      ) : null}
      {encounter.intendedUse ? (
        <section>
          <h3>Intended use</h3>
          <p>{encounter.intendedUse}</p>
        </section>
      ) : null}

      <section>
        <h3>Composition</h3>
        {encounter.composition.length === 0 ? (
          <p className={styles.muted}>
            {encounter.kind === 'trap'
              ? 'Mechanical / environmental hazard with no hostile creatures.'
              : 'No participants listed.'}
          </p>
        ) : (
          <table className={styles.table}>
            <caption className={styles.srOnly}>
              Composition of {encounter.title}
            </caption>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Count</th>
                <th scope="col">Role</th>
                <th scope="col">Ruleset</th>
              </tr>
            </thead>
            <tbody>
              {encounter.composition.map((part, index) => (
                <tr key={`${part.name}-${index}`}>
                  <th scope="row">
                    {part.name}
                    {(part as unknown as { customName?: string }).customName ? (
                      <span className={styles.compMeta} style={{ display: 'block' }}>
                        ({(part as unknown as { customName?: string }).customName})
                      </span>
                    ) : null}
                  </th>
                  <td>{part.count}</td>
                  <td>{part.role || '—'}</td>
                  <td>
                    {part.nonCreature
                      ? 'Hazard'
                      : part.monsterKey?.startsWith('homebrew:')
                        ? 'Homebrew'
                        : (RULESET_LABELS[part.ruleset] ?? part.ruleset)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Total participants</th>
                <td>{total}</td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          </table>
        )}
        {!isPlayerView && catalog.length > 0 && compositionOf(draft).length > 0 ? (
          <DifficultyHint
            edition={edition}
            party={party.length}
            rating={rating}
          />
        ) : null}
      </section>

      {encounter.tactics && !isPlayerView ? (
        <section>
          <h3>
            Tactics <DmOnlyBadge />
          </h3>
          <p>{encounter.tactics}</p>
        </section>
      ) : null}
      {encounter.rulesetNotes && !isPlayerView ? (
        <section>
          <h3>Ruleset notes</h3>
          <p>{encounter.rulesetNotes}</p>
        </section>
      ) : null}

      <HeldItems heading="Loot" holderId={encounter.id} />

      {!isPlayerView ? (
        <RelatedGroups
          entityId={encounter.id}
          forwardIds={[
            ...encounter.locationIds,
            ...encounter.factionIds,
            ...encounter.sessionIds,
          ]}
          kinds={['location', 'faction', 'session']}
        />
      ) : null}
    </div>
  );
}

/** Rating for a draft, or undefined when it cannot be rated. */
function rateCompositionFor(
  bundle: ReturnType<typeof useSectionBundle>['bundle'],
  draft: Record<string, unknown>,
) {
  const catalog = buildMonsterCatalog(bundle.homebrewMonsters);
  return rateComposition(
    compositionOf(draft),
    catalog,
    partyLevelsOf(bundle),
    editionOfBundle(bundle),
  ).result?.rating;
}
