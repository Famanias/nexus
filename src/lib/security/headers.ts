import { NextResponse, type NextRequest } from 'next/server';
import { generateNonce } from './nonce';
import { buildCspDirectives, serializeCsp } from './csp';
import type { SecurityProfile } from './origins';

export function isHtmlRequest(request: NextRequest): boolean {
  const pathname = request.nextUrl.pathname;

  // Exclude static assets, Next.js internal files, images, and API routes
  if (
    pathname.startsWith('/_next/') ||
    pathname.startsWith('/api/') ||
    pathname === '/favicon.ico' ||
    /\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|woff2?|otf|ttf)$/i.test(pathname)
  ) {
    return false;
  }

  const accept = request.headers.get('accept') || '';
  // Navigation / Document request check
  return accept.includes('text/html') || accept.includes('*/*') || !accept;
}

export interface SecurityHeadersContext {
  nonce: string;
  requestHeaders: Headers;
  cspHeaderName?: 'Content-Security-Policy' | 'Content-Security-Policy-Report-Only';
  cspValue?: string;
  reportToHeaderValue?: string;
}

export function createSecurityRequestContext(
  request: NextRequest
): SecurityHeadersContext {
  const nonce = generateNonce();
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);

  if (!isHtmlRequest(request)) {
    return { nonce, requestHeaders };
  }

  const profile: SecurityProfile =
    (process.env.NODE_ENV as SecurityProfile) || 'production';
  const mode = process.env.CSP_MODE === 'enforce' ? 'enforce' : 'report-only';
  const reportUri = '/api/csp-report';
  const reportToGroup = 'csp-endpoint';

  const directives = buildCspDirectives({
    nonce,
    profile,
    mode,
    reportUri,
    reportToGroup,
  });

  const cspValue = serializeCsp(directives);
  const cspHeaderName =
    mode === 'enforce'
      ? 'Content-Security-Policy'
      : 'Content-Security-Policy-Report-Only';

  // Next.js reads the nonce for SSR <script> tags from the incoming request CSP header
  requestHeaders.set('Content-Security-Policy', cspValue);

  const reportToHeaderValue = JSON.stringify({
    group: reportToGroup,
    max_age: 10886400,
    endpoints: [{ url: '/api/csp-report' }],
  });

  return {
    nonce,
    requestHeaders,
    cspHeaderName,
    cspValue,
    reportToHeaderValue,
  };
}

export function applySecurityHeaders(
  request: NextRequest,
  response: NextResponse,
  context?: SecurityHeadersContext
): { response: NextResponse; nonce: string } {
  const ctx = context ?? createSecurityRequestContext(request);
  request.headers.set('x-nonce', ctx.nonce);

  if (ctx.cspHeaderName && ctx.cspValue) {
    response.headers.set(ctx.cspHeaderName, ctx.cspValue);
    if (ctx.reportToHeaderValue) {
      response.headers.set('Report-To', ctx.reportToHeaderValue);
    }
  }

  // Standard Security Headers applied to all document responses
  response.headers.set(
    'Strict-Transport-Security',
    'max-age=63072000; includeSubDomains; preload'
  );
  response.headers.set('X-Frame-Options', 'DENY'); // Rationale: Legacy browser fallback alongside frame-ancestors 'none'
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  return { response, nonce: ctx.nonce };
}
