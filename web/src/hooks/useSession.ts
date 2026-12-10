import { isValidUuid, type SessionInfoDto } from '@clipbridge/shared';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiClientError } from '../api/client.js';

export type SessionState =
  | { status: 'checking' }
  | { status: 'locked'; reasonKey?: string }
  | { status: 'unavailable' }
  | { status: 'authenticated'; session: SessionInfoDto };

const CHANNEL_NAME = 'clipbridge-auth';

function readInitialItemIntent(): string | null {
  const candidate = new URLSearchParams(window.location.search).get('item');
  return candidate && isValidUuid(candidate) ? candidate : null;
}

function broadcastLogout(): void {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(CHANNEL_NAME);
  channel.postMessage({ type: 'logout' });
  channel.close();
}

function useSessionEffects(probe: () => Promise<void>, onRemoteLogout: () => void): void {
  useEffect(() => {
    void probe();
  }, [probe]);

  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) void probe();
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, [probe]);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = (event: MessageEvent<{ type?: string }>) => {
      if (event.data?.type === 'logout') onRemoteLogout();
    };
    return () => channel.close();
  }, [onRemoteLogout]);
}

function useSessionActions(setState: (next: SessionState) => void) {
  const probe = useCallback(async () => {
    try {
      setState({ status: 'authenticated', session: await api.getSession() });
    } catch (err) {
      const isUnauth = err instanceof ApiClientError && err.status === 401;
      setState(isUnauth ? { status: 'locked' } : { status: 'unavailable' });
    }
  }, [setState]);

  const handleUnauthorised = useCallback(() => {
    setState({ status: 'locked', reasonKey: 'errors.unauthorised' });
  }, [setState]);

  const endSession = useCallback(
    async (action: () => Promise<void>) => {
      try {
        await action();
      } finally {
        broadcastLogout();
        setState({ status: 'locked' });
      }
    },
    [setState],
  );

  return { probe, handleUnauthorised, endSession };
}

export function useSession() {
  const [state, setState] = useState<SessionState>({ status: 'checking' });
  const [pendingItemId, setPendingItemId] = useState<string | null>(readInitialItemIntent);
  const { probe, handleUnauthorised, endSession } = useSessionActions(setState);

  useSessionEffects(probe, handleUnauthorised);

  return {
    state,
    pendingItemId,
    clearPendingItemId: () => setPendingItemId(null),
    probe,
    markAuthenticated: (session: SessionInfoDto) => setState({ status: 'authenticated', session }),
    handleUnauthorised,
    logout: () => endSession(api.logout),
    revokeAll: () => endSession(api.revokeAll),
  };
}
