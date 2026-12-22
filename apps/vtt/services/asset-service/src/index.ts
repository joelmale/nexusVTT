import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import multer from 'multer';
import crypto from 'crypto';
import {
  createLibraryRouter,
  buildLibraryIndex,
  loadManifestFromDisk,
} from './library';
import type { LibraryIndex } from './library';
import { parseAssetManifest, type AssetManifest } from '../../../shared/types';
import { setupGeneratedMapRoute } from './routes/generatedMap';
import { loadAdminConfig } from './admin/config';
import { AssetMetrics, requireMetricsToken } from './admin/metrics';
import { createAdminRouter } from './admin/router';
import { AdminAssetService } from './admin/service';

export const app = express();
const port = process.env.PORT || 5003;

// Base paths (using fallback to current project for local dev)
const ASSETS_PATH =
  process.env.ASSETS_PATH || path.resolve(__dirname, '../../../static-assets');
const MANIFEST_PATH = path.join(ASSETS_PATH, 'assets', 'manifest.json');

app.use(cors());
app.use(express.json());

// Load manifest
let manifest: AssetManifest | null = null;
export function loadLegacyManifest(): void {
  try {
    if (fs.existsSync(MANIFEST_PATH)) {
      manifest = parseAssetManifest(
        JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf-8')) as unknown,
      );
      console.log(`Loaded manifest with ${manifest.totalAssets || 0} assets.`);
    } else {
      console.warn(`Manifest not found at ${MANIFEST_PATH}`);
    }
  } catch (error) {
    console.error('Failed to load manifest:', error);
  }
}
loadLegacyManifest();

// TMT library (B3): separate manifest-v2.json produced by tools/tmt-ingest/{normalize,derivatives,sync}.mjs.
// Loaded lazily/reloadably so a sync run doesn't require restarting the service.
function resolveLibraryManifestPath(): string {
  return (
    process.env.LIBRARY_MANIFEST_PATH ||
    path.resolve(__dirname, '../../../assets-data/manifests/manifest-v2.json')
  );
}

// Root of the assets-data tree (parent of manifests/), shared by the TMT
// library's content-addressed blobs/derivatives. Derived independently of
// LIBRARY_MANIFEST_PATH (rather than path.dirname'd from it) so an operator
// can point LIBRARY_MANIFEST_PATH at an arbitrary manifest file while still
// serving the default assets-data tree, or vice versa — matching the
// contract doc, which documents these as two separate env vars.
const LIBRARY_DATA_PATH =
  process.env.LIBRARY_DATA_PATH ||
  path.resolve(__dirname, '../../../assets-data');

export const assetMetrics = new AssetMetrics();

// Asset administration (Phase 5). The served library index is manifest-v2.json
// (owned by tools/tmt-ingest) with the admin overlay applied: quarantined and
// deleted assets are excluded, metadata edits applied and admin uploads
// appended. With no overlay the served manifest is manifest-v2.json unchanged.
export const adminAssetService = new AdminAssetService({
  libraryRoot: LIBRARY_DATA_PATH,
  metrics: assetMetrics,
  getConfig: loadAdminConfig,
  reloadFromDisk: () => loadLibraryIndex(),
  publishIndex: () => {
    publishLibraryIndex();
  },
});

let libraryIndex: LibraryIndex | null = null;

function publishLibraryIndex(): boolean {
  const served = adminAssetService.getPublicManifest();
  if (!served) {
    libraryIndex = null;
    assetMetrics.markManifestUnavailable();
    return false;
  }
  libraryIndex = buildLibraryIndex(served);
  assetMetrics.markManifestBuilt();
  return true;
}

function loadLibraryIndex(): { ok: boolean; error?: string } {
  const manifestPath = resolveLibraryManifestPath();
  const loaded = loadManifestFromDisk(manifestPath);
  adminAssetService.setBaseManifest(loaded);
  const stateReadable = adminAssetService.loadStateFromDisk();
  if (!loaded) {
    libraryIndex = null;
    assetMetrics.markManifestUnavailable();
    return {
      ok: false,
      error: `Library manifest not found or invalid at ${manifestPath}`,
    };
  }
  if (!stateReadable || !publishLibraryIndex()) {
    // Fail closed: an unreadable admin overlay must not re-publish
    // quarantined assets, so the library reports unavailable instead.
    libraryIndex = null;
    assetMetrics.markManifestUnavailable();
    return { ok: false, error: 'Asset admin state is unreadable' };
  }
  console.log(
    `Loaded library manifest with ${libraryIndex?.manifest.totalAssets ?? 0} active assets.`,
  );
  return { ok: true };
}
loadLibraryIndex();

const CACHE_MAX_AGE = 86400; // 1 day default

const setCacheHeaders = (
  res: express.Response,
  maxAge: number = CACHE_MAX_AGE,
  immutable: boolean = true,
) => {
  const cacheDirective = immutable
    ? `public, max-age=${maxAge}, immutable`
    : `public, max-age=${maxAge}`;
  res.set({
    'Cache-Control': cacheDirective,
    Vary: 'Accept-Encoding',
  });
};

app.get('/health', (req, res) => {
  res.json({ status: 'ok', uptime: process.uptime() });
});

app.get('/manifest.json', (req, res) => {
  if (!manifest) {
    return res.status(503).json({ error: 'Manifest not loaded' });
  }
  setCacheHeaders(res, 300, false);
  res.json(manifest);
});

app.get('/search', (req, res) => {
  if (!manifest) {
    return res.status(503).json({ error: 'Manifest not loaded' });
  }
  if (typeof req.query.q !== 'string' || req.query.q.trim().length < 2) {
    return res
      .status(400)
      .json({ error: 'Query must be at least 2 characters' });
  }
  const query = req.query.q.trim();
  const lowercaseQuery = query.toLowerCase();
  const results = manifest.assets.filter(
    (asset) =>
      asset.name.toLowerCase().includes(lowercaseQuery) ||
      (asset.tags || []).some((tag: string) =>
        tag.toLowerCase().includes(lowercaseQuery),
      ),
  );
  setCacheHeaders(res, 60, false);
  res.json({ query, results, total: results.length });
});

app.get('/category/:category', (req, res) => {
  if (!manifest) {
    return res.status(503).json({ error: 'Manifest not loaded' });
  }
  const category = req.params.category;
  const page =
    typeof req.query.page === 'string' ? parseInt(req.query.page, 10) || 0 : 0;
  const limit = Math.min(
    typeof req.query.limit === 'string' ? parseInt(req.query.limit, 10) || 20 : 20,
    100,
  );
  let filteredAssets = manifest.assets;
  if (category !== 'all') {
    filteredAssets = manifest.assets.filter(
      (asset) => asset.category === category,
    );
  }
  const start = page * limit;
  const end = start + limit;
  const assets = filteredAssets.slice(start, end);
  setCacheHeaders(res, 300, false);
  res.json({
    category,
    page,
    limit,
    assets,
    hasMore: end < filteredAssets.length,
    total: filteredAssets.length,
  });
});

app.get('/asset/:id', (req, res) => {
  if (!manifest) {
    return res.status(503).json({ error: 'Manifest not loaded' });
  }
  const asset = manifest.assets.find(
    (candidate) => candidate.id === req.params.id,
  );
  if (!asset) {
    return res.status(404).json({ error: 'Asset not found' });
  }
  setCacheHeaders(res, 86400, true);
  res.json(asset);
});

// For thumbnails and assets in a category tree (back-compat)
const ASSET_CATEGORIES = {
  MAPS: 'maps',
  TOKENS: 'tokens',
  PROPS: 'props',
  BACKGROUNDS: 'backgrounds',
  UI: 'ui',
};

// Base-asset files live under ASSETS_PATH/assets/ (same dir as manifest.json),
// and manifest paths are relative to THAT dir: thumbnail "thumbnails/x.webp" →
// ASSETS_PATH/assets/thumbnails/x.webp, fullImage "assets/x.webp" →
// ASSETS_PATH/assets/assets/x.webp. The static mounts must include the extra
// 'assets/' segment or every base thumbnail/image 404s.
const BASE_ASSETS_ROOT = path.join(ASSETS_PATH, 'assets');

Object.values(ASSET_CATEGORIES).forEach((categoryName) => {
  // Serve assets and thumbnails from the shared 'assets' and 'thumbnails' directories.
  // Some categories (maps, tokens) don't have dedicated subfolders, so we fall back to the common folders.
  const assetsDir = path.join(BASE_ASSETS_ROOT, 'assets');
  const thumbsDir = path.join(BASE_ASSETS_ROOT, 'thumbnails');
  app.use(
    `/${categoryName}/assets`,
    (req, res, next) => {
      setCacheHeaders(res);
      next();
    },
    express.static(assetsDir),
  );
  app.use(
    `/${categoryName}/thumbnails`,
    (req, res, next) => {
      setCacheHeaders(res);
      next();
    },
    express.static(thumbsDir),
  );
});

app.use(
  '/assets/tokens/custom',
  (req, res, next) => {
    setCacheHeaders(res);
    next();
  },
  express.static(path.join(ASSETS_PATH, 'tokens', 'custom')),
);

app.use(
  '/assets',
  (req, res, next) => {
    setCacheHeaders(res);
    next();
  },
  // manifest fullImage "assets/x.webp" → /assets/x.webp → BASE_ASSETS_ROOT/assets/x.webp
  express.static(path.join(BASE_ASSETS_ROOT, 'assets')),
);

app.use(
  '/users',
  (req, res, next) => {
    setCacheHeaders(res);
    next();
  },
  express.static(path.join(ASSETS_PATH, 'users')),
);

// TMT library asset files (B3 manifest's thumbnail/fullImage paths are
// relative to assets-data/, a different root than ASSETS_PATH above).
// Content-addressed (hash-named) → safe to cache forever, same as /asset/:id.
app.use(
  '/library-assets',
  (req, res, next) => {
    // Never serve the admin overlay or quarantine area (LIBRARY_DATA_PATH/.admin/).
    // express.static already ignores dotfiles; this rejects any dot-prefixed
    // segment explicitly, including percent-encoded forms, before it runs.
    let decoded: string;
    try {
      decoded = decodeURIComponent(req.path);
    } catch {
      res.status(400).json({ error: 'Bad request' });
      return;
    }
    if (decoded.split(/[\\/]/).some((segment) => segment.startsWith('.'))) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    setCacheHeaders(res, 86400, true);
    next();
  },
  express.static(LIBRARY_DATA_PATH),
);

// Prometheus scrape endpoint (internal network only; bearer-guarded when
// METRICS_AUTH_TOKEN is set, matching the VTT backend's /metrics).
app.get('/metrics', requireMetricsToken, (req, res) => {
  res
    .status(200)
    .type('text/plain; version=0.0.4; charset=utf-8')
    .set('Cache-Control', 'no-store')
    .send(assetMetrics.render());
});

// Internal asset-administration API (called only by control-api). Every
// route requires the separate admin credential (ASSET_ADMIN_SERVICE_SECRET in
// x-nexus-admin-auth, never ASSET_SERVICE_SECRET) and an X-Nexus-Actor header.
app.use(
  '/internal/admin',
  createAdminRouter({
    service: adminAssetService,
    metrics: assetMetrics,
    getConfig: loadAdminConfig,
  }),
);

// User Asset Domain
const upload = multer({
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB per file max
  storage: multer.memoryStorage(),
});

const USER_QUOTA_BYTES = 50 * 1024 * 1024; // 50MB
const ALLOWED_USER_ASSET_EXTENSIONS = new Set([
  '.jpeg',
  '.jpg',
  '.png',
  '.txt',
  '.webp',
]);

interface UserAsset {
  id: string;
  name: string;
  category: string;
  tags: string[];
  fullImage: string;
  thumbnail: string;
  size: number;
  source: 'user';
  /** ISO timestamp; absent on assets created before it was recorded. */
  createdAt?: string;
}

interface UserAssetManifest {
  assets: UserAsset[];
}

function isUserAsset(value: unknown): value is UserAsset {
  if (typeof value !== 'object' || value === null) return false;
  const asset = value as Record<string, unknown>;
  return (
    typeof asset.id === 'string' &&
    typeof asset.name === 'string' &&
    typeof asset.category === 'string' &&
    Array.isArray(asset.tags) &&
    asset.tags.every((tag) => typeof tag === 'string') &&
    typeof asset.fullImage === 'string' &&
    typeof asset.thumbnail === 'string' &&
    typeof asset.size === 'number' &&
    asset.source === 'user'
  );
}

function parseUserAssetManifest(value: unknown): UserAssetManifest {
  if (typeof value !== 'object' || value === null || !('assets' in value)) {
    throw new TypeError('Invalid user asset manifest');
  }
  const assets = (value as { assets?: unknown }).assets;
  if (!Array.isArray(assets) || !assets.every(isUserAsset)) {
    throw new TypeError('Invalid user asset manifest');
  }
  return { assets };
}

function optionalBodyString(body: unknown, key: string): string | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const value = (body as Record<string, unknown>)[key];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function routeParameter(value: string | string[]): string {
  return Array.isArray(value) ? (value[0] ?? '') : value;
}

async function getUserManifest(userId: string): Promise<UserAssetManifest> {
  const manifestPath = path.join(ASSETS_PATH, 'users', userId, 'manifest.json');
  if (fs.existsSync(manifestPath)) {
    return parseUserAssetManifest(
      JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as unknown,
    );
  }
  return { assets: [] };
}

async function saveUserManifest(
  userId: string,
  manifest: UserAssetManifest,
): Promise<void> {
  const dir = path.join(ASSETS_PATH, 'users', userId);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'manifest.json'),
    JSON.stringify(manifest, null, 2),
  );
}

function getDirSize(dirPath: string): number {
  if (!fs.existsSync(dirPath)) return 0;
  const files = fs.readdirSync(dirPath);
  let size = 0;
  for (const file of files) {
    const filePath = path.join(dirPath, file);
    const stat = fs.statSync(filePath);
    if (stat.isDirectory()) {
      size += getDirSize(filePath);
    } else {
      size += stat.size;
    }
  }
  return size;
}

// Auth check: rely on VTT proxy to send a specific header `x-nexus-auth: shared-secret`.
// Runs BEFORE multer on the upload route so unauthenticated requests are
// rejected before any file buffering occurs.
function requireNexusAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const expectedSecret =
    process.env.ASSET_SERVICE_SECRET || 'dev-local-asset-service-secret';
  if (req.headers['x-nexus-auth'] !== expectedSecret) {
    // Drain and discard any request body instead of leaving it unconsumed:
    // avoids the client seeing a socket reset while still streaming a large
    // multipart body, and avoids leaving data buffered on the socket.
    req.resume();
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  next();
}

setupGeneratedMapRoute(
  app,
  requireNexusAuth,
  ASSETS_PATH,
  async (userId, entry) => {
    const manifest = await getUserManifest(userId);
    manifest.assets.push(entry);
    await saveUserManifest(userId, manifest);
  },
);

// TMT library endpoints (B3) — public reads per ADR-0012; /library/reload is
// write-ish (forces a re-read from disk) so it's gated the same way uploads are.
app.use(
  createLibraryRouter(() => libraryIndex, requireNexusAuth, loadLibraryIndex),
);

app.get('/user/:userId/assets', async (req, res) => {
  const userId = routeParameter(req.params.userId);
  if (!/^[a-zA-Z0-9-]+$/.test(userId))
    return res.status(400).json({ error: 'Invalid userId' });
  const manifest = await getUserManifest(userId);
  res.set({
    'Cache-Control': 'private, no-store',
    Vary: 'Accept-Encoding',
  });
  res.json({ assets: manifest.assets });
});

app.post(
  '/user/:userId/upload',
  requireNexusAuth,
  upload.single('file'),
  async (req, res) => {
    const userId = routeParameter(req.params.userId);
    if (!/^[a-zA-Z0-9-]+$/.test(userId)) {
      return res.status(400).json({ error: 'Invalid userId' });
    }

    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    const userDir = path.join(ASSETS_PATH, 'users', userId);
    const currentSize = getDirSize(userDir);

    if (currentSize + req.file.size > USER_QUOTA_BYTES) {
      return res.status(413).json({ error: 'Quota exceeded (50MB max)' });
    }

    const ext = path.extname(req.file.originalname).toLowerCase();
    if (!ALLOWED_USER_ASSET_EXTENSIONS.has(ext)) {
      return res.status(400).json({ error: 'Invalid file type' });
    }

    const assetId = crypto.randomUUID();
    const filename = `${assetId}${ext}`;
    const filePath = path.join(userDir, filename);

    if (!fs.existsSync(userDir)) fs.mkdirSync(userDir, { recursive: true });
    fs.writeFileSync(filePath, req.file.buffer);

    const manifest = await getUserManifest(userId);

    const newAsset: UserAsset = {
      id: assetId,
      name:
        optionalBodyString(req.body as unknown, 'name') ??
        req.file.originalname,
      category: optionalBodyString(req.body as unknown, 'category') ?? 'custom',
      tags: ['custom'],
      fullImage: `users/${userId}/${filename}`,
      thumbnail: `users/${userId}/${filename}`, // No thumbnail generation yet, use full image
      size: req.file.size,
      source: 'user',
      createdAt: new Date().toISOString(),
    };

    manifest.assets.push(newAsset);
    await saveUserManifest(userId, manifest);

    res.json({ asset: newAsset });
  },
);

const MAX_ASSET_NAME_LENGTH = 120;
const MAX_ASSET_TAGS = 20;
const MAX_ASSET_TAG_LENGTH = 40;

/** Validates a PATCH body; returns the cleaned fields or an error message. */
function parseAssetPatch(
  body: unknown,
): { name?: string; tags?: string[] } | { error: string } {
  if (typeof body !== 'object' || body === null) {
    return { error: 'Body must be a JSON object' };
  }
  const input = body as Record<string, unknown>;
  const patch: { name?: string; tags?: string[] } = {};
  if (input.name !== undefined) {
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (!name || name.length > MAX_ASSET_NAME_LENGTH) {
      return { error: `name must be 1-${MAX_ASSET_NAME_LENGTH} characters` };
    }
    patch.name = name;
  }
  if (input.tags !== undefined) {
    if (
      !Array.isArray(input.tags) ||
      input.tags.some((tag) => typeof tag !== 'string')
    ) {
      return { error: 'tags must be an array of strings' };
    }
    const tags = [
      ...new Set(
        (input.tags as string[]).map((tag) => tag.trim()).filter(Boolean),
      ),
    ];
    if (
      tags.length > MAX_ASSET_TAGS ||
      tags.some((tag) => tag.length > MAX_ASSET_TAG_LENGTH)
    ) {
      return {
        error: `tags allow at most ${MAX_ASSET_TAGS} entries of ${MAX_ASSET_TAG_LENGTH} characters`,
      };
    }
    patch.tags = tags;
  }
  if (patch.name === undefined && patch.tags === undefined) {
    return { error: 'Provide name and/or tags' };
  }
  return patch;
}

app.patch('/user/:userId/asset/:assetId', requireNexusAuth, async (req, res) => {
  const userId = routeParameter(req.params.userId);
  const assetId = routeParameter(req.params.assetId);
  if (!/^[a-zA-Z0-9-]+$/.test(userId))
    return res.status(400).json({ error: 'Invalid userId' });

  const patch = parseAssetPatch(req.body as unknown);
  if ('error' in patch) return res.status(400).json({ error: patch.error });

  const manifest = await getUserManifest(userId);
  const asset = manifest.assets.find((entry) => entry.id === assetId);
  if (!asset) return res.status(404).json({ error: 'Asset not found' });

  if (patch.name !== undefined) asset.name = patch.name;
  if (patch.tags !== undefined) asset.tags = patch.tags;
  await saveUserManifest(userId, manifest);

  res.json({ asset });
});

app.delete(
  '/user/:userId/asset/:assetId',
  requireNexusAuth,
  async (req, res) => {
    const userId = routeParameter(req.params.userId);
    const assetId = routeParameter(req.params.assetId);
    if (!/^[a-zA-Z0-9-]+$/.test(userId))
      return res.status(400).json({ error: 'Invalid userId' });

    const manifest = await getUserManifest(userId);
    const assetIndex = manifest.assets.findIndex(
      (asset) => asset.id === assetId,
    );

    if (assetIndex === -1) {
      return res.status(404).json({ error: 'Asset not found' });
    }

    const asset = manifest.assets[assetIndex];
    // Uploads live in the user's folder; generated maps in its generated/
    // subfolder. The manifest records the path, so use it when it stays inside
    // this user's folder.
    const userRoot = path.join(ASSETS_PATH, 'users', userId);
    const recorded = path.resolve(ASSETS_PATH, asset.fullImage);
    const filePath = recorded.startsWith(userRoot + path.sep)
      ? recorded
      : path.join(userRoot, path.basename(asset.fullImage));

    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }

    manifest.assets.splice(assetIndex, 1);
    await saveUserManifest(userId, manifest);

    res.json({ success: true });
  },
);

app.use(
  '/thumbnails',
  (req, res, _next) => {
    setCacheHeaders(res);
    _next();
  },
  // manifest thumbnail "thumbnails/x.webp" → /thumbnails/x.webp → BASE_ASSETS_ROOT/thumbnails/x.webp
  express.static(path.join(BASE_ASSETS_ROOT, 'thumbnails')),
);

// 3-arg catch-all for unmatched routes — must be registered AFTER all routes.
app.use((req: Request, res: Response) => {
  res.status(404).json({
    error: 'Not found',
    availableEndpoints: [
      '/health',
      '/metrics',
      '/manifest.json',
      '/search?q=term',
      '/category/:name',
      '/asset/:id',
      '/assets/:filename',
      '/thumbnails/:filename',
      '/user/:userId/assets',
      '/user/:userId/upload',
      '/user/:userId/asset/:assetId',
      '/library?cursor&limit&q&category&includeRemoved',
      '/library/facets',
      '/library/asset/:id',
      '/library/reload',
      '/library-assets/derivatives/:xx/:hash.webp',
      '/library-assets/blobs/:xx/:hash.:ext',
    ],
  });
});

// 4-arg error handler — must be registered LAST so Express recognizes it as
// an error handler (arity matters to Express's dispatch logic).
app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
  const error = err as { code?: string; message?: string } | undefined;

  if (error?.code === 'LIMIT_FILE_SIZE') {
    res.status(413).json({ error: 'File too large (5MB max per file)' });
    return;
  }

  console.error('Asset service error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

/* istanbul ignore next -- exercised only when run as the main module */
if (require.main === module) {
  app.listen(port, () => {
    console.log(`Asset service listening on port ${port}`);
  });
  // Scheduled integrity reports (ASSET_INTEGRITY_INTERVAL_MS; 0 disables).
  // Started only when run as the main module, so tests never schedule one.
  adminAssetService.scheduleIntegrity();
}
