/**
 * One firebase-admin app for the whole server (passkeys, payments, Kernels of Truth), so the
 * credentials chain, token refresh and Firestore connection pool are set up once, not per feature.
 */
import type { App } from 'firebase-admin/app';
import type { Firestore } from 'firebase-admin/firestore';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };

const APP_NAME = 'workbench-admin';
let appPromise: Promise<App> | null = null;

export function getAdminProjectId(): string {
  return (process.env.FIREBASE_PROJECT_ID?.trim() || firebaseConfig.projectId).trim();
}

export function getAdminApp(): Promise<App> {
  if (!appPromise) {
    appPromise = (async () => {
      const { initializeApp, getApps, applicationDefault } = await import('firebase-admin/app');
      return (
        getApps().find((a) => a.name === APP_NAME) ??
        initializeApp({ credential: applicationDefault(), projectId: getAdminProjectId() }, APP_NAME)
      );
    })().catch((error: unknown) => {
      appPromise = null;
      throw error;
    });
  }
  return appPromise;
}

export async function getAdminFirestore(): Promise<Firestore> {
  const [app, { getFirestore }] = await Promise.all([getAdminApp(), import('firebase-admin/firestore')]);
  return getFirestore(app, firebaseConfig.firestoreDatabaseId);
}
