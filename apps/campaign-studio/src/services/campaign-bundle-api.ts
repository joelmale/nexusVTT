/*
 * Server-backed campaign bundle adapter (plan section 5, task T-S).
 *
 * Maps the campaign prep API (`/api/campaigns/:id/prep/objects`) into the
 * `CampaignFixtureBundle` read model the section pages render, and maps edits
 * back with compare-and-swap revisions.
 *
 * MAPPING DECISIONS (no server schema changes were needed)
 * --------------------------------------------------------
 * The server validates npc / faction / quest / location / note / clue
 * payloads with one generic `campaignEntrySchema` (title, visibility, Lexical
 * `content`, `links`, `tags`; `content.value` is `z.unknown()`). The kind must
 * match the object kind, the object id equals `data.id` (chosen by the
 * client), and a revise must send `revision = expectedRevision + 1`.
 *
 * - The section entity is stored structured inside
 *   `content.value.nexusStudio = { v: 1, fields }`, next to a plain Lexical
 *   `root` of readable paragraphs so other consumers still see text. `fields`
 *   is the entity minus id/campaignId/title. Quests keep their objectives
 *   inline as `fields.objectives`; on load they are flattened into
 *   `bundle.objectives` and `quest.objectiveIds`.
 * - Objects without `nexusStudio` (created elsewhere) load through a fallback
 *   that maps the plain text onto the kind's main text field.
 * - Titles: npc/faction/location -> `name`; quest/note/handout/folder -> `title`.
 * - Notes use kind `note`: `fields` holds `body` (one formattable markdown
 *   string), `anchor` (`{type:'campaign'} | {type:'session', id} |
 *   {type:'scene', id}`), `audience` ('none' | 'all' | playerCharacterIds[];
 *   server visibility is 'players' unless 'none'), plus legacy `color`
 *   (default 'yellow'), `size` (default 'small') and `order` (new notes get
 *   max + 1, load sorts by it; the UI ignores color/size). Foreign `note` objects
 *   (e.g. from the session-plan publisher) load through the plain-text
 *   fallback as campaign-wide notes.
 * - Handouts and handout folders both use server kind `lore`, told apart by
 *   `fields.subtype` ('handout' | 'handout-folder'; a foreign `lore` object
 *   without it loads as a handout). Handout fields: body, folderId, order,
 *   audience ('hidden' | 'all' | playerCharacterIds[]); server visibility is
 *   'players' when audience is not 'hidden', else 'dm-only'. Folder fields:
 *   order. Folders are single level; folder `objectIds`/`children` are
 *   derived on load from the handouts pointing at them.
 * - Handout/handout-folder kinds still load and save but nothing creates them
 *   any more (the Notes page replaced the Handouts tab).
 * - Everything except shared notes/handouts is 'dm-only'.
 * - scene-template -> `bundle.sceneTemplates`, campaign-map -> minimal
 *   `bundle.maps` (title only), session-plan -> minimal `bundle.sessions`
 *   (title, draft/planned). The list endpoint returns no payload, so these
 *   three are not fetched individually.
 * - session / act / encounter / party-member are entry-shaped kinds too (same
 *   nexusStudio.fields envelope). Titles: act/session/encounter -> title,
 *   party-member -> name. A session owns its encounter/clue/quest/npc/
 *   faction/location/handout links (+ optional planId of its session-plan
 *   object); the reverse links (npc/quest/encounter sessionIds, location
 *   encounterIds) are derived on load. Session-plan objects not attached to
 *   a session still list as sessions. Encounters are fixture-shaped for now
 *   and become EncounterTemplate-backed in the encounter authoring phase.
 * - item (loot and treasure) is an entry-shaped kind with title `name`. Its
 *   `holder` ({kind, id}) names the party member / NPC / location / encounter
 *   that carries it; the reverse "carries" lists are derived on load.
 * - Never persisted: derived links elsewhere, mapId, pinId, sceneTemplateId.
 * - Bundle ids are the server object ids, so tracking is id -> revision.
 * - Seeding pre-generates UUIDs for every copied fixture item and rewrites
 *   cross references (faction/npc/location/quest ids) before creating,
 *   dropping references to anything not copied. If an item fails to create,
 *   references to it dangle; the failure is reported in `SeedResult.failed`.
 */
import type { CampaignSummary } from './campaign-api';
import {
  encounterEditionSchema,
  encounterFactionSchema,
  encounterHpPolicySchema,
  encounterInitiativePolicySchema,
  mapSettingsSchema,
  sessionPlanSchema,
  type SessionPlan as ContractSessionPlan,
} from '@nexus/game-contracts';
import {
  contractToAuthoring,
  draftContractPlan,
} from '../features/session-plan/authoringAdapter';
import { createCampaign } from './campaign-api';
import {
  buildMonsterCatalog,
  matchMonsterByName,
} from '../features/encounters/monsterCatalog';
import { mentionIds } from '../lib/mentions';
import { prepareFixtureForClone } from './fixtureClone';
import {
  createEmptyBundle,
  getFixtureBundle,
} from '../demo/fixture-registry/registry';
import type {
  CampaignFixtureBundle,
  CampaignAct,
  CampaignClue,
  CampaignEncounter,
  CampaignHandout,
  CampaignNote,
  CampaignSession,
  CampaignItem,
  CampaignSecret,
  InboxNote,
  HomebrewMonster,
  PlayerCharacter,
  NoteAudience,
  NoteColor,
  NoteSize,
  CampaignLifecycle,
  CampaignLocation,
  CampaignFaction,
  CampaignNpc,
  CampaignQuest,
  FolderRecord,
  HandoutAudience,
  LibraryObject,
  NpcCombatSummary,
  NpcStatBlockRef,
  QuestObjective,
} from '../demo/fixture-registry/types';
import {
  ITEM_HOLDER_KINDS,
  ITEM_RARITIES,
  ITEM_TYPES,
} from '../demo/fixture-registry/types';
import type {
  ActivityLink,
  CampaignMap,
  MapPin,
} from '../demo/ashes-of-veyra/types';

export type EditableKind =
  | 'npc'
  | 'faction'
  | 'quest'
  | 'location'
  | 'note'
  | 'handout'
  | 'handout-folder'
  | 'session'
  | 'act'
  | 'encounter'
  | 'party-member'
  | 'homebrew-monster'
  | 'item'
  | 'campaign-map'
  | 'secret'
  | 'inbox-note'
  | 'custom-creature';

/** Handouts and folders are both stored as server kind `lore`. */
function serverKind(kind: EditableKind): string {
  return kind === 'handout' || kind === 'handout-folder' ? 'lore' : kind;
}

export interface SaveResult {
  ok: boolean;
  conflict?: boolean;
  error?: string;
  id?: string;
  pinned?: boolean;
}

export type AddResult = SaveResult & { id?: string };

export type ReorderResult = SaveResult & {
  /** Note ids whose new order could not be saved (conflict or error). */
  failedIds?: string[];
};

export interface SeedFailure {
  kind: EditableKind;
  id: string;
  title: string;
  error: string;
}

export interface SeedResult {
  campaignId: string;
  created: number;
  failed: SeedFailure[];
  /** Objects created per kind (session plans count under `session-plan`). */
  byKind: Record<string, number>;
  /**
   * Example monsters with no SRD match. They are copied as unlinked rows, so
   * they have no challenge rating until the DM picks a catalog entry or
   * creates a homebrew monster.
   */
  unlinkedMonsters: string[];
  /** What the clone deliberately leaves out, for the result message. */
  skipped: string[];
}

/** An item whose current revision references another (a backlink). */
export interface BacklinkRef {
  id: string;
  kind: EditableKind | 'session-plan' | 'other';
  title: string;
}

export interface CampaignBacklink extends ActivityLink {
  fromId: string;
  fromKind: string;
  toId: string;
  toKind: string;
}

export interface ServerBundleStore {
  load(): Promise<CampaignFixtureBundle>;
  reload(): Promise<CampaignFixtureBundle>;
  /**
   * Soft-deletes (archives) an item. The item leaves the bundle immediately
   * and returns if the server rejects the change. Undo with `restoreItem`.
   */
  removeItem(kind: EditableKind, id: string): Promise<SaveResult>;
  /** Un-archives an item removed earlier in this session. */
  restoreItem(kind: EditableKind, id: string): Promise<SaveResult>;
  /** Items that reference `id`. */
  getBacklinks(id: string): Promise<BacklinkRef[]>;
  /** Toggle whether `objectId` is pinned in this campaign. */
  togglePin(objectId: string): Promise<SaveResult & { pinned?: boolean }>;
  updateItem(
    kind: EditableKind,
    id: string,
    patch: Record<string, unknown>,
  ): Promise<SaveResult>;
  addItem(
    kind: EditableKind,
    draft: Record<string, unknown>,
  ): Promise<AddResult>;
  seedFromFixture(slug: string): Promise<SeedResult>;
  /**
   * Persists a new note order. `orderedIds` may be the whole board or a
   * filtered subset: the listed notes take the listed sequence within the
   * order slots they already occupy, other notes keep their positions.
   */
  reorderNotes(orderedIds: string[]): Promise<ReorderResult>;
  /** Latest bundle held by the store (updated after every successful save). */
  getBundle(): CampaignFixtureBundle;
  /** Alias for reading the latest controller-held bundle synchronously. */
  getLatestBundle(): CampaignFixtureBundle;
  /** Authoritative tracked revisions for a session and its linked plan. */
  getSessionRevisions(sessionId: string): {
    sessionRevision?: number;
    planRevision?: number;
    planId?: string;
  };
  /** Notified after every successful load/save. Returns an unsubscribe. */
  subscribe(listener: (bundle: CampaignFixtureBundle) => void): () => void;
}

type Entity = Record<string, unknown> & { id: string };

interface Tracked {
  kind: EditableKind;
  entity: Entity;
  revision: number;
  createdAt: string;
  /** Last write time (ISO); drives the overview's Recent Edits. */
  updatedAt: string;
  status: string;
}

interface PrepListItem {
  id: string;
  kind: string;
  title: string;
  status: string;
  currentRevision: number;
}

const NOTE_COLORS: NoteColor[] = [
  'yellow',
  'pink',
  'blue',
  'green',
  'purple',
  'orange',
  'gray',
];
const NOTE_SIZES: NoteSize[] = ['small', 'medium', 'large'];
const SCHEMA_VERSION = 1;
const LOAD_CONCURRENCY = 6;
const EDITABLE_KINDS: string[] = [
  'npc',
  'faction',
  'quest',
  'location',
  'note',
  'lore',
  'session',
  'act',
  'encounter',
  'party-member',
  'homebrew-monster',
  'item',
  'campaign-map',
  'secret',
  'inbox-note',
  'custom-creature',
];

/** Fields that never round-trip because the server has no kind for them. */
const UNSUPPORTED_KEYS = [
  'sessionIds',
  'encounterIds',
  'clueIds',
  'mapId',
  'pinId',
  'sceneTemplateId',
];
const SINGLE_REF_KEYS = [
  'leaderNpcId',
  'giverNpcId',
  'parentLocationId',
  'actId',
  'sessionId',
  'revealedInSessionId',
];
const LIST_REF_KEYS = [
  'factionIds',
  'locationIds',
  'npcIds',
  'questIds',
  'alliedFactionIds',
  'rivalFactionIds',
  'encounterIds',
  'clueIds',
  'handoutIds',
];

// ---------------------------------------------------------------- helpers

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function newId(): string {
  return crypto.randomUUID();
}

interface HttpResult {
  ok: boolean;
  status: number;
  body: unknown;
  error?: string;
}

function messageFrom(body: unknown, status: number): string {
  if (isRecord(body)) {
    if (Array.isArray(body.issues) && isRecord(body.issues[0])) {
      const issue = body.issues[0];
      const text = str(issue.message);
      if (text) {
        return typeof issue.path === 'string' && issue.path
          ? `${text} (${issue.path})`
          : text;
      }
    }
    if (typeof body.error === 'string') return body.error;
  }
  if (status === 401 || status === 403) {
    return 'Sign in to Nexus VTT to edit this campaign.';
  }
  return `Request failed with status ${status}`;
}

async function http(path: string, init?: RequestInit): Promise<HttpResult> {
  try {
    const response = await fetch(path, {
      credentials: 'include',
      ...init,
      headers: { 'Content-Type': 'application/json', ...init?.headers },
    });
    const body = (await response.json().catch(() => null)) as unknown;
    return {
      ok: response.ok,
      status: response.status,
      body,
      ...(response.ok ? {} : { error: messageFrom(body, response.status) }),
    };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      body: null,
      error:
        error instanceof Error ? error.message : 'The network is unavailable.',
    };
  }
}

function objectsPath(campaignId: string): string {
  return `/api/campaigns/${encodeURIComponent(campaignId)}/prep/objects`;
}

function titleKey(kind: EditableKind): 'name' | 'title' | 'text' {
  if (
    kind === 'npc' ||
    kind === 'faction' ||
    kind === 'location' ||
    kind === 'party-member' ||
    kind === 'homebrew-monster' ||
    kind === 'item' ||
    kind === 'custom-creature'
  ) {
    return 'name';
  }
  if (kind === 'secret' || kind === 'inbox-note') {
    return 'text';
  }
  return 'title';
}

function oneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T,
): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function optionalNumber(value: unknown): number | undefined {
  if (value === '' || value == null) return undefined;
  const parsed = typeof value === 'string' ? Number(value) : value;
  return typeof parsed === 'number' && Number.isFinite(parsed) && parsed >= 0
    ? parsed
    : undefined;
}

function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

// ------------------------------------------------------- entity normalizing

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || '?'
  );
}

function splitParagraphs(body: string): string[] {
  return body
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** Fills every field of the section entity so pages can render it directly. */
function normalize(
  kind: EditableKind,
  raw: Record<string, unknown>,
  campaignId: string,
): Entity {
  const id = str(raw.id);
  const base = { id, campaignId };
  switch (kind) {
    case 'npc': {
      const name = str(raw.name);
      let combatSummary: NpcCombatSummary | undefined;
      if (isRecord(raw.combatSummary)) {
        const hp = num(raw.combatSummary.hp, 10);
        const maxHp = num(raw.combatSummary.maxHp, hp);
        const ac = num(raw.combatSummary.ac, 10);
        const cr =
          raw.combatSummary.cr != null && String(raw.combatSummary.cr).trim()
            ? str(raw.combatSummary.cr).trim()
            : undefined;
        combatSummary = {
          hp,
          maxHp,
          ac,
          ...(cr ? { cr } : {}),
        };
      }
      let statBlockRef: NpcStatBlockRef | undefined;
      if (
        isRecord(raw.statBlockRef) &&
        typeof raw.statBlockRef.slug === 'string' &&
        raw.statBlockRef.slug.trim()
      ) {
        statBlockRef = {
          slug: str(raw.statBlockRef.slug).trim(),
          ruleset: raw.statBlockRef.ruleset === '2024' ? '2024' : '2014',
        };
      }
      const portraitUrl = storableImageUrl(raw.portraitUrl);
      const alignment = str(raw.alignment).trim();
      return {
        ...base,
        name,
        role: str(raw.role),
        ancestry: str(raw.ancestry),
        ...(alignment ? { alignment } : {}),
        ...(portraitUrl ? { portraitUrl } : {}),
        factionIds: strings(raw.factionIds),
        motivation: str(raw.motivation),
        relationship: str(raw.relationship),
        locationIds: strings(raw.locationIds),
        sessionIds: [],
        portraitFallback:
          str(raw.portraitFallback).replace(/^\?$/, '') || initials(name),
        tags: strings(raw.tags),
        ...(combatSummary ? { combatSummary } : {}),
        ...(statBlockRef ? { statBlockRef } : {}),
      } satisfies CampaignNpc;
    }
    case 'faction': {
      const status = str(raw.status);
      return {
        ...base,
        name: str(raw.name),
        publicFace: str(raw.publicFace),
        hiddenAgenda: str(raw.hiddenAgenda),
        ...(raw.leaderNpcId ? { leaderNpcId: str(raw.leaderNpcId) } : {}),
        alliedFactionIds: strings(raw.alliedFactionIds),
        rivalFactionIds: strings(raw.rivalFactionIds),
        locationIds: strings(raw.locationIds),
        questIds: strings(raw.questIds),
        status: (['ally', 'neutral', 'opposition', 'unknown'].includes(status)
          ? status
          : 'unknown') as CampaignFaction['status'],
      } satisfies CampaignFaction;
    }
    case 'quest': {
      const status = str(raw.status);
      const priority = str(raw.priority);
      return {
        ...base,
        title: str(raw.title),
        status: (['active', 'on-hold', 'not-started', 'complete'].includes(
          status,
        )
          ? status
          : 'not-started') as CampaignQuest['status'],
        priority: (['high', 'medium', 'low'].includes(priority)
          ? priority
          : 'medium') as CampaignQuest['priority'],
        summary: str(raw.summary),
        ...(raw.giverNpcId ? { giverNpcId: str(raw.giverNpcId) } : {}),
        factionIds: strings(raw.factionIds),
        sessionIds: [],
        locationIds: strings(raw.locationIds),
        objectiveIds: [],
        ...(raw.resolution ? { resolution: str(raw.resolution) } : {}),
      } satisfies CampaignQuest;
    }
    case 'location': {
      return {
        ...base,
        name: str(raw.name),
        type: str(raw.type),
        shortDescription: str(raw.shortDescription),
        ...(raw.overview ? { overview: str(raw.overview) } : {}),
        description: strings(raw.description),
        tags: strings(raw.tags),
        ...(raw.parentLocationId
          ? { parentLocationId: str(raw.parentLocationId) }
          : {}),
        npcIds: strings(raw.npcIds),
        factionIds: strings(raw.factionIds),
        encounterIds: [],
        questIds: strings(raw.questIds),
        handoutIds: strings(raw.handoutIds),
        ...(raw.imagePath ? { imagePath: str(raw.imagePath) } : {}),
        ...(raw.mapId ? { mapId: str(raw.mapId) } : {}),
        ...(raw.pinId ? { pinId: str(raw.pinId) } : {}),
        ...(raw.sceneTemplateId
          ? { sceneTemplateId: str(raw.sceneTemplateId) }
          : {}),
        notes: str(raw.notes),
      } satisfies CampaignLocation;
    }
    case 'note': {
      const anchor = isRecord(raw.anchor) ? raw.anchor : {};
      return {
        ...base,
        title: str(raw.title),
        body: str(raw.body),
        anchor:
          (anchor.type === 'session' || anchor.type === 'scene') && anchor.id
            ? { type: anchor.type, id: str(anchor.id) }
            : { type: 'campaign' },
        audience: noteAudience(raw.audience),
        color: NOTE_COLORS.includes(raw.color as NoteColor)
          ? (raw.color as NoteColor)
          : 'yellow',
        size: NOTE_SIZES.includes(raw.size as NoteSize)
          ? (raw.size as NoteSize)
          : 'small',
        order: typeof raw.order === 'number' ? raw.order : 0,
      } satisfies CampaignNote;
    }
    case 'handout': {
      const body = str(raw.body);
      const audience: HandoutAudience =
        raw.audience === 'all'
          ? 'all'
          : Array.isArray(raw.audience) && strings(raw.audience).length > 0
            ? strings(raw.audience)
            : 'hidden';
      return {
        ...base,
        title: str(raw.title),
        kind: 'handout',
        summary: str(raw.summary),
        body,
        content: splitParagraphs(body),
        audience,
        ...(raw.folderId ? { folderId: str(raw.folderId) } : {}),
        order: typeof raw.order === 'number' ? raw.order : 0,
        visibility: audience === 'hidden' ? 'dm-only' : 'shared',
        sessionIds: [],
        clueIds: [],
        questIds: [],
        locationIds: [],
        factionIds: [],
      } satisfies CampaignHandout;
    }
    case 'handout-folder':
      return {
        ...base,
        title: str(raw.title),
        actId: '',
        objectIds: [],
        children: [],
        kind: 'handout-folder',
        order: typeof raw.order === 'number' ? raw.order : 0,
      } satisfies FolderRecord;
    case 'session':
      return {
        ...base,
        actId: str(raw.actId),
        number: num(raw.number, 1),
        title: str(raw.title),
        status: oneOf(
          raw.status,
          ['complete', 'draft', 'planned'] as const,
          'draft',
        ),
        summary: str(raw.summary),
        ...(raw.plannedDate ? { plannedDate: str(raw.plannedDate) } : {}),
        ...(typeof raw.durationHours === 'number'
          ? { durationHours: raw.durationHours }
          : {}),
        partyLevel: num(raw.partyLevel, 1),
        tags: strings(raw.tags),
        questIds: strings(raw.questIds),
        npcIds: strings(raw.npcIds),
        factionIds: strings(raw.factionIds),
        locationIds: strings(raw.locationIds),
        encounterIds: strings(raw.encounterIds),
        clueIds: strings(raw.clueIds),
        handoutIds: strings(raw.handoutIds),
        linkedIds: strings(raw.linkedIds),
        // The session's prep plan is a separate server session-plan object.
        ...(raw.planId ? { planId: str(raw.planId) } : {}),
      } satisfies CampaignSession & { planId?: string };
    case 'act':
      return {
        ...base,
        title: str(raw.title),
        order: num(raw.order, 0),
        status: oneOf(
          raw.status,
          ['complete', 'active', 'planned'] as const,
          'planned',
        ),
        firstSessionNumber: num(raw.firstSessionNumber, 1),
        lastSessionNumber: num(raw.lastSessionNumber, 1),
        summary: str(raw.summary),
      } satisfies CampaignAct;
    case 'encounter':
      return {
        ...base,
        edition: encounterEditionSchema.safeParse(raw.edition).data,
        hpPolicy: encounterHpPolicySchema.safeParse(raw.hpPolicy).data,
        initiativePolicy: encounterInitiativePolicySchema.safeParse(raw.initiativePolicy).data,
        title: str(raw.title),
        kind: oneOf(
          raw.kind,
          [
            'combat',
            'social',
            'combat-hazard',
            'combat-exploration',
            'trap',
          ] as const,
          'combat',
        ),
        difficulty: oneOf(
          raw.difficulty,
          ['low', 'moderate', 'high'] as const,
          'moderate',
        ),
        composition: Array.isArray(raw.composition)
          ? raw.composition.filter(isRecord).map((component) => ({
              name: str(component.name),
              faction: encounterFactionSchema.safeParse(component.faction).data,
              ...(typeof component.customName === 'string' &&
              component.customName.trim()
                ? { customName: component.customName.trim() }
                : {}),
              ...(typeof component.fixedHp === 'number' && component.fixedHp > 0 ? {fixedHp: component.fixedHp} : {}),
              count: num(component.count, 1),
              ruleset: oneOf(
                component.ruleset,
                ['2024', '2014-srd', 'custom'] as const,
                'custom',
              ),
              role: str(component.role),
              ...(component.monsterKey
                ? { monsterKey: str(component.monsterKey) }
                : {}),
              ...(component.cr ? { cr: str(component.cr) } : {}),
              ...(component.nonCreature ? { nonCreature: true } : {}),
            }))
          : [],
        trigger: str(raw.trigger),
        intendedUse: str(raw.intendedUse),
        sessionIds: [],
        locationIds: strings(raw.locationIds),
        factionIds: strings(raw.factionIds),
        tactics: str(raw.tactics),
        rulesetNotes: str(raw.rulesetNotes),
        trapDetails: isRecord(raw.trapDetails)
          ? {
              complexity: oneOf(
                raw.trapDetails.complexity,
                ['simple', 'complex', 'puzzle'] as const,
                'simple',
              ),
              ...(raw.trapDetails.detectionDc != null &&
              raw.trapDetails.detectionDc !== ''
                ? { detectionDc: num(raw.trapDetails.detectionDc, 10) }
                : {}),
              ...(raw.trapDetails.disarmDc != null &&
              raw.trapDetails.disarmDc !== ''
                ? { disarmDc: num(raw.trapDetails.disarmDc, 10) }
                : {}),
              ...(raw.trapDetails.trigger
                ? { trigger: str(raw.trapDetails.trigger) }
                : {}),
              ...(raw.trapDetails.initiativeOrTimer
                ? { initiativeOrTimer: str(raw.trapDetails.initiativeOrTimer) }
                : {}),
              ...(raw.trapDetails.saveOrAttack
                ? { saveOrAttack: str(raw.trapDetails.saveOrAttack) }
                : {}),
              ...(raw.trapDetails.effect
                ? { effect: str(raw.trapDetails.effect) }
                : {}),
              ...(raw.trapDetails.countermeasures
                ? { countermeasures: str(raw.trapDetails.countermeasures) }
                : {}),
              ...(raw.trapDetails.reset
                ? { reset: str(raw.trapDetails.reset) }
                : {}),
            }
          : undefined,
      } satisfies CampaignEncounter;
    case 'party-member':
      return {
        id,
        name: str(raw.name),
        ancestry: str(raw.ancestry),
        className: str(raw.className),
        level: num(raw.level, 1),
        hook: str(raw.hook),
      } satisfies PlayerCharacter;
    case 'homebrew-monster':
    case 'custom-creature': {
      const scores = Array.isArray(raw.abilities) ? raw.abilities : [];
      return {
        ...base,
        name: str(raw.name || raw.title),
        size: str(raw.size, 'Medium'),
        type: str(raw.type, 'humanoid'),
        cr: str(raw.cr, '1'),
        ac: num(raw.ac, 10),
        hp: num(raw.hp, 10),
        speed: num(raw.speed, 30),
        abilities: [0, 1, 2, 3, 4, 5].map((index) =>
          num(scores[index], 10),
        ) as HomebrewMonster['abilities'],
        edition: raw.edition === '2014' ? '2014' : '2024',
        notes: str(raw.notes),
      } satisfies HomebrewMonster;
    }
    case 'item': {
      const holder = isRecord(raw.holder) ? raw.holder : {};
      const holderKind = oneOf(holder.kind, ITEM_HOLDER_KINDS, 'none');
      const holderId = str(holder.id);
      const valueGp = optionalNumber(raw.valueGp);
      const weightLb = optionalNumber(raw.weightLb);
      const attunementNote = str(raw.attunementNote).trim();
      const mechanics = str(raw.mechanics);
      return {
        ...base,
        name: str(raw.name),
        itemType: oneOf(raw.itemType, ITEM_TYPES, 'other'),
        rarity: oneOf(raw.rarity, ITEM_RARITIES, 'none'),
        requiresAttunement: raw.requiresAttunement === true,
        ...(attunementNote ? { attunementNote } : {}),
        ...(valueGp !== undefined ? { valueGp } : {}),
        ...(weightLb !== undefined ? { weightLb } : {}),
        quantity: Math.max(1, Math.round(num(raw.quantity, 1))),
        description: str(raw.description),
        ...(mechanics ? { mechanics } : {}),
        holder:
          holderKind === 'none'
            ? { kind: 'none' }
            : { kind: holderKind, ...(holderId ? { id: holderId } : {}) },
        discovered: raw.discovered === true,
        identified: raw.identified === true,
        questIds: strings(raw.questIds),
        ...(raw.playerName ? { playerName: str(raw.playerName) } : {}),
        ...(raw.sessionId ? { sessionId: str(raw.sessionId) } : {}),
        ...(isRecord(raw.source) && raw.source.entityId
          ? {
              source: {
                ruleset: str(raw.source.ruleset),
                entityId: str(raw.source.entityId),
              },
            }
          : {}),
      } satisfies CampaignItem;
    }
    case 'campaign-map': {
      const pins = Array.isArray(raw.pins)
        ? (raw.pins as unknown as MapPin[])
        : [];
      const locationIds = [
        ...new Set(
          pins
            .map((pin) => pin.locationId)
            .filter((lid): lid is string => Boolean(lid)),
        ),
      ];
      const imageAssetRef =
        isRecord(raw.imageAssetRef) &&
        typeof raw.imageAssetRef.assetId === 'string'
          ? { target: 'asset' as const, assetId: raw.imageAssetRef.assetId }
          : undefined;
      const dimensions =
        isRecord(raw.dimensions) &&
        typeof raw.dimensions.width === 'number' &&
        typeof raw.dimensions.height === 'number'
          ? { width: raw.dimensions.width, height: raw.dimensions.height }
          : { width: 1920, height: 1080 };
      return {
        ...base,
        title: str(raw.title),
        description: str(raw.description ?? ''),
        // The saved display URL wins; `imagePath` is what fixtures use.
        imagePath: raw.imageUrl
          ? str(raw.imageUrl)
          : raw.imagePath
            ? str(raw.imagePath)
            : undefined,
        ...mapSettingsSchema.parse(raw),
        imageAssetRef,
        dimensions,
        layers: Array.isArray(raw.layers)
          ? (raw.layers as unknown as CampaignMap['layers'])
          : [],
        pins,
        locationIds,
      } satisfies CampaignMap;
    }
    case 'secret': {
      const attachedTo = Array.isArray(raw.attachedTo)
        ? raw.attachedTo.filter(isRecord).map((att) => ({
            kind: str(att.kind),
            id: str(att.id),
          }))
        : [];
      return {
        ...base,
        text: str(raw.text || raw.title),
        attachedTo,
        revealed: raw.revealed === true,
        ...(raw.revealedInSessionId
          ? { revealedInSessionId: str(raw.revealedInSessionId) }
          : {}),
      } satisfies CampaignSecret;
    }
    case 'inbox-note': {
      return {
        ...base,
        text: str(raw.text || raw.title),
        createdAt: str(raw.createdAt, new Date().toISOString()),
        ...(raw.sessionId ? { sessionId: str(raw.sessionId) } : {}),
        ...(isRecord(raw.triagedTo)
          ? {
              triagedTo: {
                kind: str(raw.triagedTo.kind),
                id: str(raw.triagedTo.id),
              },
            }
          : {}),
      } satisfies InboxNote;
    }
  }
}

/** 'all' | non-empty character id list | anything else (incl. legacy 'hidden') = 'none'. */
function noteAudience(value: unknown): NoteAudience {
  if (value === 'all') return 'all';
  if (Array.isArray(value) && strings(value).length > 0) return strings(value);
  return 'none';
}

function normalizeObjective(
  raw: unknown,
  questId: string,
  index: number,
): QuestObjective {
  const o = isRecord(raw) ? raw : {};
  const status = str(o.status);
  return {
    id: str(o.id) || newId(),
    questId,
    order: typeof o.order === 'number' ? o.order : index + 1,
    title: str(o.title),
    status: (['complete', 'active', 'blocked', 'pending'].includes(status)
      ? status
      : 'pending') as QuestObjective['status'],
    clueIds: strings(o.clueIds),
    locationIds: strings(o.locationIds),
  };
}

/** Quest objectives live beside the quest entity while tracked. */
function objectivesOf(entity: Entity): QuestObjective[] {
  const raw = entity.objectives;
  return Array.isArray(raw)
    ? raw.map((item, index) => normalizeObjective(item, entity.id, index))
    : [];
}

// -------------------------------------------------------------- persistence

function plainLines(kind: EditableKind, entity: Entity): string[] {
  switch (kind) {
    case 'npc':
      return [str(entity.role), str(entity.motivation)];
    case 'faction':
      return [str(entity.publicFace)];
    case 'quest':
      return [str(entity.summary)];
    case 'location':
      return [
        str(entity.shortDescription),
        str(entity.overview),
        ...strings(entity.description),
      ].filter(Boolean);
    case 'note':
    case 'handout':
      return splitParagraphs(str(entity.body));
    case 'handout-folder':
      return [];
    case 'session':
    case 'act':
      return [str(entity.summary)];
    case 'encounter':
      return [str(entity.intendedUse), str(entity.trigger)];
    case 'party-member':
      return [str(entity.hook)];
    case 'homebrew-monster':
      return [str(entity.notes)];
    case 'item':
      return [str(entity.description)];
    case 'campaign-map':
      return [str(entity.description)];
    case 'secret':
    case 'inbox-note':
      return [str(entity.text)];
    case 'custom-creature':
      return [str(entity.notes)];
  }
}

/** Fields written to the server: the entity minus identity and unsupported keys. */
function persistedFields(
  kind: EditableKind,
  entity: Entity,
): Record<string, unknown> {
  // A session owns its encounter and clue links; elsewhere they are derived.
  const unsupported =
    kind === 'session'
      ? UNSUPPORTED_KEYS.filter(
          (key) => key !== 'encounterIds' && key !== 'clueIds',
        )
      : kind === 'location'
        ? UNSUPPORTED_KEYS.filter(
            (key) => !['mapId', 'pinId', 'sceneTemplateId'].includes(key),
          )
        : UNSUPPORTED_KEYS;
  const skip = new Set([
    'id',
    'campaignId',
    titleKey(kind),
    'objectiveIds',
    ...(kind === 'session' ? ['plan'] : []),
    ...unsupported,
  ]);
  const fields: Record<string, unknown> = {};
  if (kind === 'handout' || kind === 'handout-folder') {
    const keep =
      kind === 'handout'
        ? ['body', 'summary', 'folderId', 'order', 'audience']
        : ['order'];
    for (const key of keep) {
      if (entity[key] !== undefined) fields[key] = entity[key];
    }
    fields.subtype = kind;
    return fields;
  }
  for (const [key, value] of Object.entries(entity)) {
    if (!skip.has(key) && value !== undefined) fields[key] = value;
  }
  return fields;
}

/** Every string in an entity's fields: where `@` mentions can appear. */
function textOf(entity: Entity): string[] {
  return Object.entries(entity).flatMap(([key, value]) =>
    key === 'id' || key === 'campaignId'
      ? []
      : typeof value === 'string'
        ? [value]
        : strings(value),
  );
}

/**
 * Campaign-object refs for the objects an entity mentions, so the server can
 * answer "what links here" and track them as dependencies. Mentions of things
 * this store does not hold (deleted, other kinds) are skipped; the text still
 * carries them and readers show them as missing.
 */
function mentionLinks(
  campaignId: string,
  entity: Entity,
  revisionOf: (id: string) => number | undefined,
): Record<string, unknown>[] {
  return mentionIds(textOf(entity).join('\n')).flatMap((id) => {
    const revision = id === entity.id ? undefined : revisionOf(id);
    return revision
      ? [{ target: 'campaign-object', campaignId, id, revision }]
      : [];
  });
}

/**
 * The display URL to persist for a map image: a path or http(s) URL only.
 * Inline data (a pasted or uploaded image still held as a data: URL) is never
 * written into campaign JSON.
 */
function storableImageUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const url = value.trim();
  if (!url || url.length > 2048) return undefined;
  if (/^(data|blob|javascript):/i.test(url)) return undefined;
  return url;
}

/**
 * Campaign-object refs with the campaign id filled in and the revision set to
 * the object's current one (kept as-is for objects this store does not track,
 * such as scene templates).
 */
function currentObjectRefs(
  campaignId: string,
  refs: unknown[],
  revisionOf: (id: string) => number | undefined,
): unknown[] {
  return refs.map((ref) => {
    if (
      !isRecord(ref) ||
      ref.target !== 'campaign-object' ||
      typeof ref.id !== 'string'
    ) {
      return ref;
    }
    const kept =
      typeof ref.revision === 'number' && ref.revision >= 1 ? ref.revision : 1;
    return {
      target: 'campaign-object',
      campaignId,
      id: ref.id,
      revision: revisionOf(ref.id) ?? kept,
    };
  });
}

function buildData(
  campaignId: string,
  kind: EditableKind,
  entity: Entity,
  revision: number,
  createdAt: string,
  now: string,
  revisionOf: (id: string) => number | undefined = () => undefined,
): Record<string, unknown> {
  if (kind === 'campaign-map') {
    const rawImage =
      isRecord(entity.imageAssetRef) &&
      typeof entity.imageAssetRef.assetId === 'string'
        ? entity.imageAssetRef
        : {
            target: 'asset',
            assetId: str(
              entity.imagePath || entity.assetId || 'demo-ashes-of-veyra-map',
            ),
          };
    return {
      id: entity.id,
      campaignId,
      schemaVersion: SCHEMA_VERSION,
      revision,
      title: str(entity[titleKey(kind)]).trim(),
      description: str(entity.description ?? ''),
      ...mapSettingsSchema.parse(entity),
      imageAssetRef: rawImage,
      ...(storableImageUrl(entity.imagePath)
        ? { imageUrl: storableImageUrl(entity.imagePath) }
        : {}),
      dimensions: isRecord(entity.dimensions)
        ? entity.dimensions
        : { width: 1920, height: 1080 },
      layers: Array.isArray(entity.layers) ? entity.layers : [],
      pins: Array.isArray(entity.pins)
        ? entity.pins.map((pin) =>
            isRecord(pin) && Array.isArray(pin.linkedObjectRefs)
              ? {
                  ...pin,
                  linkedObjectRefs: currentObjectRefs(
                    campaignId,
                    pin.linkedObjectRefs,
                    revisionOf,
                  ),
                }
              : pin,
          )
        : [],
      createdAt,
      updatedAt: now,
    };
  }
  const tags = strings(entity.tags);
  return {
    id: entity.id,
    campaignId,
    schemaVersion: SCHEMA_VERSION,
    revision,
    kind: serverKind(kind),
    title: str(entity[titleKey(kind)]).trim(),
    visibility:
      (kind === 'handout' && entity.audience !== 'hidden') ||
      (kind === 'note' && entity.audience !== 'none')
        ? 'players'
        : 'dm-only',
    content: {
      format: 'lexical',
      schemaVersion: 1,
      value: {
        root: {
          type: 'root',
          children: plainLines(kind, entity)
            .filter(Boolean)
            .map((text) => ({
              type: 'paragraph',
              children: [{ type: 'text', text }],
            })),
        },
        nexusStudio: { v: 1, fields: persistedFields(kind, entity) },
      },
    },
    links: mentionLinks(campaignId, entity, revisionOf),
    tags,
    createdAt,
    updatedAt: now,
  };
}

function readFields(data: unknown): Record<string, unknown> | undefined {
  if (!isRecord(data) || !isRecord(data.content)) return undefined;
  const value = data.content.value;
  if (!isRecord(value) || !isRecord(value.nexusStudio)) return undefined;
  const fields = value.nexusStudio.fields;
  return isRecord(fields) ? fields : undefined;
}

function readPlainText(data: unknown): string[] {
  if (!isRecord(data) || !isRecord(data.content)) return [];
  const value = data.content.value;
  if (!isRecord(value) || !isRecord(value.root)) return [];
  const children = value.root.children;
  if (!Array.isArray(children)) return [];
  const lines: string[] = [];
  for (const child of children) {
    if (!isRecord(child) || !Array.isArray(child.children)) continue;
    lines.push(
      child.children
        .map((leaf) => (isRecord(leaf) ? str(leaf.text) : ''))
        .join(''),
    );
  }
  return lines.filter(Boolean);
}

/** Resolves a server object kind (and stored subtype) to an editable kind. */
function editableKindOf(serverKindName: string, data: unknown): EditableKind {
  if (serverKindName !== 'lore') return serverKindName as EditableKind;
  return readFields(data)?.subtype === 'handout-folder'
    ? 'handout-folder'
    : 'handout';
}

/** Maps a stored payload (structured or foreign) to a section entity. */
function entityFromData(
  kind: EditableKind,
  data: unknown,
  campaignId: string,
  id: string,
  title: string,
): Entity {
  const record = isRecord(data) ? data : {};
  if (kind === 'campaign-map') {
    return normalize(kind, { ...record, id, title }, campaignId);
  }
  const fields = readFields(data);
  const raw: Record<string, unknown> = { ...(fields ?? {}) };
  if (!fields) {
    const text = readPlainText(data);
    if (kind === 'npc') raw.motivation = text.join('\n');
    if (kind === 'faction') raw.publicFace = text.join('\n');
    if (kind === 'quest') raw.summary = text.join('\n');
    if (kind === 'location') {
      raw.shortDescription = text[0] ?? '';
      raw.description = text.slice(1);
    }
    if (kind === 'note') {
      raw.body = text.join('\n\n');
      raw.audience = record.visibility === 'players' ? 'all' : 'none';
    }
    if (kind === 'handout') {
      raw.body = text.join('\n\n');
      raw.audience = record.visibility === 'players' ? 'all' : 'hidden';
    }
    if (kind === 'session' || kind === 'act') raw.summary = text.join('\n');
    if (kind === 'party-member') raw.hook = text.join('\n');
    if (kind === 'homebrew-monster' || kind === 'custom-creature') {
      raw.notes = text.join('\n');
    }
    if (kind === 'item') raw.description = text.join('\n');
    if (kind === 'npc' || kind === 'location') raw.tags = record.tags;
  }
  raw.id = id;
  raw[titleKey(kind)] = title || str(record.title);
  const entity = normalize(kind, raw, campaignId);
  if (kind === 'quest' && Array.isArray(raw.objectives)) {
    entity.objectives = raw.objectives;
  }
  return entity;
}

// ----------------------------------------------------------------- bundle

function lifecycleOf(summary: CampaignSummary): CampaignLifecycle {
  const candidate = (summary as unknown as Record<string, unknown>).lifecycle;
  const alt = (summary as unknown as Record<string, unknown>).status;
  for (const value of [candidate, alt]) {
    if (
      value === 'draft' ||
      value === 'active' ||
      value === 'paused' ||
      value === 'complete'
    ) {
      return value;
    }
  }
  return 'draft';
}

interface Extras {
  sceneTemplates: {
    id: string;
    title: string;
    backgroundAssetRef?: { target: 'asset'; assetId: string };
  }[];
  maps: { id: string; title: string }[];
  plans: {
    id: string;
    title: string;
    status: string;
    revision?: number;
    data?: ContractSessionPlan;
  }[];
}

function buildBundle(
  summary: CampaignSummary,
  items: Map<string, Tracked>,
  extras: Extras,
  pinnedObjectIds: string[] = [],
): CampaignFixtureBundle {
  const base = createEmptyBundle(summary);
  const lifecycle = lifecycleOf(summary);
  const list = <T>(kind: EditableKind): T[] =>
    [...items.values()]
      .filter((item) => item.kind === kind)
      .map((item) => item.entity as unknown as T);

  const npcs = list<CampaignNpc>('npc');
  const factions = list<CampaignFaction>('faction');
  const locations = list<CampaignLocation>('location');
  const notes = list<CampaignNote>('note').sort((a, b) => a.order - b.order);
  const handouts = list<CampaignHandout>('handout').sort(
    (a, b) => (a.order ?? 0) - (b.order ?? 0),
  );
  // Notes are the current authoring surface. Never widen selected-character audiences.
  for (const note of notes) {
    if (note.audience !== 'all' || !note.body.trim()) continue;
    handouts.push({
      id: note.id,
      campaignId: summary.id,
      kind: 'handout',
      title: note.title,
      body: note.body,
      content: splitParagraphs(note.body),
      summary: '',
      visibility: 'shared',
      audience: 'all',
      sessionIds: note.anchor.type === 'session' ? [note.anchor.id] : [],
      clueIds: [],
      questIds: [],
      locationIds: [],
      factionIds: [],
    });
  }
  const folders = list<FolderRecord>('handout-folder')
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((folder) => {
      const own = handouts.filter((handout) => handout.folderId === folder.id);
      return {
        ...folder,
        objectIds: own.map((handout) => handout.id),
        children:
          own.length > 0
            ? [{ kind: 'handout' as const, count: own.length }]
            : [],
      };
    });
  const objectives: QuestObjective[] = [];
  const quests = [...items.values()]
    .filter((item) => item.kind === 'quest')
    .map((item) => {
      const own = objectivesOf(item.entity).sort((a, b) => a.order - b.order);
      objectives.push(...own);
      return {
        ...(item.entity as unknown as CampaignQuest),
        objectiveIds: own.map((objective) => objective.id),
      };
    });
  const acts = list<CampaignAct>('act').sort((a, b) => a.order - b.order);
  const authoredSessions = list<CampaignSession & { planId?: string }>(
    'session',
  )
    .map((session) => {
      const data = extras.plans.find(
        (plan) => plan.id === session.planId,
      )?.data;
      return data ? { ...session, plan: contractToAuthoring(data) } : session;
    })
    .sort((a, b) => a.number - b.number);
  const encounters = list<CampaignEncounter>('encounter');
  const playerCharacters = list<PlayerCharacter>('party-member');
  const homebrewMonsters = [
    ...list<HomebrewMonster>('homebrew-monster'),
    ...list<HomebrewMonster>('custom-creature'),
  ].sort((a, b) => a.name.localeCompare(b.name));
  const campaignItems = list<CampaignItem>('item').sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const secrets = list<CampaignSecret>('secret');
  const clues: CampaignClue[] =
    base.clues.length === 0 && secrets.length > 0
      ? secrets.map((secret) => ({
          id: secret.id,
          campaignId: secret.campaignId,
          title: secret.text.slice(0, 80),
          priority: 'medium' as const,
          status: secret.revealed
            ? ('resolved' as const)
            : ('unresolved' as const),
          meaning: secret.text,
          sourceHandoutIds: [],
          relatedQuestIds: secret.attachedTo
            .filter((att) => att.kind === 'quest')
            .map((att) => att.id),
          locationIds: secret.attachedTo
            .filter((att) => att.kind === 'location')
            .map((att) => att.id),
          sessionIds: secret.revealedInSessionId
            ? [secret.revealedInSessionId]
            : [],
        }))
      : base.clues;
  const inboxNotes = list<InboxNote>('inbox-note').sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
  const linkedPlanIds = new Set(
    authoredSessions.flatMap((session) =>
      session.planId ? [session.planId] : [],
    ),
  );
  // Plans not attached to an authored session still list as sessions.
  const planSessions = extras.plans
    .filter((plan) => !linkedPlanIds.has(plan.id))
    .map((plan, index) => ({
      id: plan.id,
      campaignId: summary.id,
      actId: '',
      number: authoredSessions.length + index + 1,
      title: plan.title,
      status:
        plan.status === 'ready' ? ('planned' as const) : ('draft' as const),
      summary: '',
      partyLevel: 1,
      tags: [],
      questIds: [],
      npcIds: [],
      factionIds: [],
      locationIds: [],
      encounterIds: [],
      clueIds: [],
      handoutIds: [],
      planId: plan.id,
      ...(plan.data ? { plan: contractToAuthoring(plan.data) } : {}),
    }));
  const sessions: CampaignSession[] = [...authoredSessions, ...planSessions];
  const sessionIdsFor = (field: 'questIds' | 'npcIds' | 'encounterIds') => {
    const index = new Map<string, string[]>();
    for (const session of sessions) {
      for (const id of session[field]) {
        index.set(id, [...(index.get(id) ?? []), session.id]);
      }
    }
    return index;
  };
  const sessionsByQuest = sessionIdsFor('questIds');
  const sessionsByNpc = sessionIdsFor('npcIds');
  const sessionsByEncounter = sessionIdsFor('encounterIds');
  const loadedMaps = list<CampaignMap>('campaign-map');
  const maps: CampaignMap[] =
    loadedMaps.length > 0
      ? loadedMaps
      : extras.maps.map((map) => ({
          id: map.id,
          campaignId: summary.id,
          title: map.title,
          description: '',
          locationIds: [],
          layers: [],
          pins: [],
        }));
  const pins: MapPin[] = maps.flatMap((map) =>
    Array.isArray(map.pins)
      ? map.pins.map((pin, index) => {
          const refObjectIds = Array.isArray(pin.linkedObjectRefs)
            ? pin.linkedObjectRefs
                .filter(
                  (ref): ref is { target: string; id: string } =>
                    ref.target === 'campaign-object' &&
                    typeof ref.id === 'string' &&
                    ref.id.length > 0,
                )
                .map((ref) => ref.id)
            : [];
          const linkedObjectIds = Array.from(
            new Set([...(pin.linkedObjectIds ?? []), ...refObjectIds]),
          );
          return {
            ...pin,
            mapId: map.id,
            linkedObjectIds,
            locationId:
              pin.locationId ||
              locations.find((location) =>
                pin.linkedObjectRefs?.some(
                  (ref) =>
                    ref.target === 'campaign-object' && ref.id === location.id,
                ),
              )?.id ||
              '',
            order: pin.order ?? index + 1,
            selectedByDefault: false,
          };
        })
      : [],
  );

  const labelForLibraryItem = (id: string): string => {
    const tracked = items.get(id);
    if (!tracked) return 'Saved';
    return tracked.revision > 1 ? `Rev ${tracked.revision}` : 'Saved';
  };
  const updatedAtFor = (id: string): string => items.get(id)?.updatedAt ?? '';

  const libraryObjects: LibraryObject[] = [
    ...extras.sceneTemplates.map((scene) => ({
      id: scene.id,
      title: scene.title,
      kind: 'scene' as const,
      folderActId: '',
      updatedLabel: labelForLibraryItem(scene.id),
    })),
    ...maps
      .filter(
        (map) =>
          !extras.sceneTemplates.some((scene) => scene.id === map.id),
      )
      .map((map) => ({
        id: map.id,
        title: map.title,
        kind: 'scene' as const,
        folderActId: '',
        updatedLabel: labelForLibraryItem(map.id),
      })),
    ...encounters.map((encounter) => ({
      id: encounter.id,
      title: encounter.title,
      kind: 'encounter' as const,
      folderActId: '',
      updatedLabel: labelForLibraryItem(encounter.id),
    })),
    ...npcs.map((npc) => ({
      id: npc.id,
      title: npc.name,
      kind: 'npc' as const,
      folderActId: '',
      updatedLabel: labelForLibraryItem(npc.id),
    })),
    ...handouts.map((handout) => ({
      id: handout.id,
      title: handout.title,
      kind: 'handout' as const,
      folderActId: '',
      updatedLabel: labelForLibraryItem(handout.id),
    })),
    ...notes.map((note) => ({
      id: note.id,
      title: note.title,
      kind: 'lore' as const,
      folderActId: '',
      updatedLabel: labelForLibraryItem(note.id),
    })),
    ...locations.map((location) => ({
      id: location.id,
      title: location.name,
      kind: 'lore' as const,
      folderActId: '',
      updatedLabel: labelForLibraryItem(location.id),
    })),
    ...quests.map((quest) => ({
      id: quest.id,
      title: quest.title,
      kind: 'quest' as const,
      folderActId: '',
      updatedLabel: labelForLibraryItem(quest.id),
    })),
    ...factions.map((faction) => ({
      id: faction.id,
      title: faction.name,
      kind: 'faction' as const,
      folderActId: '',
      updatedLabel: labelForLibraryItem(faction.id),
    })),
  ].sort((a, b) => updatedAtFor(b.id).localeCompare(updatedAtFor(a.id)));

  const edition =
    typeof summary.edition === 'string' && summary.edition
      ? summary.edition
      : base.campaign.edition || '2024';
  const is2014 = /2014|5\.1/.test(edition);
  const ruleset = is2014 ? 'D&D 5e (2014)' : 'D&D 5e (2024)';
  const catalogEdition = is2014 ? ('2014' as const) : ('2024' as const);

  return Object.freeze({
    ...base,
    campaignRole: summary.role ?? 'owner',
    campaign: {
      ...base.campaign,
      edition,
      ruleset,
      mode:
        summary.mode === 'one-shot'
          ? ('one-shot' as const)
          : ('campaign' as const),
      ...(typeof summary.mood === 'string' && summary.mood
        ? { mood: summary.mood }
        : {}),
      status: lifecycle,
      sessionIds: sessions.map((session) => session.id),
      actIds: acts.map((act) => act.id),
      playerCharacters,
      // `nextSession` stays unset; the overview picks the upcoming session.
      activity: {
        backlinks: backlinksOf(items),
        recentEdits: recentEditsOf(items),
      },
      objectCounts: {
        all:
          items.size -
          folderCount(items) -
          acts.length -
          playerCharacters.length -
          homebrewMonsters.length -
          campaignItems.length -
          secrets.length -
          inboxNotes.length +
          extras.sceneTemplates.length,
        scenes: extras.sceneTemplates.length,
        encounters: encounters.length,
        npcs: npcs.length,
        lore: notes.length,
        handouts: handouts.length,
      },
    },
    lifecycle,
    npcs: npcs.map((npc) => ({
      ...npc,
      sessionIds: sessionsByNpc.get(npc.id) ?? [],
    })),
    factions,
    quests: quests.map((quest) => ({
      ...quest,
      sessionIds: sessionsByQuest.get(quest.id) ?? [],
    })),
    objectives,
    locations: locations.map((location) => {
      const linkedPin = pins.find((pin) => pin.locationId === location.id);
      return {
        ...location,
        mapId: location.mapId || linkedPin?.mapId,
        pinId: location.pinId || linkedPin?.id,
        encounterIds: encounters
          .filter((encounter) => encounter.locationIds.includes(location.id))
          .map((encounter) => encounter.id),
      };
    }),
    acts,
    encounters: encounters.map((encounter) => ({
      ...encounter,
      sessionIds: sessionsByEncounter.get(encounter.id) ?? [],
    })),
    clues,
    notes,
    handouts,
    folders,
    maps,
    pins,
    libraryObjects,
    sessions,
    sceneTemplates: extras.sceneTemplates,
    homebrewMonsters,
    items: campaignItems,
    secrets,
    inboxNotes,
    pinnedObjectIds: [...pinnedObjectIds],
    catalog: {
      ...base.catalog,
      edition: catalogEdition,
      playerCharacters,
    },
    source: 'server',
  });
}

/** Server kinds the overview can link to as activity, by bundle object type. */
const ACTIVITY_TYPES: Partial<
  Record<EditableKind, ActivityLink['objectType']>
> = {
  npc: 'npc',
  faction: 'faction',
  quest: 'quest',
  location: 'location',
  encounter: 'encounter',
};

function targetIdsOf(source: Tracked): string[] {
  const entity = source.entity;
  const ids: string[] = [];
  for (const key of [
    ...SINGLE_REF_KEYS,
    'mapId',
    'folderId',
    'sceneTemplateId',
  ]) {
    if (typeof entity[key] === 'string' && entity[key]) {
      ids.push(entity[key] as string);
    }
  }
  for (const key of LIST_REF_KEYS) {
    ids.push(...strings(entity[key]));
  }
  if (isRecord(entity.holder) && typeof entity.holder.id === 'string') {
    ids.push(entity.holder.id);
  }
  if (Array.isArray(entity.attachedTo)) {
    for (const att of entity.attachedTo) {
      if (isRecord(att) && typeof att.id === 'string') ids.push(att.id);
    }
  }
  if (isRecord(entity.triagedTo) && typeof entity.triagedTo.id === 'string') {
    ids.push(entity.triagedTo.id);
  }
  if (Array.isArray(entity.objectives)) {
    for (const obj of entity.objectives) {
      if (isRecord(obj)) {
        ids.push(...strings(obj.clueIds), ...strings(obj.locationIds));
      }
    }
  }
  if (Array.isArray(entity.pins)) {
    for (const pin of entity.pins) {
      if (!isRecord(pin)) continue;
      if (typeof pin.locationId === 'string' && pin.locationId) {
        ids.push(pin.locationId);
      }
      if (Array.isArray(pin.linkedObjectRefs)) {
        for (const ref of pin.linkedObjectRefs) {
          if (isRecord(ref) && typeof ref.id === 'string') {
            ids.push(ref.id);
          }
        }
      }
    }
  }
  ids.push(...mentionIds(textOf(entity).join('\n')));
  return ids;
}

/** Cross-references derived across loaded campaign entities. */
function backlinksOf(items: Map<string, Tracked>): CampaignBacklink[] {
  const seen = new Set<string>();
  const result: CampaignBacklink[] = [];
  for (const source of items.values()) {
    const fromId = source.entity.id;
    const fromKind = source.kind === 'campaign-map' ? 'map' : source.kind;
    const sourceLabel =
      str(source.entity[titleKey(source.kind)]).trim() || fromKind;
    for (const toId of targetIdsOf(source)) {
      if (!toId || toId === fromId) continue;
      const target = items.get(toId);
      if (!target) continue;
      const edgeKey = `${fromId}->${toId}`;
      if (seen.has(edgeKey)) continue;
      seen.add(edgeKey);
      const toKind = target.kind === 'campaign-map' ? 'map' : target.kind;
      const targetLabel =
        str(target.entity[titleKey(target.kind)]).trim() || toKind;
      const objectType: ActivityLink['objectType'] =
        ACTIVITY_TYPES[target.kind] ??
        (target.kind === 'campaign-map'
          ? 'map'
          : (ACTIVITY_TYPES[source.kind] ?? 'npc'));
      result.push({
        id: `backlink-${fromId}-${toId}`,
        fromId,
        fromKind,
        toId,
        toKind,
        label: targetLabel,
        objectType,
        targetId: toId,
        detail: `Linked from ${sourceLabel}`,
      });
    }
  }
  return result;
}

const RECENT_EDIT_LIMIT = 6;

/** The most recently written campaign objects, newest first. */
function recentEditsOf(items: Map<string, Tracked>): ActivityLink[] {
  return [...items.values()]
    .flatMap((item) => {
      const objectType = ACTIVITY_TYPES[item.kind];
      const label = str(item.entity[titleKey(item.kind)]).trim();
      return objectType && label ? [{ item, objectType, label }] : [];
    })
    .sort((a, b) => b.item.updatedAt.localeCompare(a.item.updatedAt))
    .slice(0, RECENT_EDIT_LIMIT)
    .map(({ item, objectType, label }) => ({
      id: `edit-${item.entity.id}`,
      label,
      objectType,
      targetId: item.entity.id,
      detail: item.revision > 1 ? `Revision ${item.revision}` : 'Created',
      updatedAt: item.updatedAt,
    }));
}

function folderCount(items: Map<string, Tracked>): number {
  return [...items.values()].filter((item) => item.kind === 'handout-folder')
    .length;
}

// ------------------------------------------------------------------ store

async function mapPool<T, R>(
  input: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(input.length);
  let next = 0;
  const workers = Array.from(
    { length: Math.min(limit, input.length) },
    async () => {
      while (next < input.length) {
        const index = next++;
        results[index] = await fn(input[index]);
      }
    },
  );
  await Promise.all(workers);
  return results;
}

function asListItems(body: unknown): PrepListItem[] {
  if (!isRecord(body) || !Array.isArray(body.objects)) return [];
  return body.objects.filter(isRecord).map((object) => ({
    id: str(object.id),
    kind: str(object.kind),
    title: str(object.title),
    status: str(object.status, 'draft'),
    currentRevision:
      typeof object.currentRevision === 'number' ? object.currentRevision : 1,
  }));
}

function revisionOf(body: unknown): number | undefined {
  if (isRecord(body) && isRecord(body.object)) {
    const revision = body.object.currentRevision;
    if (typeof revision === 'number') return revision;
  }
  return undefined;
}

export function createServerBundleStore(
  campaign: CampaignSummary,
): ServerBundleStore {
  const items = new Map<string, Tracked>();
  /** Items archived this session, kept so Undo can restore them. */
  const removed = new Map<string, Tracked>();
  let pinnedIds = new Set<string>();
  let extras: Extras = { sceneTemplates: [], maps: [], plans: [] };
  let bundle: CampaignFixtureBundle = createEmptyBundle(campaign);
  const listeners = new Set<(bundle: CampaignFixtureBundle) => void>();

  function publish(): CampaignFixtureBundle {
    bundle = buildBundle(campaign, items, extras, [...pinnedIds]);
    listeners.forEach((listener) => listener(bundle));
    return bundle;
  }

  async function load(): Promise<CampaignFixtureBundle> {
    const [list, pinsRes] = await Promise.all([
      http(objectsPath(campaign.id)),
      http(`/api/campaigns/${encodeURIComponent(campaign.id)}/prep/pins`),
    ]);
    if (!list.ok) throw new Error(list.error ?? 'Failed to load campaign.');
    const live = asListItems(list.body).filter(
      (item) => item.status !== 'retired' && item.status !== 'archived',
    );

    items.clear();
    if (
      pinsRes.ok &&
      isRecord(pinsRes.body) &&
      Array.isArray(pinsRes.body.pinnedObjectIds)
    ) {
      pinnedIds = new Set(pinsRes.body.pinnedObjectIds as string[]);
    }
    extras = {
      sceneTemplates: live
        .filter((item) => item.kind === 'scene-template')
        .map((item) => ({ id: item.id, title: item.title })),
      maps: live
        .filter((item) => item.kind === 'campaign-map')
        .map((item) => ({ id: item.id, title: item.title })),
      plans: live
        .filter((item) => item.kind === 'session-plan')
        .map((item) => ({
          id: item.id,
          title: item.title,
          status: item.status,
          revision: item.currentRevision,
        })),
    };

    await Promise.all([
      ...extras.sceneTemplates.map(async (tpl) => {
        const detail = await http(`${objectsPath(campaign.id)}/${tpl.id}`);
        if (
          !detail.ok ||
          !isRecord(detail.body) ||
          !isRecord(detail.body.revision) ||
          !isRecord(detail.body.revision.data)
        ) {
          return;
        }
        const bg = detail.body.revision.data.backgroundAssetRef;
        if (
          isRecord(bg) &&
          bg.target === 'asset' &&
          typeof bg.assetId === 'string'
        ) {
          tpl.backgroundAssetRef = { target: 'asset', assetId: bg.assetId };
        }
      }),
      ...extras.plans.map(async (plan) => {
        const detail = await http(`${objectsPath(campaign.id)}/${plan.id}`);
        if (
          !detail.ok ||
          !isRecord(detail.body) ||
          !isRecord(detail.body.revision)
        )
          return;
        const parsed = sessionPlanSchema.safeParse(detail.body.revision.data);
        if (parsed.success) plan.data = parsed.data;
        if (typeof detail.body.revision.revision === 'number') {
          plan.revision = detail.body.revision.revision;
        }
      }),
    ]);

    const editable = live.filter((item) => EDITABLE_KINDS.includes(item.kind));
    const loaded = await mapPool(editable, LOAD_CONCURRENCY, async (item) => {
      const detail = await http(`${objectsPath(campaign.id)}/${item.id}`);
      return { item, detail };
    });
    for (const { item, detail } of loaded) {
      if (!detail.ok || !isRecord(detail.body)) continue;
      const revision = isRecord(detail.body.revision)
        ? detail.body.revision
        : {};
      const kind = editableKindOf(item.kind, revision.data);
      const entity = entityFromData(
        kind,
        revision.data,
        campaign.id,
        item.id,
        item.title,
      );
      const data = isRecord(revision.data) ? revision.data : {};
      const createdAt = str(data.createdAt) || new Date().toISOString();
      items.set(item.id, {
        kind,
        entity,
        revision: revisionOf(detail.body) ?? item.currentRevision,
        createdAt,
        updatedAt: str(data.updatedAt) || createdAt,
        status: item.status,
      });
    }
    for (const id of items.keys()) {
      removed.delete(id);
    }
    return publish();
  }

  const trackedRevision = (id: string): number | undefined =>
    items.get(id)?.revision;

  const pendingSessionWrites = new Map<
    string,
    { fingerprint: string; body: Record<string, unknown> }
  >();
  async function writeSessionPlan(
    entity: Entity,
    tracked?: Tracked,
    expectedRevisions?: {
      expectedSessionRevision?: number;
      expectedPlanRevision?: number;
    },
  ): Promise<SaveResult> {
    const priorPending = pendingSessionWrites.get(entity.id);
    const pendingPlan = priorPending?.body.plan;
    const planId =
      str(entity.planId) ||
      (isRecord(pendingPlan) ? str(pendingPlan.id) : '') ||
      newId();
    const linked = extras.plans.find((plan) => plan.id === planId);
    entity.planId = planId;
    const expectedSessionRev =
      expectedRevisions?.expectedSessionRevision ?? tracked?.revision;
    const expectedPlanRev =
      expectedRevisions?.expectedPlanRevision ?? linked?.data?.revision;
    const fingerprint = JSON.stringify({
      entity,
      expectedSessionRev,
      expectedPlanRev,
    });
    let pending = pendingSessionWrites.get(entity.id);
    if (!pending || pending.fingerprint !== fingerprint) {
      const now = new Date().toISOString();
      const data = buildData(
        campaign.id,
        'session',
        entity,
        (expectedSessionRev ?? 0) + 1,
        tracked?.createdAt ?? now,
        now,
        trackedRevision,
      );
      const plan = draftContractPlan({
        plan: entity.plan,
        id: planId,
        sessionId: entity.id,
        campaignId: campaign.id,
        title: str(entity.title),
        revision: (expectedPlanRev ?? 0) + 1,
        createdAt: linked?.data?.createdAt ?? now,
        updatedAt: now,
      });
      pending = {
        fingerprint,
        body: {
          session: data,
          plan,
          expectedSessionRevision: expectedSessionRev,
          expectedPlanRevision: expectedPlanRev,
          requestId: newId(),
        },
      };
      pendingSessionWrites.set(entity.id, pending);
    }
    const response = await http(
      `/api/campaigns/${encodeURIComponent(campaign.id)}/prep/sessions/${entity.id}/authoring`,
      { method: 'PUT', body: JSON.stringify(pending.body) },
    );
    if (!response.ok) {
      if (response.status === 409) {
        pendingSessionWrites.delete(entity.id);
      }
      return {
        ok: false,
        conflict: response.status === 409,
        error: response.error ?? 'The session plan could not be saved.',
      };
    }
    pendingSessionWrites.delete(entity.id);
    await load();
    return { ok: true };
  }

  async function write(
    kind: EditableKind,
    entity: Entity,
    tracked: Tracked | undefined,
  ): Promise<SaveResult & { revision?: number; updatedAt?: string }> {
    const title = str(entity[titleKey(kind)]).trim();
    if (!title) return { ok: false, error: 'A title is required.' };
    const now = new Date().toISOString();
    const requestId = newId();
    const result = tracked
      ? await http(`${objectsPath(campaign.id)}/${entity.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            data: buildData(
              campaign.id,
              kind,
              entity,
              tracked.revision + 1,
              tracked.createdAt,
              now,
              trackedRevision,
            ),
            expectedRevision: tracked.revision,
            requestId,
          }),
        })
      : await http(objectsPath(campaign.id), {
          method: 'POST',
          body: JSON.stringify({
            kind: serverKind(kind),
            data: buildData(
              campaign.id,
              kind,
              entity,
              1,
              now,
              now,
              trackedRevision,
            ),
            requestId,
          }),
        });
    if (!result.ok) {
      const conflict = result.status === 409;
      return {
        ok: false,
        ...(conflict ? { conflict: true } : {}),
        error: conflict
          ? 'This item changed elsewhere. Reload the latest version.'
          : (result.error ?? 'Save failed.'),
      };
    }
    return {
      ok: true,
      revision: revisionOf(result.body) ?? (tracked ? tracked.revision + 1 : 1),
      updatedAt: now,
    };
  }

  async function updateItem(
    kind: EditableKind,
    id: string,
    patch: Record<string, unknown>,
  ): Promise<SaveResult> {
    const tracked = items.get(id);
    if (!tracked || tracked.kind !== kind) {
      return { ok: false, error: 'not-found' };
    }
    const {
      expectedSessionRevision,
      expectedPlanRevision,
      ...entityPatch
    } = patch;
    const merged = mergeEntity(kind, tracked.entity, entityPatch);
    if (kind === 'session' && patch.plan !== undefined) {
      merged.plan = patch.plan;
      return writeSessionPlan(merged, tracked, {
        ...(typeof expectedSessionRevision === 'number'
          ? { expectedSessionRevision }
          : {}),
        ...(typeof expectedPlanRevision === 'number'
          ? { expectedPlanRevision }
          : {}),
      });
    }
    const result = await write(kind, merged, tracked);
    if (!result.ok) {
      return {
        ok: false,
        ...(result.conflict ? { conflict: true } : {}),
        error: result.error,
      };
    }
    items.set(id, {
      ...tracked,
      entity: merged,
      revision: result.revision!,
      updatedAt: result.updatedAt ?? new Date().toISOString(),
    });
    publish();
    return { ok: true };
  }

  async function setStatus(
    action: 'archive' | 'restore',
    id: string,
    revision: number,
  ): Promise<SaveResult> {
    const result = await http(`${objectsPath(campaign.id)}/${id}/${action}`, {
      method: 'POST',
      body: JSON.stringify({ expectedRevision: revision, requestId: newId() }),
    });
    if (result.ok) return { ok: true };
    const conflict = result.status === 409;
    return {
      ok: false,
      ...(conflict ? { conflict: true } : {}),
      error: conflict
        ? 'This item changed elsewhere. Reload the latest version.'
        : (result.error ?? 'Request failed.'),
    };
  }

  async function removeItem(
    kind: EditableKind,
    id: string,
  ): Promise<SaveResult> {
    const tracked = items.get(id);
    if (!tracked || tracked.kind !== kind) {
      if (kind === 'session') {
        const orphanIndex = extras.plans.findIndex((p) => p.id === id);
        if (orphanIndex >= 0) {
          const orphan = extras.plans[orphanIndex]!;
          const result = await setStatus(
            'archive',
            orphan.id,
            orphan.revision ?? 1,
          );
          if (!result.ok) return result;
          extras.plans.splice(orphanIndex, 1);
          publish();
          return { ok: true };
        }
      }
      return { ok: false, error: 'not-found' };
    }
    // Optimistic: drop it from the bundle, put it back if the server says no.
    items.delete(id);
    publish();
    const result = await setStatus('archive', id, tracked.revision);
    if (!result.ok) {
      items.set(id, tracked);
      publish();
      return result;
    }
    removed.set(id, { ...tracked, status: 'archived' });
    return { ok: true };
  }

  async function restoreItem(
    kind: EditableKind,
    id: string,
  ): Promise<SaveResult> {
    const tracked = removed.get(id);
    if (!tracked || tracked.kind !== kind) {
      return { ok: false, error: 'not-found' };
    }
    const result = await setStatus('restore', id, tracked.revision);
    if (!result.ok) return result;
    removed.delete(id);
    items.set(id, { ...tracked, status: 'draft' });
    publish();
    return { ok: true };
  }

  async function getBacklinks(id: string): Promise<BacklinkRef[]> {
    const result = await http(
      `/api/campaigns/${encodeURIComponent(campaign.id)}/prep/backlinks/${encodeURIComponent(id)}`,
    );
    if (!result.ok) {
      throw new Error(result.error ?? 'Failed to load backlinks.');
    }
    const links =
      isRecord(result.body) && Array.isArray(result.body.links)
        ? result.body.links.filter(isRecord)
        : [];
    const seen = new Set<string>();
    const refs: BacklinkRef[] = [];
    for (const link of links) {
      const sourceId = str(link.sourceObjectId);
      if (!sourceId || sourceId === id || seen.has(sourceId)) continue;
      seen.add(sourceId);
      const tracked = items.get(sourceId);
      if (tracked) {
        refs.push({
          id: sourceId,
          kind: tracked.kind,
          title: str(tracked.entity[titleKey(tracked.kind)]) || 'Untitled',
        });
        continue;
      }
      const plan = extras.plans.find((item) => item.id === sourceId);
      if (plan) {
        refs.push({ id: sourceId, kind: 'session-plan', title: plan.title });
      }
    }
    return refs;
  }

  function nextOrder(kind: EditableKind, entity: Entity): number {
    const orders = [...items.values()]
      .filter(
        (item) =>
          item.kind === kind &&
          (kind === 'handout-folder' ||
            kind === 'note' ||
            kind === 'act' ||
            item.entity.folderId === entity.folderId),
      )
      .map((item) => Number(item.entity.order) || 0);
    return orders.length > 0 ? Math.max(...orders) + 1 : 0;
  }

  async function addItem(
    kind: EditableKind,
    draft: Record<string, unknown>,
  ): Promise<AddResult> {
    const id =
      kind === 'session' &&
      typeof draft.id === 'string' &&
      /^[0-9a-f-]{36}$/i.test(draft.id)
        ? draft.id
        : newId();
    const entity = mergeEntity(
      kind,
      normalize(kind, { id }, campaign.id),
      draft,
      id,
    );
    if (
      (kind === 'handout' || kind === 'handout-folder' || kind === 'note') &&
      typeof draft.order !== 'number'
    ) {
      entity.order = nextOrder(kind, entity);
    }
    if (kind === 'act' && typeof draft.order !== 'number') {
      entity.order = nextOrder(kind, entity);
    }
    if (kind === 'session' && typeof draft.number !== 'number') {
      const numbers = [...items.values()]
        .filter((item) => item.kind === 'session')
        .map((item) => Number(item.entity.number) || 0);
      entity.number = numbers.length > 0 ? Math.max(...numbers) + 1 : 1;
    }
    if (kind === 'session' && draft.plan !== undefined) {
      entity.plan = draft.plan;
      const result = await writeSessionPlan(entity);
      return { ...result, ...(result.ok ? { id } : {}) };
    }
    const result = await write(kind, entity, undefined);
    if (!result.ok) {
      return {
        ok: false,
        ...(result.conflict ? { conflict: true } : {}),
        error: result.error,
      };
    }
    items.set(id, {
      kind,
      entity,
      revision: result.revision!,
      createdAt: result.updatedAt ?? new Date().toISOString(),
      updatedAt: result.updatedAt ?? new Date().toISOString(),
      status: 'draft',
    });
    publish();
    return { ok: true, id };
  }

  async function reorderNotes(orderedIds: string[]): Promise<ReorderResult> {
    const tracked = orderedIds.map((id) => items.get(id));
    if (tracked.some((item) => !item || item.kind !== 'note')) {
      return { ok: false, error: 'not-found' };
    }
    const slots = tracked
      .map((item) => Number(item!.entity.order) || 0)
      .sort((a, b) => a - b);
    // Duplicate/unset slots collapse; fall back to plain positions.
    const usable = new Set(slots).size === slots.length;
    const failedIds: string[] = [];
    let conflict = false;
    let error: string | undefined;
    for (const [index, id] of orderedIds.entries()) {
      const order = usable ? slots[index] : index;
      if (Number(items.get(id)!.entity.order) === order) continue;
      const result = await updateItem('note', id, { order });
      if (!result.ok) {
        failedIds.push(id);
        conflict ||= Boolean(result.conflict);
        error ??= result.error;
      }
    }
    if (failedIds.length === 0) return { ok: true };
    return {
      ok: false,
      ...(conflict ? { conflict: true } : {}),
      error: `${failedIds.length} of ${orderedIds.length} notes could not be reordered${error ? `: ${error}` : ''}`,
      failedIds,
    };
  }

  async function togglePin(
    objectId: string,
  ): Promise<SaveResult & { pinned?: boolean }> {
    const nextPinned = !pinnedIds.has(objectId);
    const ok = await toggleObjectPin(campaign.id, objectId, nextPinned);
    if (!ok) {
      return { ok: false, error: 'Failed to toggle pin.' };
    }
    if (nextPinned) pinnedIds.add(objectId);
    else pinnedIds.delete(objectId);
    publish();
    return { ok: true, id: objectId, pinned: nextPinned };
  }

  function getSessionRevisions(sessionId: string): {
    sessionRevision?: number;
    planRevision?: number;
    planId?: string;
  } {
    const tracked = items.get(sessionId);
    const planId = tracked ? str(tracked.entity.planId) || undefined : undefined;
    const linked = planId
      ? extras.plans.find((plan) => plan.id === planId)
      : undefined;
    return {
      sessionRevision: tracked?.revision,
      planRevision: linked?.data?.revision,
      planId,
    };
  }

  return {
    load,
    reload: load,
    updateItem,
    addItem,
    removeItem,
    restoreItem,
    getBacklinks,
    togglePin,
    seedFromFixture,
    reorderNotes,
    getBundle: () => bundle,
    getLatestBundle: () => bundle,
    getSessionRevisions,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** Applies a section patch over an entity, keeping derived fields coherent. */
function mergeEntity(
  kind: EditableKind,
  current: Entity,
  patch: Record<string, unknown>,
  forcedId?: string,
): Entity {
  const merged: Record<string, unknown> = { ...current };
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'id' || key === 'campaignId') continue;
    if (value === undefined || value === null) {
      delete merged[key];
    } else {
      merged[key] = value;
    }
  }
  if (forcedId) merged.id = forcedId;
  if (
    kind === 'npc' &&
    'name' in patch &&
    !('portraitFallback' in patch) &&
    current.portraitFallback === initials(str(current.name))
  ) {
    delete merged.portraitFallback; // derived from the old name; recompute
  }
  if (kind === 'quest' && Array.isArray(patch.objectives)) {
    merged.objectives = patch.objectives.map((item, index) =>
      normalizeObjective(item, current.id, index),
    );
  }
  const normalized = normalize(kind, merged, str(current.campaignId));
  if (kind === 'quest') {
    normalized.objectives =
      merged.objectives ??
      (Array.isArray(current.objectives) ? current.objectives : []);
  }
  return normalized;
}

// -------------------------------------------------------------- seeding

const MENTION_REF = /@\[([^\]\n]*)\]\(ref:([\w-]+)\)/g;

function remapMentions(text: string, idMap: Map<string, string>): string {
  return text.replace(MENTION_REF, (full, label: string, id: string) => {
    const mapped = idMap.get(id);
    return mapped ? `@[${label}](ref:${mapped})` : full;
  });
}

export function remap(
  entity: Record<string, unknown>,
  idMap: Map<string, string>,
): Record<string, unknown> {
  const out = { ...entity };
  for (const [key, value] of Object.entries(out)) {
    if (key === 'id' || key === 'campaignId') continue;
    if (typeof value === 'string' && value.includes('(ref:')) {
      out[key] = remapMentions(value, idMap);
    } else if (Array.isArray(value)) {
      out[key] = value.map((entry) =>
        typeof entry === 'string' && entry.includes('(ref:')
          ? remapMentions(entry, idMap)
          : entry,
      );
    }
  }
  for (const key of SINGLE_REF_KEYS) {
    if (typeof out[key] === 'string') {
      const mapped = idMap.get(out[key] as string);
      if (mapped) out[key] = mapped;
      else delete out[key];
    }
  }
  for (const key of LIST_REF_KEYS) {
    if (Array.isArray(out[key])) {
      out[key] = [
        ...new Set(
          strings(out[key])
            .map((id) => idMap.get(id))
            .filter((id): id is string => Boolean(id)),
        ),
      ];
    }
  }
  if (isRecord(out.holder)) {
    const holderId =
      typeof out.holder.id === 'string' ? out.holder.id : undefined;
    if (holderId) {
      const mappedHolderId = idMap.get(holderId);
      out.holder = mappedHolderId
        ? { ...out.holder, id: mappedHolderId }
        : { kind: 'none' };
    }
  }
  if (Array.isArray(out.attachedTo)) {
    out.attachedTo = out.attachedTo.filter(isRecord).flatMap((att) => {
      const mapped = typeof att.id === 'string' ? idMap.get(att.id) : undefined;
      return mapped ? [{ kind: str(att.kind), id: mapped }] : [];
    });
  }
  if (isRecord(out.triagedTo)) {
    const mapped =
      typeof out.triagedTo.id === 'string'
        ? idMap.get(out.triagedTo.id)
        : undefined;
    if (mapped) {
      out.triagedTo = { kind: str(out.triagedTo.kind), id: mapped };
    } else {
      delete out.triagedTo;
    }
  }
  return out;
}

/**
 * Creates a new real campaign named after the example fixture and clones the
 * example into it: acts, sessions (with their links and a draft session plan),
 * encounters, locations, NPCs, factions, quests (with objectives), lore and
 * handouts (as notes) and clues (as notes). Play-state (party, dates,
 * progress, sharing) is reset first; see `prepareFixtureForClone`.
 *
 * Two passes: every fixture id gets a fresh id first, then objects are written
 * in dependency order with their references remapped, so links never point at
 * example ids. Sequential and resilient: an item that fails is reported and
 * the rest continue.
 */
export async function seedFromFixture(slug: string): Promise<SeedResult> {
  const example = getFixtureBundle(slug);
  if (!example) throw new Error(`Unknown example campaign: ${slug}`);
  // Keep the authored world; drop the example's party, dates and progress.
  const fixture = prepareFixtureForClone(example);

  const created = await createCampaign({
    name: fixture.campaign.title,
    description: fixture.campaign.premise,
    edition: fixture.campaign.edition,
    mode: fixture.campaign.mode,
    mood: fixture.campaign.mood,
  });

  const idMap = new Map<string, string>();
  const plan: {
    kind: EditableKind;
    source: Record<string, unknown>;
    objectives?: QuestObjective[];
  }[] = [];

  const register = (
    kind: EditableKind,
    source: { id: string },
    objectives?: QuestObjective[],
  ) => {
    idMap.set(source.id, newId());
    plan.push({
      kind,
      source: source as unknown as Record<string, unknown>,
      objectives,
    });
  };
  const monsterCatalog = buildMonsterCatalog();
  const unlinkedMonsters = new Set<string>();

  // Pass 1: ids for everything that can be linked to. Order here is the write
  // order: containers before the objects that point at them.
  fixture.acts.forEach((item) => register('act', item));
  fixture.locations.forEach((item) => register('location', item));
  fixture.npcs.forEach((item) => register('npc', item));
  fixture.factions.forEach((item) => register('faction', item));
  fixture.quests.forEach((item) =>
    register(
      'quest',
      item,
      fixture.objectives.filter((objective) => objective.questId === item.id),
    ),
  );
  (fixture.homebrewMonsters ?? []).forEach((item) =>
    register('homebrew-monster', item),
  );
  fixture.encounters.forEach((item) => {
    // Link example monsters to the SRD catalog where the name matches.
    const linked: CampaignEncounter = {
      ...item,
      composition: item.composition.map((component) => {
        if (component.nonCreature) return component;
        const homebrewPrefix = 'homebrew:';
        if (component.monsterKey?.startsWith(homebrewPrefix)) {
          const oldMonsterId = component.monsterKey.slice(
            homebrewPrefix.length,
          );
          const newMonsterId = idMap.get(oldMonsterId);
          if (newMonsterId) {
            return {
              ...component,
              monsterKey: `${homebrewPrefix}${newMonsterId}`,
            };
          }
        }
        const match = matchMonsterByName(monsterCatalog, component.name);
        if (!match) unlinkedMonsters.add(component.name);
        return match
          ? { ...component, monsterKey: match.key, cr: match.cr }
          : component;
      }),
    };
    register('encounter', linked);
  });
  fixture.sessions.forEach((item) => register('session', item));
  fixture.campaign.playerCharacters.forEach((item) =>
    register('party-member', item),
  );
  fixture.maps.forEach((item) => {
    register('campaign-map', item);
    const mapPins = fixture.pins.filter((pin) => pin.mapId === item.id);
    mapPins.forEach((pin) => idMap.set(pin.id, newId()));
  });
  (fixture.items ?? []).forEach((item) => register('item', item));
  (fixture.secrets ?? []).forEach((item) => register('secret', item));
  (fixture.inboxNotes ?? []).forEach((item) => register('inbox-note', item));
  // Fixture lore and handouts both become campaign-wide notes (seedNotes).
  const { notes, clueNoteIds } = seedNotes(fixture);
  notes.forEach((note) => idMap.set(note.id, newId()));
  if ((fixture.secrets ?? []).length > 0) {
    for (const clue of fixture.clues) {
      const mappedSecret = idMap.get(`secret-${clue.id}`);
      if (mappedSecret) idMap.set(clue.id, mappedSecret);
    }
  } else {
    for (const [clueId, noteId] of clueNoteIds) {
      const mapped = idMap.get(noteId);
      if (mapped) idMap.set(clueId, mapped);
    }
  }
  const seededIds = new Set<string>(idMap.values());
  const seededRevisionOf = (id: string) =>
    seededIds.has(id) ? 1 : undefined;

  const result: SeedResult = {
    campaignId: created.id,
    created: 0,
    failed: [],
    byKind: {},
    unlinkedMonsters: [...unlinkedMonsters],
    skipped: [],
  };
  const count = (kind: string) => {
    result.created += 1;
    result.byKind[kind] = (result.byKind[kind] ?? 0) + 1;
  };
  // Entries a session-plan step can open, by their new id.
  const createdEntryIds = new Set<string>();
  const failedEntry = (
    kind: string,
    id: string,
    title: string,
    error: string,
  ) => result.failed.push({ kind: kind as EditableKind, id, title, error });

  // Pass 2: write.
  for (const [noteIndex, note] of notes.entries()) {
    const newNoteId = idMap.get(note.id)!;
    const entity = normalize(
      'note',
      {
        ...note,
        id: newNoteId,
        body: remapMentions(note.body, idMap),
        anchor: { type: 'campaign' },
        order: noteIndex,
      },
      created.id,
    );
    const failure = await postNew(created.id, 'note', entity, seededRevisionOf);
    if (!failure) {
      count('note');
      createdEntryIds.add(newNoteId);
    } else {
      failedEntry('note', note.id, note.title, failure);
    }
  }

  for (const { kind, source, objectives } of plan) {
    const newItemId = idMap.get(str(source.id))!;
    if (kind === 'campaign-map') {
      const sourceMap = source as unknown as CampaignMap;
      const mapPins = fixture.pins.filter((pin) => pin.mapId === sourceMap.id);
      const remappedPins = mapPins.map((pin) => {
        const remappedLocationId = pin.locationId
          ? (idMap.get(pin.locationId) ?? '')
          : '';
        const linkedRefs: Array<{
          target: 'campaign-object';
          campaignId: string;
          id: string;
          revision: number;
        }> = [];
        for (const targetId of pin.linkedObjectIds ?? []) {
          const mappedTargetId = idMap.get(targetId);
          if (mappedTargetId) {
            linkedRefs.push({
              target: 'campaign-object',
              campaignId: created.id,
              id: mappedTargetId,
              revision: 1,
            });
          }
        }
        return {
          id: idMap.get(pin.id) ?? newId(),
          label: pin.label,
          x: pin.x,
          y: pin.y,
          icon: pin.icon ?? 'map-pin',
          color: pin.color,
          visibility: pin.visibility ?? 'players',
          layerIds: pin.layerIds ?? [],
          locationId: remappedLocationId,
          linkedObjectRefs: linkedRefs,
        };
      });
      const remappedLayers = (sourceMap.layers ?? []).map((layer, index) => ({
        id: layer.id,
        label: layer.label,
        visibleByDefault: layer.visibleByDefault ?? true,
        order: layer.order ?? index,
        locationIds: [],
      }));
      const entity = {
        id: newItemId,
        campaignId: created.id,
        ...mapSettingsSchema.parse(sourceMap),
        title: str(sourceMap.title),
        description: str(sourceMap.description ?? ''),
        ...(sourceMap.imagePath ? { imagePath: sourceMap.imagePath } : {}),
        imageAssetRef: sourceMap.imageAssetRef ?? {
          target: 'asset',
          assetId: 'demo-ashes-of-veyra-map',
        },
        dimensions: sourceMap.dimensions ?? { width: 1920, height: 1080 },
        layers: remappedLayers,
        pins: remappedPins,
      };
      const failure = await postNew(
        created.id,
        'campaign-map',
        entity,
        seededRevisionOf,
      );
      if (!failure) {
        count('campaign-map');
      } else {
        failedEntry('campaign-map', str(source.id), str(source.title), failure);
      }
      continue;
    }
    const draft: Record<string, unknown> = { ...remap(source, idMap) };
    if (kind === 'quest') {
      draft.objectives = (objectives ?? [])
        .sort((a, b) => a.order - b.order)
        .map((objective) => ({
          id: newId(),
          title: objective.title,
          status: objective.status,
          order: objective.order,
          clueIds: remap({ clueIds: objective.clueIds }, idMap).clueIds ?? [],
          locationIds: remap({ locationIds: objective.locationIds }, idMap)
            .locationIds,
        }));
    }
    if (kind === 'session') {
      const sessionClueNoteId = idMap.get(`clues-${source.id}`);
      if (sessionClueNoteId) {
        draft.clueIds = [
          ...new Set([
            sessionClueNoteId,
            ...((draft.clueIds as string[]) ?? []),
          ]),
        ];
      }
      // Session ids are rebuilt below; the plan object is created separately.
      delete draft.plan;
      const sourcePlan = (source as unknown as CampaignSession).plan;
      if (sourcePlan) {
        const planResult = await postSessionPlan(
          created.id,
          str(source.title),
          sourcePlan,
          idMap,
          createdEntryIds,
        );
        if (planResult.ok) {
          draft.planId = planResult.id;
          count('session-plan');
        } else {
          failedEntry(
            'session-plan',
            str(source.id),
            str(source.title),
            planResult.error,
          );
        }
      }
    }
    const entity = mergeEntity(
      kind,
      normalize(kind, { id: newItemId }, created.id),
      draft,
      newItemId,
    );
    if (kind === 'session' && typeof draft.planId === 'string') {
      entity.planId = draft.planId;
    }
    const failure = await postNew(created.id, kind, entity, seededRevisionOf);
    if (!failure) {
      count(kind);
      if (['npc', 'location', 'faction', 'quest'].includes(kind)) {
        createdEntryIds.add(newItemId);
      }
    } else {
      failedEntry(kind, str(source.id), str(source[titleKey(kind)]), failure);
    }
  }

  return result;
}

/** Plain-language lines for what a clone skipped or could not copy. */
export function describeSeedResult(result: SeedResult): string[] {
  const notes: string[] = [];
  if (result.failed.length > 0) {
    const shown = result.failed
      .slice(0, 5)
      .map((failure) => `${failure.title || failure.kind} (${failure.error})`);
    notes.push(
      `${result.failed.length} item${result.failed.length === 1 ? '' : 's'} could not be copied: ${shown.join('; ')}${result.failed.length > 5 ? '; and more' : ''}.`,
    );
  }
  if (result.skipped.includes('maps')) {
    notes.push('Maps are not copied yet. Scene steps became reminders.');
  }
  if (result.unlinkedMonsters.length > 0) {
    notes.push(
      `No SRD match for: ${result.unlinkedMonsters.join(', ')}. They were copied without stats; pick a catalog monster or create a homebrew one.`,
    );
  }
  return notes;
}

type StepSource = NonNullable<CampaignSession['plan']>['steps'][number];

/**
 * Creates a draft session-plan object from an example session plan. Steps that
 * point at something already cloned open it; everything else becomes a
 * reminder that keeps the step's title, timing, track and visibility. Scenes
 * (maps) and encounter or handout deployment need assets or published
 * definitions, so they stay reminders until the DM wires them up.
 */
async function postSessionPlan(
  campaignId: string,
  title: string,
  source: NonNullable<CampaignSession['plan']>,
  idMap: Map<string, string>,
  createdEntryIds: Set<string>,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const now = new Date().toISOString();
  const sortedSteps = [...source.steps].sort((a, b) => a.order - b.order);
  const steps = sortedSteps.map((step: StepSource) => {
    const stepRecord = step as unknown as Record<string, unknown>;
    const base = {
      id: newId(),
      title: step.title,
      estimatedMinutes: Math.max(0, Math.round(step.durationMinutes)),
      visibility: step.visibility === 'shared' ? 'players' : 'dm-only',
      track: step.track,
    };
    const target = step.objectId ? idMap.get(step.objectId) : undefined;
    if (
      (step.kind === 'note' || step.kind === 'handout') &&
      target &&
      createdEntryIds.has(target)
    ) {
      return {
        ...base,
        type: 'open-entry',
        entryRef: {
          target: 'campaign-object',
          campaignId,
          id: target,
          revision: 1,
        },
      };
    }
    const rawSceneId =
      step.sceneTemplateId ||
      (typeof stepRecord.locationId === 'string'
        ? stepRecord.locationId
        : undefined) ||
      step.objectId;
    const sceneTarget = rawSceneId ? idMap.get(rawSceneId) : undefined;
    if (
      step.kind === 'scene' &&
      sceneTarget &&
      /^[0-9a-f-]{36}$/i.test(sceneTarget)
    ) {
      return {
        ...base,
        type: 'activate-scene',
        sceneTemplateRef: {
          target: 'campaign-object',
          campaignId,
          id: sceneTarget,
          revision: 1,
        },
      };
    }
    const rawEncounterId =
      (typeof stepRecord.encounterId === 'string'
        ? stepRecord.encounterId
        : undefined) || step.objectId;
    const encounterTarget = rawEncounterId
      ? idMap.get(rawEncounterId)
      : undefined;
    if (
      step.kind === 'encounter' &&
      encounterTarget &&
      /^[0-9a-f-]{36}$/i.test(encounterTarget)
    ) {
      return {
        ...base,
        type: 'deploy-encounter',
        encounterRef: {
          kind: 'encounter',
          id: encounterTarget,
          revision: 1,
        },
      };
    }
    // Scenes and encounters without a resolved server UUID keep their kind in the reminder text.
    const label =
      step.kind === 'scene'
        ? `Scene (map pending): ${step.title}`
        : step.kind === 'encounter'
          ? `Encounter: ${step.title}`
          : undefined;
    const text = label
      ? [label, step.body].filter(Boolean).join('\n\n')
      : step.body || step.title;
    return { ...base, type: 'reminder', text: text.trim() || step.title };
  });
  if (steps.length === 0) return { ok: false, error: 'The plan has no steps.' };
  const authoringSteps = sortedSteps.map((step: StepSource, index) => {
    const stepRecord = step as unknown as Record<string, unknown>;
    const rawObjectId =
      step.objectId ||
      (typeof stepRecord.encounterId === 'string'
        ? stepRecord.encounterId
        : undefined) ||
      (typeof stepRecord.locationId === 'string'
        ? stepRecord.locationId
        : undefined);
    const mappedObjectId = rawObjectId
      ? (idMap.get(rawObjectId) ?? rawObjectId)
      : undefined;
    const mappedSceneTemplateId = step.sceneTemplateId
      ? (idMap.get(step.sceneTemplateId) ?? step.sceneTemplateId)
      : undefined;
    const validSceneTemplateUuid =
      mappedSceneTemplateId && /^[0-9a-f-]{36}$/i.test(mappedSceneTemplateId)
        ? mappedSceneTemplateId
        : undefined;
    const mappedMapId = step.mapId
      ? (idMap.get(step.mapId) ?? step.mapId)
      : undefined;
    return {
      id: step.id || newId(),
      order: step.order > 0 ? step.order : index + 1,
      kind: step.kind,
      track: step.track,
      title: step.title,
      durationMinutes: Math.max(0, Math.round(step.durationMinutes)),
      visibility: step.visibility,
      ...(mappedObjectId ? { objectId: mappedObjectId } : {}),
      ...(step.body !== undefined ? { body: step.body } : {}),
      ...(validSceneTemplateUuid
        ? { sceneTemplateId: validSceneTemplateUuid }
        : {}),
      ...(mappedMapId ? { mapId: mappedMapId } : {}),
    };
  });
  const authoring = {
    version: 1 as const,
    revision: 1,
    lastEdited: source.lastEdited ?? '',
    estimatedMinutes:
      typeof source.estimatedMinutes === 'number' &&
      source.estimatedMinutes >= 0
        ? Math.round(source.estimatedMinutes)
        : authoringSteps.reduce((sum, s) => sum + s.durationMinutes, 0),
    readiness: (source.readiness ?? []).map((item) => ({
      id: item.id,
      label: item.label,
      complete: Boolean(item.complete),
    })),
    dependencies: (source.dependencies ?? []).map((dep) => ({
      objectId: idMap.get(dep.objectId) ?? dep.objectId,
      status: dep.status,
    })),
    steps: authoringSteps,
    notes: [...(source.notes ?? [])],
    playerFacingSummary: source.playerFacingSummary ?? '',
    attachments: (source.attachments ?? []).map(
      (attId) => idMap.get(attId) ?? attId,
    ),
    defaultVisibility: source.defaultVisibility ?? ('dm-only' as const),
  };
  const id = newId();
  const response = await http(objectsPath(campaignId), {
    method: 'POST',
    body: JSON.stringify({
      kind: 'session-plan',
      requestId: newId(),
      data: {
        id,
        campaignId,
        schemaVersion: SCHEMA_VERSION,
        revision: 1,
        title: title || 'Session plan',
        status: 'draft',
        steps,
        dependencies: [],
        authoring,
        createdAt: now,
        updatedAt: now,
      },
    }),
  });
  return response.ok
    ? { ok: true, id }
    : { ok: false, error: response.error ?? 'Failed to create the plan.' };
}

/** POSTs a new object; returns an error message on failure. */
async function postNew(
  campaignId: string,
  kind: EditableKind,
  entity: Entity,
  revisionOf?: (id: string) => number | undefined,
): Promise<string | undefined> {
  const now = new Date().toISOString();
  const response = await http(objectsPath(campaignId), {
    method: 'POST',
    body: JSON.stringify({
      kind: serverKind(kind),
      data: buildData(campaignId, kind, entity, 1, now, now, revisionOf),
      requestId: newId(),
    }),
  });
  return response.ok ? undefined : (response.error ?? 'Failed to create item.');
}

/**
 * Notes to seed from an example: its lore and handouts (already merged into
 * `fixture.notes`, with their audience) plus fallback clue notes when the
 * fixture does not already define structured secrets.
 */
function seedNotes(fixture: CampaignFixtureBundle): {
  notes: CampaignNote[];
  clueNoteIds: Map<string, string>;
} {
  const notes = [...fixture.notes];
  const clueNoteIds = new Map<string, string>();
  if ((fixture.secrets ?? []).length > 0) {
    return { notes, clueNoteIds };
  }
  const clueLine = (clue: CampaignFixtureBundle['clues'][number]) =>
    `- **${clue.title}** (${clue.status}): ${clue.meaning}`;
  const linked = new Set<string>();
  for (const session of fixture.sessions) {
    const clues = fixture.clues.filter((clue) =>
      clue.sessionIds.includes(session.id),
    );
    if (clues.length === 0) continue;
    clues.forEach((clue) => {
      linked.add(clue.id);
      if (!clueNoteIds.has(clue.id)) {
        clueNoteIds.set(clue.id, `clues-${session.id}`);
      }
    });
    notes.push({
      id: `clues-${session.id}`,
      campaignId: fixture.campaignId,
      title: `Clues - Session ${session.number}: ${session.title}`,
      body: clues.map(clueLine).join('\n'),
      anchor: { type: 'campaign' },
      audience: 'none',
      color: 'yellow',
      size: 'small',
      order: 0,
    });
  }
  const rest = fixture.clues.filter((clue) => !linked.has(clue.id));
  if (rest.length > 0) {
    rest.forEach((clue) => {
      clueNoteIds.set(clue.id, 'clues-campaign');
    });
    notes.push({
      id: 'clues-campaign',
      campaignId: fixture.campaignId,
      title: 'Clues',
      body: rest.map(clueLine).join('\n'),
      anchor: { type: 'campaign' },
      audience: 'none',
      color: 'yellow',
      size: 'small',
      order: 0,
    });
  }
  return { notes, clueNoteIds };
}

export interface ObjectRevisionSummary {
  revision: number;
  createdAt: string;
  createdBy: string;
  snapshot?: unknown;
}

export async function fetchObjectRevisions(
  campaignId: string,
  objectId: string,
  kind?: EditableKind,
): Promise<ObjectRevisionSummary[]> {
  const result = await http(
    `/api/campaigns/${encodeURIComponent(campaignId)}/prep/objects/${encodeURIComponent(objectId)}/revisions`,
  );
  if (
    !result.ok ||
    !isRecord(result.body) ||
    !Array.isArray(result.body.revisions)
  ) {
    return [];
  }
  return result.body.revisions.filter(isRecord).map((row) => {
    const revision = num(row.revision, 1);
    const createdAt = str(row.createdAt);
    const createdBy = str(row.createdBy);
    if (isRecord(row.snapshot)) {
      return {
        revision,
        createdAt,
        createdBy,
        snapshot: row.snapshot,
      };
    }
    if (isRecord(row.data)) {
      const data = row.data;
      if (isRecord(data.authoring) || Array.isArray(data.steps)) {
        return {
          revision,
          createdAt,
          createdBy,
          snapshot: contractToAuthoring(
            data as unknown as ContractSessionPlan,
          ) as unknown as Record<string, unknown>,
        };
      }
      if (kind) {
        return {
          revision,
          createdAt,
          createdBy,
          snapshot: entityFromData(
            kind,
            data,
            campaignId,
            objectId,
            str(data.title),
          ) as unknown as Record<string, unknown>,
        };
      }
      return {
        revision,
        createdAt,
        createdBy,
        snapshot: data,
      };
    }
    return {
      revision,
      createdAt,
      createdBy,
    };
  });
}

export async function fetchPinnedObjectIds(
  campaignId: string,
): Promise<string[]> {
  const result = await http(
    `/api/campaigns/${encodeURIComponent(campaignId)}/prep/pins`,
  );
  if (
    !result.ok ||
    !isRecord(result.body) ||
    !Array.isArray(result.body.pinnedObjectIds)
  ) {
    return [];
  }
  return result.body.pinnedObjectIds as string[];
}

export async function toggleObjectPin(
  campaignId: string,
  objectId: string,
  pinned = true,
): Promise<boolean> {
  const result = await http(
    `/api/campaigns/${encodeURIComponent(campaignId)}/prep/objects/${encodeURIComponent(objectId)}/pin`,
    {
      method: 'POST',
      body: JSON.stringify({ pinned }),
    },
  );
  return result.ok;
}
