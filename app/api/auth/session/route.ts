import { NextResponse } from 'next/server';
import { getSession } from '@/lib/server/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Who the server thinks this browser is: `{ address }`, or `{ address: null }`. */
export async function GET(req: Request) {
  let address: string | null = null;
  try {
    address = getSession(req)?.address ?? null;
  } catch {
    address = null;
  }
  return NextResponse.json({ address }, { headers: { 'Cache-Control': 'no-store' } });
}
