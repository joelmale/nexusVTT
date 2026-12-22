import type { CampaignFixtureBundle } from '@/demo/fixture-registry';
import type { UserAsset } from '@/services/assets-api';

export interface AssetUsage {
  kind:
    | 'map'
    | 'location'
    | 'npc'
    | 'scene'
    | 'note'
    | 'handout'
    | 'session';
  id: string;
  title: string;
  /** Section path under the campaign base (omitted for non-navigable scenes). */
  section?: 'maps' | 'world' | 'npcs' | 'notes' | 'sessions';
}

function fileName(path: string | undefined): string {
  return (path ?? '').split('?')[0]!.split('/').pop() ?? '';
}

function pointsAt(
  asset: Pick<UserAsset, 'fullImage'>,
  path: string | undefined,
): boolean {
  const file = fileName(asset.fullImage);
  return Boolean(file) && Boolean(path) && fileName(path) === file;
}

function textMentionsAsset(
  asset: Pick<UserAsset, 'id' | 'fullImage'>,
  text: string | undefined,
): boolean {
  if (!text) return false;
  if (asset.id && text.includes(asset.id)) return true;
  const file = fileName(asset.fullImage);
  return Boolean(file) && text.includes(file);
}

/**
 * Where an asset is used in this campaign across maps, locations, NPC
 * portraits, scene templates, notes, handouts, and session plans.
 */
export function computeAssetUsage(
  bundle: Pick<CampaignFixtureBundle, 'maps' | 'locations'> &
    Partial<
      Pick<
        CampaignFixtureBundle,
        'npcs' | 'sceneTemplates' | 'notes' | 'handouts' | 'sessions'
      >
    >,
  asset: Pick<UserAsset, 'id' | 'fullImage'>,
): AssetUsage[] {
  const usage: AssetUsage[] = [];
  for (const map of bundle.maps) {
    if (
      map.imageAssetRef?.assetId === asset.id ||
      pointsAt(asset, map.imagePath)
    ) {
      usage.push({ kind: 'map', id: map.id, title: map.title, section: 'maps' });
    }
  }
  for (const location of bundle.locations) {
    if (pointsAt(asset, location.imagePath)) {
      usage.push({
        kind: 'location',
        id: location.id,
        title: location.name,
        section: 'world',
      });
    }
  }
  for (const npc of bundle.npcs ?? []) {
    if (pointsAt(asset, npc.portraitUrl)) {
      usage.push({
        kind: 'npc',
        id: npc.id,
        title: npc.name,
        section: 'npcs',
      });
    }
  }
  for (const scene of bundle.sceneTemplates ?? []) {
    if (scene.backgroundAssetRef?.assetId === asset.id) {
      usage.push({
        kind: 'scene',
        id: scene.id,
        title: scene.title,
      });
    }
  }
  for (const note of bundle.notes ?? []) {
    if (textMentionsAsset(asset, note.body)) {
      usage.push({
        kind: 'note',
        id: note.id,
        title: note.title,
        section: 'notes',
      });
    }
  }
  for (const handout of bundle.handouts ?? []) {
    const content = Array.isArray(handout.content)
      ? handout.content.join('\n')
      : '';
    if (textMentionsAsset(asset, content) || textMentionsAsset(asset, handout.summary)) {
      usage.push({
        kind: 'handout',
        id: handout.id,
        title: handout.title,
        section: 'notes',
      });
    }
  }
  for (const session of bundle.sessions ?? []) {
    const plan = session.plan;
    if (!plan) continue;
    const hitAttachment = plan.attachments?.includes(asset.id);
    const hitStep = plan.steps?.some((step) =>
      textMentionsAsset(asset, step.body || step.title),
    );
    if (hitAttachment || hitStep) {
      usage.push({
        kind: 'session',
        id: session.id,
        title: session.title,
        section: 'sessions',
      });
    }
  }
  return usage;
}
