import { NextResponse } from 'next/server';
import { verifySiweMessage, type MiniAppWalletAuthSuccessPayload } from '@worldcoin/minikit-js';
import { getAddress, isAddress, isAddressEqual } from 'viem';
import { cookieSecure, createSession, readCookie } from '@/lib/server/session';
import { SIWE_NONCE_COOKIE, SIWE_STATEMENT } from '@/lib/server/siwe';
import { getServerPublicClient } from '@/lib/server/chain';
import { rateLimit } from '@/lib/server/rateLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Verifies a MiniKit walletAuth (SIWE) result server-side and, on success,
 * issues the session cookie. This is the ONLY way a session is created.
 *
 * Body: { payload: MiniAppWalletAuthSuccessPayload }
 */
/** SIWE signature valid for this nonce/statement, and signed by `payload.address` itself. */
async function isValidWalletAuth(payload: MiniAppWalletAuthSuccessPayload, nonce: string): Promise<boolean> {
  try {
    const { isValid, siweMessageData } = await verifySiweMessage(
      payload,
      nonce,
      SIWE_STATEMENT,
      undefined,
      getServerPublicClient(),
    );
    const signed = siweMessageData.address;
    const claimed = payload.address;
    return isValid && isAddress(claimed) && typeof signed === 'string' && isAddress(signed) && isAddressEqual(signed, claimed);
  } catch {
    // Malformed message, nonce/statement mismatch, or failed signature check.
    return false;
  }
}

export async function POST(req: Request) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  if (!rateLimit(`siwe:${ip}`, 20, 60_000).ok) {
    return NextResponse.json({ error: 'Too many attempts' }, { status: 429 });
  }

  const nonce = readCookie(req, SIWE_NONCE_COOKIE);
  if (!nonce) {
    return NextResponse.json({ error: 'Missing or expired nonce' }, { status: 400 });
  }

  const body = (await req.json().catch(() => null)) as { payload?: MiniAppWalletAuthSuccessPayload } | null;
  const payload = body?.payload;
  if (
    !payload ||
    payload.status !== 'success' ||
    typeof payload.message !== 'string' ||
    typeof payload.signature !== 'string' ||
    typeof payload.address !== 'string' ||
    !isAddress(payload.address)
  ) {
    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
  }

  const valid = await isValidWalletAuth(payload, nonce);

  const clearNonce = (res: NextResponse) => {
    // Single-use, whatever the outcome.
    res.cookies.set(SIWE_NONCE_COOKIE, '', {
      httpOnly: true,
      secure: cookieSecure(req),
      sameSite: 'lax',
      path: '/api/auth',
      maxAge: 0,
    });
    return res;
  };

  if (!valid) {
    return clearNonce(NextResponse.json({ error: 'Signature verification failed' }, { status: 401 }));
  }

  const res = NextResponse.json({ ok: true, address: getAddress(payload.address) });
  try {
    createSession(res, req, payload.address);
  } catch (err) {
    console.error('[auth/siwe]', err instanceof Error ? err.message : err);
    return clearNonce(NextResponse.json({ error: 'Authentication unavailable' }, { status: 503 }));
  }
  return clearNonce(res);
}
