import { Navigate, useLocation } from 'react-router-dom';

import { useCampaignContext } from '@/features/campaigns/CampaignContext';

export function CampaignRootRoute() {
  const { campaigns, lastValidCampaignId, state } = useCampaignContext();
  const location = useLocation();

  if (state === 'loading') {
    return <main aria-busy="true">Loading campaigns…</main>;
  }
  if (state !== 'ready' || campaigns.length === 0) {
    const base = import.meta.env.BASE_URL.replace(/\/$/, '');
    const attempted = `${base}${location.pathname}${location.search}${location.hash}`;
    const search =
      state === 'authentication-required' && attempted
        ? `?returnTo=${encodeURIComponent(attempted)}`
        : '';
    return <Navigate replace to={`/campaigns${search}`} />;
  }

  const campaignId = campaigns.some(
    (campaign) => campaign.id === lastValidCampaignId,
  )
    ? lastValidCampaignId
    : campaigns[0]?.id;

  return campaignId ? (
    <Navigate
      replace
      to={`/campaigns/${encodeURIComponent(campaignId)}/overview`}
    />
  ) : (
    <Navigate replace to="/campaigns" />
  );
}
