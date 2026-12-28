import { initializeApp } from 'firebase/app';
import { getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, addDoc, serverTimestamp } from 'firebase/firestore';
import { getRuntimeConfig, isLiteEdition } from './edition';

const runtimeCfg = getRuntimeConfig();
const hasRuntimeFb = Boolean(runtimeCfg.firebase && typeof runtimeCfg.firebase === 'object');
const runtimeFb = hasRuntimeFb ? runtimeCfg.firebase : {};
const IS_BUILD_LITE = import.meta.env.VITE_APP_EDITION === 'whatsapp_lite';
const liteMode = IS_BUILD_LITE || isLiteEdition();

// Firebase configuration - loaded from runtime-config.js first, then Vite env vars.
// In whatsapp_lite mode (or when runtime-config defines firebase), never fall back to cobb-store.
const firebaseConfig = {
  apiKey: hasRuntimeFb ? (runtimeFb.apiKey || '') : (IS_BUILD_LITE ? '' : (import.meta.env.VITE_FIREBASE_API_KEY || (liteMode ? '' : 'AIzaSyDabxrr3v81IWbRI-u27a2bUa5DOGmDu78'))),
  authDomain: hasRuntimeFb ? (runtimeFb.authDomain || '') : (IS_BUILD_LITE ? '' : (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || (liteMode ? '' : 'cobb-store.firebaseapp.com'))),
  projectId: hasRuntimeFb ? (runtimeFb.projectId || '') : (IS_BUILD_LITE ? '' : (import.meta.env.VITE_FIREBASE_PROJECT_ID || (liteMode ? '' : 'cobb-store'))),
  storageBucket: hasRuntimeFb ? (runtimeFb.storageBucket || '') : (IS_BUILD_LITE ? '' : (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || (liteMode ? '' : 'cobb-store.firebasestorage.app'))),
  messagingSenderId: hasRuntimeFb ? (runtimeFb.messagingSenderId || '') : (IS_BUILD_LITE ? '' : (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || (liteMode ? '' : '1010797128815'))),
  appId: hasRuntimeFb ? (runtimeFb.appId || '') : (IS_BUILD_LITE ? '' : (import.meta.env.VITE_FIREBASE_APP_ID || (liteMode ? '' : '1:1010797128815:web:2adc68eef43a09d004719a'))),
  measurementId: hasRuntimeFb ? (runtimeFb.measurementId || '') : (IS_BUILD_LITE ? '' : (import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || (liteMode ? '' : 'G-5F78Z1WTRV')))
};

// Firebase is active if projectId and apiKey are present
export const hasConfig = Boolean(firebaseConfig.projectId && firebaseConfig.apiKey);

let app;
let firestoreDb = null;
let firebaseStorage = null;
export let authPromise = Promise.resolve();

if (hasConfig) {
  try {
    app = initializeApp(firebaseConfig);
    // Initialize Firestore with offline persistence
    firestoreDb = initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
    });
    authPromise = import('firebase/auth').then(({ getAuth, signInAnonymously }) => {
       const auth = getAuth(app);
       return signInAnonymously(auth).then(() => console.log('Firebase Anonymous Auth successful.')).catch(e => console.error('Anonymous Auth Failed:', e));
    });
    console.log('Firebase initialized successfully with offline persistence.');
  } catch (error) {
    console.error('Error initializing Firebase:', error);
  }
} else {
  console.log('Firebase not configured. Running in local-only mode - phone access requires a tunnel link.');
}

export const db = firestoreDb;

// Lazy-loaded Firebase Storage instance to keep initial bundle ultra-lightweight
export const getFirebaseStorage = async () => {
  if (firebaseStorage) return firebaseStorage;
  if (!app) return null;
  const { getStorage } = await import('firebase/storage');
  firebaseStorage = getStorage(app);
  return firebaseStorage;
};
export const storage = null; // Deprecated static export

// Queue WhatsApp message to Firestore if online, or local array if offline.
export const queueWhatsAppMessage = async (phone, message) => {
  if (hasConfig && db) {
    try {
      await addDoc(collection(db, 'whatsapp_queue'), {
        phone,
        message,
        status: 'pending',
        timestamp: serverTimestamp()
      });
      return true;
    } catch (e) {
      console.error("Error queueing message to Firebase", e);
      return false;
    }
  }
  return false;
};
