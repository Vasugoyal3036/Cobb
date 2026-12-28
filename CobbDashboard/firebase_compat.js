const fs = require('fs');
const path = require('path');

let cachedClient = null;

function buildFirebaseConfig() {
  const isLite = String(process.env.APP_EDITION || '').trim().toLowerCase() === 'whatsapp_lite';
  return {
    apiKey: process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY || (isLite ? '' : 'AIzaSyDabxrr3v81IWbRI-u27a2bUa5DOGmDu78'),
    authDomain: process.env.FIREBASE_AUTH_DOMAIN || process.env.VITE_FIREBASE_AUTH_DOMAIN || (isLite ? '' : 'cobb-store.firebaseapp.com'),
    projectId: process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || (isLite ? '' : 'cobb-store'),
    storageBucket: process.env.FIREBASE_STORAGE_BUCKET || process.env.VITE_FIREBASE_STORAGE_BUCKET || (isLite ? '' : 'cobb-store.firebasestorage.app'),
    messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID || process.env.VITE_FIREBASE_MESSAGING_SENDER_ID || (isLite ? '' : '1010797128815'),
    appId: process.env.FIREBASE_APP_ID || process.env.VITE_FIREBASE_APP_ID || (isLite ? '' : '1:1010797128815:web:2adc68eef43a09d004719a'),
  };
}

function getFirebaseClient() {
  if (cachedClient) return cachedClient;

  const serviceAccountPath = path.join(__dirname, 'firebase-admin.json');
  if (fs.existsSync(serviceAccountPath)) {
    const { initializeApp, getApps, cert } = require('firebase-admin/app');
    const { getFirestore, FieldValue } = require('firebase-admin/firestore');
    const { getMessaging } = require('firebase-admin/messaging');

    const serviceAccount = require(serviceAccountPath);
    const app = getApps().length > 0 ? getApps()[0] : initializeApp({ credential: cert(serviceAccount) });
    const db = getFirestore(app);
    let messaging = null;
    try {
      messaging = getMessaging(app);
    } catch (_) {
      messaging = null;
    }

    cachedClient = { db, messaging, FieldValue, mode: 'admin' };
    return cachedClient;
  }

  // Fallback to Firebase Client SDK + Anonymous Auth so Cloud Sync works without firebase-admin.json
  const { initializeApp, getApps } = require('firebase/app');
  const { getAuth, signInAnonymously } = require('firebase/auth');
  const {
    getFirestore,
    collection,
    doc,
    getDoc,
    getDocs,
    setDoc,
    updateDoc,
    deleteDoc,
    onSnapshot,
    query,
    where,
    orderBy,
    limit,
    writeBatch,
    serverTimestamp,
    deleteField,
    increment,
  } = require('firebase/firestore');

  const clientAppName = 'cobb-sync-client';
  const existing = getApps().find((a) => a.name === clientAppName);
  const clientApp = existing || initializeApp(buildFirebaseConfig(), clientAppName);
  const auth = getAuth(clientApp);
  const clientDb = getFirestore(clientApp);

  let authPromise = null;
  function ensureAuth() {
    if (auth.currentUser) return Promise.resolve(auth.currentUser);
    if (!authPromise) {
      authPromise = signInAnonymously(auth)
        .then((cred) => cred.user)
        .catch((err) => {
          authPromise = null;
          throw err;
        });
    }
    return authPromise;
  }

  function wrapDocSnapshot(snap, refWrapper) {
    return {
      exists: snap.exists(),
      id: snap.id,
      data: () => snap.data(),
      ref: refWrapper || wrapDocRef(snap.ref),
    };
  }

  function wrapQuerySnapshot(snap) {
    const wrappedDocs = snap.docs.map((d) => wrapDocSnapshot(d));
    return {
      empty: snap.empty,
      size: snap.size,
      docs: wrappedDocs,
      forEach: (cb) => wrappedDocs.forEach(cb),
      docChanges: () =>
        snap.docChanges().map((ch) => ({
          type: ch.type,
          doc: wrapDocSnapshot(ch.doc),
        })),
    };
  }

  function splitSegments(pathStr) {
    return String(pathStr || '')
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function wrapDocRef(nativeDocRef) {
    const refWrapper = {
      _nativeRef: nativeDocRef,
      id: nativeDocRef.id,
      path: nativeDocRef.path,
      collection(subPath) {
        const segs = splitSegments(subPath);
        return wrapQueryRef(collection(nativeDocRef, ...segs));
      },
      async get() {
        await ensureAuth();
        const snap = await getDoc(nativeDocRef);
        return wrapDocSnapshot(snap, refWrapper);
      },
      async set(data, options) {
        await ensureAuth();
        return options ? setDoc(nativeDocRef, data, options) : setDoc(nativeDocRef, data);
      },
      async update(data) {
        await ensureAuth();
        return updateDoc(nativeDocRef, data);
      },
      async delete() {
        await ensureAuth();
        return deleteDoc(nativeDocRef);
      },
      onSnapshot(onNext, onErr) {
        let active = true;
        let unsub = () => {};
        ensureAuth()
          .then(() => {
            if (!active) return;
            unsub = onSnapshot(
              nativeDocRef,
              (snap) => onNext(wrapDocSnapshot(snap, refWrapper)),
              (err) => {
                if (onErr) onErr(err);
              }
            );
          })
          .catch((err) => {
            if (onErr) onErr(err);
          });
        return () => {
          active = false;
          unsub();
        };
      },
    };
    return refWrapper;
  }

  function wrapQueryRef(nativeRef, isCollection = true) {
    return {
      _nativeRef: nativeRef,
      doc(docId) {
        if (!isCollection) {
          throw new Error('doc() can only be called on a CollectionReference');
        }
        if (!docId) {
          return wrapDocRef(doc(nativeRef));
        }
        const segs = splitSegments(docId);
        return wrapDocRef(doc(nativeRef, ...segs));
      },
      where(field, op, val) {
        return wrapQueryRef(query(nativeRef, where(field, op, val)), false);
      },
      orderBy(field, dir = 'asc') {
        return wrapQueryRef(query(nativeRef, orderBy(field, dir)), false);
      },
      limit(count) {
        return wrapQueryRef(query(nativeRef, limit(count)), false);
      },
      async get() {
        await ensureAuth();
        const snap = await getDocs(nativeRef);
        return wrapQuerySnapshot(snap);
      },
      onSnapshot(onNext, onErr) {
        let active = true;
        let unsub = () => {};
        ensureAuth()
          .then(() => {
            if (!active) return;
            unsub = onSnapshot(
              nativeRef,
              (snap) => onNext(wrapQuerySnapshot(snap)),
              (err) => {
                if (onErr) onErr(err);
              }
            );
          })
          .catch((err) => {
            if (onErr) onErr(err);
          });
        return () => {
          active = false;
          unsub();
        };
      },
    };
  }

  const db = {
    collection(colPath) {
      const segs = splitSegments(colPath);
      return wrapQueryRef(collection(clientDb, ...segs), true);
    },
    doc(docPath) {
      const segs = splitSegments(docPath);
      return wrapDocRef(doc(clientDb, ...segs));
    },
    batch() {
      const b = writeBatch(clientDb);
      return {
        set(docRef, data, options) {
          const nativeRef = docRef._nativeRef || docRef;
          if (options) b.set(nativeRef, data, options);
          else b.set(nativeRef, data);
        },
        update(docRef, data) {
          b.update(docRef._nativeRef || docRef, data);
        },
        delete(docRef) {
          b.delete(docRef._nativeRef || docRef);
        },
        async commit() {
          await ensureAuth();
          return b.commit();
        },
      };
    },
  };

  const FieldValue = {
    serverTimestamp: () => serverTimestamp(),
    delete: () => deleteField(),
    increment: (n) => increment(n),
  };

  cachedClient = { db, messaging: null, FieldValue, mode: 'client', ensureAuth };
  return cachedClient;
}

module.exports = { getFirebaseClient };
