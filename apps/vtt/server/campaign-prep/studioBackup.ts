import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  campaignEntrySchema,
  campaignMapSchema,
  sceneTemplateSchema,
  sessionPlanSchema,
  signedStudioBackupSchema,
  studioBackupSchema,
  type StudioBackup,
} from '@nexus/game-contracts';

export class BackupError extends Error {}

function signature(snapshot: StudioBackup, owner: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new BackupError('Backup signing is unavailable.');
  return createHmac('sha256', secret)
    .update('studio-backup-v1/' + owner + '/')
    .update(JSON.stringify(snapshot))
    .digest();
}

export function signBackup(input: unknown, owner: string) {
  const snapshot = studioBackupSchema.parse(input);
  const signed = {
    snapshot,
    signature: signature(snapshot, owner).toString('hex'),
  };
  if (Buffer.byteLength(JSON.stringify(signed)) > 9 * 1024 * 1024)
    throw new BackupError('This snapshot exceeds the 9 MiB restore limit.');
  return signed;
}

export function verifyBackup(input: unknown, owner: string) {
  const result = signedStudioBackupSchema.safeParse(input);
  if (
    !result.success ||
    !timingSafeEqual(
      Buffer.from(result.data.signature, 'hex'),
      signature(result.data.snapshot, owner),
    )
  )
    throw new BackupError(
      'Use an unchanged version 1 backup from this account and installation.',
    );
  return result.data.snapshot;
}

export function prepareCopy(snapshot: StudioBackup) {
  const ids = new Map<string, string>([
    [snapshot.campaign.id, snapshot.copyId],
  ]);
  const kinds = new Map(snapshot.objects.map((o) => [o.id, o.kind]));
  for (const obj of snapshot.objects) ids.set(obj.id, randomUUID());
  const mapped = (id: string) => {
    const next = ids.get(id);
    if (!next) throw new BackupError('An object reference is missing.');
    return next;
  };
  function rewrite(value: unknown): unknown {
    if (typeof value === 'string')
      return (
        ids.get(value) ??
        value.replace(/\(ref:([a-f0-9-]+)\)/gi, (match: string, id: string) =>
          ids.has(id) ? '(ref:' + mapped(id) + ')' : match,
        )
      );
    if (Array.isArray(value)) return value.map(rewrite);
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          ids.get(key) ?? key,
          rewrite(item),
        ]),
      );
    return value;
  }
  const revisions = snapshot.revisions.map((row) => {
    const kind = kinds.get(row.objectId);
    const schema =
      kind === 'campaign-map'
        ? campaignMapSchema
        : kind === 'session-plan'
          ? sessionPlanSchema
          : kind === 'scene-template'
            ? sceneTemplateSchema
            : campaignEntrySchema;
    const data = rewrite(row.data);
    const parsed = schema.safeParse(data);
    if (
      !parsed.success ||
      parsed.data.id !== mapped(row.objectId) ||
      parsed.data.campaignId !== snapshot.copyId ||
      ('kind' in parsed.data && parsed.data.kind !== kind) ||
      parsed.data.revision !== row.revision
    )
      throw new BackupError(
        'Invalid revision in backup. No data was restored.',
      );
    return {
      ...row,
      objectId: mapped(row.objectId),
      data,
      dependencyManifest: row.dependencyManifest.map((ref) =>
        ref.target === 'campaign-object'
          ? { ...ref, campaignId: snapshot.copyId, id: mapped(ref.id) }
          : ref,
      ),
    };
  });
  const seen = new Set(
    revisions.map((row) => row.objectId + '/' + row.revision),
  );
  const objects = snapshot.objects.map((obj) => {
    const id = mapped(obj.id);
    if (!seen.has(id + '/' + obj.currentRevision))
      throw new BackupError('A current revision is missing.');
    return { ...obj, id };
  });
  return { objects, revisions, pins: snapshot.pins.map(mapped) };
}
