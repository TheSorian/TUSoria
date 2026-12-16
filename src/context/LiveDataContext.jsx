import React, { useEffect, useState, useRef, useCallback } from 'react';
import { getAllLiveBuses, fetchStopETAs } from '../services/avanzaApi';
import { INITIAL_LIVE_DATA_STATE, LiveDataContext } from './LiveDataContextInstance.js';
import {
  DEAD_THRESHOLD_MS,
  ETA_CACHE_TTL_MS,
  INITIAL_POLL_MS,
  STALE_THRESHOLD_MS,
  nextLivePollDelay,
  shouldPollLiveData
} from './liveDataPolicy.js';

function getVisibilityState() {
  return typeof document === 'undefined' ? 'visible' : document.visibilityState;
}

function isBrowserOnline() {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

function makeAbortError() {
  const error = new Error('La consulta de datos en vivo se ha cancelado.');
  error.name = 'AbortError';
  return error;
}

export function LiveDataProvider({ children, enabled = true }) {
  const [state, setState] = useState(INITIAL_LIVE_DATA_STATE);
  const stateRef = useRef(state);
  const etasCacheRef = useRef({});
  const pendingEtasRef = useRef({});

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    if (!enabled) {
      setState(previous => ({
        ...previous,
        isLoading: false,
        error: null,
        isStale: true,
        isDead: true
      }));
      return undefined;
    }

    let active = true;
    let timerId = null;
    let requestController = null;
    let requestInFlight = false;
    let currentDelay = INITIAL_POLL_MS;

    const isRunnable = () => shouldPollLiveData(enabled, getVisibilityState(), isBrowserOnline());
    const clearScheduledPoll = () => {
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
    };

    const markPaused = () => {
      if (!active) return;
      setState(previous => ({
        ...previous,
        isLoading: false,
        error: null,
        isStale: true,
        isDead: true
      }));
    };

    const schedulePoll = (delay) => {
      clearScheduledPoll();
      if (!active) return;
      if (!isRunnable()) {
        markPaused();
        return;
      }
      timerId = setTimeout(() => {
        timerId = null;
        void poll();
      }, delay);
    };

    const poll = async () => {
      if (!active || requestInFlight) return;
      if (!isRunnable()) {
        markPaused();
        return;
      }

      requestInFlight = true;
      const controller = new AbortController();
      requestController = controller;
      setState(previous => ({ ...previous, isLoading: true }));

      try {
        const buses = await getAllLiveBuses({ signal: controller.signal });
        if (!active || controller.signal.aborted) throw makeAbortError();

        currentDelay = nextLivePollDelay(currentDelay, true);
        setState(previous => ({
          ...previous,
          liveBuses: buses,
          lastUpdated: Date.now(),
          isLoading: false,
          error: null,
          isStale: false,
          isDead: false
        }));
      } catch (error) {
        if (!active || error?.name === 'AbortError') return;

        currentDelay = nextLivePollDelay(currentDelay, false);
        const timeSinceUpdate = Date.now() - stateRef.current.lastUpdated;
        setState(previous => ({
          ...previous,
          isLoading: false,
          error,
          isStale: timeSinceUpdate > STALE_THRESHOLD_MS,
          isDead: !previous.lastUpdated || timeSinceUpdate > DEAD_THRESHOLD_MS
        }));
      } finally {
        requestInFlight = false;
        if (requestController === controller) requestController = null;
        if (active) {
          if (isRunnable()) schedulePoll(currentDelay);
          else if (isBrowserOnline()) markPaused();
        }
      }
    };

    const handleVisibilityChange = () => {
      if (getVisibilityState() === 'hidden') {
        clearScheduledPoll();
        requestController?.abort();
        markPaused();
      } else {
        void poll();
      }
    };

    const handleOffline = () => {
      clearScheduledPoll();
      requestController?.abort();
      if (!active) return;
      const timeSinceUpdate = Date.now() - stateRef.current.lastUpdated;
      setState(previous => ({
        ...previous,
        isLoading: false,
        error: new Error('Sin conexión a Internet. Se reintentará al recuperar la conexión.'),
        isStale: true,
        isDead: !previous.lastUpdated || timeSinceUpdate > DEAD_THRESHOLD_MS
      }));
    };

    const handleOnline = () => {
      void poll();
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('offline', handleOffline);
      window.addEventListener('online', handleOnline);
    }

    if (isRunnable()) void poll();
    else if (isBrowserOnline()) markPaused();
    else handleOffline();

    return () => {
      active = false;
      clearScheduledPoll();
      requestController?.abort();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('offline', handleOffline);
        window.removeEventListener('online', handleOnline);
      }
    };
  }, [enabled]);

  const getStopETAs = useCallback(async (stopId) => {
    const key = String(stopId);
    const now = Date.now();
    const cached = etasCacheRef.current[key];
    if (cached && now - cached.timestamp < ETA_CACHE_TTL_MS) return cached.data;
    if (pendingEtasRef.current[key]) return pendingEtasRef.current[key];

    const fetchPromise = (async () => {
      try {
        const timeSinceLastUpdate = Date.now() - stateRef.current.lastUpdated;
        const liveSnapshot = timeSinceLastUpdate > DEAD_THRESHOLD_MS ? [] : stateRef.current.liveBuses;
        const data = await fetchStopETAs(key, { liveBuses: liveSnapshot });
        etasCacheRef.current[key] = { data, timestamp: Date.now() };
        return data;
      } catch (error) {
        console.warn(`[LiveDataContext] Failed to fetch ETAs for stop ${key}:`, error);
        return [];
      } finally {
        delete pendingEtasRef.current[key];
      }
    })();

    pendingEtasRef.current[key] = fetchPromise;
    return fetchPromise;
  }, []);

  return (
    <LiveDataContext.Provider value={{ ...state, getStopETAs }}>
      {children}
    </LiveDataContext.Provider>
  );
}
