import {
  SearchReturn,
  type SearchReturnState,
} from './features/search/SearchReturn';
import { useRef, useEffect, useState } from 'react';
import { DraftRecovery } from './features/section-shell/DraftRecovery';
import type { Draft } from './features/section-shell/draftUtils';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { CampaignProvider } from './features/campaigns/CampaignProvider';
import { CapabilityNoticeProvider } from './features/capability-notice';
import { MoodProvider } from './features/moods';
import { StudioNavigationProvider } from './features/studio-shell/StudioNavigationProvider';
import { CampaignOverviewRoute } from './routes/CampaignOverviewRoute';
import { CampaignLandingRoute } from './routes/CampaignLandingRoute';
import { CampaignRootRoute } from './routes/CampaignRootRoute';
import { DemoCampaignOverviewRoute } from './routes/DemoCampaignOverviewRoute';
import {
  LEGACY_REDIRECTS,
  SECTION_ROUTES,
  SECTION_ROUTE_PREFIXES,
} from './routes/sectionRoutes';

const basename = import.meta.env.BASE_URL || '/codex-dm/';

function App() {
  const searchReturn = useRef<SearchReturnState | null>(null);
  const [drafts] = useState(() => new Map<string, Draft>());
  useEffect(() => {
    function guard(event: BeforeUnloadEvent) {
      if (!drafts.size) return;
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [drafts]);
  return (
    <BrowserRouter basename={basename}>
      <SearchReturn.Provider value={searchReturn}>
        <DraftRecovery.Provider value={drafts}>
          <CapabilityNoticeProvider>
            <CampaignProvider>
              <StudioNavigationProvider>
                <MoodProvider>
                  <Routes>
                    <Route
                      path="demo/:fixtureSlug"
                      element={<Navigate to="overview" replace />}
                    />
                    <Route path="/" element={<CampaignRootRoute />} />
                    <Route
                      path="campaigns"
                      element={<CampaignLandingRoute />}
                    />
                    <Route
                      path="campaigns/:campaignId/overview"
                      element={<CampaignOverviewRoute />}
                    />
                    <Route
                      path="demo/:fixtureSlug/overview"
                      element={<DemoCampaignOverviewRoute />}
                    />
                    {SECTION_ROUTE_PREFIXES.flatMap((prefix) =>
                      SECTION_ROUTES.map((route) => (
                        <Route
                          key={`${prefix}/${route.path}`}
                          path={`${prefix}/${route.path}`}
                          element={route.element}
                        />
                      )),
                    )}
                    {LEGACY_REDIRECTS.map((redirect) => (
                      <Route
                        key={redirect.from}
                        path={redirect.from}
                        element={<Navigate to={redirect.to} replace />}
                      />
                    ))}

                    <Route
                      path="legacy"
                      element={<Navigate to="/campaigns" replace />}
                    />
                    <Route
                      path="legacy/*"
                      element={<Navigate to="/campaigns" replace />}
                    />
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Routes>
                </MoodProvider>
              </StudioNavigationProvider>
            </CampaignProvider>
          </CapabilityNoticeProvider>
        </DraftRecovery.Provider>
      </SearchReturn.Provider>
    </BrowserRouter>
  );
}

export default App;
