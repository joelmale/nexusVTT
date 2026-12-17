import React, { useEffect, useMemo, useState } from 'react';
import BookOpen from 'lucide-react/dist/esm/icons/book-open';
import ExternalLink from 'lucide-react/dist/esm/icons/external-link';

import type { CampaignEntry } from '@nexus/game-contracts';

import { campaignPrepClient } from '@/services/campaignPrepClient';
import type { PanelComponentProps } from '@/services/panelRegistry';
import { getCampaignStudioUrl } from '@/utils/productUrls';
import styles from './CampaignEntryPanel.module.css';

function studioSectionForKind(kind: CampaignEntry['kind'] | undefined): string {
  switch (kind) {
    case 'npc':
      return 'npcs';
    case 'faction':
      return 'factions';
    case 'quest':
      return 'quests';
    case 'location':
      return 'world';
    default:
      return 'notes';
  }
}

function collectLexicalText(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(collectLexicalText);
  if (typeof value !== 'object' || value === null) return [];
  const record = value as Record<string, unknown>;
  if (typeof record.text === 'string') return [record.text];
  return Object.values(record).flatMap(collectLexicalText);
}

export const CampaignEntryPanel: React.FC<PanelComponentProps> = ({ link }) => {
  const requestKey = `${link.campaignId ?? ''}:${link.id}:${link.revision ?? ''}`;
  const [loadState, setLoadState] = useState<{
    requestKey: string;
    entry: CampaignEntry | null;
    error: string | null;
  }>({ requestKey, entry: null, error: null });

  const entry = loadState.requestKey === requestKey ? loadState.entry : null;
  const error = loadState.requestKey === requestKey ? loadState.error : null;

  useEffect(() => {
    let active = true;
    if (!link.campaignId) {
      return () => {
        active = false;
      };
    }

    void campaignPrepClient
      .getCampaignEntry(link.campaignId, link.id, link.revision)
      .then((response) => {
        if (active) {
          setLoadState({
            requestKey,
            entry: response.revision.data,
            error: null,
          });
        }
      })
      .catch((loadError: unknown) => {
        if (active) {
          setLoadState({
            requestKey,
            entry: null,
            error:
              loadError instanceof Error
                ? loadError.message
                : 'Failed to load campaign entry.',
          });
        }
      });

    return () => {
      active = false;
    };
  }, [link.campaignId, link.id, link.revision, requestKey]);

  const content = useMemo(
    () => (entry ? collectLexicalText(entry.content.value).join(' ') : ''),
    [entry],
  );

  const studioLatestHref = useMemo(() => {
    if (!link.campaignId) return undefined;
    const base = getCampaignStudioUrl();
    const section = studioSectionForKind(entry?.kind);
    return `${base}campaigns/${encodeURIComponent(link.campaignId)}/${section}`;
  }, [link.campaignId, entry?.kind]);

  if (!link.campaignId) {
    return (
      <div className={styles.message}>
        This campaign entry is missing its campaign reference.
      </div>
    );
  }

  if (error) {
    return (
      <div className={styles.message} role="alert">
        <p>{error}</p>
        {studioLatestHref && (
          <a
            className={styles.studioLink}
            href={studioLatestHref}
            rel="noopener noreferrer"
            target="_blank"
          >
            View latest in Studio <ExternalLink aria-hidden="true" size={12} />
          </a>
        )}
      </div>
    );
  }

  if (!entry) {
    return <div className={styles.message}>Loading campaign entry...</div>;
  }

  const displayedRevision = link.revision ?? entry.revision;

  return (
    <article className={styles.entry}>
      <header className={styles.header}>
        <BookOpen aria-hidden="true" size={18} />
        <div className={styles.headerBody}>
          <div className={styles.metaRow}>
            <span className={styles.kind}>{entry.kind}</span>
            {link.revision !== undefined && (
              <span className={styles.pinnedBadge}>
                Pinned r{displayedRevision}
              </span>
            )}
            {studioLatestHref && (
              <a
                className={styles.studioLink}
                href={studioLatestHref}
                rel="noopener noreferrer"
                target="_blank"
              >
                View latest in Studio{' '}
                <ExternalLink aria-hidden="true" size={12} />
              </a>
            )}
          </div>
          <h2>{entry.title}</h2>
        </div>
      </header>
      <p className={styles.content}>
        {content || 'This entry has no text content.'}
      </p>
      {entry.tags.length > 0 && (
        <ul aria-label="Campaign entry tags" className={styles.tags}>
          {entry.tags.map((tag) => (
            <li key={tag}>{tag}</li>
          ))}
        </ul>
      )}
    </article>
  );
};
