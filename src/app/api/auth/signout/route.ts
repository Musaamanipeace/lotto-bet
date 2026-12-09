import { NextResponse } from 'next/server';
import { buildSessionCookieHeader, verifySameOriginRequest } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!verifySameOriginRequest(req)) {
    return NextResponse.json({ ok: false, error: 'Cross-origin request rejected' }, { status: 403 });
  }
  const res = NextResponse.json({ ok: true });
  res.headers.set('Set-Cookie', buildSessionCookieHeader('', req, true));
  return res;
}
