import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { cookieSecure } from '@/lib/server/session';
import { SIWE_NONCE_COOKIE, SIWE_NONCE_TTL_SECONDS } from '@/lib/server/siwe';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Issues a one-time SIWE nonce for MiniKit walletAuth and pins it to this
 * browser in a short-lived httpOnly cookie; /api/auth/siwe checks the signed
 * message against it. Hex = alphanumeric, 32 chars, no hyphens (MiniKit 2).
 */
export async function GET(req: Request) {
  const nonce = randomBytes(16).toString('hex');
  const res = NextResponse.json({ nonce });
  res.cookies.set(SIWE_NONCE_COOKIE, nonce, {
    httpOnly: true,
    secure: cookieSecure(req),
    sameSite: 'lax',
    path: '/api/auth',
    maxAge: SIWE_NONCE_TTL_SECONDS,
  });
  res.headers.set('Cache-Control', 'no-store');
  return res;
}
