'use client';

import { useEffect, useState } from 'react';
import { parsePublicAvailability, type PublicAvailability } from '@gitroom/helpers/supdance/public-availability';
import type { SupdancePublicConfig } from '@gitroom/frontend/server/supdance-public-config';

export function usePublicAvailability(initial: Pick<SupdancePublicConfig, 'channels' | 'acceptingCustomers' | 'reason' | 'salesPolicy'>) {
  const [state, setState] = useState<PublicAvailability>(initial);
  const policy = initial.salesPolicy;
  useEffect(() => {
    if (!policy) return;
    let request: AbortController | undefined;
    const closed = parsePublicAvailability(null, policy.environment, policy.setupClosed);
    const refresh = async () => {
      request?.abort();
      if (document.visibilityState === 'hidden') { setState(closed); return; }
      const current = new AbortController();
      request = current;
      try {
        const response = await fetch('/api/public/channel-availability', {
          cache: 'no-store', credentials: 'omit', redirect: 'error',
          signal: AbortSignal.any([current.signal, AbortSignal.timeout(4000)]),
        });
        const result = response.ok ? await response.json() : null;
        if (!current.signal.aborted) setState(parsePublicAvailability(result, policy.environment, policy.setupClosed));
      } catch {
        if (!current.signal.aborted) setState(closed);
      }
    };
    const offline = () => { request?.abort(); setState(closed); };
    void refresh();
    const timer = window.setInterval(refresh, 15_000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', refresh);
    window.addEventListener('online', refresh);
    window.addEventListener('offline', offline);
    return () => {
      clearInterval(timer);
      request?.abort();
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', offline);
    };
  }, [policy]);
  return state;
}
