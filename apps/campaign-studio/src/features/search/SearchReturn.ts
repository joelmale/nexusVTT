import { createContext } from 'react';

export interface SearchReturnState {
  key: string;
  query: string;
  highlight: number;
}

// A single in-memory return point keeps DM queries out of URLs and browser storage.
export const SearchReturn = createContext<{
  current: SearchReturnState | null;
} | null>(null);
