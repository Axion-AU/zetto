import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';

// Read without the non-null assertion. `expo export --platform web` static-renders every
// route in Node, where these are absent, and createClient throws on an empty URL at import
// time — which failed the whole export rather than the one page that needs a backend.
// Missing config now degrades to the standard local Supabase URL so the export can render,
// and the warning below means any real auth or data call fails visibly instead of silently.
const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.warn(
    '[zetto] EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY are not set. ' +
      'Auth and data calls will fail. Copy .env.example to .env and fill both in for local development.',
  );
}

const resolvedUrl = supabaseUrl || 'http://localhost:54321';
const resolvedKey = supabaseKey || 'public-anon-key';

/**
 * Platform-aware storage adapter.
 *
 * On React Native (iOS / Android) we use AsyncStorage.
 * On web we use localStorage, but guard against the SSR/Node.js phase where
 * `window` is not defined. Expo's static renderer injects a partial
 * `localStorage` stub (via --localstorage-file) that lacks real methods, so
 * `typeof localStorage` alone is not a reliable SSR check — `typeof window`
 * is the correct boundary.
 */
const webStorage = {
  getItem: (key: string): Promise<string | null> => {
    if (typeof window === 'undefined') return Promise.resolve(null);
    return Promise.resolve(localStorage.getItem(key));
  },
  setItem: (key: string, value: string): Promise<void> => {
    if (typeof window !== 'undefined') localStorage.setItem(key, value);
    return Promise.resolve();
  },
  removeItem: (key: string): Promise<void> => {
    if (typeof window !== 'undefined') localStorage.removeItem(key);
    return Promise.resolve();
  },
};

const storage = Platform.OS === 'web' ? webStorage : AsyncStorage;

export const supabase = createClient(resolvedUrl, resolvedKey, {
  auth: {
    storage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});