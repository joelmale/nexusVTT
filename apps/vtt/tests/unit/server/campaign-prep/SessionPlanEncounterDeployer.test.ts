import type { SessionPlan } from '@nexus/game-contracts';
import { describe, expect, it, vi } from 'vitest';

import {
  deploymentCommandId,
  SessionPlanEncounterDeployer,
} from '../../../../server/campaign-prep/SessionPlanEncounterDeployer.js';
import { SessionPlanActivationError } from '../../../../server/repositories/CampaignPrepRepository.js';
import type { SessionPlanActivationRecord } from '../../../../server/repositories/base.js';

const CAMPAIGN_ID = '11111111-1111-4111-8111-111111111111';
const ACTIVATION_ID = '22222222-2222-4222-8222-222222222222';
const STEP_ID = '33333333-3333-4333-8333-333333333333';
const ENCOUNTER_ID = '44444444-4444-4444-8444-444444444444';
const SCENE_ID = '55555555-5555-4555-8555-555555555555';
const USER_ID = '66666666-6666-4666-8666-666666666666';

function makeActivation(
  overrides: Partial<SessionPlanActivationRecord> = {},
): SessionPlanActivationRecord {
  return {
    id: ACTIVATION_ID,
    campaignId: CAMPAIGN_ID,
    sessionPlanId: '77777777-7777-4777-8777-777777777777',
    sessionPlanRevision: 1,
    sessionId: '88888888-8888-4888-8888-888888888888',
    status: 'active',
    revision: 1,
    stepStates: {},
    activationCommandId: '99999999-9999-4999-8999-999999999999',
    activatedBy: USER_ID,
    activatedAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function makePlan(
  stepType: 'deploy-encounter' | 'reminder' = 'deploy-encounter',
): SessionPlan {
  return {
    id: '77777777-7777-4777-8777-777777777777',
    sessionId: '88888888-8888-4888-8888-888888888888',
    campaignId: CAMPAIGN_ID,
    title: 'Harbor Run',
    schemaVersion: 1,
    revision: 1,
    status: 'ready',
    dependencies: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    steps: [
      stepType === 'deploy-encounter'
        ? {
            id: STEP_ID,
            title: 'Dock Ambush',
            type: 'deploy-encounter',
            track: 'main',
            estimatedMinutes: 30,
            visibility: 'dm-only',
            encounterRef: {
              id: ENCOUNTER_ID,
              revision: 1,
              kind: 'encounter',
            },
          }
        : {
            id: STEP_ID,
            title: 'Recap',
            type: 'reminder',
            track: 'main',
            estimatedMinutes: 5,
            visibility: 'dm-only',
            text: 'Summarize last session',
          },
    ],
  };
}

function makeRequest() {
  return {
    campaignId: CAMPAIGN_ID,
    activationId: ACTIVATION_ID,
    stepId: STEP_ID,
    principalId: USER_ID,
    sceneId: SCENE_ID,
    anchorPosition: { x: 100, y: 200 },
    hiddenFromPlayers: true,
  };
}

function makeMocks(
  activation: SessionPlanActivationRecord | null = makeActivation(),
  plan: SessionPlan = makePlan(),
) {
  return {
    campaignPrep: {
      getActivation: vi
        .fn()
        .mockResolvedValue(activation ? { activation, plan } : null),
      updateSessionPlanActivationProgress: vi
        .fn()
        .mockImplementation(async (input) =>
          makeActivation({
            revision: input.expectedRevision + 1,
            stepStates: input.stepStates,
          }),
        ),
    },
    commandReceipts: {
      getReceipt: vi.fn().mockResolvedValue(null),
    },
    domainCommands: {
      execute: vi.fn().mockResolvedValue({
        duplicate: false,
        receipt: {
          result: {
            success: true,
            data: { encounterRunId: 'run-new-1' },
          },
        },
      }),
    },
  };
}

describe('deploymentCommandId', () => {
  it('returns a deterministic UUIDv5-shaped id for an activation and step pair', () => {
    const first = deploymentCommandId(ACTIVATION_ID, STEP_ID);
    const second = deploymentCommandId(ACTIVATION_ID, STEP_ID);
    const other = deploymentCommandId(ACTIVATION_ID, SCENE_ID);
    expect(first).toBe(second);
    expect(first).not.toBe(other);
    expect(first).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });
});

describe('SessionPlanEncounterDeployer', () => {
  it('rejects missing activations, inactive activations, and non-encounter steps', async () => {
    const missing = makeMocks(null);
    await expect(
      new SessionPlanEncounterDeployer(missing as never).deploy(makeRequest()),
    ).rejects.toMatchObject({ code: 'not-found' });

    const inactive = makeMocks(makeActivation({ status: 'completed' }));
    await expect(
      new SessionPlanEncounterDeployer(inactive as never).deploy(makeRequest()),
    ).rejects.toMatchObject({ code: 'inactive' });

    const wrongStep = makeMocks(makeActivation(), makePlan('reminder'));
    await expect(
      new SessionPlanEncounterDeployer(wrongStep as never).deploy(
        makeRequest(),
      ),
    ).rejects.toMatchObject({ code: 'invalid-step' });
  });

  it('returns existing runId as duplicate without executing a command', async () => {
    const mocks = makeMocks(
      makeActivation({
        stepStates: {
          [STEP_ID]: { encounterRunId: 'run-existing-1' },
        },
      }),
    );

    const result = await new SessionPlanEncounterDeployer(
      mocks as never,
    ).deploy(makeRequest());

    expect(result).toMatchObject({
      encounterRunId: 'run-existing-1',
      duplicate: true,
    });
    expect(mocks.domainCommands.execute).not.toHaveBeenCalled();
  });

  it('executes DeployEncounter once and records runId on the activation', async () => {
    const mocks = makeMocks();
    const result = await new SessionPlanEncounterDeployer(
      mocks as never,
    ).deploy(makeRequest());

    expect(result.encounterRunId).toBe('run-new-1');
    expect(result.duplicate).toBe(false);
    expect(mocks.domainCommands.execute).toHaveBeenCalledTimes(1);
    expect(
      mocks.campaignPrep.updateSessionPlanActivationProgress,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedRevision: 1,
        stepStates: {
          [STEP_ID]: expect.objectContaining({
            encounterRunId: 'run-new-1',
          }),
        },
      }),
    );
  });

  it('reuses a raced command receipt and retries transient activation conflicts', async () => {
    const mocks = makeMocks();
    mocks.domainCommands.execute.mockRejectedValueOnce(new Error('race'));
    mocks.commandReceipts.getReceipt
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        result: { result: { data: { encounterRunId: 'run-raced-1' } } },
      });
    mocks.campaignPrep.updateSessionPlanActivationProgress
      .mockRejectedValueOnce(
        new SessionPlanActivationError('conflict', 'conflict'),
      )
      .mockResolvedValueOnce(
        makeActivation({
          revision: 2,
          stepStates: { [STEP_ID]: { encounterRunId: 'run-raced-1' } },
        }),
      );

    const result = await new SessionPlanEncounterDeployer(
      mocks as never,
    ).deploy(makeRequest());

    expect(result.encounterRunId).toBe('run-raced-1');
    expect(result.duplicate).toBe(true);
    expect(
      mocks.campaignPrep.updateSessionPlanActivationProgress,
    ).toHaveBeenCalledTimes(2);
  });

  it('propagates rejected domain command results as conflict errors', async () => {
    const mocks = makeMocks();
    mocks.domainCommands.execute.mockResolvedValueOnce({
      duplicate: false,
      receipt: { result: { success: false, error: 'Missing template' } },
    });

    await expect(
      new SessionPlanEncounterDeployer(mocks as never).deploy(makeRequest()),
    ).rejects.toMatchObject({ code: 'conflict', message: 'Missing template' });
  });
});
