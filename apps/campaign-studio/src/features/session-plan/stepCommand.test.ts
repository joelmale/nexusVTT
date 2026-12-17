import { describe, expect, it } from 'vitest';

import { toCommandSelectValue } from './stepCommand';

describe('toCommandSelectValue', () => {
  it('normalizes both command IDs and display labels for all five step commands', () => {
    expect(toCommandSelectValue('open-scene')).toBe('open-scene');
    expect(toCommandSelectValue('Activate scene')).toBe('open-scene');
    expect(toCommandSelectValue('activate-scene')).toBe('open-scene');
    expect(toCommandSelectValue('scene')).toBe('open-scene');

    expect(toCommandSelectValue('deploy-encounter')).toBe('deploy-encounter');
    expect(toCommandSelectValue('Deploy encounter')).toBe('deploy-encounter');
    expect(toCommandSelectValue('encounter')).toBe('deploy-encounter');

    expect(toCommandSelectValue('share-handout')).toBe('share-handout');
    expect(toCommandSelectValue('Share handout')).toBe('share-handout');
    expect(toCommandSelectValue('handout')).toBe('share-handout');

    expect(toCommandSelectValue('reveal-entry')).toBe('reveal-entry');
    expect(toCommandSelectValue('Reveal entry')).toBe('reveal-entry');
    expect(toCommandSelectValue('open-entry')).toBe('reveal-entry');
    expect(toCommandSelectValue('Open note')).toBe('reveal-entry');
    expect(toCommandSelectValue('Opening recap')).toBe('reveal-entry');

    expect(toCommandSelectValue('reminder')).toBe('reminder');
    expect(toCommandSelectValue('Reminder')).toBe('reminder');
    expect(toCommandSelectValue('Decision point')).toBe('reminder');
  });
});
