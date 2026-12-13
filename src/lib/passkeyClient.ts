import {
  browserSupportsWebAuthn,
  platformAuthenticatorIsAvailable,
  startAuthentication,
  startRegistration,
  WebAuthnError,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import { signInWithCustomToken } from 'firebase/auth';
import { auth } from './firebase';
import { buildApiHeaders } from './authHeaders';

/**
 * Passkey sign-in for WorkBenchQ.
 *
 * Flow: fetch options (with a server-signed challenge) → the browser asks for Face ID / Touch ID /
 * Windows Hello / phone QR → the server verifies the signature and returns a Firebase custom
 * token → we sign in to Firebase with it.
 *
 * Options are fetched *before* the user taps, so the WebAuthn call runs inside the tap's user
 * gesture (Safari requires that).
 */

export interface PasskeySupport {
  webauthn: boolean;
  /** Built-in Face ID / Touch ID / Windows Hello. Without it, the browser offers a phone QR code. */
  platformAuthenticator: boolean;
}

export async function detectPasskeySupport(): Promise<PasskeySupport> {
  const webauthn = browserSupportsWebAuthn();
  const platformAuthenticator = webauthn ? await platformAuthenticatorIsAvailable().catch(() => false) : false;
  return { webauthn, platformAuthenticator };
}

async function postJson<T>(path: string, body: unknown, withAuth = false): Promise<T> {
  const headers = withAuth ? await buildApiHeaders() : { 'Content-Type': 'application/json' };
  const res = await fetch(path, { method: 'POST', headers, body: JSON.stringify(body ?? {}) });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status}).`);
  return data;
}

export interface PreparedSignIn {
  kind: 'signin';
  options: PublicKeyCredentialRequestOptionsJSON;
}

export interface PreparedRegistration {
  kind: 'register';
  options: PublicKeyCredentialCreationOptionsJSON;
  displayName: string | null;
  attach: boolean;
}

export async function prepareSignIn(): Promise<PreparedSignIn> {
  const { options } = await postJson<{ options: PublicKeyCredentialRequestOptionsJSON }>(
    '/api/passkey/login/options',
    {},
  );
  return { kind: 'signin', options };
}

/** New account (signed out) or, when signed in, adds this device's passkey to the account. */
export async function prepareRegistration(displayName: string | null): Promise<PreparedRegistration> {
  const attach = Boolean(auth.currentUser);
  const { options } = await postJson<{ options: PublicKeyCredentialCreationOptionsJSON }>(
    '/api/passkey/register/options',
    { displayName },
    attach,
  );
  return { kind: 'register', options, displayName, attach };
}

export async function completeSignIn(prepared: PreparedSignIn, presenceCommitment: string | null): Promise<void> {
  const response = await startAuthentication({ optionsJSON: prepared.options });
  const { customToken } = await postJson<{ customToken: string }>('/api/passkey/login/verify', {
    response,
    presenceCommitment,
  });
  await signInWithCustomToken(auth, customToken);
}

export async function completeRegistration(
  prepared: PreparedRegistration,
  presenceCommitment: string | null,
): Promise<void> {
  const response = await startRegistration({ optionsJSON: prepared.options });
  const result = await postJson<{ customToken?: string }>(
    '/api/passkey/register/verify',
    { response, presenceCommitment, displayName: prepared.displayName },
    prepared.attach,
  );
  if (result.customToken) await signInWithCustomToken(auth, result.customToken);
}

/** Friendly wording for the errors people actually hit. */
export function describePasskeyError(error: unknown): string {
  if (error instanceof WebAuthnError) {
    switch (error.code) {
      case 'ERROR_CEREMONY_ABORTED':
        return 'Cancelled. Tap the button to try again.';
      case 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED':
        return 'This device already has a passkey for your account. Use Sign in instead.';
      case 'ERROR_INVALID_DOMAIN':
      case 'ERROR_INVALID_RP_ID':
        return 'Passkeys are not available on this site address.';
      default:
        break;
    }
  }
  const name = (error as { name?: string } | null)?.name;
  if (name === 'NotAllowedError') return 'Cancelled or timed out. Tap the button to try again.';
  if (name === 'SecurityError') return 'Passkeys are not available on this site address.';
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}

/** SHA-256 hex of the server challenge plus the on-device presence transcript. No images. */
export async function commitPresence(challenge: string, transcript: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(`wb-presence-v1|${challenge}|${JSON.stringify(transcript)}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
