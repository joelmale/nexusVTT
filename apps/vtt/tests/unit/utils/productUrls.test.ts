import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  buildCampaignStudioUrl,
  getCampaignStudioUrl,
} from '@/utils/productUrls';

describe('productUrls', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('builds a scoped Studio URL for a campaign UUID and section', () => {
    const url = buildCampaignStudioUrl('camp-123', 'notes?tab=inbox');
    expect(url).toContain('/campaigns/camp-123/notes?tab=inbox');
  });

  it('encodes campaignId and strips leading slashes on section', () => {
    const url = buildCampaignStudioUrl('a/b', '/sessions');
    expect(url).toContain('/campaigns/a%2Fb/sessions');
  });

  it('delegates getCampaignStudioUrl(id) and falls back cleanly when omitted', () => {
    expect(getCampaignStudioUrl('camp-42')).toBe(
      buildCampaignStudioUrl('camp-42', 'overview'),
    );
    expect(getCampaignStudioUrl()).not.toContain('/campaigns/');
  });
});
