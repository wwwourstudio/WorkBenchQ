import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const app = initializeApp(firebaseConfig);
export { firebaseConfig };
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

let dbPromise: Promise<Firestore> | null = null;

/**
 * Loads and initializes the Firebase Firestore SDK strictly on demand,
 * keeping it out of the initial page-load JavaScript bundle.
 */
export function getFirestoreDb(): Promise<Firestore> {
  if (!dbPromise) {
    dbPromise = import('firebase/firestore').then((fs) => {
      fs.setLogLevel('error');
      try {
        return fs.initializeFirestore(
          app,
          { experimentalAutoDetectLongPolling: true },
          firebaseConfig.firestoreDatabaseId,
        );
      } catch {
        return fs.getFirestore(app, firebaseConfig.firestoreDatabaseId);
      }
    });
  }
  return dbPromise;
}
