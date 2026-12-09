import { NextResponse } from 'next/server';
import { getRequestSession } from '@/lib/auth';
import { hasDatabaseConfigured } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const session = await getRequestSession(req);
  return NextResponse.json({
    authenticated: Boolean(session),
    user: session ? { id: session.userId, username: session.username } : null,
    dbConfigured: hasDatabaseConfigured(),
  });
}
