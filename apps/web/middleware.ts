import { NextResponse, type NextRequest } from 'next/server';
import { ADMIN_COOKIE, adminAccess } from './lib/adminSession';

// /admin lists lead names, emails and phone numbers. It needs a login session
// (cookie set by /login). HTTP Basic Auth still works for scripts and curl.
// Admin API routes under /api/admin/* call adminAccess() themselves.
export const config = { matcher: ['/admin', '/admin/:path*'] };

export async function middleware(req: NextRequest) {
  const access = await adminAccess(req.cookies.get(ADMIN_COOKIE)?.value, req.headers.get('authorization'));
  if (access === 'ok') return NextResponse.next();
  if (access === 'disabled') {
    // Fail closed outside local development.
    return new NextResponse('Admin is disabled: set ADMIN_USER and ADMIN_PASSWORD.', { status: 503 });
  }

  const login = new URL('/login', req.url);
  login.searchParams.set('next', req.nextUrl.pathname + req.nextUrl.search);
  return NextResponse.redirect(login);
}
