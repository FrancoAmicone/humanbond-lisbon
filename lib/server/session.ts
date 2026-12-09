/**
 * Server session: an HMAC-signed, httpOnly cookie carrying `{ address, exp }`.
 *
 * Issued only by `/api/auth/siwe` after the wallet's SIWE signature has been
 * verified server-side, so `getSession()` returning an address means "this
 * request comes from the holder of that World App wallet" — nothing else in a
 * request (body, query, persisted client state) may be trusted for that.
 *
 * Token: `base64url(JSON payload).base64url(HMAC-SHA256(payload, SESSION_SECRET))`.
 * Plain Node crypto — no JWT library needed for a single first-party cookie.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { getAddress, isAddress } from 'viem';

const SESSION_COOKIE = 'hb_session';
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

export type Session = { address: `0x${string}`; exp: number };

const DEV_FALLBACK_SECRET = 'humanbond-dev-only-insecure-session-secret-do-not-use';
let warnedDevSecret = false;

/**
 * Resolved lazily (never at module load): `next build` evaluates route modules
 * with NODE_ENV=production, and a missing secret must fail requests, not builds.
 */
function getSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (secret && secret.length >= 32) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'SESSION_SECRET is missing or shorter than 32 characters. Set it (e.g. `openssl rand -hex 32`) in the deployment environment.',
    );
  }
  if (!warnedDevSecret) {
    warnedDevSecret = true;
    console.warn('[session] SESSION_SECRET not set — using an insecure development fallback. Never deploy like this.');
  }
  return secret || DEV_FALLBACK_SECRET;
}

/**
 * Mock mode (`NEXT_PUBLIC_USE_MOCKS=1`) has no World App and so no SIWE. Routes
 * still need to work for local UI development, so every request is treated as a
 * fixed mock wallet. next.config.ts refuses to build production with mocks on,
 * and this double-checks NODE_ENV so it can never apply in production.
 */
const MOCK_SESSION_ADDRESS = '0x000000000000000000000000000000000000dEaD' as const;
function mockModeSession(): Session | null {
  if (process.env.NEXT_PUBLIC_USE_MOCKS === '1' && process.env.NODE_ENV !== 'production') {
    return { address: MOCK_SESSION_ADDRESS, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS };
  }
  return null;
}

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function sign(data: string): string {
  return createHmac('sha256', getSecret()).update(data).digest('base64url');
}

function encodeSession(session: Session): string {
  const payload = b64url(JSON.stringify(session));
  return `${payload}.${sign(payload)}`;
}

function decodeSession(token: string | undefined | null): Session | null {
  if (!token) return null;
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra !== undefined) return null;

  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Partial<Session>;
    if (typeof parsed.address !== 'string' || !isAddress(parsed.address)) return null;
    if (typeof parsed.exp !== 'number' || parsed.exp <= Math.floor(Date.now() / 1000)) return null;
    return { address: getAddress(parsed.address), exp: parsed.exp };
  } catch {
    return null;
  }
}

/** Reads one cookie from a plain `Request` (works for NextRequest too). */
export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.get('cookie');
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

/**
 * `Secure` everywhere except plain-http local development (Safari drops Secure
 * cookies on http://localhost). ngrok and every deployment are https.
 */
export function cookieSecure(req: Request): boolean {
  if (process.env.NODE_ENV === 'production') return true;
  return new URL(req.url).protocol === 'https:';
}

/** Sets the session cookie on `res` for `address`. Returns the session. */
export function createSession(res: NextResponse, req: Request, address: string): Session {
  if (!isAddress(address)) throw new Error('createSession: invalid address');
  const session: Session = {
    address: getAddress(address),
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  res.cookies.set(SESSION_COOKIE, encodeSession(session), {
    httpOnly: true,
    secure: cookieSecure(req),
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });
  return session;
}

export function clearSession(res: NextResponse, req: Request): void {
  res.cookies.set(SESSION_COOKIE, '', {
    httpOnly: true,
    secure: cookieSecure(req),
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}

/** The verified session for this request, or null. */
export function getSession(req: Request): Session | null {
  const mock = mockModeSession();
  if (mock) return mock;
  return decodeSession(readCookie(req, SESSION_COOKIE));
}

/**
 * Route guard. Usage:
 *   const auth = requireSession(req);
 *   if (auth instanceof Response) return auth;
 *   auth.address // verified wallet
 */
export function requireSession(req: Request): Session | Response {
  let session: Session | null;
  try {
    session = getSession(req);
  } catch (err) {
    // Misconfiguration (no SESSION_SECRET in production): fail closed, loudly in logs.
    console.error('[session]', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Authentication unavailable' }, { status: 503 });
  }
  if (!session) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  }
  return session;
}
