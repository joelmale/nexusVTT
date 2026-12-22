export const CAPABILITY_IDS = [
  'campaign.example.seed',
  'session-plan.publish',
  'session-plan.activate',
  'map.pin.create',
  'map.object.link',
  'map.scene.create',
  'encounter.deploy',
  'encounter.deploy.demo',
] as const;

export type CapabilityId = (typeof CAPABILITY_IDS)[number];
export type PrototypeCapabilityStatus =
  'local-demo' | 'planned' | 'disabled' | 'implemented';

export interface PrototypeCapability {
  id: CapabilityId;
  label: string;
  status: PrototypeCapabilityStatus;
  targetPhase: string;
  description: string;
}

export const CAPABILITY_REGISTRY: Record<CapabilityId, PrototypeCapability> = {
  'campaign.example.seed': {
    id: 'campaign.example.seed',
    label: 'Start from this example',
    status: 'implemented',
    targetPhase: 'Full example clone',
    description:
      'Create a new editable campaign seeded from this example. Needs a server-backed build; this one is not connected to a campaign server.',
  },
  'session-plan.publish': {
    id: 'session-plan.publish',
    label: 'Publish session plan',
    status: 'implemented',
    targetPhase: 'Session plan repository',
    description: 'Publish this plan and create a durable session revision.',
  },
  'session-plan.activate': {
    id: 'session-plan.activate',
    label: 'Play in VTT',
    status: 'implemented',
    targetPhase: 'VTT domain command',
    description: 'Open this session in the VTT using a domain command.',
  },
  'map.pin.create': {
    id: 'map.pin.create',
    label: 'Add map pin',
    status: 'implemented',
    targetPhase: 'Campaign map repository',
    description: 'Create a location pin and save its map position.',
  },
  'map.object.link': {
    id: 'map.object.link',
    label: 'Link map object',
    status: 'implemented',
    targetPhase: 'Campaign object links',
    description: 'Link an existing campaign object to this map location.',
  },
  'map.scene.create': {
    id: 'map.scene.create',
    label: 'Create scene',
    status: 'implemented',
    targetPhase: 'Scene template command',
    description: 'Create a VTT scene from the selected map location.',
  },
  'encounter.deploy': {
    id: 'encounter.deploy',
    label: 'Deploy encounter',
    status: 'implemented',
    targetPhase: 'VTT run sheet',
    description:
      'Launch the campaign run sheet in the VTT (Play in VTT on the session plan), then deploy the encounter from its step. Each step deploys once, even after a reconnect.',
  },
  'encounter.deploy.demo': {
    id: 'encounter.deploy.demo',
    label: 'Deploy encounter',
    status: 'local-demo',
    targetPhase: 'Example campaign',
    description:
      'Example campaigns are read-only and are not connected to a VTT. Open a server-backed campaign to deploy encounters.',
  },
};

export function getCapability(id: CapabilityId): PrototypeCapability {
  return CAPABILITY_REGISTRY[id];
}
