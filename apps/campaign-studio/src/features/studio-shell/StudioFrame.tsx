import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';

import type { CapabilityId } from '@/features/capability-notice';

import { StudioCampaignRail } from './StudioCampaignRail';
import { useStudioNavigation } from './StudioNavigationContext';
import { StudioTopBar } from './StudioTopBar';
import styles from './StudioFrame.module.css';

interface StudioFrameProps {
  children: ReactNode;
  contextLabel?: string;
  onSearch?: () => void;
  onQuickCapture?: () => void;
  onSettings?: () => void;
  onTheme?: () => void;
  onRelationshipWeb?: () => void;
  onProfile?: () => void;
  onCapability: (capabilityId: CapabilityId) => void;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function StudioFrame({
  children,
  contextLabel,
  onSearch,
  onQuickCapture,
  onSettings,
  onTheme,
  onRelationshipWeb,
  onProfile,
  onCapability,
}: StudioFrameProps) {
  const { expandCampaignRail, isCampaignRailExpanded } = useStudioNavigation();
  const { pathname } = useLocation();
  // Below 820px the rail is hidden; this opens it as a drawer instead.
  const [isNavDrawerOpen, setNavDrawerOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const backgroundRef = useRef<HTMLDivElement | null>(null);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const wasDrawerOpenRef = useRef(false);

  useEffect(() => {
    setNavDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    const background = backgroundRef.current;
    if (background && 'inert' in background) {
      background.inert = isNavDrawerOpen;
    }
    if (!isNavDrawerOpen) {
      if (wasDrawerOpenRef.current) {
        wasDrawerOpenRef.current = false;
        menuButtonRef.current?.focus();
      }
      return undefined;
    }
    wasDrawerOpenRef.current = true;
    const drawer = drawerRef.current;
    if (drawer) {
      const firstFocusable =
        drawer.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
      (firstFocusable ?? drawer).focus();
    }

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setNavDrawerOpen(false);
        return;
      }
      if (event.key === 'Tab' && drawer) {
        const focusables = Array.from(
          drawer.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        ).filter((el) => !el.hasAttribute('disabled'));
        if (focusables.length === 0) {
          event.preventDefault();
          drawer.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isNavDrawerOpen]);

  const compactTopBar = (
    <StudioTopBar
      contextLabel={contextLabel}
      menuButtonRef={menuButtonRef}
      onOpenNavigation={() => setNavDrawerOpen(true)}
      onProfile={onProfile}
      onQuickCapture={onQuickCapture}
      onRelationshipWeb={onRelationshipWeb}
      onRestoreNavigation={expandCampaignRail}
      onSearch={onSearch}
      onSettings={onSettings}
      onTheme={onTheme}
    />
  );

  return (
    <div className={styles.frame}>
      <div
        aria-hidden={isNavDrawerOpen || undefined}
        className={styles.shellContent}
        ref={backgroundRef}
      >
        {isCampaignRailExpanded ? (
          <div className={styles.expandedFrame}>
            <StudioCampaignRail
              onCapability={onCapability}
              onQuickCapture={onQuickCapture}
              onRelationshipWeb={onRelationshipWeb}
              onSearch={onSearch}
              onSettings={onSettings}
              onTheme={onTheme}
            />
            <div className={styles.expandedMain}>
              <div className={styles.mobileTopBar}>{compactTopBar}</div>
              <div className={styles.content}>{children}</div>
            </div>
          </div>
        ) : (
          <>
            {compactTopBar}
            <div className={styles.content}>{children}</div>
          </>
        )}
      </div>
      {isNavDrawerOpen ? (
        <div className={styles.navDrawerLayer}>
          <button
            aria-label="Close campaign navigation"
            className={styles.navDrawerBackdrop}
            onClick={() => setNavDrawerOpen(false)}
            type="button"
          />
          <div
            aria-label="Campaign navigation"
            aria-modal="true"
            className={styles.navDrawer}
            onClick={(event) => {
              if ((event.target as HTMLElement).closest('nav button, nav a')) {
                setNavDrawerOpen(false);
              }
            }}
            ref={drawerRef}
            role="dialog"
            tabIndex={-1}
          >
            <StudioCampaignRail
              onCapability={onCapability}
              onQuickCapture={onQuickCapture}
              onRelationshipWeb={onRelationshipWeb}
              onSearch={onSearch}
              onSettings={onSettings}
              onTheme={onTheme}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
