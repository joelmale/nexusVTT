/**
 * @file shared/dashboard.ts
 * @description Wire types for `GET /api/dashboard`, shared by server and client.
 * The endpoint is read-only: it projects `campaigns`, `sessions`, `players`,
 * `characters` and campaign-prep object counts into one per-user summary.
 */

export type DashboardRole = 'dm' | 'player';

export type CampaignDashboardRole = 'owner' | 'co-dm';

export interface TableCapabilities {
  canAuthorPrep: boolean;
  canRunTable: boolean;
  canManageMembers: boolean;
  canDelete: boolean;
}

export interface PlannedSessionSummary {
  id: string;
  number: number;
  title: string;
  plannedDate?: string;
}

export interface EditedSessionSummary {
  id: string;
  title: string;
  updatedAt?: string;
}

export interface ActiveRunSummary {
  activationId: string;
  planId: string;
  planTitle?: string;
  pinnedRevision: number;
  roomCode: string;
  currentBeat: number;
  status: 'active' | 'completed' | 'abandoned';
}

/** `open` = latest session active, `resting` = hibernating, `never` = no session. */
export type TableStatus = 'open' | 'resting' | 'never';

export interface TableRosterEntry {
  userName: string;
  characterName?: string;
  /** `players.isConnected`, only true while the table is open. */
  online: boolean;
}

export interface TablePrepSummary {
  npcs: number;
  encounters: number;
  /** Title of the most recently updated `session` prep object. */
  nextSession?: string;
  nextPlannedSession?: PlannedSessionSummary;
  recentlyEditedSession?: EditedSessionSummary;
  latestPublishedRevision?: number;
  activeRuns?: ActiveRunSummary[];
}

export interface TableSummary {
  id: string;
  name: string;
  description: string | null;
  role: DashboardRole;
  campaignRole?: CampaignDashboardRole;
  capabilities?: TableCapabilities;
  edition?: '2014' | '2024';
  mode?: 'campaign' | 'one-shot';
  dmName: string;
  /** `campaigns.lastRoomCode`. */
  roomCode: string | null;
  status: TableStatus;
  /** ISO timestamp of the newest `sessions.lastActivity`, or null. */
  lastPlayedAt: string | null;
  /** Players of the latest session (the DM is excluded). */
  roster: TableRosterEntry[];
  /** Player role only: the hero this user most recently played here. */
  myCharacterId?: string;
  /** DM / co-DM role only. */
  prep?: TablePrepSummary;
}

export interface HeroSummary {
  id: string;
  name: string;
  /** Raw `characters.data`; the client derives race/class/level from it. */
  data: unknown;
  /** Campaign of the hero's most recent `players.characterId` binding. */
  boundCampaignId: string | null;
  updatedAt: string | null;
}

export interface DashboardLastTable {
  campaignId: string;
  role: DashboardRole;
}

export interface DashboardSummary {
  runs: TableSummary[];
  joined: TableSummary[];
  heroes: HeroSummary[];
  lastTable?: DashboardLastTable;
}
