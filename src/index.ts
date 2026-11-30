/**
 * My SonicJS Application
 *
 * Entry point for your SonicJS headless CMS application
 */

import { createSonicJSApp, registerCollections } from '@sonicjs-cms/core'
import type { SonicJSConfig } from '@sonicjs-cms/core'

// Import your collection configurations
// Add new collections here after creating them in src/collections/
import blogPostsCollection from './collections/blog-posts.collection'
import categoriesCollection from './collections/categories.collection'
import companiesCollection from './collections/companies.collection'
import jobsCollection from './collections/jobs.collection'
import applicationsCollection from './collections/applications.collection'
import { publicRouter, renderNotFoundPage } from './routes/public'
import { evaluateBotShield, buildBotBlockedResponse } from './middleware/bot-shield'

// Register collections BEFORE creating the app
// This ensures they are synced to the database on startup
registerCollections([
  blogPostsCollection,
  categoriesCollection,
  companiesCollection,
  jobsCollection,
  applicationsCollection,
])

// Application configuration
const config: SonicJSConfig = {
  name: 'Jobs in Istanbul',
  collections: {
    autoSync: true
  },
  plugins: {
    directory: './src/plugins',
    autoLoad: false  // Set to true to auto-load custom plugins
  },
  auth: {
    extendBetterAuth: (opts) => {
      opts.appName = 'Jobs in Istanbul';
      return opts;
    }
  },
    middleware: {
    beforeAuth: [
      (async (c: any, next: any): Promise<any> => {
        let execCtx: any;
        try { execCtx = c.executionCtx; } catch (e) {}
        const botDecision = await evaluateBotShield(c.req.raw, c.env, execCtx);
        if (botDecision.blocked) {
          return buildBotBlockedResponse(botDecision);
        }

        const reqUrl = new URL(c.req.url);
        if (reqUrl.hostname === 'www.jobs-in-istanbul.com') {
          reqUrl.hostname = 'jobs-in-istanbul.com';
          return c.redirect(reqUrl.toString(), 301);
        }
        if (
          (c.req.method === 'GET' || c.req.method === 'HEAD') &&
          reqUrl.pathname.length > 1 &&
          reqUrl.pathname.endsWith('/') &&
          !reqUrl.pathname.startsWith('/admin') &&
          !reqUrl.pathname.startsWith('/auth') &&
          !reqUrl.pathname.startsWith('/api/')
        ) {
          reqUrl.pathname = reqUrl.pathname.replace(/\/+$/, '') || '/';
          return c.redirect(reqUrl.toString(), 301);
        }
        if (c.req.path === '/' || c.req.path === '') {
          let ctx: any;
          try { ctx = c.executionCtx; } catch (e) {}
          return publicRouter.fetch(c.req.raw, c.env, ctx);
        }
        if (c.req.path === '/api/resumes/download' || c.req.path === '/api/videos/stream') {
          let ctx: any;
          try { ctx = c.executionCtx; } catch (e) {}
          return employerPortalRouter.fetch(c.req.raw, c.env, ctx);
        }
        if (c.req.path.startsWith('/auth/')) {
          c.header('X-Robots-Tag', 'noindex, nofollow, noarchive');
        }
        await next();
        if (c.req.path.startsWith('/auth/') && c.res) {
          c.res.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
        }
        return;
      }) as any
    ]
  }
}

// Create the application
const app = createSonicJSApp(config)

export { app }

app.onError((err, c) => {
  console.error('[Global Error Handler]', err);

  const errMsg = err.message || '';
  if (
    errMsg.includes('D1_ERROR') || 
    errMsg.includes('SQLITE_BUSY') || 
    errMsg.includes('database is locked') ||
    errMsg.includes('exceeded D1') ||
    errMsg.includes('daily row read limit') ||
    errMsg.includes('7500')
  ) {
    return c.html(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Service Temporarily Unavailable</title>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <meta name="robots" content="noindex, nofollow">
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; text-align: center; padding: 50px 20px; background: #f8fafc; color: #334155; }
          .container { max-width: 500px; margin: 0 auto; background: white; padding: 40px; border-radius: 12px; box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1); }
          h1 { color: #0f172a; margin-bottom: 12px; font-size: 1.5rem; }
          p { margin-bottom: 20px; line-height: 1.6; font-size: 1rem; }
          .btn { background: #007bff; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: 700; display: inline-block; cursor: pointer; border: none; box-shadow: 0 4px 12px rgba(0,123,255,0.2); transition: all 0.2s; }
          .btn:hover { background: #0056b3; transform: translateY(-1px); }
        </style>
      </head>
      <body>
        <div class="container">
          <h1>مؤقتاً غير متاح / Temporarily Offline</h1>
          <p>الموقع يمر بعملية تحديث تلقائية سريعة للوظائف الآن. يرجى إعادة المحاولة خلال ثوانٍ معدودة.</p>
          <p>The site is undergoing a quick automated update. Please refresh in a few seconds.</p>
          <button class="btn" onclick="window.location.reload()">تحديث الصفحة / Refresh</button>
        </div>
      </body>
      </html>
    `, 503, {
      'Retry-After': '5',
      'Cache-Control': 'no-cache, no-store, must-revalidate'
    });
  }

  return c.text('Internal Server Error', 500);
});


// Import routers
import { seoRouter } from './routes/seo'
import { adminAiRouter } from './routes/admin-ai'
import { scraperRouter } from './routes/scraper-router'
import { employerPortalRouter } from './routes/employer-portal'
import { candidatePortalRouter } from './routes/candidate-portal'
import { aiFeaturesRouter } from './routes/ai-features'
import { careerBlogRouter } from './routes/career-blog'
import { insightsRouter } from './routes/insights'
import { currencyPricesRouter } from './routes/currency-prices'
import { goldPricesRouter } from './routes/gold-prices'
import { dutyPharmacyRouter } from './routes/duty-pharmacy'
import { rentCalculatorRouter } from './routes/rent-calculator'
import { fuelPricesRouter } from './routes/fuel-prices'
import { severanceCalculatorRouter } from './routes/severance-calculator'
import { turkeyLifeToolsRouter } from './routes/turkey-life-tools'
import { turkeyDailyToolsRouter } from './routes/turkey-daily-tools'
import { toolsHubRouter } from './routes/tools-hub'
import { mobileApiRouter } from './routes/mobile-api'
import { appsShowcaseRouter } from './routes/apps-showcase'
import { runScraper } from './services/scraper'
import { runTelegramScraper } from './services/telegram-scraper'
import { optimizeSeoWithGemini } from './services/gemini-seo'
import { runCurrencyScraper } from './services/currency-scraper'
import { runGoldScraper } from './services/gold-scraper'
import { runPharmacyScraper } from './services/pharmacy-scraper'
import { runFuelScraper } from './services/fuel-scraper'
import { sendFcmRatesNotification } from './services/fcm'
import { autoIndexUnindexedJobs } from './services/auto-indexing'

// Mount routes
app.route('/', publicRouter)
app.route('/', seoRouter)
app.route('/', appsShowcaseRouter)
app.route('/', adminAiRouter)
app.route('/', scraperRouter)
app.route('/', employerPortalRouter)
app.route('/', candidatePortalRouter)
app.route('/', aiFeaturesRouter)
app.route('/', careerBlogRouter)
app.route('/', insightsRouter)
app.route('/', currencyPricesRouter)
app.route('/', goldPricesRouter)
app.route('/', dutyPharmacyRouter)
app.route('/', rentCalculatorRouter)
app.route('/', fuelPricesRouter)
app.route('/', severanceCalculatorRouter)
app.route('/', turkeyLifeToolsRouter)
app.route('/', turkeyDailyToolsRouter)
app.route('/', toolsHubRouter)
app.route('/', mobileApiRouter)

// Branded HTML 404 for unknown localized public browser pages (preserving JSON 404 for API/assets)
app.notFound((c) => {
  const path = c.req.path || '';
  const localeMatch = path.match(/^\/(ar|en|tr|ru|fa|ur)(\/|$)/);
  if (
    (c.req.method === 'GET' || c.req.method === 'HEAD') &&
    localeMatch &&
    !path.includes('/api/') &&
    !/\.[a-z0-9]{2,5}$/i.test(path)
  ) {
    return renderNotFoundPage(c, localeMatch[1] as 'ar' | 'en' | 'tr' | 'ru' | 'fa' | 'ur');
  }
  return c.json({ error: 'Not Found' }, 404);
})

// Helper: Global HTTP Security Headers for comprehensive hardening
function applySecurityHeaders(headers: Headers): Headers {
  if (!headers.has('X-Content-Type-Options')) headers.set('X-Content-Type-Options', 'nosniff');
  if (!headers.has('X-Frame-Options')) headers.set('X-Frame-Options', 'SAMEORIGIN');
  if (!headers.has('Referrer-Policy')) headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (!headers.has('Permissions-Policy')) headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (!headers.has('Strict-Transport-Security')) headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  if (!headers.has('Content-Security-Policy')) headers.set('Content-Security-Policy', "base-uri 'self'; object-src 'none'; frame-ancestors 'self'");
  if (!headers.has('X-XSS-Protection')) headers.set('X-XSS-Protection', '1; mode=block');
  return headers;
}

// Isolate-level RAM cache for edge_cache_version (20s TTL) to avoid a remote KV read on every single edge hit
let memEdgeCacheVersion: string | null = null;
let memEdgeCacheVersionExp = 0;

// Export the application for both HTTP requests (fetch) and Cron triggers (scheduled)
export default {
  async fetch(request: Request, env: any, ctx: any) {
    // --- Layer 0: Edge Anti-Bot, Anti-Scraper & Exploit Shield ---
    const shieldDecision = await evaluateBotShield(request, env, ctx);
    if (shieldDecision.blocked) {
      const blockedRes = buildBotBlockedResponse(shieldDecision);
      applySecurityHeaders(blockedRes.headers);
      return blockedRes;
    }

    const url = new URL(request.url);

    // --- Canonical host & URL normalization (SEO) ---
    // 1. www.jobs-in-istanbul.com -> jobs-in-istanbul.com (single indexable host)
    if (url.hostname === 'www.jobs-in-istanbul.com') {
      url.hostname = 'jobs-in-istanbul.com';
      return Response.redirect(url.toString(), 301);
    }
    // 2. Strip trailing slashes on public GET/HEAD pages (/ar/ -> /ar, /ar/blog/ -> /ar/blog)
    if (
      (request.method === 'GET' || request.method === 'HEAD') &&
      url.pathname.length > 1 &&
      url.pathname.endsWith('/') &&
      !url.pathname.startsWith('/admin') &&
      !url.pathname.startsWith('/auth') &&
      !url.pathname.startsWith('/api/')
    ) {
      url.pathname = url.pathname.replace(/\/+$/, '') || '/';
      return Response.redirect(url.toString(), 301);
    }

    // Direct Mobile REST API dispatch (high-speed Hono execution, bypasses CMS collection catch-all)
    if (
      url.pathname.startsWith('/api/mobile/') ||
      url.pathname.startsWith('/api/v1/') ||
      url.pathname === '/api/currencies' ||
      url.pathname === '/api/gold' ||
      url.pathname === '/api/nobetci-eczaneler' ||
      url.pathname === '/api/kira-artis-orani' ||
      url.pathname === '/api/akaryakit-fiyatlari' ||
      url.pathname === '/api/fuel-prices' ||
      url.pathname === '/api/kidem-tazminati' ||
      url.pathname === '/api/severance-calculator' ||
      url.pathname === '/api/jobs' ||
      url.pathname === '/api/feed' ||
      url.pathname === '/api/config' ||
      url.pathname.startsWith('/api/jobs/') ||
      url.pathname.startsWith('/api/notifications/')
    ) {
      const res = await mobileApiRouter.fetch(request, env, ctx);
      const secureHeaders = new Headers(res.headers);
      applySecurityHeaders(secureHeaders);
      return new Response(res.body, {
        status: res.status,
        statusText: res.statusText,
        headers: secureHeaders
      });
    }

    // Static versioned CSS & media assets bypass KV version lookup for zero-overhead instant serving
    if (
      (request.method === 'GET' || request.method === 'HEAD') &&
      (url.pathname.startsWith('/css/') || url.pathname.startsWith('/public/images/') || url.pathname === '/favicon.ico' || url.pathname === '/icon-192.png')
    ) {
      const res = await publicRouter.fetch(request, env, ctx);
      const secureHeaders = new Headers(res.headers);
      applySecurityHeaders(secureHeaders);
      return new Response(res.body, {
        status: res.status,
        statusText: res.statusText,
        headers: secureHeaders
      });
    }

    // Serve app-ads.txt on root, /blog, /:locale/blog, or any subpath (Google AdMob / Google Play verification — never redirected)
    if (url.pathname === '/app-ads.txt' || url.pathname.endsWith('/app-ads.txt')) {
      const adsHeaders = new Headers({
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=86400'
      });
      applySecurityHeaders(adsHeaders);
      return new Response('google.com, pub-2220383290034920, DIRECT, f08c47fec0942fa0\n', {
        status: 200,
        headers: adsHeaders
      });
    }

    // Serve web /ads.txt: automatically 301-redirects to Ezoic Ads.txt Manager once configured or live,
    // while safely serving the direct AdSense record until Ezoic Ads.txt Manager finishes provisioning.
    if (url.pathname === '/ads.txt' || url.pathname.endsWith('/ads.txt')) {
      let ezoicRedirectTarget = String(env?.EZOIC_ADSTXT_URL || '').trim();
      if (!ezoicRedirectTarget && env?.CACHE_KV) {
        try {
          const kvTarget = await env.CACHE_KV.get('ezoic_adstxt_url');
          if (kvTarget && kvTarget.startsWith('https://')) {
            ezoicRedirectTarget = kvTarget.trim();
          }
        } catch {}
      }

      if (!ezoicRedirectTarget && env?.ENVIRONMENT === 'production' && url.pathname === '/ads.txt') {
        const defaultEzoicUrl = 'https://srv.adstxtmanager.com/19390/jobs-in-istanbul.com';
        try {
          const cachedState = env?.CACHE_KV ? await env.CACHE_KV.get('kv_ezoic_adstxt_active') : null;
          if (cachedState === '1') {
            ezoicRedirectTarget = defaultEzoicUrl;
          } else if (cachedState !== '0') {
            const probe = await fetch(defaultEzoicUrl, { signal: AbortSignal.timeout(2500) });
            const body = probe.ok ? await probe.text() : '';
            const isLive = probe.ok && body.includes(',') && body.trim().length > 20;
            if (env?.CACHE_KV) {
              env.CACHE_KV.put('kv_ezoic_adstxt_active', isLive ? '1' : '0', { expirationTtl: isLive ? 3600 : 60 }).catch(() => {});
            }
            if (isLive) ezoicRedirectTarget = defaultEzoicUrl;
          }
        } catch {}
      }

      if (ezoicRedirectTarget) {
        const redirectHeaders = new Headers({
          'Location': ezoicRedirectTarget,
          'Cache-Control': 'public, max-age=3600'
        });
        applySecurityHeaders(redirectHeaders);
        return new Response(null, { status: 301, headers: redirectHeaders });
      }

      const adsHeaders = new Headers({
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=300'
      });
      applySecurityHeaders(adsHeaders);
      return new Response('google.com, pub-2220383290034920, DIRECT, f08c47fec0942fa0\n', {
        status: 200,
        headers: adsHeaders
      });
    }

    // Normalize alias paths to canonical paths
    const routeAliases: Record<string, string> = {
      '/about-us': '/about',
      '/contact-us': '/contact',
      '/terms-of-service': '/terms',
      '/terms-and-conditions': '/terms',
      '/privacy-policy': '/privacy',
      '/cookie-policy': '/privacy',
      '/app-privacy': '/privacy',
    };
    const normalizedPath = routeAliases[url.pathname] || url.pathname;

    // Detect visitor language preference from Accept-Language header
    const getTargetLocale = (): 'ar' | 'en' | 'tr' | 'ru' | 'fa' | 'ur' => {
      const acceptLang = (request.headers.get('accept-language') || '').toLowerCase();
      if (acceptLang.startsWith('en')) return 'en';
      if (acceptLang.startsWith('tr')) return 'tr';
      if (acceptLang.startsWith('ru')) return 'ru';
      if (acceptLang.startsWith('fa')) return 'fa';
      if (acceptLang.startsWith('ur')) return 'ur';
      return 'ar';
    };

    // Redirect essential pages without locale prefix to localized version
    const bareRoutes = [
      '/about', '/contact', '/terms', '/privacy', '/blog', '/insights', '/companies', '/sitemap',
      '/currency-prices', '/gold-prices', '/nobetci-eczane', '/kira-artis-orani',
      '/akaryakit-fiyatlari', '/fuel-prices', '/kidem-tazminati-hesaplama', '/severance-calculator',
      '/dilekce-generator', '/istanbulkart-calculator', '/ikamet-calculator', '/imei-calculator',
      '/prayer-times', '/namaz-vakitleri', '/turkey-holidays', '/resmi-tatiller',
      '/istanbul-guide-directory', '/istanbul-posta-kodu', '/tools', '/araclar',
      '/workplace-quiz', '/ats-scanner',
      '/submit-job', '/install', '/salary-calculator',
      '/salary-calculator-2026', '/investor-calculator', '/work-permit-eligibility', 
      '/cv-optimizer', '/resume-builder', '/ai-job-matcher',
      '/jobs-for-arabs', '/jobs-without-turkish', '/entry-level-jobs', '/driver-jobs',
      '/restaurant-jobs', '/factory-jobs', '/call-center-jobs', '/jobs-for-women', '/student-jobs',
      '/medical-tourism-jobs', '/real-estate-jobs', '/tech-developer-jobs', '/translation-jobs',
      '/accounting-jobs', '/jobs-in-fatih', '/jobs-in-basaksehir', '/jobs-in-esenyurt',
      '/jobs-in-sisli', '/jobs-in-beylikduzu', '/jobs-in-taksim', '/jobs-in-kadikoy'
    ];

    if (bareRoutes.includes(normalizedPath)) {
      const targetLocale = getTargetLocale();
      return Response.redirect(`${url.origin}/${targetLocale}${normalizedPath}`, 302);
    }

    // Redirect bare /jobs or /{locale}/jobs (without slug) to homepage
    if (url.pathname === '/jobs' || url.pathname === '/jobs/') {
      const targetLocale = getTargetLocale();
      return Response.redirect(`${url.origin}/${targetLocale}`, 301);
    }
    const jobsListMatch = url.pathname.match(/^\/(ar|en|tr|ru|fa|ur)\/jobs\/?$/);
    if (jobsListMatch) {
      return Response.redirect(`${url.origin}/${jobsListMatch[1]}`, 301);
    }
    // Note: Root "/" is handled directly by publicRouter to return 200 OK with full HTML for Google AdSense verification


    // --- High-Performance Cloudflare Edge Caching Layer ---
    // Protects D1 database from hitting row read limits by serving public pages from Edge
    const isGetOrHead = request.method === 'GET' || request.method === 'HEAD';
    const isPublicRoute = isGetOrHead &&
      !url.pathname.startsWith('/admin') &&
      !url.pathname.startsWith('/api/') &&
      !url.pathname.startsWith('/candidate') &&
      !url.pathname.startsWith('/employer') &&
      !url.pathname.startsWith('/auth');

    // In Cloudflare Workers, caches.default represents the global zone cache
    const edgeCache = (typeof caches !== 'undefined' && (caches as any).default) ? (caches as any).default : null;
    const hasAuthHeader = request.headers.has('Authorization');
    // Only cache GET requests (HEAD requests must never poison the cache with 0-byte bodies)
    const isCacheEligible = request.method === 'GET' && isPublicRoute && !hasAuthHeader && !url.searchParams.has('nocache');

    // Build unique cache key URL with dynamic cache versioning for instant global edge invalidation
    let cacheVersion = 'v3';
    const nowTs = Date.now();
    if (memEdgeCacheVersion && nowTs < memEdgeCacheVersionExp && !url.searchParams.has('nocache')) {
      cacheVersion = memEdgeCacheVersion;
    } else if (env.CACHE_KV) {
      try {
        cacheVersion = (await env.CACHE_KV.get('edge_cache_version')) || 'v3';
        memEdgeCacheVersion = cacheVersion;
        memEdgeCacheVersionExp = nowTs + 20_000;
      } catch (e) {}
    }
    const cacheUrl = new URL(url.toString());
    cacheUrl.searchParams.set('__cv', cacheVersion);
    if (url.pathname === '/' || url.pathname === '') {
      // Partition root "/" edge cache cleanly by detected visitor language
      cacheUrl.searchParams.set('__lang', getTargetLocale());
    }

    const cacheKey = isCacheEligible ? new Request(cacheUrl.toString(), {
      method: 'GET',
      headers: {
        'Accept': request.headers.get('Accept') || 'text/html,*/*'
      }
    }) : null;

    if (isCacheEligible && edgeCache && cacheKey) {
      try {
        const cachedResponse = await edgeCache.match(cacheKey);
        if (cachedResponse) {
          const cachedBody = await cachedResponse.text();
          // Ensure cached content is genuine and non-empty (avoid serving poisoned 0-byte entries)
          if (cachedBody && cachedBody.length > 50) {
            const hitHeaders = new Headers(cachedResponse.headers);
            hitHeaders.set('X-Edge-Cache', 'HIT');
            applySecurityHeaders(hitHeaders);
            return new Response(cachedBody, {
              status: cachedResponse.status,
              statusText: cachedResponse.statusText,
              headers: hitHeaders
            });
          } else {
            // Evict corrupted/empty entry in background
            ctx.waitUntil(edgeCache.delete(cacheKey));
          }
        }
      } catch (cacheMatchErr) {
        console.warn('[EDGE CACHE MATCH ERROR]', cacheMatchErr);
      }
    }

    let response: Response;
    try {
      response = await app.fetch(request, env, ctx);
    } catch (fetchErr: any) {
      console.error('[WORKER FETCH ERROR]', fetchErr);
      return new Response('Temporary Server Update in Progress. Please reload in a moment.', {
        status: 500,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    }

    // Store successful public responses in Cloudflare Edge Cache
    if (isCacheEligible && edgeCache && cacheKey && response && response.status === 200) {
      const contentType = response.headers.get('content-type') || '';
      const isContentCacheable =
        contentType.includes('text/html') ||
        contentType.includes('application/xml') ||
        contentType.includes('text/xml') ||
        contentType.includes('application/json') ||
        contentType.includes('text/plain');

      if (isContentCacheable) {
        try {
          const bodyText = await response.text();
          // Only cache non-empty responses to prevent 0-byte cache poisoning
          if (bodyText && bodyText.length > 50) {
            const cacheHeaders = new Headers(response.headers);
            // Strip set-cookie so Cloudflare Edge doesn't treat public pages as private sessions
            cacheHeaders.delete('set-cookie');
            // Preserve explicit long-TTL Cache-Control from tool/static/blog routes (e.g. s-maxage=3600 / 1800 / 86400);
            // use fast 5-minute edge cache + 1-hour stale-while-revalidate for dynamic homepages & listings.
            const existingCc = cacheHeaders.get('Cache-Control') || '';
            const sMaxMatch = existingCc.match(/s-maxage=(\d+)/i);
            const hasLongEdgeTtl = Boolean(sMaxMatch && parseInt(sMaxMatch[1], 10) > 120 && !/no-store|private/i.test(existingCc));
            if (!hasLongEdgeTtl) {
              cacheHeaders.set('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=3600');
              cacheHeaders.set('CDN-Cache-Control', 'public, max-age=300, stale-while-revalidate=3600');
            } else if (!cacheHeaders.has('CDN-Cache-Control')) {
              cacheHeaders.set('CDN-Cache-Control', `public, max-age=${sMaxMatch![1]}, stale-while-revalidate=86400`);
            }
            if (url.pathname === '/' || url.pathname === '') {
              cacheHeaders.set('Vary', 'Accept-Language');
            }
            cacheHeaders.set('X-Edge-Cache', 'MISS');
            applySecurityHeaders(cacheHeaders);

            const responseToCache = new Response(bodyText, {
              status: response.status,
              statusText: response.statusText,
              headers: cacheHeaders
            });

            ctx.waitUntil(edgeCache.put(cacheKey, responseToCache));

            return new Response(bodyText, {
              status: response.status,
              statusText: response.statusText,
              headers: cacheHeaders
            });
          }
        } catch (cachePutErr) {
          console.warn('[EDGE CACHE PUT ERROR]', cachePutErr);
        }
      }
    }

    // Apply security headers to non-cached responses
    const secureHeaders = new Headers(response.headers);
    applySecurityHeaders(secureHeaders);

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: secureHeaders
    });
  },
  async scheduled(_event: any, env: any, ctx: any) {
    ctx.waitUntil((async () => {
      console.log('[CRON] Starting robust scheduled execution cycle at', new Date().toISOString());

      // ----------------------------------------------------
      // 1. Currency Scraper (PRIORITY 1 - Fast, Essential, Writes to KV)
      // ----------------------------------------------------
      try {
        console.log('[CRON CURRENCY] Running currency scraper...');
        const currPrices = await runCurrencyScraper({
          DB: env.DB,
          CACHE_KV: env.CACHE_KV,
          GEMINI_API_KEY: env.GEMINI_API_KEY
        });
        console.log(`[CRON CURRENCY] Currency scraper finished successfully. Updated ${currPrices?.length || 0} currencies.`);
        if (currPrices && currPrices.length > 0) {
          const usd = currPrices.find((p: any) => p.code === 'USD');
          const eur = currPrices.find((p: any) => p.code === 'EUR');
          const summary = `الدولار: ${usd?.sell || '-'} TL | اليورو: ${eur?.sell || '-'} TL`;
          await sendFcmRatesNotification(env, 'currency', summary).catch(() => {});
        }
      } catch (currErr) {
        console.error('[CRON CURRENCY] Currency scraper execution error:', currErr);
      }

      // ----------------------------------------------------
      // 2. Gold Scraper (PRIORITY 2 - Fast, Essential, Writes to KV)
      // ----------------------------------------------------
      try {
        console.log('[CRON GOLD] Running gold scraper...');
        const goldMetals = await runGoldScraper({
          DB: env.DB,
          CACHE_KV: env.CACHE_KV,
          GEMINI_API_KEY: env.GEMINI_API_KEY
        });
        console.log(`[CRON GOLD] Gold scraper finished successfully. Updated ${goldMetals?.length || 0} metals.`);
        if (goldMetals && goldMetals.length > 0) {
          const g24 = goldMetals.find((m: any) => m.name?.includes('24') || m.karat === 24);
          const summary = `عيار 24: ${g24?.sell || '-'} TL`;
          await sendFcmRatesNotification(env, 'gold', summary).catch(() => {});
        }
      } catch (goldErr) {
        console.error('[CRON GOLD] Gold scraper execution error:', goldErr);
      }

      // ----------------------------------------------------
      // 2.5 Pharmacy Scraper (Istanbul 39 Districts On-Duty Sync)
      // ----------------------------------------------------
      try {
        await runPharmacyScraper(env);
      } catch (pharmErr) {
        console.error('[CRON PHARMACY] Pharmacy scraper error:', pharmErr);
      }

      // ----------------------------------------------------
      // 2.6 Fuel Scraper (Istanbul Fuel Prices Sync)
      // ----------------------------------------------------
      try {
        await runFuelScraper(env);
      } catch (fuelErr) {
        console.error('[CRON FUEL] Fuel scraper error:', fuelErr);
      }

      // Fast Currency & Gold scrapers run every 15 minutes!
      // Heavier batch jobs (Web/Telegram scrapers, SEO optimizer, Auto-indexing) run once every hour.
      const currentMinute = new Date().getMinutes();
      const shouldRunHourlyJobs = currentMinute < 15;

      if (!shouldRunHourlyJobs) {
        console.log('[CRON] Completed 15-minute live price update cycle. Skipping hourly scrapers.');
      } else {
        // ----------------------------------------------------
        // 3. Web Job Scraper (PRIORITY 3 - Safe batch limit: 3)
        // ----------------------------------------------------
        try {
          console.log('[CRON WEB SCRAPER] Running web scraper...');
        const webResult = await runScraper(
          {
            DB: env.DB,
            AI: env.AI,
            CACHE_KV: env.CACHE_KV,
            MEDIA_BUCKET: env.MEDIA_BUCKET,
            GEMINI_API_KEY: env.GEMINI_API_KEY,
            TELEGRAM_BOT_TOKEN: env.TELEGRAM_BOT_TOKEN,
            TELEGRAM_CHANNEL_ID: env.TELEGRAM_CHANNEL_ID
          },
          3
        );
        console.log(`[CRON WEB SCRAPER] Result: Scraped ${webResult.scraped}/${webResult.processed}. Errors: ${webResult.errors}`);
      } catch (webErr) {
        console.error('[CRON WEB SCRAPER] Web scraper execution error:', webErr);
      }

      // Brief pause between scrapers
      await new Promise(resolve => setTimeout(resolve, 2000));

      // ----------------------------------------------------
      // 4. Telegram Job Scraper (PRIORITY 4 - Safe batch limit: 3)
      // ----------------------------------------------------
      try {
        console.log('[CRON TELEGRAM SCRAPER] Running Telegram scraper...');
        const tgResult = await runTelegramScraper(
          {
            DB: env.DB,
            AI: env.AI,
            CACHE_KV: env.CACHE_KV,
            MEDIA_BUCKET: env.MEDIA_BUCKET,
            GEMINI_API_KEY: env.GEMINI_API_KEY,
            TELEGRAM_BOT_TOKEN: env.TELEGRAM_BOT_TOKEN,
            TELEGRAM_CHANNEL_ID: env.TELEGRAM_CHANNEL_ID
          },
          3
        );
        console.log(`[CRON TELEGRAM SCRAPER] Result: Scraped ${tgResult.scraped}/${tgResult.processed}. Errors: ${tgResult.errors}`);
      } catch (tgErr) {
        console.error('[CRON TELEGRAM SCRAPER] Telegram scraper execution error:', tgErr);
      }

      // Invalidate recent jobs cache and bump edge cache version so new jobs appear instantly everywhere
      if (env.CACHE_KV) {
        await env.CACHE_KV.delete('kv_jobs_recent').catch(() => {});
        await env.CACHE_KV.put('edge_cache_version', 'v_' + Date.now()).catch(() => {});
      }

      // ----------------------------------------------------
      // 5. Auto SEO Optimizer (PRIORITY 5 - Safe batch limit: 2)
      // ----------------------------------------------------
      if (env.GEMINI_API_KEY && env.DB) {
        console.log('[CRON SEO] Running Auto SEO Optimizer...');
        try {
          const db = env.DB;
          const jobsResult = await db.prepare(
            `SELECT id, slug, data FROM documents WHERE type_id = 'jobs' AND is_published = 1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 10`
          ).all().catch((d1Err: any) => {
            console.warn('[CRON SEO] D1 query skipped (possible daily limit):', d1Err.message);
            return null;
          });

          const jobs = jobsResult?.results || [];
          let optimizedCount = 0;

          for (const row of jobs) {
            if (optimizedCount >= 2) break; // Limit to 2 per cron run to preserve execution time

            let jobData: any;
            try {
              jobData = JSON.parse(row.data);
            } catch (e) {
              continue;
            }

            const hasKeywords = jobData.seoKeywords && (
              (Array.isArray(jobData.seoKeywords) && jobData.seoKeywords.length > 0) ||
              (typeof jobData.seoKeywords === 'string' && jobData.seoKeywords.trim().length > 0)
            );
            const hasDescription = jobData.seoDescription && jobData.seoDescription.trim().length > 0;
            const hasAllTranslations = jobData.title_ar && jobData.title_en && jobData.title_tr && jobData.title_ru && jobData.title_fa && jobData.title_ur &&
                                       jobData.description_ar && jobData.description_en && jobData.description_tr && jobData.description_ru && jobData.description_fa && jobData.description_ur;

            if (hasKeywords && hasDescription && hasAllTranslations) {
              continue;
            }

            const title = jobData.title_en || jobData.title_ar || 'Job Title';
            const desc = jobData.description_en || jobData.description_ar || 'Job Description';
            const locale = jobData.language === 'ar' ? 'ar' : 'en';

            const seoResult = await optimizeSeoWithGemini(
              env.GEMINI_API_KEY,
              title,
              desc,
              locale
            );

            const updatedData = {
              ...jobData,
              title_ar: seoResult.title_ar || jobData.title_ar || title,
              title_en: seoResult.title_en || jobData.title_en || title,
              title_tr: seoResult.title_tr || jobData.title_tr || title,
              title_ru: seoResult.title_ru || jobData.title_ru || title,
              title_fa: seoResult.title_fa || jobData.title_fa || title,
              title_ur: seoResult.title_ur || jobData.title_ur || title,
              description_ar: seoResult.description_ar || jobData.description_ar || desc,
              description_en: seoResult.description_en || jobData.description_en || desc,
              description_tr: seoResult.description_tr || jobData.description_tr || desc,
              description_ru: seoResult.description_ru || jobData.description_ru || desc,
              description_fa: seoResult.description_fa || jobData.description_fa || desc,
              description_ur: seoResult.description_ur || jobData.description_ur || desc,
              seoKeywords: seoResult.keywords || [],
              seoDescription: seoResult.seoDescription || ''
            };

            await db.prepare(
              `UPDATE documents SET data = ?, title = ?, updated_at = ? WHERE id = ?`
            ).bind(JSON.stringify(updatedData), seoResult.title_en || jobData.title_en || title, Date.now(), row.id).run().catch((d1Err: any) => {
              console.warn('[CRON SEO] D1 update skipped:', d1Err.message);
            });

            optimizedCount++;
            await new Promise(r => setTimeout(r, 1000));
          }
          console.log(`[CRON SEO] Auto SEO Optimizer Success: Optimized ${optimizedCount} listings.`);
        } catch (seoErr) {
          console.error('[CRON SEO] Auto SEO Optimizer execution error:', seoErr);
        }
      }

      // ----------------------------------------------------
      // 6. Autonomous Search Engine Auto-Indexing Engine
      // (Google Indexing API, IndexNow Bing/Yandex, Sitemap Pings)
      // ----------------------------------------------------
      try {
        console.log('[CRON AUTO-INDEX] Running Autonomous Search Engine Indexing...');
        const indexResult = await autoIndexUnindexedJobs(env, 15);
        console.log(`[CRON AUTO-INDEX] Catch-up finished: ${indexResult.processed} processed, ${indexResult.indexed} submitted.`);
      } catch (autoIndexErr) {
        console.error('[CRON AUTO-INDEX] Error running autonomous indexing:', autoIndexErr);
      }
      }

      console.log('[CRON] Scheduled execution cycle finished successfully.');
    })());
  }
}

