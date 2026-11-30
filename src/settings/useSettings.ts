import { useContext } from 'react';
import { SettingsContext } from './SettingsContext';

export const useSettings = () => {
  const value = useContext(SettingsContext);
  if (!value) {
    throw new Error('useSettings must be used inside SettingsProvider');
  }
  return value;
};
