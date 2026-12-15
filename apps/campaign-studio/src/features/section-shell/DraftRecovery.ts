import { createContext } from 'react';
import type { Draft } from './draftUtils';

// Keep pending drafts inside one mounted application. Never write private text to disk.
export const DraftRecovery = createContext<Map<string, Draft> | null>(null);
