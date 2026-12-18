/**
 * App-wide singleton: the mock backend, persisted to localStorage so the demo
 * survives a reload. "Reset demo data" regenerates the seed.
 */
import { useMemo, useSyncExternalStore } from 'react';
import { createBackend } from './backend';
import { createSeed } from './seed';
import type { DbState } from './types';

const STATE_KEY = 'ams-prototype-state-v3';
const SESSION_KEY = 'ams-prototype-session-v1';

function load(): DbState {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (raw) return JSON.parse(raw) as DbState;
  } catch {
    /* corrupted: fall through to a fresh seed */
  }
  return createSeed();
}

export const backend = createBackend(load(), {
  onCommit: (s) => {
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify(s));
    } catch {
      /* storage full: keep running in memory */
    }
  },
});

export function resetDemoData() {
  backend.replaceState(createSeed());
}

// ---- session (stands in for the server-side session cookie) ----
const sessionListeners = new Set<() => void>();
let sessionUserId: string | null = localStorage.getItem(SESSION_KEY);

export function setSession(userId: string | null) {
  sessionUserId = userId;
  if (userId) localStorage.setItem(SESSION_KEY, userId);
  else localStorage.removeItem(SESSION_KEY);
  sessionListeners.forEach((l) => l());
}

export function useSessionUserId() {
  return useSyncExternalStore(
    (l) => {
      sessionListeners.add(l);
      return () => sessionListeners.delete(l);
    },
    () => sessionUserId,
  );
}

/** Re-renders whenever a transaction commits. */
export function useDbState() {
  return useSyncExternalStore(backend.subscribe, backend.getState);
}

/** The API as the signed-in user. Components call it during render; it is synchronous. */
export function useApi() {
  const userId = useSessionUserId();
  useDbState();
  return useMemo(() => (userId ? backend.forUser(userId) : null), [userId]);
}
