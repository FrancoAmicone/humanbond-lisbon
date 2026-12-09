'use client';

/**
 * The ONE client-side login gate for every protected route (mounted from each
 * protected segment's layout.tsx). Before this, only /home and /vault checked
 * verification, so /profile, /bond, /marriage and /agent rendered for anyone.
 *
 * This is UX, not security: the server enforces the SIWE session on every API
 * route. The gate only keeps signed-out users off screens that cannot work.
 *
 * - Holds until the persisted auth store has rehydrated, so the empty first
 *   render never redirects.
 * - Verification expires 24h after `verified_at`: one timer fires at that exact
 *   moment, so a long-open session expires too (not only on mount).
 * - `requireWallet`: screens that need the wallet send the user to /home, which
 *   owns the connect step.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { USE_MOCKS } from '@/lib/config';
import { useAuthStore } from '@/state/authStore';

const VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;

const subscribeHydration = (onChange: () => void) => useAuthStore.persist.onFinishHydration(onChange);
const getHydrated = () => useAuthStore.persist.hasHydrated();
const getServerHydrated = () => false;

function useAuthHydrated(): boolean {
  return useSyncExternalStore(subscribeHydration, getHydrated, getServerHydrated);
}

/** Epoch ms when the current verification stops being valid, or null if none. */
function useVerificationExpiry(): number | null {
  return useAuthStore((s) =>
    s.isVerified && s.verificationData ? s.verificationData.verified_at + VERIFICATION_TTL_MS : null,
  );
}

function useIsExpired(expiresAt: number | null): boolean {
  // Lazy init reads the clock once; afterwards a single timer flips the flag.
  const [expiredAt, setExpiredAt] = useState<number | null>(() =>
    expiresAt !== null && Date.now() >= expiresAt ? expiresAt : null,
  );

  useEffect(() => {
    if (expiresAt === null) return;
    const id = setTimeout(() => setExpiredAt(expiresAt), Math.max(0, expiresAt - Date.now()));
    return () => clearTimeout(id);
  }, [expiresAt]);

  return expiresAt === null || expiredAt === expiresAt;
}

export function AuthGate({
  children,
  requireWallet = true,
}: {
  children: React.ReactNode;
  requireWallet?: boolean;
}) {
  if (USE_MOCKS) return <>{children}</>;
  return <LiveAuthGate requireWallet={requireWallet}>{children}</LiveAuthGate>;
}

function LiveAuthGate({ children, requireWallet }: { children: React.ReactNode; requireWallet: boolean }) {
  const router = useRouter();
  const hydrated = useAuthHydrated();
  const expiresAt = useVerificationExpiry();
  const expired = useIsExpired(expiresAt);
  const hasWallet = useAuthStore((s) => s.walletAddress !== null);

  const walletMissing = requireWallet && !hasWallet;
  const allowed = hydrated && !expired && !walletMissing;

  useEffect(() => {
    if (!hydrated) return;
    if (expired) {
      // Drop the stale proof so the landing page asks for a fresh one.
      if (expiresAt !== null) useAuthStore.getState().clearVerification();
      router.replace('/');
      return;
    }
    if (walletMissing) router.replace('/home');
  }, [hydrated, expired, expiresAt, walletMissing, router]);

  return allowed ? <>{children}</> : <div className="min-h-dvh" aria-busy="true" />;
}
