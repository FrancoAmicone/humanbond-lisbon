import { NextResponse } from 'next/server';
import { clearSession } from '@/lib/server/session';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  const res = NextResponse.json({ ok: true });
  clearSession(res, req);
  return res;
}
