import React, { useState } from 'react';
import { Fingerprint } from 'lucide-react';
import { completeRegistration, describePasskeyError, prepareRegistration } from '../lib/passkeyClient';

/** Adds a passkey for this device to the signed-in account (e.g. a Google or email account). */
export const AddPasskeyButton: React.FC<{ onMessage: (text: string) => void }> = ({ onMessage }) => {
  const [busy, setBusy] = useState(false);

  const add = async () => {
    setBusy(true);
    try {
      await completeRegistration(await prepareRegistration(null), null);
      onMessage('Passkey added. Next time, sign in with Face ID, fingerprint or your device PIN.');
    } catch (error) {
      onMessage(describePasskeyError(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void add()}
      className="flex items-center gap-1.5 rounded-lg border border-[#FF5516]/40 bg-[#1A0F0A] px-3.5 py-2 text-xs font-medium text-[#FFB08F] transition-colors hover:border-[#FF5516]/70 disabled:opacity-50"
    >
      <Fingerprint className="h-3.5 w-3.5" aria-hidden />
      {busy ? 'Waiting for your device…' : 'Add a passkey for this device'}
    </button>
  );
};
