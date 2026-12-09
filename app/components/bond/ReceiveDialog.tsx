'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ENS_PARENT } from '@/lib/contracts/registrar';
import { shortAddress } from '@/lib/vault/usdc';

const COPIED_MS = 1600;

function CopyRow({ label, value, display, mono }: { label: string; value: string; display: string; mono?: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), COPIED_MS);
  };
  return (
    <button
      onClick={() => void copy()}
      className="w-full flex items-center justify-between gap-3 rounded-2xl bg-gray-50 px-4 py-3.5 text-left hover:bg-gray-100 transition-colors"
    >
      <div className="min-w-0">
        <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-0.5">{copied ? 'Copied!' : label}</p>
        <p className={`text-xs font-semibold text-gray-800 truncate ${mono ? 'font-mono' : ''}`}>{display}</p>
      </div>
      <span className="shrink-0 w-9 h-9 rounded-xl bg-white flex items-center justify-center text-gray-500">
        {copied ? <Check size={16} className="text-emerald-600" /> : <Copy size={16} />}
      </span>
    </button>
  );
}

/**
 * The bond's payable identifiers. `ensLabel` must be the registrar's answer for
 * the CURRENT vault — a stored label can belong to a dissolved bond, and
 * handing that out would send someone's money to the wrong Safe.
 */
export function ReceiveDialog({
  open,
  onOpenChange,
  ensLabel,
  address,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ensLabel: string | null;
  address: `0x${string}` | null;
}) {
  const ensName = ensLabel ? `${ensLabel}.${ENS_PARENT}` : null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100%-2rem)] max-w-sm rounded-3xl">
        <DialogHeader>
          <DialogTitle>Receive USDC</DialogTitle>
          <DialogDescription>
            Anyone can send USDC on World Chain to your shared wallet.{' '}
            {ensName ? 'Use the name or the address.' : 'Use the address below.'} Only USDC is supported.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {ensName ? <CopyRow label="Name" value={ensName} display={ensName} mono /> : null}
          {address ? <CopyRow label="Wallet address" value={address} display={shortAddress(address)} mono /> : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
