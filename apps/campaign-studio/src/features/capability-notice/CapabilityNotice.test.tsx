import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  CAPABILITY_IDS,
  CAPABILITY_REGISTRY,
  CapabilityNoticeProvider,
  getCapability,
  useCapabilityNotice,
} from './index';

function DemoTrigger() {
  const { notifyCapability } = useCapabilityNotice();
  return (
    <button
      onClick={() => notifyCapability('encounter.deploy.demo')}
      type="button"
    >
      Demo deploy
    </button>
  );
}

function ImplementedTrigger() {
  const { notifyCapability } = useCapabilityNotice();
  return (
    <button
      onClick={() => notifyCapability('session-plan.publish')}
      type="button"
    >
      Publish
    </button>
  );
}

describe('capability registry', () => {
  it('registers only live capabilities with complete metadata and accurate status', () => {
    expect(Object.keys(CAPABILITY_REGISTRY).sort()).toEqual(
      [...CAPABILITY_IDS].sort(),
    );
    for (const id of CAPABILITY_IDS) {
      const capability = getCapability(id);
      expect(capability.id).toBe(id);
      expect(capability.label).not.toBe('');
      if (id === 'encounter.deploy.demo') {
        expect(capability.status).toBe('local-demo');
      } else {
        expect(capability.status).toBe('implemented');
      }
      expect(capability.targetPhase).not.toBe('');
      expect(capability.description).not.toBe('');
    }
  });
});

describe('CapabilityNoticeProvider', () => {
  it('shows Demo only notice for local-demo capabilities', () => {
    render(
      <CapabilityNoticeProvider>
        <DemoTrigger />
      </CapabilityNoticeProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Demo deploy' }));

    expect(screen.getByRole('status')).toHaveTextContent('Deploy encounter');
    expect(screen.getByRole('status')).toHaveTextContent(
      'Demo only: Example campaign',
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Read-only example; no data changed.',
    );
  });

  it('shows implemented status for implemented capabilities', () => {
    render(
      <CapabilityNoticeProvider>
        <ImplementedTrigger />
      </CapabilityNoticeProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));

    expect(screen.getByRole('status')).toHaveTextContent(
      'Publish session plan',
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Implemented: Session plan repository',
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Active in Campaign Studio.',
    );
  });

  it('allows the notice to be dismissed accessibly', () => {
    render(
      <CapabilityNoticeProvider>
        <ImplementedTrigger />
      </CapabilityNoticeProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Dismiss capability notice' }),
    );
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('requires consumers to be inside the provider', () => {
    expect(() => render(<ImplementedTrigger />)).toThrow(
      'useCapabilityNotice must be used within CapabilityNoticeProvider',
    );
  });
});
