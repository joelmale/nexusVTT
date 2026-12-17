/**
 * Resolves a revealed handout's asset id to a browser-loadable image or text path so
 * Simple Player Mode can show the handout itself, not just its title.
 *
 * The asset service's per-user listing is public and content-addressed image
 * paths are served from the origin root, so players can load the returned
 * path directly. Unsupported formats, or any lookup failure,
 * resolves to undefined and the reveal falls back to a title-only toast.
 */

export type HandoutUrlResolver = (
  ownerUserId: string,
  assetId: string,
  candidateUserIds?: string[],
) => Promise<string | undefined>;

export interface CampaignAssetMetadata {
  url: string;
  width: number;
  height: number;
}

const HANDOUT_PATH = /\.(png|jpe?g|webp|gif|svg|txt)$/i;
const SAFE_USER_ID = /^[a-zA-Z0-9-]+$/;
const LOOKUP_TIMEOUT_MS = 1500;

interface AssetListing {
  assets?: Array<{
    id?: unknown;
    fullImage?: unknown;
    dimensions?: { width?: unknown; height?: unknown };
  }>;
}

function positiveDim(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

export async function resolveCampaignAssetMetadata(
  candidateUserIds: readonly string[],
  assetId: string,
  assetApiUrl: string = process.env.ASSET_API_URL || 'http://localhost:5003',
  fetchImpl: typeof fetch = fetch,
): Promise<CampaignAssetMetadata | undefined> {
  const seen = new Set<string>();
  for (const userId of candidateUserIds) {
    if (!SAFE_USER_ID.test(userId) || seen.has(userId)) continue;
    seen.add(userId);
    try {
      const response = await fetchImpl(
        `${assetApiUrl}/user/${encodeURIComponent(userId)}/assets`,
        { signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) },
      );
      if (!response.ok) continue;
      const listing = (await response.json()) as AssetListing;
      const asset = listing.assets?.find((entry) => entry.id === assetId);
      const fullImage = asset?.fullImage;
      if (typeof fullImage !== 'string' || !HANDOUT_PATH.test(fullImage)) {
        continue;
      }
      return {
        url: `/${fullImage.replace(/^\/+/, '')}`,
        width: positiveDim(asset?.dimensions?.width, 1920),
        height: positiveDim(asset?.dimensions?.height, 1080),
      };
    } catch {
      continue;
    }
  }
  return undefined;
}

export function createHandoutUrlResolver(
  assetApiUrl: string = process.env.ASSET_API_URL || 'http://localhost:5003',
  fetchImpl: typeof fetch = fetch,
): HandoutUrlResolver {
  return async (ownerUserId, assetId, candidateUserIds = []) => {
    const resolved = await resolveCampaignAssetMetadata(
      [ownerUserId, ...candidateUserIds],
      assetId,
      assetApiUrl,
      fetchImpl,
    );
    return resolved?.url;
  };
}
