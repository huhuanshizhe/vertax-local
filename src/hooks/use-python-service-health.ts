"use client";

import { useEffect, useState } from 'react';

import { getPythonServiceHealth, type PythonServiceHealth } from '@/lib/knowledge/python-client';

interface PythonServiceHealthState {
  isHealthy: boolean;
  isLoading: boolean;
  error: string | null;
  health: PythonServiceHealth | null;
}

const POLL_INTERVAL_MS = 30000;

export function usePythonServiceHealth(): PythonServiceHealthState {
  const [state, setState] = useState<PythonServiceHealthState>({
    isHealthy: false,
    isLoading: true,
    error: null,
    health: null,
  });

  useEffect(() => {
    let cancelled = false;

    const loadHealth = async () => {
      try {
        const health = await getPythonServiceHealth();
        if (cancelled) {
          return;
        }

        setState({
          isHealthy: health.status === 'ok' || health.ok === true,
          isLoading: false,
          error: null,
          health,
        });
      } catch (error) {
        if (cancelled) {
          return;
        }

        setState({
          isHealthy: false,
          isLoading: false,
          error: error instanceof Error ? error.message : '本地服务不可用',
          health: null,
        });
      }
    };

    void loadHealth();
    const interval = window.setInterval(() => void loadHealth(), POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, []);

  return state;
}