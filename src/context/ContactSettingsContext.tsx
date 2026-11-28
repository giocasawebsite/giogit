import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { ContactSettings } from '../types';
import { contactApi, DEFAULT_CONTACT_SETTINGS } from '../services/contactApi';

interface ContactSettingsContextType {
  settings: ContactSettings;
  loading: boolean;
  error: string | null;
  refreshSettings: () => Promise<void>;
  updateSettingsLocal: (updated: ContactSettings) => void;
}

const ContactSettingsContext = createContext<ContactSettingsContextType>({
  settings: DEFAULT_CONTACT_SETTINGS,
  loading: false,
  error: null,
  refreshSettings: async () => {},
  updateSettingsLocal: () => {},
});

export const ContactSettingsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [settings, setSettings] = useState<ContactSettings>(DEFAULT_CONTACT_SETTINGS);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const refreshSettings = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await contactApi.getSettings();
      setSettings(data);
    } catch (err: any) {
      const message = err?.message || 'Failed to fetch contact settings from server.';
      console.error('[ContactSettingsContext] Error fetching contact settings:', err);
      setError(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshSettings();
  }, [refreshSettings]);

  const updateSettingsLocal = useCallback((updated: ContactSettings) => {
    setSettings(updated);
    setError(null);
  }, []);

  return (
    <ContactSettingsContext.Provider value={{ settings, loading, error, refreshSettings, updateSettingsLocal }}>
      {children}
    </ContactSettingsContext.Provider>
  );
};

export const useContactSettings = () => useContext(ContactSettingsContext);
