const value = (input: string | undefined): string => input?.trim() ?? '';

export const firebaseConfiguration = {
  apiKey: value(import.meta.env.VITE_FIREBASE_API_KEY),
  authDomain: value(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN),
  projectId: value(import.meta.env.VITE_FIREBASE_PROJECT_ID),
  appId: value(import.meta.env.VITE_FIREBASE_APP_ID),
};

export const useFirebaseEmulators = import.meta.env.VITE_FIREBASE_USE_EMULATORS === 'true';
export const guestAuthEnabled = import.meta.env.VITE_FIREBASE_GUEST_AUTH_ENABLED === 'true';
export const googleAuthEnabled = import.meta.env.VITE_FIREBASE_GOOGLE_AUTH_ENABLED === 'true';
export const firebaseConfigured = Object.values(firebaseConfiguration).every(Boolean) &&
  (!useFirebaseEmulators || firebaseConfiguration.projectId.startsWith('demo-'));
export const onlineAuthAvailable = firebaseConfigured && (guestAuthEnabled || googleAuthEnabled);
