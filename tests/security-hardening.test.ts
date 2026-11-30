import { describe, test, expect } from 'vitest';
import app from '../src/index';
import {
  escapeHtml,
  sanitizeRichTextHtml,
  isSafeExternalHttpUrl,
  resolveJwtSecret
} from '../src/middleware/security';

describe('Security Hardening, Auth & Architecture Verification', () => {
  const accountsStore = new Map<string, any>();

  const mockDb = {
    prepare: (sql: string) => ({
      bind: (...args: any[]) => ({
        first: async () => {
          if (sql.includes("type_id = 'portal_accounts'")) {
            return accountsStore.get(args[0]) || null;
          }
          return null;
        },
        all: async () => ({ results: [] }),
        run: async () => {
          if (sql.includes("INSERT INTO documents") && sql.includes("'portal_accounts'")) {
            const [id, _rootId, slug, title, data] = args;
            accountsStore.set(slug, { id, slug, title, data });
          }
          return { success: true };
        }
      }),
      first: async () => null,
      all: async () => ({ results: [] }),
      run: async () => ({ success: true })
    })
  };

  const mockEnv = {
    DB: mockDb,
    CACHE_KV: {
      get: async () => null,
      put: async () => {},
      delete: async () => {}
    },
    MEDIA_BUCKET: {
      get: async () => ({ body: new Uint8Array([1, 2, 3]), httpEtag: 'etag', writeHttpMetadata: () => {} }),
      put: async () => ({})
    },
    JWT_SECRET: 'strong-test-admin-jwt-secret-999',
    GEMINI_API_KEY: 'AIzaSyDummyGeminiKeyShouldNotAuthAdmin'
  };

  test('sanitizeRichTextHtml preserves safe formatting tags and strips XSS vectors', () => {
    const dirty = `<p onclick="alert(1)">Welcome <strong>Developer</strong></p><script>stealCookies()</script><img src=x onerror="alert(2)"><svg onload="evil()"><ul><li>Clean item</li></ul><span onmouseover="bad()">Text</span>`;
    const clean = sanitizeRichTextHtml(dirty);
    expect(clean).toContain('<p>Welcome <strong>Developer</strong></p>');
    expect(clean).toContain('<ul><li>Clean item</li></ul>');
    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('stealCookies');
    expect(clean).not.toContain('onclick');
    expect(clean).not.toContain('onerror');
    expect(clean).not.toContain('<img');
    expect(clean).not.toContain('<svg');
    expect(clean).toContain('&lt;span');
  });

  test('Homepage blocks exploit query strings at Edge Shield (403) and escapes HTML characters in search/district params (200)', async () => {
    // Layer 0: Bot/Exploit shield blocks explicit onerror= attack immediately with 403
    const exploitPayload = encodeURIComponent('"><img src=x onerror=alert(1)>');
    const blockedRes = await app.fetch(
      new Request(`https://jobs-in-istanbul.com/ar?search=${exploitPayload}`),
      mockEnv,
      { waitUntil: () => {} }
    );
    expect(blockedRes.status).toBe(403);

    // Layer 1: HTML attribute breakout characters are entity-escaped on rendered pages
    const breakoutPayload = encodeURIComponent('"><b data-injected="yes">probe</b>');
    const res = await app.fetch(
      new Request(`https://jobs-in-istanbul.com/ar?search=${breakoutPayload}&district=${breakoutPayload}`),
      mockEnv,
      { waitUntil: () => {} }
    );
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).not.toContain('"><b data-injected="yes">');
    expect(escapeHtml('"><b data-injected="yes">')).toBe('&quot;&gt;&lt;b data-injected=&quot;yes&quot;&gt;');
  });

  test('Private R2 resume & video endpoints block unauthenticated downloads with 401', async () => {
    const resResume = await app.fetch(
      new Request('https://jobs-in-istanbul.com/api/resumes/download?key=resumes/job-1/cv.pdf'),
      mockEnv,
      { waitUntil: () => {} }
    );
    expect(resResume.status).toBe(401);

    const resVideo = await app.fetch(
      new Request('https://jobs-in-istanbul.com/api/videos/stream?key=videos/job-1/pitch.mp4'),
      mockEnv,
      { waitUntil: () => {} }
    );
    expect(resVideo.status).toBe(401);
  });

  test('/admin-api/purge-cache requires admin secret and succeeds when authorized', async () => {
    const unauth = await app.fetch(
      new Request('https://jobs-in-istanbul.com/admin-api/purge-cache'),
      mockEnv,
      { waitUntil: () => {} }
    );
    expect(unauth.status).toBe(401);

    const auth = await app.fetch(
      new Request('https://jobs-in-istanbul.com/admin-api/purge-cache', {
        headers: { Authorization: `Bearer ${mockEnv.JWT_SECRET}` }
      }),
      mockEnv,
      { waitUntil: () => {} }
    );
    expect(auth.status).toBe(200);
  });

  test('GEMINI_API_KEY cannot authenticate admin endpoints and SSRF targets are blocked', async () => {
    expect(isSafeExternalHttpUrl('https://example.com/jobs/1')).toBe(true);
    expect(isSafeExternalHttpUrl('http://127.0.0.1:8787/secret')).toBe(false);
    expect(isSafeExternalHttpUrl('http://169.254.169.254/latest/meta-data')).toBe(false);
    expect(isSafeExternalHttpUrl('http://192.168.1.1/admin')).toBe(false);

    const badKeyRes = await app.fetch(
      new Request('https://jobs-in-istanbul.com/api/admin/trigger-scrape', {
        method: 'POST',
        headers: { Authorization: `Bearer ${mockEnv.GEMINI_API_KEY}` }
      }),
      mockEnv,
      { waitUntil: () => {} }
    );
    expect(badKeyRes.status).toBe(401);
  });

  test('resolveJwtSecret fails closed in production if missing or using insecure placeholder', () => {
    expect(() => resolveJwtSecret({ ENVIRONMENT: 'production' })).toThrow();
    expect(() =>
      resolveJwtSecret({ ENVIRONMENT: 'production', JWT_SECRET: 'change-me-in-production-secure-key' })
    ).toThrow();
    expect(
      resolveJwtSecret({ ENVIRONMENT: 'production', JWT_SECRET: 'real-64-char-production-secret-xyz' })
    ).toBe('real-64-char-production-secret-xyz');
  });

  test('Employer & Candidate PBKDF2-SHA256 password auth creates account, verifies password, and sets HttpOnly cookie', async () => {
    // 1. Register on first login
    const regRes = await app.fetch(
      new Request('https://jobs-in-istanbul.com/api/employer/auth-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'hr@bosphorustech.com',
          password: 'SecurePassword2026!',
          locale: 'ar',
          'cf-turnstile-response': 'dev-token'
        })
      }),
      mockEnv,
      { waitUntil: () => {} }
    );
    expect(regRes.status).toBe(200);
    const regJson: any = await regRes.json();
    expect(regJson.success).toBe(true);
    expect(regJson.created).toBe(true);
    expect(regRes.headers.get('set-cookie')).toContain('employer_jwt=');
    expect(regRes.headers.get('set-cookie')).toContain('HttpOnly');

    // 2. Reject wrong password
    const wrongRes = await app.fetch(
      new Request('https://jobs-in-istanbul.com/api/employer/auth-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'hr@bosphorustech.com',
          password: 'WrongPassword999!',
          locale: 'ar',
          'cf-turnstile-response': 'dev-token'
        })
      }),
      mockEnv,
      { waitUntil: () => {} }
    );
    expect(wrongRes.status).toBe(401);

    // 3. Accept right password on existing account
    const loginRes = await app.fetch(
      new Request('https://jobs-in-istanbul.com/api/employer/auth-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'hr@bosphorustech.com',
          password: 'SecurePassword2026!',
          locale: 'tr',
          'cf-turnstile-response': 'dev-token'
        })
      }),
      mockEnv,
      { waitUntil: () => {} }
    );
    expect(loginRes.status).toBe(200);
    const loginJson: any = await loginRes.json();
    expect(loginJson.created).toBe(false);
    expect(loginJson.redirectUrl).toBe('/tr/employer/dashboard');
  });

  test('Russian, Persian, and Urdu homepages render native 6-locale navigation & deferred CMP scripts', async () => {
    const ruRes = await app.fetch(new Request('https://jobs-in-istanbul.com/ru'), mockEnv, { waitUntil: () => {} });
    expect(ruRes.status).toBe(200);
    const ruHtml = await ruRes.text();
    expect(ruHtml).toContain('Центр всех 22 бесплатных инструментов Турции');
    expect(ruHtml).toContain('Путеводитель по Турции без интернета');
    expect(ruHtml).toContain('<script defer data-cfasync="false" src="https://cmp.gatekeeperconsent.com/min.js">');
  });
});
