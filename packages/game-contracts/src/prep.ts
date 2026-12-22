import { z } from 'zod';
import { EDITIONS } from '@nexus/character-contracts';

import { definitionRefSchema } from './identity.js';

export const campaignEntryKindSchema = z.enum([
  'note',
  'npc',
  'location',
  'faction',
  'quest',
  'lore',
  'clue',
  'session',
  'act',
  'encounter',
  'party-member',
  'homebrew-monster',
  'item',
  'secret',
  'inbox-note',
  'custom-creature',
]);
export type CampaignEntryKind = z.infer<typeof campaignEntryKindSchema>;

export const campaignVisibilitySchema = z.enum(['dm-only', 'players']);
export type CampaignVisibility = z.infer<typeof campaignVisibilitySchema>;

export const campaignObjectStatusSchema = z.enum([
  'draft',
  'ready',
  'archived',
  'retired',
]);
export type CampaignObjectStatus = z.infer<typeof campaignObjectStatusSchema>;

export const encounterHpPolicySchema = z.enum([
  'average',
  'roll-on-deploy',
  'fixed',
]);
export type EncounterHpPolicy = z.infer<typeof encounterHpPolicySchema>;

export const encounterInitiativePolicySchema = z.enum([
  'individual',
  'group',
  'manual',
]);
export type EncounterInitiativePolicy = z.infer<
  typeof encounterInitiativePolicySchema
>;

export const encounterEditionSchema = z.enum(['2014', '2024']);
export type EncounterEdition = z.infer<typeof encounterEditionSchema>;

export const encounterFactionSchema = z.enum(['hostile', 'neutral', 'allied']);
export type EncounterFaction = z.infer<typeof encounterFactionSchema>;

export const encounterCompositionEntrySchema = z
  .object({
    name: z.string().optional(),
    count: z.number().int().positive().default(1),
    monsterKey: z.string().trim().min(1).optional(),
    cr: z.string().trim().min(1).optional(),
    ruleset: z.enum(['2024', '2014', '2014-srd', 'custom']).optional(),
    role: z.string().optional(),
    nonCreature: z.boolean().optional(),
    customName: z.string().optional(),
    faction: encounterFactionSchema.optional(),
    fixedHp: z.number().int().positive().optional(),
  })
  .passthrough();
export type EncounterCompositionEntry = z.infer<
  typeof encounterCompositionEntrySchema
>;

export const encounterParticipantEntrySchema = encounterCompositionEntrySchema;
export type EncounterParticipantEntry = EncounterCompositionEntry;

export const encounterTemplateDataSchema = z
  .object({
    id: z.string().optional(),
    campaignId: z.string().optional(),
    title: z.string().optional(),
    name: z.string().optional(),
    kind: z.string().optional(),
    difficulty: z
      .enum([
        'low',
        'moderate',
        'high',
        'trivial',
        'easy',
        'medium',
        'hard',
        'deadly',
      ])
      .optional(),
    edition: encounterEditionSchema.optional(),
    hpPolicy: encounterHpPolicySchema.optional(),
    initiativePolicy: encounterInitiativePolicySchema.optional(),
    composition: z.array(encounterCompositionEntrySchema).optional(),
    participants: z.array(encounterParticipantEntrySchema).optional(),
    trigger: z.string().optional(),
    intendedUse: z.string().optional(),
    tactics: z.string().optional(),
    rulesetNotes: z.string().optional(),
    locationIds: z.array(z.string()).optional(),
    factionIds: z.array(z.string()).optional(),
    sessionIds: z.array(z.string()).optional(),
    trapDetails: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();
export type EncounterTemplateData = z.infer<typeof encounterTemplateDataSchema>;

export const campaignObjectRevisionRefSchema = z.object({
  target: z.literal('campaign-object'),
  campaignId: z.string().uuid(),
  id: z.string().uuid(),
  revision: z.number().int().positive(),
});

export const definitionObjectRefSchema = z.object({
  target: z.literal('definition'),
  ref: definitionRefSchema,
});

export const rulesEntityObjectRefSchema = z.object({
  target: z.literal('rules-entity'),
  entityType: z.enum(['monster', 'spell', 'item']),
  ruleset: z.enum(EDITIONS),
  slug: z.string().trim().min(1),
  catalogVersion: z.number().int().positive(),
});

export const documentObjectRefSchema = z.object({
  target: z.literal('document'),
  documentId: z.string().min(1),
});

export const assetObjectRefSchema = z.object({
  target: z.literal('asset'),
  assetId: z.string().min(1),
});
export type AssetObjectRef = z.infer<typeof assetObjectRefSchema>;

export const campaignObjectRefSchema = z.discriminatedUnion('target', [
  campaignObjectRevisionRefSchema,
  definitionObjectRefSchema,
  rulesEntityObjectRefSchema,
  documentObjectRefSchema,
  assetObjectRefSchema,
]);
export type CampaignObjectRef = z.infer<typeof campaignObjectRefSchema>;

export function campaignObjectRefKey(reference: CampaignObjectRef): string {
  switch (reference.target) {
    case 'campaign-object':
      return JSON.stringify([
        reference.target,
        reference.campaignId,
        reference.id,
        reference.revision,
      ]);
    case 'definition':
      return JSON.stringify([
        reference.target,
        reference.ref.kind,
        reference.ref.id,
        reference.ref.revision,
      ]);
    case 'rules-entity':
      return JSON.stringify([
        reference.target,
        reference.entityType,
        reference.ruleset,
        reference.slug,
        reference.catalogVersion,
      ]);
    case 'document':
      return JSON.stringify([reference.target, reference.documentId]);
    case 'asset':
      return JSON.stringify([reference.target, reference.assetId]);
  }
}

export const lexicalContentSchema = z.object({
  format: z.literal('lexical'),
  schemaVersion: z.number().int().positive(),
  value: z.unknown(),
});
export type LexicalContent = z.infer<typeof lexicalContentSchema>;

export const campaignEntrySchema = z.object({
  id: z.string().uuid(),
  campaignId: z.string().uuid(),
  schemaVersion: z.number().int().positive(),
  revision: z.number().int().positive(),
  kind: campaignEntryKindSchema,
  title: z.string().trim().min(1),
  visibility: campaignVisibilitySchema,
  content: lexicalContentSchema,
  links: z.array(campaignObjectRefSchema).default([]),
  tags: z.array(z.string().trim().min(1)).default([]),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type CampaignEntry = z.infer<typeof campaignEntrySchema>;

export const sceneTemplateSchema = z.object({
  id: z.string().uuid(),
  campaignId: z.string().uuid(),
  schemaVersion: z.number().int().positive(),
  revision: z.number().int().positive(),
  name: z.string().trim().min(1),
  backgroundAssetRef: assetObjectRefSchema,
  grid: z.object({
    enabled: z.boolean(),
    type: z.enum(['square', 'hex']),
    size: z.number().positive(),
    offsetX: z.number().finite(),
    offsetY: z.number().finite(),
    snapToGrid: z.boolean(),
  }),
  lighting: z.object({
    enabled: z.boolean(),
    globalIllumination: z.boolean(),
    ambientLight: z.number().min(0).max(1),
    darkness: z.number().min(0).max(1),
  }),
  fogPreset: z
    .object({
      mode: z.enum(['off', 'concealed']),
      revealedShapes: z.array(z.unknown()),
    })
    .optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type SceneTemplate = z.infer<typeof sceneTemplateSchema>;

export const mapLayerSchema = z.object({
  id: z.string().min(1),
  label: z.string().trim().min(1),
  visibleByDefault: z.boolean().default(true),
  order: z.number().int().default(0),
});
export type MapLayer = z.infer<typeof mapLayerSchema>;

export const mapPinSchema = z.object({
  id: z.string().min(1),
  label: z.string().trim().min(1),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  icon: z.string().trim().min(1).default('map-pin'),
  color: z.string().trim().optional(),
  visibility: campaignVisibilitySchema.default('players'),
  layerIds: z.array(z.string().min(1)).default([]),
  linkedObjectRefs: z.array(campaignObjectRefSchema).default([]),
  notes: z.string().optional(),
  locationId: z.string().optional(),
  order: z.number().int().optional(),
});
export type MapPin = z.infer<typeof mapPinSchema>;

export const campaignMapDimensionsSchema = z.object({
  width: z.number().positive(),
  height: z.number().positive(),
});
export type CampaignMapDimensions = z.infer<typeof campaignMapDimensionsSchema>;

export const mapSettingsSchema = z.object({
  grid: sceneTemplateSchema.shape.grid.partial({ enabled: true, offsetX: true, offsetY: true }).optional(),
  lighting: sceneTemplateSchema.shape.lighting.partial({ enabled: true, globalIllumination: true }).optional(),
  fogPreset: z.enum(['clear', 'unexplored', 'full', 'custom']).optional(),
});
export type MapSettings = z.infer<typeof mapSettingsSchema>;

export const campaignMapSchema = z.object({
  ...mapSettingsSchema.shape,
  id: z.string().uuid(),
  campaignId: z.string().uuid(),
  schemaVersion: z.number().int().positive(),
  revision: z.number().int().positive(),
  title: z.string().trim().min(1),
  description: z.string().default(''),
  imageAssetRef: assetObjectRefSchema,
  /**
   * Where to load the image from (a path or http(s) URL). The asset ref is the
   * identity used for dependencies and publishing; this is only for display, so
   * a saved map always shows an image. Never image bytes.
   */
  imageUrl: z
    .string()
    .trim()
    .min(1)
    .max(2048)
    .refine((value) => !/^(data|blob|javascript):/i.test(value), {
      message: 'imageUrl must be a path or URL, not inline image data',
    })
    .optional(),
  dimensions: campaignMapDimensionsSchema,
  layers: z.array(mapLayerSchema).default([]),
  pins: z.array(mapPinSchema).default([]),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type CampaignMap = z.infer<typeof campaignMapSchema>;

export const sessionPlanStepTrackSchema = z.enum(['main', 'parallel']);
export type SessionPlanStepTrack = z.infer<typeof sessionPlanStepTrackSchema>;

const sessionPlanStepBaseSchema = z.object({
  id: z.string().uuid(),
  title: z.string().trim().min(1),
  estimatedMinutes: z.number().int().nonnegative(),
  visibility: campaignVisibilitySchema,
  /**
   * 'main'     – part of the sequential session spine; gated by currentStepIndex.
   * 'parallel' – available at any time regardless of progress (quests, handouts,
   *              decision points, lore that can surface during any beat).
   */
  track: sessionPlanStepTrackSchema.default('main'),
});

const encounterDefinitionRefSchema = definitionRefSchema.extend({
  kind: z.literal('encounter'),
});

export const sessionPlanStepSchema = z.discriminatedUnion('type', [
  sessionPlanStepBaseSchema.extend({
    type: z.literal('open-entry'),
    entryRef: campaignObjectRevisionRefSchema,
  }),
  sessionPlanStepBaseSchema.extend({
    type: z.literal('activate-scene'),
    sceneTemplateRef: campaignObjectRevisionRefSchema,
  }),
  sessionPlanStepBaseSchema.extend({
    type: z.literal('deploy-encounter'),
    encounterRef: encounterDefinitionRefSchema,
  }),
  sessionPlanStepBaseSchema.extend({
    type: z.literal('share-handout'),
    // Legacy revisions remain readable but require review before release.
    publicText: z.string().trim().min(1).optional(),
    assetRef: assetObjectRefSchema,
  }),
  sessionPlanStepBaseSchema.extend({
    type: z.literal('reminder'),
    text: z.string().trim().min(1),
  }),
]);
export type SessionPlanStep = z.infer<typeof sessionPlanStepSchema>;

/** Editable Studio inputs, retained on the same versioned prep object as its
 * compiled steps. Published revisions and active runs remain immutable. */
export const sessionPlanAuthoringStepSchema = z.object({
  id: z.string().min(1),
  order: z.number().int().positive(),
  kind: z.enum([
    'recap',
    'scene',
    'note',
    'encounter',
    'handout',
    'choice',
    'closing',
    'reminder',
  ]),
  track: sessionPlanStepTrackSchema,
  title: z.string().trim().min(1),
  durationMinutes: z.number().int().nonnegative(),
  visibility: z.enum(['shared', 'dm-only']),
  objectId: z.string().min(1).optional(),
  body: z.string().optional(),
  sceneTemplateId: z.string().uuid().optional(),
  mapId: z.string().min(1).optional(),
});

export const sessionPlanAuthoringSchema = z.object({
  version: z.literal(1).default(1),
  revision: z.number().int().positive(),
  lastEdited: z.string(),
  estimatedMinutes: z.number().int().nonnegative(),
  readiness: z.array(
    z.object({
      id: z.string().min(1),
      label: z.string(),
      complete: z.boolean(),
    }),
  ),
  dependencies: z.array(
    z.object({
      objectId: z.string().min(1),
      status: z.enum(['ready', 'needs-review']),
    }),
  ),
  steps: z.array(sessionPlanAuthoringStepSchema).min(1),
  notes: z.array(z.string()),
  playerFacingSummary: z.string(),
  attachments: z.array(z.string().min(1)),
  defaultVisibility: z.enum(['shared', 'dm-only']).default('dm-only'),
});
export type SessionPlanAuthoring = z.infer<typeof sessionPlanAuthoringSchema>;

export const sessionPlanSchema = z
  .object({
    id: z.string().uuid(),
    campaignId: z.string().uuid(),
    schemaVersion: z.number().int().positive(),
    revision: z.number().int().positive(),
    title: z.string().trim().min(1),
    status: z.enum(['draft', 'ready', 'retired']),
    steps: z.array(sessionPlanStepSchema).min(1),
    dependencies: z.array(campaignObjectRefSchema).default([]),
    authoring: sessionPlanAuthoringSchema.optional(),
    sessionId: z.string().uuid().optional(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .superRefine((plan, context) => {
    const seenStepIds = new Set<string>();

    plan.steps.forEach((step, index) => {
      if (seenStepIds.has(step.id)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Session plan step IDs must be unique',
          path: ['steps', index, 'id'],
        });
      }
      seenStepIds.add(step.id);
    });
  });
export type SessionPlan = z.infer<typeof sessionPlanSchema>;

export const sessionPlanActivationStatusSchema = z.enum([
  'active',
  'completed',
  'abandoned',
]);
export type SessionPlanActivationStatus = z.infer<
  typeof sessionPlanActivationStatusSchema
>;

export const sessionPlanStepStateSchema = z.object({
  completed: z.boolean().default(false),
  completedAt: z.string().datetime().optional(),
  completedBy: z.string().optional(),
  /** Runtime fact recorded when a deploy-encounter step is deployed. */
  encounterRunId: z.string().uuid().optional(),
  deployedAt: z.string().datetime().optional(),
});
export type SessionPlanStepState = z.infer<typeof sessionPlanStepStateSchema>;

export const sessionPlanActivationSchema = z.object({
  id: z.string().uuid(),
  campaignId: z.string().uuid(),
  sessionPlanId: z.string().uuid(),
  planRevision: z.number().int().positive(),
  sessionId: z.string().min(1),
  currentStepIndex: z.number().int().nonnegative().default(0),
  status: sessionPlanActivationStatusSchema.default('active'),
  stepStates: z
    .record(z.string().uuid(), sessionPlanStepStateSchema)
    .default({}),
  activatedBy: z.string().nullable().optional(),
  requestId: z.string().uuid().nullable().optional(),
  /** Compare-and-swap counter; progress writes must echo the value they saw. */
  revision: z.number().int().positive().default(1),
  completedAt: z.string().datetime().nullable().optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type SessionPlanActivation = z.infer<typeof sessionPlanActivationSchema>;

/** Same-installation backup. Binary assets stay with the asset service. */
export const studioBackupSchema = z.object({
  version: z.literal(1),
  copyId: z.string().uuid(),
  campaign: z.object({
    id: z.string().uuid(),
    name: z.string().min(1),
    description: z.string().nullable(),
    edition: z.string(),
    mode: z.string(),
    mood: z.string().nullable(),
  }),
  objects: z.array(
    z.object({
      id: z.string().uuid(),
      kind: z.union([
        campaignEntryKindSchema,
        z.enum(['session-plan', 'campaign-map', 'scene-template']),
      ]),
      title: z.string(),
      currentRevision: z.number().int().positive(),
      status: campaignObjectStatusSchema,
    }),
  ),
  revisions: z.array(
    z.object({
      objectId: z.string().uuid(),
      revision: z.number().int().positive(),
      schemaVersion: z.number().int().positive(),
      data: z.unknown(),
      dependencyManifest: z.array(campaignObjectRefSchema),
    }),
  ),
  pins: z.array(z.string().uuid()),
});
export const signedStudioBackupSchema = z.object({
  snapshot: studioBackupSchema,
  signature: z.string().regex(/^[a-f0-9]{64}$/),
});
export type StudioBackup = z.infer<typeof studioBackupSchema>;
export const studioOutcomeSchema = z.object({
  requestId: z.string().uuid(),
  activationId: z.string().uuid(),
  text: z.string().trim().min(1).max(4000),
});
