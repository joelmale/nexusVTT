import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { useNavigate } from 'react-router-dom';

import History from 'lucide-react/dist/esm/icons/history';
import Pin from 'lucide-react/dist/esm/icons/pin';

import {
  PlayerViewBanner,
  PlayerViewContext,
  PlayerViewToggle,
  usePlayerView,
} from '@/features/player-view';
import { RevisionHistoryModal } from '@/features/revisions/RevisionHistoryModal';

import type {
  BundleStore,
  EditableKind,
  SaveResult,
  SaveState,
} from './bundleStore';
import { ConflictDialog } from './ConflictDialog';
import { EditableCommitContext } from './EditableCommitContext';
import { DraftRecovery } from './DraftRecovery';
import { diffDraft } from './draftUtils';
import styles from './EditableSection.module.css';
import { RemoveItemButton } from './RemoveItemButton';
import { useSectionBundle } from './SectionContext';

type Draft = Record<string, unknown>;

/** Banner for a `SaveState`. `saved` only ever appears after an ok result. */
export function SaveBanner({
  state,
  error,
  onReload,
  onKeepMine,
}: {
  state: SaveState;
  error?: string;
  onReload?: () => void;
  onKeepMine?: () => void;
}) {
  if (state === 'idle') return null;
  if (state === 'conflict') {
    return (
      <div className={`${styles.banner} ${styles.conflict}`} role="alert">
        <span>This entry changed elsewhere. Your edits were not saved.</span>
        <button onClick={onReload} type="button">
          Reload latest
        </button>
        {onKeepMine ? (
          <button onClick={onKeepMine} type="button">
            Keep my changes
          </button>
        ) : null}
      </div>
    );
  }
  if (state === 'error') {
    return (
      <div className={`${styles.banner} ${styles.error}`} role="alert">
        Could not save{error ? `: ${error}` : '.'}
      </div>
    );
  }
  return (
    <div
      className={`${styles.banner} ${state === 'saved' ? styles.saved : ''}`}
      role="status"
    >
      {state === 'saving' ? 'Saving…' : 'Saved.'}
    </div>
  );
}

interface EditableSectionProps {
  kind: EditableKind;
  /** Entity id; switching ids flushes pending edits and resets edit mode. */
  id: string;
  /** Detail title, rendered as the pane `h2`. */
  heading: ReactNode;
  /** Current entity values the form edits, e.g. the NPC record. */
  initialDraft: Draft;
  /** Read view (always shown when not editing). */
  children: ReactNode;
  /**
   * Form fields. Call `setDraft({ ...draft, field: value })` on change. Fields
   * save when they lose focus; for changes without focus call
   * `useEditableCommit()`.
   */
  renderForm: (draft: Draft, setDraft: (next: Draft) => void) => ReactNode;
  /** Defaults to only the changed keys of the draft. */
  toPatch?: (draft: Draft, initial: Draft) => Draft;
  /** Extra header content next to the heading (badges). */
  headerExtras?: ReactNode;
  /** Header buttons rendered next to Edit/Done (e.g. Remove). */
  headerActions?: ReactNode;
  /**
   * Section route segment (e.g. `npcs`). When set, the header shows a Remove
   * button that archives the item and returns to the section list.
   */
  listPath?: string;
  allowPlayerView?: boolean;
  playerHeading?: ReactNode;
  playerHeaderExtras?: ReactNode;
  /** Whether the entity is pinned. Defaults to checking bundle.pinnedObjectIds. */
  pinned?: boolean;
  /** Toggle pinning handler. */
  onTogglePin?: () => void;
}

/**
 * Per-entity autosave state. It lives outside React state so a flush can run
 * after the component moved to another id or unmounted.
 */
interface Session {
  cached?: Draft;
  kind: EditableKind;
  id: string;
  store: BundleStore;
  toPatch: (draft: Draft, initial: Draft) => Draft;
  initial: Draft;
  initialKey: string;
  draft: Draft;
  /** Draft last accepted by the server; the diff base until `initial` moves. */
  savedBase: Draft | null;
  inFlight: Promise<void> | null;
  pending: boolean;
  paused: boolean;
  failed: boolean;
}

function hasKeys(patch: Draft): boolean {
  return Object.keys(patch).length > 0;
}

function pendingPatch(session: Session): Draft {
  return session.toPatch(session.draft, session.savedBase ?? session.initial);
}

function findEntityInBundle(
  bundle: ReturnType<typeof useSectionBundle>['bundle'],
  kind: EditableKind,
  id: string,
): Draft | undefined {
  const listByKind: Partial<Record<EditableKind, readonly unknown[] | undefined>> = {
    npc: bundle.npcs,
    faction: bundle.factions,
    quest: bundle.quests,
    location: bundle.locations,
    session: bundle.sessions,
    act: bundle.acts,
    encounter: bundle.encounters,
    'party-member': bundle.campaign.playerCharacters,
    'homebrew-monster': bundle.homebrewMonsters,
    'custom-creature': bundle.homebrewMonsters,
    item: bundle.items,
    'campaign-map': bundle.maps,
    note: bundle.notes,
    handout: bundle.handouts,
    'handout-folder': bundle.folders,
    secret: bundle.secrets,
    'inbox-note': bundle.inboxNotes,
  };
  const found = listByKind[kind]?.find(
    (entry): entry is Draft =>
      typeof entry === 'object' &&
      entry !== null &&
      (entry as Draft).id === id,
  );
  return found;
}

/**
 * Detail-pane scaffold: heading + Edit/Done + autosave. In edit mode every
 * field commits when it loses focus (see `useEditableCommit` for controls that
 * do not take focus). The Edit button only appears when the store is editable
 * (real campaigns), so the same component works for read-only examples.
 */
export function EditableSection({
  kind,
  id,
  heading,
  initialDraft,
  children,
  renderForm,
  toPatch = diffDraft,
  headerExtras,
  headerActions,
  listPath,
  allowPlayerView = true,
  playerHeading,
  playerHeaderExtras,
  pinned,
  onTogglePin,
}: EditableSectionProps) {
  const { bundle, store } = useSectionBundle();
  const recoverable = useContext(DraftRecovery);
  const draftKey = JSON.stringify([bundle.campaignId, kind, id]);
  const contextPlayerView = usePlayerView();
  const [playerView, setPlayerView] = useState(contextPlayerView.isPlayerView);
  const [editing, setEditing] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [draft, setDraftState] = useState<Draft>(initialDraft);
  const [state, setState] = useState<SaveState>('idle');
  const [error, setError] = useState<string>();
  const [recovering, setRecovering] = useState(false);
  const [dirty, setDirty] = useState(false);
  /** The rejected patch while a conflict is unresolved. */
  const [conflictPatch, setConflictPatch] = useState<Draft>();
  const [commitTick, setCommitTick] = useState(0);
  const headingId = useId();
  const sessionRef = useRef<Session | null>(null);
  const commitRequested = useRef(false);

  useEffect(() => {
    setPlayerView(contextPlayerView.isPlayerView);
  }, [contextPlayerView.isPlayerView]);

  const updatePlayerView = useCallback(
    (action: boolean | ((prev: boolean) => boolean)) => {
      const next = typeof action === 'function' ? action(playerView) : action;
      setPlayerView(next);
      contextPlayerView.setPlayerView(next);
    },
    [contextPlayerView, playerView],
  );

  const live = (session: Session) => sessionRef.current === session;

  const refreshDirty = (session: Session) => {
    if (live(session)) setDirty(hasKeys(pendingPatch(session)));
  };

  const attempt = (session: Session, override?: Draft): Promise<void> => {
    const patch = override ?? pendingPatch(session);
    if (!hasKeys(patch)) return Promise.resolve();
    const sent = session.draft;
    const changedFields = diffDraft(sent, session.savedBase ?? session.initial);
    session.failed = false;
    if (live(session)) {
      setRecovering(false);
      setState('saving');
      setError(undefined);
    }
    const run = (async () => {
      let result: SaveResult;
      try {
        result = await session.store.updateItem(
          session.kind,
          session.id,
          patch,
        );
      } catch (thrown) {
        result = {
          ok: false,
          error: thrown instanceof Error ? thrown.message : 'Request failed',
        };
      }
      session.inFlight = null;
      if (result.ok) {
        session.savedBase = sent;
        if (
          !hasKeys(pendingPatch(session)) &&
          recoverable?.get(draftKey) === session.cached
        )
          recoverable?.delete(draftKey);
        if (live(session)) setState('saved');
      } else if (result.conflict) {
        session.failed = true;
        session.paused = true;
        session.pending = false;
        if (live(session)) {
          setConflictPatch({
            ...changedFields,
            ...diffDraft(session.draft, session.savedBase ?? session.initial),
          });
          setState('conflict');
        }
      } else {
        session.failed = true;
        session.pending = false;
        if (live(session)) {
          setState('error');
          setError(result.error);
        }
      }
      refreshDirty(session);
      if (result.ok && session.pending) {
        session.pending = false;
        requestSave(session);
      }
    })();
    session.inFlight = run;
    return run;
  };

  const requestSave = (session: Session) => {
    if (session.paused) return;
    if (session.inFlight) {
      session.pending = true;
      return;
    }
    void attempt(session);
  };

  /** Resolves true when nothing is left unsaved. */
  const flush = async (session: Session): Promise<boolean> => {
    for (;;) {
      if (session.inFlight) {
        await session.inFlight;
        continue;
      }
      if (session.paused || session.failed) return false;
      if (!hasKeys(pendingPatch(session))) return true;
      await attempt(session);
    }
  };

  // Declared before the sync effect below: the cleanup flushes the old entity
  // (with its own captured draft and store) before the new session exists.
  useEffect(() => {
    const session: Session = {
      kind,
      id,
      store,
      toPatch,
      initial: initialDraft,
      initialKey: JSON.stringify(initialDraft),
      draft: initialDraft,
      savedBase: null,
      inFlight: null,
      pending: false,
      paused: false,
      failed: false,
    };
    sessionRef.current = session;
    const recovered =
      store.editable && !contextPlayerView.isPlayerView
        ? recoverable?.get(draftKey)
        : undefined;
    session.cached = recovered;
    if (recovered) {
      session.draft = { ...initialDraft, ...recovered };
      session.paused = true;
    }
    setDraftState(session.draft);
    setEditing(!!recovered);
    setState(recovered ? 'conflict' : 'idle');
    setRecovering(!!recovered);
    setConflictPatch(recovered);
    setError(undefined);
    setDirty(!!recovered);
    return () => {
      session.pending = false;
      const unsaved = diffDraft(
        session.draft,
        session.savedBase ?? session.initial,
      );
      if (hasKeys(unsaved)) {
        session.cached = unsaved;
        recoverable?.set(draftKey, unsaved);
      }
      void flush(session);
      sessionRef.current = null;
    };
    // Only an entity switch or unmount ends a session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);

  useEffect(() => {
    const session = sessionRef.current;
    if (!session) return;
    session.store = store;
    session.toPatch = toPatch;
    const key = JSON.stringify(initialDraft);
    if (key !== session.initialKey) {
      // A refetch moved the entity (a co-DM's save, a focus refresh, or our
      // own save coming back). Keep only the fields this user has changed and
      // take the rest from the new version, so a later save cannot write
      // stale values back over someone else's edit.
      const local = diffDraft(
        session.draft,
        session.savedBase ?? session.initial,
      );
      session.initialKey = key;
      session.savedBase = null;
      session.initial = initialDraft;
      session.draft = { ...initialDraft, ...local };
      setDraftState(session.draft);
      setDirty(hasKeys(pendingPatch(session)));
    }
    session.initial = initialDraft;
  }, [store, toPatch, initialDraft]);

  useEffect(() => {
    if (!commitRequested.current) return;
    commitRequested.current = false;
    const session = sessionRef.current;
    if (session) requestSave(session);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commitTick]);

  useEffect(() => {
    if (!dirty && state !== 'saving') return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [dirty, state]);

  const setDraft = (next: Draft) => {
    const session = sessionRef.current;
    if (session) {
      session.draft = next;
      refreshDirty(session);
    }
    setDraftState(next);
  };

  const commit = useCallback(() => {
    commitRequested.current = true;
    setCommitTick((tick) => tick + 1);
  }, []);

  const startEditing = () => {
    const session = sessionRef.current;
    if (session) {
      session.draft = initialDraft;
      session.savedBase = null;
      session.paused = false;
      session.failed = false;
    }
    setDraftState(initialDraft);
    setDirty(false);
    setState('idle');
    setError(undefined);
    setPlayerView(false);
    setEditing(true);
  };

  const done = async () => {
    const session = sessionRef.current;
    if (!session) return;
    session.failed = false;
    const clean = await flush(session);
    if (clean && live(session)) {
      setEditing(false);
      setState('idle');
    }
  };

  const reloadLatest = useCallback(async () => {
    const session = sessionRef.current;
    await store.reload();
    if (!session || !live(session)) return;
    recoverable?.delete(draftKey);
    session.draft = session.initial;
    setDraftState(session.initial);
    if (session) {
      session.paused = false;
      session.failed = false;
      session.pending = false;
      session.savedBase = null;
    }
    setEditing(false);
    setState('idle');
    setError(undefined);
    setDirty(false);
    setConflictPatch(undefined);
  }, [store, draftKey, recoverable]);

  // The store already refetched the authoritative object on conflict, so
  // re-sending the same patch now carries the fresh revision.
  const keepMine = (selected: Draft) => {
    const session = sessionRef.current;
    if (!session) return;
    session.paused = false;
    setConflictPatch(undefined);
    if (!hasKeys(selected)) {
      void reloadLatest();
      return;
    }
    const next = { ...session.draft };
    for (const key of Object.keys(conflictPatch ?? {})) {
      if (!(key in selected)) next[key] = session.initial[key];
    }
    session.draft = next;
    setDraftState(next);
    const patch = session.toPatch(next, session.initial);
    if (!hasKeys(patch)) {
      void reloadLatest();
      return;
    }
    void attempt(session, patch);
  };

  const saveOnBlur = () => {
    const session = sessionRef.current;
    if (session) requestSave(session);
  };

  let status: string | null = null;
  if (state === 'saving') status = 'Saving…';
  else if (dirty) status = 'Unsaved changes';
  else if (state === 'saved') status = 'Saved';

  const [pinError, setPinError] = useState<string>();
  const isPinned = pinned ?? Boolean(bundle.pinnedObjectIds?.includes(id));
  const handleTogglePin =
    onTogglePin ??
    (store.editable && store.togglePin
      ? () => {
          setPinError(undefined);
          void store.togglePin?.(id).then((res) => {
            if (!res.ok) {
              setPinError(res.error || 'Could not update pin.');
            }
          });
        }
      : undefined);

  const playerViewValue = useMemo(
    () => ({
      isPlayerView: playerView,
      setPlayerView: updatePlayerView,
      togglePlayerView: () => updatePlayerView((prev) => !prev),
      bannerHoisted: contextPlayerView.bannerHoisted,
    }),
    [playerView, updatePlayerView, contextPlayerView.bannerHoisted],
  );

  return (
    <PlayerViewContext.Provider value={playerViewValue}>
      <article aria-labelledby={headingId} className={styles.editable}>
        <header className={styles.header}>
          <h2 id={headingId}>
            {playerView && playerHeading !== undefined
              ? playerHeading
              : heading}
          </h2>
          {playerView && playerHeaderExtras !== undefined
            ? playerHeaderExtras
            : headerExtras}
          <div className={styles.actions}>
            {allowPlayerView && !editing ? <PlayerViewToggle /> : null}
            {handleTogglePin && !playerView && !editing ? (
              <button
                aria-label={isPinned ? 'Unpin' : 'Pin'}
                aria-pressed={isPinned}
                className={styles.pinButton}
                onClick={handleTogglePin}
                title={isPinned ? 'Unpin' : 'Pin'}
                type="button"
              >
                <Pin
                  size={14}
                  style={{ verticalAlign: 'middle', marginRight: '4px' }}
                />
                <span>{isPinned ? 'Unpin' : 'Pin'}</span>
              </button>
            ) : null}
            {!playerView && !editing ? (
              <button
                aria-label="View revision history"
                onClick={() => setHistoryOpen(true)}
                title="View revision history"
                type="button"
              >
                <History
                  size={14}
                  style={{ verticalAlign: 'middle', marginRight: '4px' }}
                />
                <span>History</span>
              </button>
            ) : null}
            {!playerView ? headerActions : null}
            {listPath && !playerView ? (
              <RemoveItemButton
                id={id}
                kind={kind}
                label={typeof heading === 'string' ? heading : 'this item'}
                listPath={listPath}
              />
            ) : null}
            {store.editable && !playerView ? (
              editing ? (
                <button onClick={() => void done()} type="button">
                  Done
                </button>
              ) : (
                <button onClick={startEditing} type="button">
                  Edit
                </button>
              )
            ) : null}
          </div>
        </header>
        {pinError ? <p role="alert">{pinError}</p> : null}
        {editing ? (
          <div className={styles.statusBar} role="status">
            {status ?? ''}
          </div>
        ) : null}
        <SaveBanner error={error} state={state === 'error' ? state : 'idle'} />
        {!playerView && state === 'error' && (
          <p>
            Keep this tab open until the save succeeds.{' '}
            <a
              download="private-draft.json"
              href={
                'data:application/json;charset=utf-8,' +
                encodeURIComponent(JSON.stringify(draft, null, 2))
              }
            >
              Download private draft for manual recovery
            </a>
          </p>
        )}
        {!playerView && state === 'conflict' ? (
          <ConflictDialog
            recovering={recovering}
            latest={initialDraft}
            mine={conflictPatch ?? {}}
            onKeepMine={keepMine}
            onReload={() => void reloadLatest()}
          />
        ) : null}
        {playerView && !contextPlayerView.bannerHoisted ? (
          <PlayerViewBanner onExit={() => updatePlayerView(false)} />
        ) : null}
        {editing ? (
          <EditableCommitContext.Provider value={commit}>
            <form
              aria-label="Edit form"
              className={styles.form}
              onBlur={saveOnBlur}
              onChange={(event) => {
                // Selects and toggles commit on change; they keep focus after.
                const target = event.target as HTMLElement;
                if (
                  target instanceof HTMLSelectElement ||
                  (target instanceof HTMLInputElement &&
                    (target.type === 'checkbox' || target.type === 'radio'))
                ) {
                  commit();
                }
              }}
              onSubmit={(event) => {
                event.preventDefault();
                saveOnBlur();
              }}
            >
              {renderForm(draft, setDraft)}
            </form>
          </EditableCommitContext.Provider>
        ) : (
          children
        )}
        <RevisionHistoryModal
          currentDraft={(() => {
            const canonical = findEntityInBundle(bundle, kind, id);
            if (!canonical) return draft;
            return editing
              ? { ...canonical, ...toPatch(draft, initialDraft) }
              : canonical;
          })()}
          isOpen={historyOpen}
          kind={kind}
          objectId={id}
          onClose={() => setHistoryOpen(false)}
          onRestore={(restored) => {
            if (findEntityInBundle(bundle, kind, id)) {
              setEditing(false);
              setDirty(false);
            } else {
              setDraft(restored);
            }
          }}
          title={typeof heading === 'string' ? heading : 'this item'}
        />
      </article>
    </PlayerViewContext.Provider>
  );
}

interface AddRowProps {
  kind: EditableKind;
  /** Button text, e.g. "Add NPC". */
  label: string;
  /** Field that receives the typed name, e.g. `name` or `title`. */
  nameField: string;
  /** Extra fields for the new object. */
  defaults?: Draft;
  /** Section route segment, e.g. `npcs`; the new item is selected after add. */
  sectionPath: string;
}

/**
 * The one "Add" row at the bottom of a section list. Hidden when the store is
 * not editable. Creates the object, then navigates to it.
 */
export function AddRow({
  kind,
  label,
  nameField,
  defaults,
  sectionPath,
}: AddRowProps) {
  const { store, basePath } = useSectionBundle();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const inputId = useId();

  if (!store.editable) return null;

  const close = () => {
    setOpen(false);
    setValue('');
    setError(undefined);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const name = value.trim();
    if (!name) {
      setError('Enter a name first.');
      return;
    }
    setBusy(true);
    setError(undefined);
    const result = await store.addItem(kind, {
      ...defaults,
      [nameField]: name,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? 'Could not add.');
      return;
    }
    close();
    if (result.id) {
      navigate(`${basePath}/${sectionPath}/${encodeURIComponent(result.id)}`);
    }
  };

  if (!open) {
    return (
      <div className={styles.addRow}>
        <button onClick={() => setOpen(true)} type="button">
          + {label}
        </button>
      </div>
    );
  }
  return (
    <form
      aria-label={label}
      className={`${styles.addRow} ${styles.addForm}`}
      onSubmit={(event) => void submit(event)}
    >
      <label htmlFor={inputId}>{label} name</label>
      <input
        autoFocus
        id={inputId}
        onChange={(event) => setValue(event.target.value)}
        value={value}
      />
      <div className={styles.actions}>
        <button disabled={busy} type="submit">
          {busy ? 'Adding…' : 'Add'}
        </button>
        <button disabled={busy} onClick={close} type="button">
          Cancel
        </button>
      </div>
      {error ? (
        <p className={styles.addError} role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}
