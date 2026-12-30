import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/organizations/route';
import { resolveCallbackOrigin } from '@/app/auth/callback/route';

describe('Netlify migration compatibility', () => {
  describe('POST /api/organizations Turnstile secret key resolution', () => {
    const originalEnv = process.env;

    beforeEach(() => {
      process.env = { ...originalEnv };
      delete process.env.TURNSTILE_SECRET_KEY;
      delete process.env.NEXT_PUBLIC_TURNSTILE_SECRET_KEY;
    });

    afterEach(() => {
      process.env = originalEnv;
    });

    function createRequest() {
      return new NextRequest('http://localhost:3000/api/organizations', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
    }

    it('accepts TURNSTILE_SECRET_KEY when set alone', async () => {
      process.env.TURNSTILE_SECRET_KEY = 'test-secret';

      const res = await POST(createRequest());
      const body = await res.json();

      expect(res.status).toBe(400);
      expect(body).toEqual({ error: 'CAPTCHA token is required.' });
    });

    it('falls back to legacy NEXT_PUBLIC_TURNSTILE_SECRET_KEY when set alone', async () => {
      process.env.NEXT_PUBLIC_TURNSTILE_SECRET_KEY = 'legacy-secret';

      const res = await POST(createRequest());
      const body = await res.json();

      expect(res.status).toBe(400);
      expect(body).toEqual({ error: 'CAPTCHA token is required.' });
    });

    it('returns 500 when neither Turnstile secret key is set', async () => {
      const res = await POST(createRequest());
      const body = await res.json();

      expect(res.status).toBe(500);
      expect(body.error).toContain('missing Turnstile Secret Key');
    });
  });

  describe('resolveCallbackOrigin', () => {
    it('uses x-forwarded-proto and x-forwarded-host on trusted Netlify proxy', () => {
      const req = new Request('http://localhost:3000/auth/callback', {
        headers: {
          'x-forwarded-proto': 'https',
          'x-forwarded-host': 'nexxus.lol',
        },
      });

      const origin = resolveCallbackOrigin(req, {
        SITE_ID: 'site-1',
        URL: 'https://nexxus.lol',
      });

      expect(origin).toBe('https://nexxus.lol');
    });

    it('ignores spoofed x-forwarded-host in untrusted local environments', () => {
      const req = new Request('http://localhost:3000/auth/callback', {
        headers: {
          'x-forwarded-proto': 'https',
          'x-forwarded-host': 'evil.example',
        },
      });

      const origin = resolveCallbackOrigin(req, {});

      expect(origin).toBe('http://localhost:3000');
    });
  });
});
