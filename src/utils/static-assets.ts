import type { Context } from 'hono';

export const VALID_3D_ICONS = new Set([
  'calculator',
  'coins',
  'customer',
  'document',
  'education',
  'fuel',
  'globe',
  'gold',
  'it-software',
  'justice',
  'pharmacy',
  'quiz',
  'realestate',
  'tourism'
]);

const localDiskMemo = new Map<string, Uint8Array>();

async function readLocalPublicFileForTests(assetPath: string): Promise<Uint8Array | null> {
  const cleanRel = assetPath.replace(/^\/+/, '');
  if (!cleanRel || cleanRel.includes('..')) return null;
  if (localDiskMemo.has(cleanRel)) {
    return localDiskMemo.get(cleanRel)!;
  }
  try {
    const fsModName = 'node:fs';
    const pathModName = 'node:path';
    const fs: any = await import(/* @vite-ignore */ fsModName);
    const path: any = await import(/* @vite-ignore */ pathModName);
    if (typeof fs.readFileSync === 'function' && typeof process !== 'undefined' && typeof process.cwd === 'function') {
      const fullPath = path.join(process.cwd(), 'public', cleanRel);
      const buf = fs.readFileSync(fullPath);
      const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
      localDiskMemo.set(cleanRel, bytes);
      return bytes;
    }
  } catch {
    // Running inside Workers isolate without local filesystem — expected when ASSETS/R2 handle serving
  }
  return null;
}

export interface StaticAssetOptions {
  /** Path relative to ./public directory starting with '/', e.g. '/images/logo-96.png' */
  assetPath: string;
  /** Optional R2 object key fallback, e.g. 'public/images/logo.png' */
  r2Key?: string;
  contentType: string;
  cacheControl?: string;
}

/**
 * Zero-bundle-bloat static binary serving:
 * 1. Cloudflare Workers Static Assets binding (env.ASSETS) — 0 KB Worker script footprint, global CDN edge cached
 * 2. Cloudflare R2 bucket fallback (env.MEDIA_BUCKET)
 * 3. Node.js local ./public disk fallback during Vitest unit tests
 */
export async function serveStaticOrR2Asset(c: Context, opts: StaticAssetOptions): Promise<Response> {
  const env: any = c.env || {};
  const cacheControl = opts.cacheControl || 'public, max-age=31536000, immutable';

  // 1. Primary: Cloudflare Workers Static Assets binding
  if (env.ASSETS && typeof env.ASSETS.fetch === 'function') {
    try {
      const assetUrl = new URL(opts.assetPath, c.req.url);
      const assetRes: Response = await env.ASSETS.fetch(new Request(assetUrl.toString(), { method: 'GET' }));
      if (assetRes && assetRes.ok && assetRes.body) {
        return new Response(assetRes.body, {
          status: 200,
          headers: {
            'Content-Type': opts.contentType,
            'Cache-Control': cacheControl
          }
        });
      }
    } catch (e) {
      console.warn('[STATIC ASSETS] ASSETS.fetch error for', opts.assetPath, e);
    }
  }

  // 2. Secondary: Cloudflare R2 bucket
  if (opts.r2Key && env.MEDIA_BUCKET && typeof env.MEDIA_BUCKET.get === 'function') {
    try {
      const object = await env.MEDIA_BUCKET.get(opts.r2Key);
      if (object && object.body) {
        const headers = new Headers();
        if (typeof object.writeHttpMetadata === 'function') {
          object.writeHttpMetadata(headers);
        }
        if (object.httpEtag) {
          headers.set('etag', object.httpEtag);
        }
        headers.set('Content-Type', opts.contentType);
        headers.set('Cache-Control', cacheControl);
        return new Response(object.body, { status: 200, headers });
      }
    } catch (e) {
      console.warn('[STATIC ASSETS] R2 fallback error for', opts.r2Key, e);
    }
  }

  // 3. Local Dev / Vitest Test Runner disk fallback
  if (!env.ASSETS) {
    const diskBytes = await readLocalPublicFileForTests(opts.assetPath);
    if (diskBytes) {
      return new Response(diskBytes as unknown as BodyInit, {
        status: 200,
        headers: {
          'Content-Type': opts.contentType,
          'Cache-Control': cacheControl
        }
      });
    }
  }

  return c.text('Asset not found.', 404);
}
