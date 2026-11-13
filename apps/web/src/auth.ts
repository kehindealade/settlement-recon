import { useSyncExternalStore } from 'react';

function read() {
  try {
    return localStorage.getItem('apiKey');
  } catch {
    return null;
  }
}

let apiKey = read();
const listeners = new Set<() => void>();

function save(next: string | null) {
  apiKey = next;
  try {
    if (next) localStorage.setItem('apiKey', next);
    else localStorage.removeItem('apiKey');
  } catch {
    return;
  } finally {
    listeners.forEach((listener) => listener());
  }
}

export const auth = {
  get apiKey() {
    return apiKey;
  },
  signIn: (key: string) => save(key),
  signOut: () => save(null),
};

export function useAuth() {
  const key = useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, () => apiKey);
  return { signedIn: key !== null };
}
