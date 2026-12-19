import { SearchReturn } from '../search/SearchReturn';
import {
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { resolveEntity } from '@/demo/fixture-registry';
import { CampaignSettingsModal } from '@/features/campaigns/CampaignSettingsModal';
import { useCapabilityNotice } from '@/features/capability-notice';
import { QuickCaptureModal } from '@/features/inbox/QuickCaptureModal';
import { MoodPickerModal, useSyncCampaignMood } from '@/features/moods';
import { PlayerViewBanner, usePlayerView } from '@/features/player-view';
import { PlayerViewProvider } from '@/features/player-view/PlayerViewContext';
import { RelationshipWebModal } from '@/features/relationship-web/RelationshipWebModal';
import { CampaignSearchDialog } from '@/features/search/CampaignSearchDialog';
import { StudioFrame } from '@/features/studio-shell/StudioFrame';

import { SectionContext } from './SectionContext';
import { useBundleStore } from './useBundleStore';

interface SectionRouteProps {
  /** Section name, used for the page context label. */
  title?: string;
  children: ReactNode;
}

/**
 * Wraps a section page in the Studio frame, resolves the campaign bundle for
 * the current route, and renders loading / unavailable states. Children read
 * the bundle with `useSectionBundle()`.
 */
export function SectionRoute(props: SectionRouteProps) {
  return (
    <PlayerViewProvider bannerHoisted>
      <CampaignSection {...props} />
    </PlayerViewProvider>
  );
}

function CampaignSection({ title, children }: SectionRouteProps) {
  const { isPlayerView } = usePlayerView();
  const { notifyCapability } = useCapabilityNotice();
  const navigate = useNavigate();
  const state = useBundleStore();
  const { hash, key } = useLocation();
  const [missingTarget, setMissingTarget] = useState(false);
  const loaded = state.status === 'ready' && state.store.status !== 'loading';
  useEffect(() => {
    setMissingTarget(false);
    if (!loaded || !/^#(secret|inbox|creature|objective)-/.test(hash)) return;
    const target = document.getElementById(hash.slice(1));
    if (!target) {
      setMissingTarget(true);
      return;
    }
    target.tabIndex = -1;
    target.focus();
    target.scrollIntoView?.({ block: 'center' });
  }, [hash, key, loaded]);
  const searchReturn = useContext(SearchReturn);
  const [searchOpen, setSearchOpen] = useState(false);
  useEffect(() => {
    if (isPlayerView) {
      if (searchReturn) searchReturn.current = null;
      setSearchOpen(false);
      setQuickCaptureOpen(false);
      setSettingsOpen(false);
      setRelationshipWebOpen(false);
    } else if (loaded && searchReturn?.current?.key === key) {
      setSearchOpen(true);
    }
  }, [key, loaded, isPlayerView, searchReturn]);
  const [quickCaptureOpen, setQuickCaptureOpen] = useState(false);
  const [moodPickerOpen, setMoodPickerOpen] = useState(false);
  const [relationshipWebOpen, setRelationshipWebOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Ctrl/Cmd+K opens search, Ctrl/Cmd+Shift+N opens quick capture from anywhere in a campaign.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        event.shiftKey &&
        event.key.toLowerCase() === 'n'
      ) {
        event.preventDefault();
        if (!isPlayerView) setQuickCaptureOpen(true);
      } else if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'k'
      ) {
        event.preventDefault();
        if (!isPlayerView) setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isPlayerView]);

  const context = useMemo(
    () =>
      state.status === 'ready'
        ? {
            bundle: state.store.bundle,
            basePath: state.basePath,
            store: state.store,
            exampleSlug: state.exampleSlug,
          }
        : null,
    [state],
  );

  const moodConfig = useMemo(
    () =>
      context
        ? {
            campaignId: context.bundle.catalog.campaign.id,
            campaignMood: context.bundle.catalog.campaign.mood,
            isEditable: context.store.editable,
            onCampaignMoodSaved: context.store.reload,
          }
        : null,
    [context],
  );
  useSyncCampaignMood(moodConfig);

  if (
    state.status === 'loading' ||
    (state.status === 'ready' && state.store.status === 'loading')
  ) {
    return <main aria-busy="true">Loading campaign…</main>;
  }

  if (state.status === 'missing' || !context) {
    const unknownSlug =
      state.status === 'missing' && state.reason === 'unknown-slug';
    return (
      <StudioFrame onCapability={notifyCapability}>
        <main>
          <h1>
            {unknownSlug
              ? 'Example campaign unavailable'
              : 'Campaign unavailable'}
          </h1>
          <p>
            {unknownSlug
              ? 'This fixture is not available in the current build.'
              : ((state.status === 'missing' && state.message) ??
                'This campaign was deleted, is inaccessible, or does not exist.')}
          </p>
        </main>
      </StudioFrame>
    );
  }

  const campaignName = context.bundle.catalog.campaign.name;

  const handleNavigateToEntity = (_kind: string, id: string) => {
    setRelationshipWebOpen(false);
    const href = resolveEntity(context.bundle, id)?.href;
    if (href) navigate(context.basePath + href);
    else setMissingTarget(true);
  };

  return (
    <StudioFrame
      contextLabel={title ? `${campaignName} · ${title}` : campaignName}
      onCapability={notifyCapability}
      onQuickCapture={
        isPlayerView ? undefined : () => setQuickCaptureOpen(true)
      }
      onRelationshipWeb={
        isPlayerView ? undefined : () => setRelationshipWebOpen(true)
      }
      onSearch={isPlayerView ? undefined : () => setSearchOpen(true)}
      onSettings={isPlayerView ? undefined : () => setSettingsOpen(true)}
      onTheme={() => setMoodPickerOpen(true)}
    >
      <SectionContext.Provider value={context}>
        {isPlayerView && <PlayerViewBanner />}
        {context.store.status === 'error' && (
          <div role="alert" style={{ padding: '8px 16px', display: 'flex', gap: '12px', alignItems: 'center' }}>
            <span>
              {context.store.error || 'Could not refresh campaign data.'}
            </span>
            <button onClick={() => void context.store.reload()} type="button">
              Retry
            </button>
          </div>
        )}
        {missingTarget && (
          <p role="status">This record is archived or unavailable.</p>
        )}
        {children}
        <CampaignSearchDialog
          onClose={() => setSearchOpen(false)}
          open={searchOpen}
        />
        <QuickCaptureModal
          isOpen={!isPlayerView && quickCaptureOpen}
          onClose={() => setQuickCaptureOpen(false)}
        />
        <MoodPickerModal
          isOpen={moodPickerOpen}
          onClose={() => setMoodPickerOpen(false)}
        />
        <RelationshipWebModal
          isOpen={relationshipWebOpen}
          onClose={() => setRelationshipWebOpen(false)}
          onNavigateToEntity={handleNavigateToEntity}
        />
        <CampaignSettingsModal
          campaign={context.bundle.catalog.campaign}
          isEditable={context.store.editable}
          onRestored={context.store.reload}
          isOpen={!isPlayerView && settingsOpen}
          onClose={() => setSettingsOpen(false)}
        />
      </SectionContext.Provider>
    </StudioFrame>
  );
}
