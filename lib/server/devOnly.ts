import { NextResponse } from 'next/server';

/**
 * Guard for test/debug API routes: a bare 404 in production, as if the route
 * did not exist. Returns null when the route may run.
 */
export function devOnly(): Response | null {
  if (process.env.NODE_ENV === 'production') {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  return null;
}
