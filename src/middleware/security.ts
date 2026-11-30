import { Context, Next } from 'hono'
import { z } from 'zod'
import { getCookie } from 'hono/cookie'
import { verify } from 'hono/jwt'

const SAFE_TEXT_REGEX = /^(?!.*<\s*\/?\s*(?:script|iframe|object|embed|svg|math|form|meta|link|base)\b)(?!.*<\s*img\b[^>]*\bon[a-z]+\s*=)(?!.*\bon(?:error|load|click|mouseover|focus|blur|submit|input|change|keydown|keyup)\s*=)(?!.*(?:javascript|vbscript|data\s*:\s*text\/html)\s*:).*$/is;

const INSECURE_PLACEHOLDER_SECRETS = new Set([
  'change-me-in-production-secure-key',
  'jobs-istanbul-secret',
  'secret',
  'default'
]);

const DEV_FALLBACK_JWT_SECRET = 'dev-only-local-jwt-secret-not-for-prod';

/**
 * Escapes untrusted plain text before interpolating into HTML text or attributes.
 */
export function escapeHtml(value: unknown): string {
  const str = String(value ?? '');
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const ALLOWED_RICH_TAGS = new Set([
  'p', 'br', 'ul', 'ol', 'li', 'strong', 'b', 'em', 'i', 'u', 'h2', 'h3', 'h4', 'blockquote', 'hr'
]);

/**
 * Sanitizes rich-text job/company descriptions:
 * - Removes dangerous active content blocks completely (<script>, <style>, <iframe>, <svg>, <object>, etc.)
 * - Preserves only safe structural formatting tags with all attributes stripped
 * - Escapes all other HTML tags/entities so Stored XSS is impossible
 */
export function sanitizeRichTextHtml(input: unknown): string {
  let raw = String(input ?? '');
  if (!raw) return '';

  // Remove active/embedded content blocks along with their inner payloads
  raw = raw.replace(/<\s*(script|style|iframe|object|embed|svg|math|form|noscript|template)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  raw = raw.replace(/<\s*\/?\s*(script|style|iframe|object|embed|svg|math|form|img|input|button|textarea|select|meta|link|base)\b[^>]*>/gi, '');

  // Tokenize allowed formatting tags (stripping all attributes) while escaping everything else
  const tokens: string[] = [];
  const placeholderPrefix = `__SAFE_TAG_${Date.now()}_`;
  const replaced = raw.replace(/<\s*(\/?)\s*([a-zA-Z0-9]+)(?:\s[^>]*)?\s*(\/?)>/g, (match, closing, tagName) => {
    const lower = String(tagName).toLowerCase();
    if (!ALLOWED_RICH_TAGS.has(lower)) {
      return match; // Leave in place so escapeHtml escapes it into harmless text
    }
    const isVoid = lower === 'br' || lower === 'hr';
    if (closing && isVoid) return '';
    const cleanTag = closing ? `</${lower}>` : `<${lower}>`;
    const idx = tokens.push(cleanTag) - 1;
    return `${placeholderPrefix}${idx}__`;
  });

  let escaped = escapeHtml(replaced);
  escaped = escaped.replace(new RegExp(`${placeholderPrefix}(\\d+)__`, 'g'), (_, idxStr) => {
    return tokens[Number(idxStr)] || '';
  });
  return escaped;
}

/**
 * Sanitizes href/src URLs so javascript:, vbscript:, and data: XSS vectors are rejected.
 */
export function sanitizeExternalUrl(rawUrl: unknown, fallback: string = ''): string {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return fallback;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  if (/^(?:https?:|mailto:|tel:)/i.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}

/**
 * SSRF protection helper: ensures server-side fetch targets only public HTTP/HTTPS hosts.
 */
export function isSafeExternalHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !host ||
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      /^fc00:/i.test(host) ||
      /^fe80:/i.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Constant-time string comparison to prevent timing side-channel leaks on secret tokens.
 */
export function timingSafeEqualStr(a: string, b: string): boolean {
  if (!a || !b) return false;
  const enc = new TextEncoder();
  const bufA = enc.encode(a);
  const bufB = enc.encode(b);
  if (bufA.length !== bufB.length) return false;
  let diff = 0;
  for (let i = 0; i < bufA.length; i++) {
    diff |= bufA[i] ^ bufB[i];
  }
  return diff === 0;
}

/**
 * Resolves the cryptographic JWT signing secret.
 * Fails closed in production if JWT_SECRET / BETTER_AUTH_SECRET is missing or uses a known placeholder.
 */
export function resolveJwtSecret(env: any): string {
  const isProd = env?.ENVIRONMENT === 'production';
  const configured = String(env?.JWT_SECRET || env?.BETTER_AUTH_SECRET || '').trim();
  if (configured) {
    if (isProd && INSECURE_PLACEHOLDER_SECRETS.has(configured)) {
      throw new Error('Insecure placeholder JWT_SECRET rejected in production.');
    }
    return configured;
  }
  if (isProd) {
    throw new Error('JWT_SECRET must be configured in production environment.');
  }
  return DEV_FALLBACK_JWT_SECRET;
}

/**
 * Verifies admin API calls against JWT_SECRET or ADMIN_SYNC_SECRET (never GEMINI_API_KEY).
 */
export function verifyAdminBearerOrSecret(c: Context, allowQuerySecret: boolean = false): boolean {
  const env: any = c.env || {};
  const authHeader = c.req.header('Authorization') || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const headerApiKey = (c.req.header('X-API-Key') || '').trim();
  const querySecret = allowQuerySecret ? (c.req.query('secret') || '').trim() : '';
  const candidate = bearerToken || headerApiKey || querySecret;
  if (!candidate || candidate === 'undefined' || candidate === 'null') return false;

  const validSecrets = [env.JWT_SECRET, env.ADMIN_SYNC_SECRET, env.BETTER_AUTH_SECRET]
    .map((v) => String(v || '').trim())
    .filter((v) => v.length >= 8 && !(env.ENVIRONMENT === 'production' && INSECURE_PLACEHOLDER_SECRETS.has(v)));

  return validSecrets.some((sec) => timingSafeEqualStr(candidate, sec));
}

// Zod Schema for Job Scam / Suspicious Listing Reports
export const ReportJobSchema = z.object({
  jobId: z.string().min(1).max(120).regex(/^[a-zA-Z0-9._-]+$/, 'Invalid job identifier').optional().default('unknown'),
  jobTitle: z.string().max(200).regex(SAFE_TEXT_REGEX, 'Invalid characters in jobTitle').optional().default(''),
  reason: z.string().min(2).max(100).regex(SAFE_TEXT_REGEX, 'Invalid characters in reason'),
  details: z.string().max(2000).regex(SAFE_TEXT_REGEX, 'Invalid characters in details').optional().default(''),
  reporterEmail: z.union([z.string().email().max(160), z.literal('')]).optional().default(''),
  website_url: z.string().max(200).optional().nullable()
});

// Zod Schema for Job Submission Validation with Anti-Spam & XSS Guards
export const JobSubmissionSchema = z.object({
  title: z.string().min(3).max(100).regex(SAFE_TEXT_REGEX, 'Invalid characters in title'),
  title_en: z.string().max(200).optional().nullable(),
  title_ar: z.string().max(200).optional().nullable(),
  company: z.string().min(2).max(100).regex(SAFE_TEXT_REGEX, 'Invalid characters in company name'),
  jobType: z.enum(['full-time', 'part-time', 'remote', 'internship']),
  location: z.string().min(2).max(100),
  location_en: z.string().max(100).optional().nullable(),
  location_ar: z.string().max(100).optional().nullable(),
  applyEmail: z.string().email(),
  salary: z.string().max(50).optional().nullable(),
  description: z.string().min(10).max(5000).regex(SAFE_TEXT_REGEX, 'Invalid script content in description'),
  description_en: z.string().max(5000).optional().nullable(),
  description_ar: z.string().max(5000).optional().nullable(),
  category: z.string().max(100).optional().nullable(),
  language: z.enum(['ar', 'en', 'both']).optional().nullable(),
  transitLine: z.enum(['none', 'm2', 'metrobus', 'm4', 'm11']).optional().nullable(),
  screeningQuestionsJson: z.string().max(10000).optional().nullable(),
  phone: z.string().max(50).optional().nullable(),
  seoKeywords: z.string().max(500).optional().nullable(),
  website_url: z.string().max(200).optional().nullable(), // Anti-bot honeypot field
  'cf-turnstile-response': z.string().min(1, 'Turnstile captcha response is required')
});

// Middleware for input validation
export function validateJobSubmission() {
  return async (c: Context, next: Next) => {
    try {
      const data = await c.req.json();
      const parsed = JobSubmissionSchema.safeParse(data);
      if (!parsed.success) {
        return c.json({ 
          success: false, 
          error: 'Validation failed', 
          details: parsed.error.format() 
        }, 400);
      }
      // Put parsed data on context
      c.set('parsedBody', parsed.data);
      return await next();
    } catch (err) {
      return c.json({ success: false, error: 'Invalid JSON payload' }, 400);
    }
  };
}

// Canonical Turnstile Server-Side Verification Helper (Cloudflare Turnstile Spin Contract)
export async function verifyTurnstileToken(
  c: Context,
  token: unknown,
  expectedAction: string
): Promise<{ ok: boolean; status?: 400 | 403 | 500; error?: string; details?: string[] }> {
  const env: any = c.env || {};
  const ip = c.req.header('CF-Connecting-IP') || c.req.header('x-real-ip') || '127.0.0.1';
  const secret: string | undefined = env.TURNSTILE_SECRET_KEY || env.TURNSTILE_SECRET;
  const isProd = env.ENVIRONMENT === 'production';

  // Allow local-authorized bypass ONLY if the user has a cryptographically valid employer session JWT cookie
  if (token === 'local-authorized') {
    const cookieVal = getCookie(c, 'employer_jwt');
    if (cookieVal) {
      try {
        const jwtSecret = resolveJwtSecret(env);
        await verify(cookieVal, jwtSecret, 'HS256');
        return { ok: true };
      } catch (jwtErr) {
        console.error('Bypass attempt with invalid employer JWT cookie:', jwtErr);
      }
    }
    return { ok: false, status: 403, error: 'Bypass authorization failed. Valid employer session is required.' };
  }

  if (!secret) {
    if (isProd) {
      console.error('[Turnstile] TURNSTILE_SECRET_KEY missing in production — failing closed.');
      return { ok: false, status: 403, error: 'Turnstile verification unavailable.' };
    }
    console.warn('TURNSTILE_SECRET_KEY is not set in dev/test. Skipping Turnstile remote validation.');
    return { ok: true };
  }

  const rawHostnames = String(
    env.TURNSTILE_HOSTNAMES ||
      (isProd ? 'jobs-in-istanbul.com,www.jobs-in-istanbul.com' : 'localhost,127.0.0.1')
  );
  const expectedHostnames = new Set(
    rawHostnames
      .split(',')
      .map(h => h.trim().toLowerCase())
      .filter(Boolean)
  );

  if (typeof token !== 'string' || token.length === 0 || token.length > 2048 || expectedHostnames.size === 0) {
    return { ok: false, status: 403, error: 'Turnstile verification token is missing or invalid.' };
  }

  let verifyData: any;
  try {
    const formData = new URLSearchParams({
      secret,
      response: token,
      remoteip: ip
    });

    const verifyRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(10_000),
      body: formData.toString()
    });
    if (!verifyRes.ok) {
      throw new Error(`siteverify HTTP ${verifyRes.status}`);
    }
    verifyData = await verifyRes.json();
  } catch (err) {
    console.error('Error verifying Turnstile CAPTCHA:', err);
    return { ok: false, status: 403, error: 'Captcha verification failed. Please try again.' };
  }

  const isDummyTestSecret = secret.startsWith('1x00000000');
  const returnedHostname = String(verifyData?.hostname || '').toLowerCase();
  const actionMatches = isDummyTestSecret || !expectedAction || verifyData?.action === expectedAction;
  const hostnameMatches = isDummyTestSecret || expectedHostnames.has(returnedHostname);

  if (!verifyData?.success || !actionMatches || !hostnameMatches) {
    console.error('Turnstile validation failed:', {
      errors: verifyData?.['error-codes'],
      action: verifyData?.action,
      expectedAction,
      hostname: returnedHostname
    });
    return {
      ok: false,
      status: 403,
      error: 'Captcha verification failed. Please try again.',
      details: verifyData?.['error-codes']
    };
  }

  return { ok: true };
}

// Middleware for Turnstile CAPTCHA + Honeypot Bot Validation
export function validateTurnstile(expectedAction: string = 'submit-job') {
  return async (c: Context, next: Next) => {
    const body = (c.get('parsedBody') as any) || {};
    const ip = c.req.header('CF-Connecting-IP') || c.req.header('x-real-ip') || '127.0.0.1';

    // 1. Server-side Honeypot Check (catches automated bots even when Turnstile uses test keys)
    if (body.website_url && String(body.website_url).trim().length > 0) {
      const db = (c.env as any)?.DB;
      if (db) {
        await logSecurityEvent(db, 'BOT_HONEYPOT_BLOCKED', body.applyEmail || 'bot', ip, `Honeypot triggered at ${c.req.path}`);
      }
      return c.json({
        success: false,
        error: 'Automated bot submission detected.'
      }, 403);
    }

    const result = await verifyTurnstileToken(c, body['cf-turnstile-response'], expectedAction);
    if (!result.ok) {
      return c.json({
        success: false,
        error: result.error || 'Captcha verification failed.',
        details: result.details
      }, result.status || 403);
    }

    return await next();
  };
}


// KV-Based Rate Limiting Middleware
export function rateLimiter(limit: number = 5, windowMinutes: number = 10) {
  return async (c: Context, next: Next) => {
    const ip = c.req.header('CF-Connecting-IP') || c.req.header('x-real-ip') || '127.0.0.1';
    const kv = (c.env as any).CACHE_KV;

    // Fallback if CACHE_KV is not bound (e.g. during local migration testing without KV)
    if (!kv) {
      return await next();
    }

    const key = `rl:${ip}:${c.req.path}`;
    const windowSeconds = windowMinutes * 60;
    
    try {
      const current = await kv.get(key);
      const count = current ? parseInt(current, 10) : 0;

      if (count >= limit) {
        // Log block event
        const db = (c.env as any).DB;
        if (db) {
          await logSecurityEvent(db, 'RATE_LIMIT_BLOCKED', 'public-form', ip, `IP blocked at ${c.req.path} after ${count} requests`);
        }
        return c.json({ 
          success: false, 
          error: 'Too many requests. Please try again later.' 
        }, 429);
      }

      // Increment count
      await kv.put(key, (count + 1).toString(), { expirationTtl: windowSeconds });
      return await next();
    } catch (err) {
      console.error('Rate limiting error:', err);
      return await next(); // Fail open on KV issues to prevent breaking the app
    }
  };
}

// Log security audit events to the D1 Database
export async function logSecurityEvent(db: any, eventType: string, email: string, ip: string, details: string) {
  try {
    const id = `sec-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const nowMs = Date.now();
    
    const docData = JSON.stringify({
      eventType,
      severity: 'info',
      userId: 'public',
      email,
      ipAddress: ip,
      blocked: eventType.includes('BLOCKED') ? 1 : 0,
      details,
      timestamp: nowMs
    });

    await db.prepare(
      `INSERT INTO documents (id, root_id, type_id, status, is_published, is_current_draft, slug, title, data, created_at, updated_at)
       VALUES (?, ?, 'security_event', 'published', 1, 1, ?, ?, ?, ?, ?)`
    ).bind(id, id, eventType, eventType, docData, nowMs, nowMs).run();
  } catch (err) {
    console.error('Failed to log security event:', err);
  }
}
