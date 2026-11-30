import { Context } from 'hono';
import { timingSafeEqualStr, escapeHtml } from '../middleware/security';

export type PortalRole = 'employer' | 'candidate';

/**
 * Builds a guaranteed HTTPS origin in production (preventing insecure http:// magic links).
 */
export function buildPortalOrigin(c: Context, env: any): string {
  const isProd = env?.ENVIRONMENT === 'production';
  if (isProd) {
    const configured = String(env?.BETTER_AUTH_URL || 'https://jobs-in-istanbul.com').replace(/\/+$/, '');
    return configured.startsWith('https://') ? configured : 'https://jobs-in-istanbul.com';
  }
  try {
    const reqUrl = new URL(c.req.url);
    return reqUrl.origin;
  } catch {
    const host = c.req.header('host') || 'localhost:8787';
    const proto = host.includes('localhost') || host.startsWith('127.') ? 'http' : 'https';
    return `${proto}://${host}`;
  }
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function hashPasswordPbkdf2(password: string, saltHex?: string): Promise<{ hashHex: string; saltHex: string }> {
  const salt = saltHex ? hexToBytes(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: 100_000,
      hash: 'SHA-256'
    },
    keyMaterial,
    256
  );
  return {
    hashHex: bytesToHex(new Uint8Array(derivedBits)),
    saltHex: bytesToHex(salt)
  };
}

/**
 * Registers a new portal account or authenticates an existing one in D1 using PBKDF2-SHA256.
 * Works natively in Cloudflare Workers without requiring external SMTP keys.
 */
export async function authenticateOrRegisterPortalAccount(
  db: any,
  role: PortalRole,
  rawEmail: string,
  password: string
): Promise<{ ok: boolean; created?: boolean; error?: string }> {
  if (!db) {
    return { ok: false, error: 'Database unavailable.' };
  }
  const email = String(rawEmail || '').trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) {
    return { ok: false, error: 'Invalid email address.' };
  }
  if (!password || password.length < 8 || password.length > 128) {
    return { ok: false, error: 'Password must be between 8 and 128 characters.' };
  }

  const accountSlug = `${role}:${email}`;
  const existing = await db.prepare(
    `SELECT id, data FROM documents WHERE type_id = 'portal_accounts' AND slug = ? LIMIT 1`
  ).bind(accountSlug).first();

  if (!existing) {
    const { hashHex, saltHex } = await hashPasswordPbkdf2(password);
    const nowMs = Date.now();
    const docId = `acct-${role}-${nowMs}-${Math.random().toString(36).slice(2, 8)}`;
    const payload = JSON.stringify({
      role,
      email,
      passwordHash: hashHex,
      passwordSalt: saltHex,
      algo: 'PBKDF2-SHA256-100K',
      createdAt: nowMs
    });
    await db.prepare(
      `INSERT INTO documents (id, root_id, type_id, status, is_published, is_current_draft, slug, title, data, created_at, updated_at)
       VALUES (?, ?, 'portal_accounts', 'draft', 0, 1, ?, ?, ?, ?, ?)`
    ).bind(docId, docId, accountSlug, `${role} account`, payload, nowMs, nowMs).run();
    return { ok: true, created: true };
  }

  let parsed: any = {};
  try {
    parsed = JSON.parse(existing.data);
  } catch {
    return { ok: false, error: 'Corrupted account record.' };
  }

  const { hashHex } = await hashPasswordPbkdf2(password, parsed.passwordSalt);
  if (!timingSafeEqualStr(hashHex, String(parsed.passwordHash || ''))) {
    return { ok: false, error: 'Incorrect email or password.' };
  }

  return { ok: true, created: false };
}

/**
 * Sends a localized Magic Link email via Resend or Brevo when configured.
 * Returns { delivered: true } when sent via a real provider, or { delivered: false } if no provider is configured.
 */
export async function sendMagicLinkEmail(
  env: any,
  opts: { to: string; magicUrl: string; locale: string; role: PortalRole }
): Promise<{ delivered: boolean; provider?: string }> {
  const { to, magicUrl, locale, role } = opts;
  const isRtl = locale === 'ar' || locale === 'fa' || locale === 'ur';
  const safeUrl = escapeHtml(magicUrl);

  const subject = locale === 'ar'
    ? (role === 'employer' ? 'رابط تسجيل الدخول لبوابة أصحاب العمل - فرص عمل في إسطنبول' : 'رابط تسجيل الدخول لبوابة المرشحين - فرص عمل في إسطنبول')
    : locale === 'tr'
      ? (role === 'employer' ? 'İşveren Portalı Giriş Bağlantısı - Jobs in Istanbul' : 'Aday Portalı Giriş Bağlantısı - Jobs in Istanbul')
      : (role === 'employer' ? 'Employer Portal Sign-In Link - Jobs in Istanbul' : 'Candidate Portal Sign-In Link - Jobs in Istanbul');

  const ctaLabel = locale === 'ar' ? 'تسجيل الدخول الآمن الآن' : (locale === 'tr' ? 'Güvenli Giriş Yap' : 'Sign In Securely');
  const noteText = locale === 'ar'
    ? 'هذا الرابط صالح لمدة 15 دقيقة فقط للاستخدام لمرة واحدة.'
    : (locale === 'tr' ? 'Bu bağlantı güvenlik amacıyla 15 dakika boyunca geçerlidir.' : 'This secure link expires in 15 minutes.');

  const htmlBody = `
    <div dir="${isRtl ? 'rtl' : 'ltr'}" style="font-family: Tahoma, Arial, sans-serif; max-width: 540px; margin: 0 auto; padding: 28px; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 14px;">
      <h2 style="color: #0f172a; margin-top: 0;">Jobs in Istanbul</h2>
      <p style="color: #334155; line-height: 1.6;">${escapeHtml(subject)}</p>
      <div style="margin: 24px 0;">
        <a href="${safeUrl}" style="display: inline-block; background: #2563eb; color: #ffffff; text-decoration: none; font-weight: 700; padding: 12px 24px; border-radius: 8px;">${ctaLabel}</a>
      </div>
      <p style="color: #64748b; font-size: 13px;">${noteText}</p>
    </div>
  `;

  const fromEmail = String(env?.EMAIL_FROM || 'noreply@jobs-in-istanbul.com');

  // 1. Resend API
  if (env?.RESEND_API_KEY) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${env.RESEND_API_KEY}`,
          'Content-Type': 'application/json'
        },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({
          from: `Jobs in Istanbul <${fromEmail}>`,
          to: [to],
          subject,
          html: htmlBody
        })
      });
      if (res.ok) return { delivered: true, provider: 'resend' };
    } catch (e) {
      console.error('[Email] Resend delivery error:', e);
    }
  }

  // 2. Brevo (Sendinblue) API
  if (env?.BREVO_API_KEY) {
    try {
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': String(env.BREVO_API_KEY),
          'Content-Type': 'application/json'
        },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({
          sender: { name: 'Jobs in Istanbul', email: fromEmail },
          to: [{ email: to }],
          subject,
          htmlContent: htmlBody
        })
      });
      if (res.ok) return { delivered: true, provider: 'brevo' };
    } catch (e) {
      console.error('[Email] Brevo delivery error:', e);
    }
  }

  return { delivered: false };
}
