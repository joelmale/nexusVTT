import type { TableRecord } from './types';

export interface TableAction {
  label: string;
  disabled: boolean;
  /** Tooltip explaining a disabled button. */
  hint?: string;
}

export const canRunTable = (table: TableRecord): boolean =>
  table.role === 'dm' && table.capabilities?.canRunTable !== false;

export const isCoDmTable = (table: TableRecord): boolean =>
  table.role === 'dm' && table.capabilities?.canRunTable === false;

/**
 * The main button for a table, shared by TableCard and ContinueBand so the two
 * never disagree. Owners can open/resume their table; co-DMs prep without
 * driving the live table; players rejoin only while open with a room code.
 */
export const getTableAction = (
  table: TableRecord,
  context: 'card' | 'band',
): TableAction => {
  if (table.role === 'dm') {
    if (table.capabilities?.canRunTable === false) {
      return {
        label: 'Prep only (Owner runs table)',
        disabled: true,
        hint: 'Only the campaign owner can launch or drive the live table.',
      };
    }
    const hasLiveRun = (table.prep?.activeRuns?.length ?? 0) > 0;
    return {
      label: context === 'band' || hasLiveRun ? 'Resume' : 'Open Table',
      disabled: false,
    };
  }
  if (table.status !== 'open' || !table.roomCode) {
    return {
      label: 'Waiting for the DM',
      disabled: true,
      hint: 'The DM has not opened this table yet.',
    };
  }
  return { label: 'Rejoin', disabled: false };
};

export interface PrepBadge {
  kind: 'live' | 'next-planned' | 'recently-edited';
  label: string;
  detail: string;
}

export const getPrepBadges = (table: TableRecord): PrepBadge[] => {
  const prep = table.prep;
  if (!prep) return [];
  const badges: PrepBadge[] = [];
  const runs = prep.activeRuns ?? [];
  if (runs.length > 0) {
    const primary = runs[0];
    const extra = runs.length > 1 ? ` (+${runs.length - 1} more)` : '';
    const planLabel = primary.planTitle ? `${primary.planTitle} · ` : '';
    badges.push({
      kind: 'live',
      label: 'Live now',
      detail: `${planLabel}r${primary.pinnedRevision} · Beat ${primary.currentBeat + 1}${extra}`,
    });
  }
  if (prep.nextPlannedSession) {
    badges.push({
      kind: 'next-planned',
      label: 'Next planned',
      detail: `S${prep.nextPlannedSession.number}: ${prep.nextPlannedSession.title}`,
    });
  }
  const editedTitle = prep.recentlyEditedSession?.title ?? prep.nextSession;
  if (editedTitle) {
    badges.push({
      kind: 'recently-edited',
      label: 'Recently edited',
      detail: editedTitle,
    });
  }
  return badges;
};

const plural = (n: number, unit: string): string =>
  `${n} ${unit}${n === 1 ? '' : 's'}`;

/** "4 NPCs · 2 encounters · Recently edited: The Amber Temple"; empty parts omitted. */
export const getPrepLine = (table: TableRecord): string => {
  const prep = table.prep;
  if (!prep) return '';
  const parts: string[] = [];
  if (prep.npcs > 0) parts.push(plural(prep.npcs, 'NPC'));
  if (prep.encounters > 0) parts.push(plural(prep.encounters, 'encounter'));
  const editedTitle = prep.recentlyEditedSession?.title ?? prep.nextSession;
  if (editedTitle) parts.push(`Recently edited: ${editedTitle}`);
  return parts.join(' · ');
};
