import { useContext } from 'react';
import { LiveDataContext } from './LiveDataContextInstance.js';

export function useLiveData() {
  return useContext(LiveDataContext);
}
