import { createContext } from 'react';

export const INITIAL_LIVE_DATA_STATE = {
  liveBuses: [],
  lastUpdated: 0,
  isLoading: false,
  error: null,
  isStale: true,
  isDead: true
};

export const LiveDataContext = createContext({
  ...INITIAL_LIVE_DATA_STATE,
  getStopETAs: async () => []
});
