/**
 * Server-side lookup of a MiniKit relayer transaction id → chain tx hash.
 *
 * The browser used to call the Developer Portal directly, which depends on the
 * portal answering CORS for our origin. Proxying through our own route removes
 * that dependency. The data is public (a tx hash), so no session is required —
 * an expired cookie must never make a confirmed payment look stuck.
 */
import { NextResponse } from 'next/server';
import { WORLD_APP_CONFIG } from '@/lib/contracts';
import { rateLimit } from '@/lib/server/rateLimit';

const PORTAL_TX_ENDPOINT = 'https://developer.worldcoin.org/api/v2/minikit/transaction';
const TX_ID = /^[A-Za-z0-9_-]{1,128}$/;

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!TX_ID.test(id)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });

  // One confirmation polls every 2s for up to 2 min (~60 calls); leave headroom.
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  if (!rateLimit(`tx:${ip}`, 120, 60_000).ok) return NextResponse.json({ error: 'Too many requests' }, { status: 429 });

  const url = `${PORTAL_TX_ENDPOINT}/${encodeURIComponent(id)}?app_id=${encodeURIComponent(WORLD_APP_CONFIG.APP_ID)}&type=transaction`;
  const res = await fetch(url, { cache: 'no-store' }).catch(() => null);
  if (!res) return NextResponse.json({ error: 'Portal unreachable' }, { status: 502 });
  if (!res.ok) return NextResponse.json({ error: 'Not found yet' }, { status: res.status === 404 ? 404 : 502 });

  const body = (await res.json().catch(() => ({}))) as { transactionHash?: string | null; transactionStatus?: string };
  return NextResponse.json({ transactionHash: body.transactionHash ?? null, transactionStatus: body.transactionStatus ?? null });
}
