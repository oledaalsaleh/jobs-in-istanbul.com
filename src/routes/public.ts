import { Hono } from 'hono'
import { generateMetaTags, generateJsonLd, extractSalaryFromText } from '../utils/seo-helper'
import { isJobExpired, getExplicitJobDeadline, getJobNativeLocales, JOB_VALIDITY_DAYS } from '../utils/job-validity'
import { safeQuery } from '../utils/db-helper'
import { validateJobSubmission, validateTurnstile, rateLimiter, logSecurityEvent } from '../middleware/security'
import { themeCss } from '../public/css/theme'
import { layoutCss } from '../public/css/layout'
import { sendTelegramAlert } from '../services/telegram'
import { assignJobImage } from '../services/scraper'
import { optimizeSeoWithGemini } from '../services/gemini-seo'
import { FAVICON_BASE64, LOGO_BASE64 } from '../utils/logo-base64'
import { autoIndexAndNotifyJob } from '../services/auto-indexing'
import { ICONS_3D_BASE64 } from '../data/icons-3d-data'
import { TURKEY_GUIDE_APP_ICON_BASE64 } from '../data/turkey-guide-app-icon'
import { PROMO_BANNER_150K_BASE64 } from '../data/promo-banner-data'
import { seededArticles, EXCLUDED_SITEMAP_BLOG_SLUGS } from '../data/seeded-blog-articles'
import { 
  getFallbackJobs, 
  getFallbackCategories, 
  getFallbackCompanies, 
  getFallbackJobBySlug 
} from '../data/fallback-dataset'

export const publicRouter = new Hono()

export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.jobsistanbul.app';
export const TURKEY_TRAVEL_GUIDE_PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.trabzon.turkey.travel.guide';
export const TURKEY_TRAVEL_GUIDE_BANNER_IMG = '/public/images/trabzon-app/turkey_travel_guide_offline_banner.jpg';

export function renderGooglePlayBadge(t: any, size: 'sm' | 'md' | 'lg' = 'md') {
  const iconSize = size === 'sm' ? 16 : (size === 'lg' ? 26 : 20);
  const padding = size === 'sm' ? '6px 12px' : (size === 'lg' ? '10px 20px' : '8px 14px');
  const subSize = size === 'sm' ? '0.58rem' : (size === 'lg' ? '0.68rem' : '0.62rem');
  const titleSize = size === 'sm' ? '0.85rem' : (size === 'lg' ? '1.1rem' : '0.95rem');
  
  return `
    <a href="${PLAY_STORE_URL}" target="_blank" rel="noopener" class="google-play-badge google-play-badge-${size}" title="${t.downloadOnPlayStore || 'Google Play'}" style="display: inline-flex; align-items: center; gap: 8px; background: #000000; color: #ffffff !important; padding: ${padding}; border-radius: 8px; text-decoration: none; font-family: inherit; box-shadow: 0 4px 14px rgba(0,0,0,0.18); transition: all 0.2s ease; border: 1px solid rgba(255,255,255,0.2);">
      <svg viewBox="0 0 512 512" width="${iconSize}" height="${iconSize}" aria-hidden="true" style="flex-shrink: 0;">
        <path fill="#410599" d="M32.5 17.5C30.2 19.9 29 23.3 29 27.6v456.8c0 4.3 1.2 7.7 3.5 10.1l1.3 1.2L290.4 239v-6L33.8 16.3l-1.3 1.2z"/>
        <path fill="#F44336" d="M376.6 325.2l-86.2-86.2V233l86.2-86.2 1.3.7 102.2 58.1c2.9 1.7 4.9 4.8 4.9 8.4s-2 6.7-4.9 8.4l-102.2 58.1-1.3.7z"/>
        <path fill="#FFC107" d="M377.9 324.5L290.4 237 33.8 493.6c3.1 3.3 8.3 4.2 13 1.5l331.1-170.6"/>
        <path fill="#00E676" d="M377.9 187.5L46.8 16.9c-4.7-2.7-9.9-1.8-13 1.5L290.4 255l87.5-67.5z"/>
      </svg>
      <div class="gp-text" style="display: flex; flex-direction: column; line-height: 1.1; text-align: start;">
        <span class="gp-sub" style="font-size: ${subSize}; text-transform: uppercase; letter-spacing: 0.4px; opacity: 0.85; font-weight: 600;">${t.getItOn || 'GET IT ON'}</span>
        <span class="gp-title" style="font-size: ${titleSize}; font-weight: 800; letter-spacing: 0.2px;">Google Play</span>
      </div>
    </a>
  `;
}

/**
 * In-Feed Google Play Native Sponsored Ad Banner for Turkey Travel Guide Offline App
 */
export function renderTravelGuideInFeedAd(locale: string): string {
  const isRtl = locale === 'ar' || locale === 'fa' || locale === 'ur';

  const translations: Record<string, {
    sponsorText: string;
    adTag: string;
    appTitle: string;
    freeBadge: string;
    appDescription: string;
    chip1: string;
    chip2: string;
    chip3: string;
    chip4: string;
    compatibility: string;
    ctaSub: string;
    ctaMain: string;
  }> = {
    ar: {
      sponsorText: 'تطبيق موصى به للمقيمين والسياح في تركيا',
      adTag: 'إعلان',
      appTitle: 'دليل تركيا السياحي بدون نت',
      freeBadge: 'مجاني 100%',
      appDescription: 'دليلك السياحي الشامل لإسطنبول، طرابزون، الشمال التركي وجميع معالم تركيا. خرائط تفاعلية وإحداثيات سياحية وجداول يومية تعمل بالكامل دون الحاجة لإنترنت إطلاقاً.',
      chip1: 'يعمل بدون إنترنت 📴',
      chip2: 'إسطنبول وطرابزون 🌲',
      chip3: 'خرائط وإحداثيات GPS 🗺️',
      chip4: 'جداول سياحية يومية 📅',
      compatibility: 'متوافق مع هواتف أندرويد • آمن وموثوق',
      ctaSub: 'متاح الآن مجاناً',
      ctaMain: 'تثبيت من Google Play'
    },
    en: {
      sponsorText: 'Recommended App for Visitors & Expats in Turkey',
      adTag: 'Sponsored',
      appTitle: 'Turkey Travel Guide Offline',
      freeBadge: '100% Free',
      appDescription: 'Your complete offline travel guide to Istanbul, Trabzon, Black Sea & top Turkish destinations. Interactive offline maps, GPS spots, and curated itineraries with zero mobile data required.',
      chip1: '100% Offline 📴',
      chip2: 'Istanbul & Trabzon 🌲',
      chip3: 'GPS Offline Maps 🗺️',
      chip4: 'Daily Itineraries 📅',
      compatibility: 'Compatible with all Android phones • Verified & Safe',
      ctaSub: 'GET IT ON',
      ctaMain: 'Install on Google Play'
    },
    tr: {
      sponsorText: 'Türkiye Gezi ve Seyahat Rehberi Uygulaması',
      adTag: 'Sponsorlu',
      appTitle: 'İnternetsiz Türkiye Gezi Rehberi',
      freeBadge: '%100 Ücretsiz',
      appDescription: 'İstanbul, Trabzon, Karadeniz ve tüm Türkiye için kapsamlı çevrimdışı gezi rehberi. İnternet olmadan çalışan haritalar, GPS konumları ve hazır gezi rotaları.',
      chip1: 'Çevrimdışı Çalışır 📴',
      chip2: 'İstanbul & Trabzon 🌲',
      chip3: 'GPS Haritaları 🗺️',
      chip4: 'Günlük Gezi Rotaları 📅',
      compatibility: 'Tüm Android cihazlarla uyumlu • Güvenli',
      ctaSub: 'GOOGLE PLAY\'DEN',
      ctaMain: 'Hemen Ücretsiz Yükle'
    }
  };

  const ad = translations[locale] || translations.en;

  return `
  <!-- IN-FEED NATIVE GOOGLE PLAY SPONSORED CARD -->
  <div class="native-ad-feed-card" data-ad-unit="google-play-turkey-guide">
    <div class="ad-header-row">
      <div class="ad-badge-group">
        <span class="ad-tag-pill">${ad.adTag}</span>
        <span class="ad-sponsor-label">
          <i class="fa-brands fa-google-play" style="color: #00c353;"></i>
          ${ad.sponsorText}
        </span>
      </div>
      <div class="ad-rating-box" title="Google Play Official App">
        <i class="fa-brands fa-google-play" style="color: #00c353;"></i>
        <span>1,000+</span>
        <span class="ad-rating-count">Google Play</span>
      </div>
    </div>

    <div class="ad-content-wrapper">
      <div class="ad-top-flex-mobile">
        <a href="${TURKEY_TRAVEL_GUIDE_PLAY_STORE_URL}" target="_blank" rel="noopener noreferrer sponsored" class="ad-icon-box" title="${ad.appTitle}">
          <img src="/public/images/turkey-guide-app.png" alt="${ad.appTitle}" class="ad-app-img" width="72" height="72" loading="lazy" onerror="this.src='/public/images/3d-icons/tourism.png';">
          <span class="ad-offline-tag"><i class="fa-solid fa-wifi-slash"></i> Offline</span>
        </a>
        <div class="ad-info-box">
          <div class="ad-headline-row">
            <a href="${TURKEY_TRAVEL_GUIDE_PLAY_STORE_URL}" target="_blank" rel="noopener noreferrer sponsored" class="ad-app-title">${ad.appTitle}</a>
            <span class="ad-pill-free">${ad.freeBadge}</span>
          </div>
          <p class="ad-text-desc">${ad.appDescription}</p>
          <div class="ad-tags-row">
            <span class="ad-chip-item"><i class="fa-solid fa-cloud-arrow-down"></i> ${ad.chip1}</span>
            <span class="ad-chip-item"><i class="fa-solid fa-mountain-sun"></i> ${ad.chip2}</span>
            <span class="ad-chip-item"><i class="fa-solid fa-location-dot"></i> ${ad.chip3}</span>
            <span class="ad-chip-item"><i class="fa-solid fa-calendar-check"></i> ${ad.chip4}</span>
          </div>
        </div>
      </div>

      <div class="ad-cta-side">
        <a href="${TURKEY_TRAVEL_GUIDE_PLAY_STORE_URL}" target="_blank" rel="noopener noreferrer sponsored" class="ad-play-button" title="${ad.ctaMain}">
          <svg viewBox="0 0 512 512" width="22" height="22" aria-hidden="true" style="flex-shrink: 0;">
            <path fill="#410599" d="M32.5 17.5C30.2 19.9 29 23.3 29 27.6v456.8c0 4.3 1.2 7.7 3.5 10.1l1.3 1.2L290.4 239v-6L33.8 16.3l-1.3 1.2z"/>
            <path fill="#F44336" d="M376.6 325.2l-86.2-86.2V233l86.2-86.2 1.3.7 102.2 58.1c2.9 1.7 4.9 4.8 4.9 8.4s-2 6.7-4.9 8.4l-102.2 58.1-1.3.7z"/>
            <path fill="#FFC107" d="M377.9 324.5L290.4 237 33.8 493.6c3.1 3.3 8.3 4.2 13 1.5l331.1-170.6"/>
            <path fill="#00E676" d="M377.9 187.5L46.8 16.9c-4.7-2.7-9.9-1.8-13 1.5L290.4 255l87.5-67.5z"/>
          </svg>
          <div class="ad-btn-texts">
            <span class="ad-btn-sub">${ad.ctaSub}</span>
            <span class="ad-btn-title">${ad.ctaMain}</span>
          </div>
          <i class="fa-solid fa-arrow-${isRtl ? 'left' : 'right'}" style="margin-inline-start: 4px; font-size: 0.85rem; opacity: 0.85;"></i>
        </a>
        <div class="ad-sub-note">
          <i class="fa-solid fa-shield-halved" style="color: #10b981;"></i>
          <span>${ad.compatibility}</span>
        </div>
      </div>
    </div>
  </div>`;
}

/**
 * Permanent Google Ad style Featured Job Banner (150K TRY)
 */
export function renderPermanentJobPromoAd(locale: string, variant: 'drawer' | 'sidebar' | 'infeed' | 'top' = 'drawer'): string {
  const isRtl = locale === 'ar' || locale === 'fa' || locale === 'ur';

  const t = {
    ar: {
      adTag: 'تطبيقنا الرسمي',
      tagline: 'تطبيق وظائف تركيا وإسطنبول على Google Play',
      title: 'تطبيق وظائف تركيا وإسطنبول الرسمي',
      sub: 'تصفح الوظائف يومياً • تنبيهات فورية • مجاني 100%',
      cta: 'تثبيت من Google Play',
      action: 'حمل التطبيق مجاناً'
    },
    en: {
      adTag: 'Official App',
      tagline: 'Turkey & Istanbul Jobs on Google Play',
      title: 'Official Turkey & Istanbul Jobs App',
      sub: 'Daily Job Listings • Instant Alerts • 100% Free',
      cta: 'Install on Google Play',
      action: 'Get Free App'
    },
    tr: {
      adTag: 'Resmi Uygulama',
      tagline: 'Google Play’de İstanbul İş İlanları Uygulaması',
      title: 'Resmi İstanbul İş İlanları Uygulaması',
      sub: 'Günlük İlanlar • Anlık Bildirimler • %100 Ücretsiz',
      cta: 'Google Play’den Yükle',
      action: 'Ücretsiz İndir'
    }
  }[locale as 'ar' | 'en' | 'tr'] || {
    adTag: 'Official App',
    tagline: 'Turkey & Istanbul Jobs on Google Play',
    title: 'Official Turkey & Istanbul Jobs App',
    sub: 'Daily Job Listings • Instant Alerts • 100% Free',
    cta: 'Install on Google Play',
    action: 'Get Free App'
  };

  const imgUrl = '/public/images/istanbul-app/featured_job_promo_150k.jpg';
  const targetUrl = PLAY_STORE_URL;

  const maxW = variant === 'drawer' ? '100%' : (variant === 'sidebar' ? '100%' : '420px');
  const maxImgH = variant === 'drawer' ? '180px' : (variant === 'top' ? '240px' : '220px');

  return `
  <!-- Official Mobile App Companion Card -->
  <div class="permanent-job-ad-box ad-variant-${variant}" style="width: 100%; max-width: ${maxW}; margin: ${variant === 'drawer' ? '12px auto' : (variant === 'sidebar' ? '16px auto' : '18px auto')};">
    <div style="background: var(--bg-card); border: 1px solid var(--border); border-radius: 14px; overflow: hidden; box-shadow: var(--shadow-sm); transition: border-color 0.2s ease;">
      <div style="display: flex; align-items: center; justify-content: space-between; padding: 8px 12px; background: var(--bg-subtle); border-bottom: 1px solid var(--border); font-size: 0.74rem; color: var(--text-muted);">
        <div style="display: flex; align-items: center; gap: 6px;">
          <span style="background: var(--primary); color: #ffffff; font-weight: 700; font-size: 0.66rem; padding: 2px 7px; border-radius: 4px;">${t.adTag}</span>
          <span style="font-weight: 700; color: var(--text-heading);">${t.tagline}</span>
        </div>
        <i class="fa-brands fa-google-play" style="font-size: 0.8rem; color: #059669;" aria-hidden="true"></i>
      </div>

      <a href="${targetUrl}" target="_blank" rel="noopener noreferrer" title="${t.title}" style="display: block; text-decoration: none; overflow: hidden; background: #0f172a; line-height: 0; text-align: center;">
        <img src="${imgUrl}" alt="${t.title}" loading="lazy" decoding="async" width="600" height="900" style="width: 100%; max-height: ${maxImgH}; height: auto; display: block; object-fit: cover; margin: 0 auto;">
      </a>

      <a href="${targetUrl}" target="_blank" rel="noopener noreferrer" style="display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 14px; background: #0f172a; color: #ffffff !important; text-decoration: none; border-top: 1px solid rgba(255,255,255,0.1);">
        <span style="font-weight: 700; font-size: 0.82rem;">${t.cta}</span>
        <span style="font-size: 0.74rem; color: #38bdf8; font-weight: 600;">${t.action} <i class="fa-solid fa-arrow-${isRtl ? 'left' : 'right'}" style="margin-inline-start: 4px;"></i></span>
      </a>
    </div>
  </div>`;
}

/** Internal placeholder text the scraper stores on auto-created companies (not for public display). */
export function isPlaceholderCompanyDesc(desc: unknown): boolean {
  return /^\s*automatically created company/i.test(String(desc ?? ''));
}

export function formatPublicEmployerName(rawName: unknown, locale: string = 'ar'): string {
  const name = String(rawName || '').replace(/\s+/g, ' ').trim();
  const isGeneric =
    !name ||
    name.length < 2 ||
    /^(?:acme(?:\s+\w+)*|adwhit|jobsintr(?:\.net)?|company|unknown|unspecified(?:\s+company)?|confidential|n\/a|none|shop\s*owner|private\s+dental\s+clinic|istanbul\s+employer|شركة\s+غير\s+محددة)$/i.test(name) ||
    /acme\s*corp|adwhit/i.test(name);
  if (isGeneric) {
    if (locale === 'ar') return 'جهة عمل في إسطنبول';
    if (locale === 'tr') return 'İstanbul İşvereni';
    return 'Istanbul Employer';
  }
  return name;
}

export const ISTANBUL_DISTRICTS = [
  { en: 'Adalar', ar: 'الأمراء' },
  { en: 'Arnavutkoy', ar: 'أرناؤوط كوي' },
  { en: 'Atasehir', ar: 'أتاشهير' },
  { en: 'Avcilar', ar: 'أفجلار' },
  { en: 'Bagcilar', ar: 'باغجيلار' },
  { en: 'Bahcelievler', ar: 'باهتشلي إيفلر' },
  { en: 'Bakirkoy', ar: 'باكركوي' },
  { en: 'Basaksehir', ar: 'باشاك شهير' },
  { en: 'Bayrampase', ar: 'بايرام باشا' },
  { en: 'Besiktas', ar: 'بشيكتاش' },
  { en: 'Beykoz', ar: 'بيكوز' },
  { en: 'Beylikduzu', ar: 'بيليك دوزو' },
  { en: 'Beyoglu', ar: 'بي أوغلو' },
  { en: 'Buyukcekmece', ar: 'بويوك تشكمجة' },
  { en: 'Catalca', ar: 'تشاتالجا' },
  { en: 'Cekmekoy', ar: 'تشيكمه كوي' },
  { en: 'Esenler', ar: 'إيسنلر' },
  { en: 'Esenyurt', ar: 'إسنيورت' },
  { en: 'Eyupsultan', ar: 'أيوب سلطان' },
  { en: 'Fatih', ar: 'الفاتح' },
  { en: 'Gaziosmanpasa', ar: 'غازي عثمان باشا' },
  { en: 'Gungoren', ar: 'غونغورين' },
  { en: 'Kadikoy', ar: 'كاديكوي' },
  { en: 'Kagithane', ar: 'كاغد خانة' },
  { en: 'Kartal', ar: 'كارتال' },
  { en: 'Kucukcekmece', ar: 'كوتشوك تشكمجة' },
  { en: 'Maltepe', ar: 'مالتبة' },
  { en: 'Pendik', ar: 'بينديك' },
  { en: 'Sancaktepe', ar: 'سانجاك تبه' },
  { en: 'Sariyer', ar: 'ساريير' },
  { en: 'Silivri', ar: 'سيليفري' },
  { en: 'Sultanbeyli', ar: 'سلطان بيلي' },
  { en: 'Sultangazi', ar: 'سلطان غازي' },
  { en: 'Sile', ar: 'شيله' },
  { en: 'Sisli', ar: 'شيشلي' },
  { en: 'Tuzla', ar: 'توزلا' },
  { en: 'Umraniye', ar: 'عمرانية' },
  { en: 'Uskudar', ar: 'أوسكودار' },
  { en: 'Zeytinburnu', ar: 'زيتون بورنو' }
];

// Safe one-time CSS minifier (runs once at Worker isolate startup; preserves calc() operators and @media spacing)
function minifyCssSafe(css: string): string {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s*\n\s*/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s*([{};:,>~])\s*/g, '$1')
    .replace(/;}/g, '}')
    .replace(/@media\s*\(/g, '@media (')
    .replace(/\band\(/g, 'and (')
    .trim();
}

const MINIFIED_THEME_CSS = minifyCssSafe(themeCss);
const MINIFIED_LAYOUT_CSS = minifyCssSafe(layoutCss);

// Content hash (FNV-1a) so stylesheet URLs change automatically whenever the CSS changes
function cssHash(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}
const THEME_CSS_VERSION = cssHash(MINIFIED_THEME_CSS);
const LAYOUT_CSS_VERSION = cssHash(MINIFIED_LAYOUT_CSS);

// Versioned (?v=hash) URLs are immutable; unversioned requests revalidate quickly
const cssCacheHeader = (c: any) => c.req.query('v') ? 'public, max-age=31536000, immutable' : 'public, max-age=300, must-revalidate';

// Serve our minified CSS files directly from bundled memory
publicRouter.get('/css/theme.css', (c) => {
  return c.body(MINIFIED_THEME_CSS, 200, {
    'Content-Type': 'text/css; charset=utf-8',
    'Cache-Control': cssCacheHeader(c)
  })
})
publicRouter.get('/css/layout.css', (c) => {
  return c.body(MINIFIED_LAYOUT_CSS, 200, {
    'Content-Type': 'text/css; charset=utf-8',
    'Cache-Control': cssCacheHeader(c)
  })
})

// Keeps the single visible top header logo eager (fetchpriority="high") while lazy-loading
// all hidden dropdown, mobile drawer, footer, and below-the-fold images for fast mobile LCP.
function optimizeLayoutImages(html: string): string {
  let keptFirstLogo = false;
  return html.replace(/<img\b([^>]*)>/gi, (_full, attrs: string) => {
    if (!keptFirstLogo && /class="[^"]*\blogo-img\b/i.test(attrs)) {
      keptFirstLogo = true;
      let out = attrs.replace(/\s*loading="lazy"/i, '');
      if (!/\bdecoding=/i.test(out)) out += ' decoding="async"';
      if (!/\bfetchpriority=/i.test(out)) out += ' fetchpriority="high"';
      return `<img${out}>`;
    }
    let out = attrs;
    if (!/\bloading=/i.test(out)) out += ' loading="lazy"';
    if (!/\bdecoding=/i.test(out)) out += ' decoding="async"';
    return `<img${out}>`;
  });
}

// Base layout helper
export function renderLayout(c: any, title: string, contentHtml: string, locale: 'ar' | 'en' | 'tr' | 'ru' | 'fa' | 'ur' | 'id' | 'fr' | 'bn' | 'de' | string, seoHtml: string = '') {
  const isRtl = locale === 'ar' || locale === 'fa' || locale === 'ur';

  if (!seoHtml) {
    let pageType: any = 'home';
    const path = c.req.path;
    if (path.includes('/jobs/')) {
      pageType = 'job';
    } else if (path.endsWith('/submit-job') || path.includes('/submit-job/')) {
      pageType = 'submit';
    } else if (path.includes('/blog/')) {
      pageType = 'blog_post';
    } else if (path.endsWith('/blog') || path.endsWith('/blog/')) {
      pageType = 'blog';
    } else if (path.includes('/cv-optimizer')) {
      pageType = 'cv-optimizer';
    } else if (path.includes('/salary-calculator-2026')) {
      pageType = 'salary-calculator-2026';
    } else if (path.includes('/salary-calculator')) {
      pageType = 'salary-calculator';
    } else if (path.includes('/investor-calculator')) {
      pageType = 'investor-calculator';
    } else if (path.includes('/work-permit-eligibility')) {
      pageType = 'work-permit-eligibility';
    } else if (path.includes('/resume-builder')) {
      pageType = 'resume-builder';
    } else if (path.includes('/cover-letter-generator')) {
      pageType = 'cover-letter-generator';
    } else if (path.includes('/work-permit-calculator')) {
      pageType = 'work-permit-calculator';
    } else if (path.includes('/turkish-test')) {
      pageType = 'turkish-test';
    } else if (path.includes('/interview-prep')) {
      pageType = 'interview-prep';
    } else if (path.includes('/ats-scanner')) {
      pageType = 'ats-scanner';
    } else if (path.includes('/workplace-quiz')) {
      pageType = 'workplace-quiz';
    } else if (path.includes('/currency-prices')) {
      pageType = 'currency-prices';
    } else if (path.includes('/gold-prices')) {
      pageType = 'gold-prices';
    } else if (path.includes('/nobetci-eczane') || path.includes('/pharmacies-on-duty')) {
      pageType = 'duty-pharmacies';
    } else if (path.includes('/kira-artis-orani') || path.includes('/rent-calculator') || path.includes('/rent-increase-calculator')) {
      pageType = 'rent-calculator';
    } else if (path.includes('/akaryakit-fiyatlari') || path.includes('/fuel-prices')) {
      pageType = 'fuel-prices';
    } else if (path.includes('/kidem-tazminati-hesaplama') || path.includes('/severance-calculator')) {
      pageType = 'severance-calculator';
    } else if (path.includes('/insights')) {
      pageType = 'insights';
    } else if (path.includes('/about')) {
      pageType = 'about';
    } else if (path.includes('/contact')) {
      pageType = 'contact';
    } else if (path.includes('/privacy')) {
      pageType = 'privacy';
    } else if (path.includes('/terms')) {
      pageType = 'terms';
    } else if (path.includes('/install')) {
      pageType = 'install';
    }

    const data: any = { title };
    if (pageType === 'job' || pageType === 'blog_post') {
      const cleanPath = path.endsWith('/') ? path.slice(0, -1) : path;
      const parts = cleanPath.split('/');
      data.slug = parts[parts.length - 1];
    }

    // Set noindex for private portal/dashboard pages to avoid GSC indexing warnings
    if (
      path.includes('/candidate/') ||
      path.includes('/employer/') ||
      path.includes('/admin/') ||
      path.includes('/auth/') ||
      path.includes('/login') ||
      path.includes('/register') ||
      path.includes('/install')
    ) {
      data.robots = 'noindex, nofollow, noarchive';
      data.canonical = `https://jobs-in-istanbul.com${path}`;
    }

    seoHtml = generateMetaTags(locale, pageType, data) + generateJsonLd(locale, pageType, data);
  }

  const translations = {
    ar: {
      siteName: 'فرص عمل في إسطنبول',
      tagline: 'أفضل الوظائف في إسطنبول',
      findJob: 'ابحث عن وظيفتك',
      postJob: 'أعلن عن وظيفة',
      allJobs: 'كل الوظائف',
      about: 'من نحن',
      contact: 'اتصل بنا',
      copyright: '© ٢٠٢٦ فرص عمل في إسطنبول. جميع الحقوق محفوظة.',
      langLabel: 'العربية',
      home: 'الرئيسية',
      aiTools: 'أدوات AI الذكية',
      cvOptimizer: 'تحسين السيرة بالذكاء الاصطناعي',
      atsScanner: 'فاحص السيرة الذاتية (ATS Scanner)',
      coverLetter: 'توليد رسائل التغطية بالذكاء الاصطناعي',
      interviewPrep: 'محاكي مقابلات التوظيف بالذكاء الاصطناعي',
      toolsAndTests: 'الأدوات والتقييمات',
      workPermitEligibility: 'اختبار أهلية إذن العمل 2026',
      investorCalculator: 'حاسبة تأسيس الشركات وتوظيف الأجانب',
      salaryCalculator2026: 'حاسبة صافي الأجور وضرائب SGK 2026',
      cvBuilder: 'منشئ السيرة الذاتية التفاعلي',
      workPermit: 'حاسبة إذن العمل والجنسية',
      salaryCalc: 'مؤشر رواتب إسطنبول ٢٠٢٦',
      turkishTest: 'اختبار اللغة التركية للعمل',
      workplaceQuiz: 'اختبار ملاءمة بيئة العمل التركية',
      currencyPrices: 'أسعار العملات في تركيا',
      goldPrices: 'أسعار الذهب في تركيا',
      dutyPharmacies: 'صيدليات الحراسة في إسطنبول',
      kiraArtis: 'حاسبة زيادة الإيجار القانونية TÜİK',
      fuelPrices: 'أسعار المحروقات والوقود اليوم',
      severanceCalc: 'حاسبة تعويض نهاية الخدمة (Kıdem)',
      insights: 'إحصائيات السوق',
      blog: 'مدونة المهنة',
      candidatePortal: 'بوابة الباحث',
      employerPortal: 'بوابة الأعمال',
      savedJobs: 'المفضلة',
      darkMode: 'الوضع الداكن',
      telegram: 'تلغرام',
      platform: 'المنصة',
      smartTools: 'الأدوات الذكية',
      legal: 'العقود والمسؤوليات',
      privacy: 'سياسة الخصوصية',
      terms: 'الشروط والأحكام',
      realOpportunities: 'فرص حقيقية',
      footerTagline: 'المنصة الرائدة لربط الكفاءات العربية والأجنبية بأفضل فرص العمل في إسطنبول.',
      joinTelegram: 'انضم لقناة التلغرام',
      mobileJoinTelegram: 'انضم لقناتنا على التلغرام',
      installApp: 'تثبيت التطبيق',
      languages: 'اللغات',
      getItOn: 'حمله من',
      googlePlayBadgeSub: 'تنزيل مجاني من',
      downloadOnPlayStore: 'تنزيل التطبيق من متجر Google Play',
      googlePlayApp: 'تطبيق غوغل بلاي الرسمي',
      appPromoHeading: 'تطبيق فرص عمل في إسطنبول على Google Play',
      appPromoSubheading: 'حمل التطبيق الرسمي الآن لتصفح أحدث الوظائف الشاغرة والتقديم فوراً وإشعارك بالفرص الجديدة أولاً بأول.',
      modalTitle: 'حمّل تطبيق فرص عمل في إسطنبول الرسمي',
      modalSubtitle: 'احصل على إشعارات فورية بكل الوظائف الجديدة والتقديم السريع بلمسة واحدة من هاتفك المحمول!',
      dontShowToday: 'عدم الإظهار مجدداً اليوم',
      close: 'إغلاق',
      turkeyGuideNavTitle: 'دليل تركيا السياحي بدون نت',
      turkeyGuideTopBar: 'تطبيق الساحة للسياحة والسفر | استكشف طرابزون وإسطنبول وعموم تركيا بخرائط GPS بدون إنترنت!',
      turkeyGuideModalTitle: 'دليل تركيا السياحي بدون نت 🇹🇷',
      turkeyGuideModalTag: 'تطبيق الساحة للسياحة والسفر',
      turkeyGuideModalSub: 'استكشف تركيا كما لم ترها من قبل! رفيقك الأمثل في السفر والسياحة: جولات سياحية متكاملة، وحجوزات مميزة، وخرائط GPS تعمل 100% بدون نت في طرابزون، الشمال، إسطنبول، وبورصة.',
      turkeyGuideDownloadBtn: 'تحميل التطبيق مجاناً من Google Play',
      turkeyGuideReviewBtn: 'مراجعة وتفاصيل التطبيق الشاملة',
      turkeyGuideFloatingTitle: 'دليل تركيا السياحي',
      turkeyGuideFloatingSub: 'بدون إنترنت',
      turkeyGuideDontShowToday: 'عدم الإظهار مجدداً اليوم'
    },
    en: {
      siteName: 'Istanbul Jobs',
      tagline: 'Job Opportunities in Istanbul',
      findJob: 'Find a Job',
      postJob: 'Post a Job',
      allJobs: 'All Jobs',
      about: 'About Us',
      contact: 'Contact Us',
      copyright: '© 2026 Istanbul Jobs. All rights reserved.',
      langLabel: 'English',
      home: 'Home',
      aiTools: 'AI Tools',
      cvOptimizer: 'AI CV Optimizer',
      atsScanner: 'AI CV ATS Scanner',
      coverLetter: 'AI Cover Letter Generator',
      interviewPrep: 'AI Interview Simulator',
      toolsAndTests: 'Tools & Tests',
      workPermitEligibility: 'Work Permit Eligibility Wizard 2026',
      investorCalculator: 'Investor Setup & Hiring Estimator',
      salaryCalculator2026: 'Net-to-Gross & SGK Tax Calculator 2026',
      cvBuilder: 'Interactive CV Builder',
      workPermit: 'Work Permit & Citizenship Calculator',
      salaryCalc: 'Istanbul Salary Estimator',
      turkishTest: 'Business Turkish Level Test',
      workplaceQuiz: 'Turkish Workplace Fit Quiz',
      currencyPrices: 'TRY Currency Prices',
      goldPrices: 'Gold Prices in Turkey',
      dutyPharmacies: 'Duty Pharmacies in Istanbul',
      kiraArtis: 'Turkey Rent Increase Calculator',
      fuelPrices: 'Fuel & Petrol Prices Today',
      severanceCalc: 'Severance & Notice Pay Calculator 2026',
      insights: 'Market Insights',
      blog: 'Career Blog',
      candidatePortal: 'Candidate Portal',
      employerPortal: 'Employer Portal',
      savedJobs: 'Saved Jobs',
      darkMode: 'Dark Mode',
      telegram: 'Telegram',
      platform: 'Platform',
      smartTools: 'Smart Tools',
      legal: 'Legal',
      privacy: 'Privacy Policy',
      terms: 'Terms & Conditions',
      realOpportunities: 'Real Opportunities',
      footerTagline: 'The leading platform connecting Arab & international talents with the best job opportunities in Istanbul.',
      joinTelegram: 'Join Telegram Channel',
      mobileJoinTelegram: 'Join Our Telegram',
      installApp: 'Install App',
      languages: 'Languages',
      getItOn: 'GET IT ON',
      googlePlayBadgeSub: 'GET IT ON',
      downloadOnPlayStore: 'Download App on Google Play Store',
      googlePlayApp: 'Official Google Play App',
      appPromoHeading: 'Jobs in Istanbul Official Google Play App',
      appPromoSubheading: 'Download our official app now to browse jobs, apply instantly, and get real-time alerts.',
      modalTitle: 'Download Official Jobs in Istanbul App',
      modalSubtitle: 'Get instant notifications for all new job openings and apply in one tap directly from your phone!',
      dontShowToday: "Don't show again today",
      close: 'Close',
      turkeyGuideNavTitle: 'Turkey Offline Travel Guide',
      turkeyGuideTopBar: 'Al-Saha Travel & Tourism App | Explore Trabzon, Istanbul & all of Turkey with offline GPS maps!',
      turkeyGuideModalTitle: 'Turkey Travel Guide Offline 🇹🇷',
      turkeyGuideModalTag: 'Al-Saha Travel & Tourism App',
      turkeyGuideModalSub: 'Explore Turkey like never before! Complete travel tours and 100% offline GPS navigation without internet in Trabzon, Black Sea, Istanbul, Cappadocia, and Bursa.',
      turkeyGuideDownloadBtn: 'Download Free on Google Play',
      turkeyGuideReviewBtn: 'Read Detailed App Review',
      turkeyGuideFloatingTitle: 'Turkey Travel Guide',
      turkeyGuideFloatingSub: 'Offline App',
      turkeyGuideDontShowToday: "Don't show again today"
    },
    tr: {
      siteName: 'İstanbul İş İlanları',
      tagline: 'İstanbul\'daki En İyi İş Fırsatları',
      findJob: 'İş Bul',
      postJob: 'İş İlanı Ver',
      allJobs: 'Tüm İşler',
      about: 'Hakkımızda',
      contact: 'İletişim',
      copyright: '© 2026 İstanbul İş İlanları. Tüm hakları saklıdır.',
      langLabel: 'Türkçe',
      home: 'Ana Sayfa',
      aiTools: 'AI Araçları',
      cvOptimizer: 'AI CV Geliştirici',
      atsScanner: 'AI CV ATS Tarayıcı',
      coverLetter: 'AI Ön Yazı Hazırlayıcı',
      interviewPrep: 'AI Mülakat Simülatörü',
      toolsAndTests: 'Araçlar ve Testler',
      workPermitEligibility: 'Çalışma İzni Uygunluk Sihirbazı 2026',
      investorCalculator: 'Yatırımcı Şirket ve İstihdam Hesaplayıcı',
      salaryCalculator2026: 'Net Maaş ve SGK Kesintileri 2026',
      cvBuilder: 'İnteraktif CV Oluşturucu',
      workPermit: 'Çalışma İzni ve Vatandaşlık Hesaplama',
      salaryCalc: 'İstanbul Maaş Hesaplayıcı',
      turkishTest: 'İş İçin Türkçe Dil Testi',
      workplaceQuiz: 'İş Yeri Kültür Testi',
      currencyPrices: 'Türkiye Döviz Fiyatları',
      goldPrices: 'Türkiye Altın Fiyatları',
      dutyPharmacies: 'İstanbul Nöbetçi Eczaneler',
      kiraArtis: 'Kira Artış Oranı Hesaplama',
      fuelPrices: 'Akaryakıt Fiyatları Bugün',
      severanceCalc: 'Kıdem ve İhbar Tazminatı Hesaplama 2026',
      insights: 'Piyasa Analizleri',
      blog: 'Kariyer Blogu',
      candidatePortal: 'Aday Portalı',
      employerPortal: 'İşveren Portalı',
      savedJobs: 'Kaydedilen İşler',
      darkMode: 'Karanlık Tema',
      telegram: 'Telegram',
      platform: 'Platform',
      smartTools: 'Akıllı Araçlar',
      legal: 'Yasal',
      privacy: 'Gizlilik Politikası',
      terms: 'Kullanım Şartları',
      realOpportunities: 'Gerçek Fırsatlar',
      footerTagline: 'Arap ve uluslararası yetenekleri İstanbul\'daki en iyi iş fırsatlarıyla buluşturan lider platform.',
      joinTelegram: 'Telegram Kanalımıza Katılın',
      mobileJoinTelegram: 'Telegram\'a Katılın',
      installApp: 'Uygulamayı Yükle',
      languages: 'Diller',
      getItOn: 'İNDİRİN',
      googlePlayBadgeSub: 'Google Play\'DEN',
      downloadOnPlayStore: 'Google Play Mağazasından İndir',
      googlePlayApp: 'Resmi Google Play Uygulaması',
      appPromoHeading: 'İstanbul İş İlanları Resmi Google Play Uygulaması',
      appPromoSubheading: 'İş ilanlarını incelemek, anında başvurmak ve yeni fırsatlardan bildirim almak için resmi uygulamamızı indirin.',
      modalTitle: 'Resmi İstanbul İş İlanları Uygulamasını İndirin',
      modalSubtitle: 'Yeni iş ilanları için anlık bildirimler alın ve tek tıkla telefonunuzdan başvurun!',
      dontShowToday: 'Bugün bir daha gösterme',
      close: 'Kapat',
      turkeyGuideNavTitle: 'İnternetsiz Türkiye Gezi Rehberi',
      turkeyGuideTopBar: 'Al-Saha Seyahat Uygulaması | Trabzon, Karadeniz, İstanbul ve tüm Türkiye’yi internetsiz GPS ile keşfedin!',
      turkeyGuideModalTitle: 'İnternetsiz Türkiye Gezi Rehberi 🇹🇷',
      turkeyGuideModalTag: 'Al-Saha Seyahat & Turizm Uygulaması',
      turkeyGuideModalSub: 'Türkiye\'yi daha önce hiç görmediğiniz gibi keşfedin! Trabzon, Uzungöl, Ayder, İstanbul ve Kapadokya için %100 internetsiz GPS haritaları ve gezi turları.',
      turkeyGuideDownloadBtn: 'Google Play\'den Ücretsiz İndirin',
      turkeyGuideReviewBtn: 'Rehber ve Uygulama Detayları',
      turkeyGuideFloatingTitle: 'Türkiye Gezi Rehberi',
      turkeyGuideFloatingSub: 'İnternetsiz GPS',
      turkeyGuideDontShowToday: 'Bugün bir daha gösterme'
    },
    ru: {
      siteName: 'Работа в Стамбуле',
      tagline: 'Вакансии в Стамбуле',
      findJob: 'Найти работу',
      postJob: 'Разместить вакансию',
      allJobs: 'Все вакансии',
      about: 'О нас',
      contact: 'Контакты',
      copyright: '© 2026 Работа в Стамбуле. Все права защищены.',
      langLabel: 'Русский',
      home: 'Главная',
      aiTools: 'Инструменты ИИ',
      cvOptimizer: 'Оптимизатор резюме',
      atsScanner: 'Сканер резюме ATS',
      coverLetter: 'Генератор сопроводительных писем',
      interviewPrep: 'Симулятор собеседований',
      toolsAndTests: 'Инструменты и тесты',
      workPermitEligibility: 'Калькулятор разрешения на работу 2026',
      investorCalculator: 'Калькулятор бизнеса и найма',
      salaryCalculator2026: 'Калькулятор зарплаты и SGK 2026',
      cvBuilder: 'Конструктор резюме',
      workPermit: 'Калькулятор разрешения на работу',
      salaryCalc: 'Показатель зарплат Стамбула',
      turkishTest: 'Тест на знание делового турецкого',
      workplaceQuiz: 'Тест на адаптацию в коллективе',
      currencyPrices: 'Курсы валют в Турции',
      goldPrices: 'Цены на золото в Турции',
      dutyPharmacies: 'Дежурные аптеки Стамбула',
      kiraArtis: 'Калькулятор повышения аренды',
      fuelPrices: 'Цены на топливо в Стамбуле',
      severanceCalc: 'Калькулятор выходного пособия (Kıdem)',
      insights: 'Аналитика рынка',
      blog: 'Блог о карьере',
      candidatePortal: 'Портал кандидата',
      employerPortal: 'Портал работодателя',
      savedJobs: 'Избранное',
      darkMode: 'Темный режим',
      telegram: 'Telegram',
      platform: 'Платформа',
      smartTools: 'Умные инструменты',
      legal: 'Юридическая информация',
      privacy: 'Политика конфиденциальности',
      terms: 'Условия использования',
      realOpportunities: 'Реальные возможности',
      footerTagline: 'Ведущая платформа, соединяющая арабские и международные таланты с лучшими вакансиями в Стамбуле.',
      joinTelegram: 'Присоединиться к Telegram',
      mobileJoinTelegram: 'Наш Telegram',
      installApp: 'Установить приложение',
      languages: 'Языки',
      getItOn: 'СКАЧАТЬ В',
      googlePlayBadgeSub: 'СКАЧАТЬ В',
      downloadOnPlayStore: 'Скачать приложение в Google Play',
      googlePlayApp: 'Официальное приложение Google Play',
      appPromoHeading: 'Приложение Работа в Стамбуле на Google Play',
      appPromoSubheading: 'Скачайте официальное приложение прямо сейчас для просмотра вакансий и мгновенных откликов.',
      modalTitle: 'Скачайте официальное приложение Работа в Стамбуле',
      modalSubtitle: 'Получайте мгновенные уведомления о новых вакансиях и откликайтесь в один клик!',
      dontShowToday: 'Не показывать сегодня',
      close: 'Закрыть'
    },
    fa: {
      siteName: 'کاریابی در استانبول',
      tagline: 'بهترین مشاغل در استانبول',
      findJob: 'جستجوی کار',
      postJob: 'ثبت آگهی استخدام',
      allJobs: 'همه مشاغل',
      about: 'درباره ما',
      contact: 'تماس با ما',
      copyright: '© ۲۰۲۶ کاریابی در استانبول. تمامی حقوق محفوظ است.',
      langLabel: 'فارسی',
      home: 'خانه',
      aiTools: 'ابزارهای هوشمند کار',
      cvOptimizer: 'بهینه‌ساز رزومه با هوش مصنوعی',
      atsScanner: 'بررسی رزومه با سیستم ATS',
      coverLetter: 'نگارش انگیزه‌نامه با هوش مصنوعی',
      interviewPrep: 'شبیه‌ساز مصاحبه کاری هوش مصنوعی',
      toolsAndTests: 'ابزارها و ارزیابی‌ها',
      workPermitEligibility: 'محاسبه‌گر اجازه کار ترکیه 2026',
      investorCalculator: 'محاسبه‌گر ثبت شرکت و استخدام',
      salaryCalculator2026: 'محاسبه‌گر حقوق و بیمه SGK 2026',
      cvBuilder: 'رزومه‌ساز تعاملی حرفه‌ای',
      workPermit: 'محاسبه اجازه کار و شهروندی',
      salaryCalc: 'شاخص حقوق و دستمزد استانبول',
      turkishTest: 'آزمون ترکی تجاری و کاری',
      workplaceQuiz: 'آزمون انطباق با محیط کار ترکیه',
      currencyPrices: 'نرخ ارز در ترکیه امروز',
      goldPrices: 'قیمت طلا در ترکیه امروز',
      dutyPharmacies: 'داروخانه‌های شبانه‌روزی استانبول',
      kiraArtis: 'محاسبه درصد افزایش اجاره در ترکیه',
      fuelPrices: 'قیمت بنزین و سوخت در استانبول',
      severanceCalc: 'محاسبه سنوات و پایان کار (Kıdem)',
      insights: 'آمار و تحلیل بازار کار',
      blog: 'وبلاگ کاریابی',
      candidatePortal: 'پورتال کارجویان',
      employerPortal: 'پورتال کارفرمایان',
      savedJobs: 'علاقه‌مندی‌ها',
      darkMode: 'حالت تاریک',
      telegram: 'تلگرام',
      platform: 'پلتفرم',
      smartTools: 'ابزارهای هوشمند',
      legal: 'حقوقی',
      privacy: 'حفظ حریم خصوصی',
      terms: 'شرایط استفاده',
      realOpportunities: 'فرصت‌های واقعی کار',
      footerTagline: 'پلتفرم پیشرو برای اتصال متخصصان بین‌المللی و فارسی‌زبان به بهترین فرصت‌های شغلی در استانبول بزرگ.',
      joinTelegram: 'عضویت در کانال تلگرام ما',
      mobileJoinTelegram: 'کانال تلگرام ما',
      installApp: 'نصب اپلیکیشن موبایل',
      languages: 'زبان‌ها',
      getItOn: 'دریافت از',
      googlePlayBadgeSub: 'دانلود رایگان از',
      downloadOnPlayStore: 'دانلود اپلیکیشن از گوگل پلی',
      googlePlayApp: 'اپلیکیشن رسمی گوگل پلی',
      appPromoHeading: 'اپلیکیشن کاریابی در استانبول در گوگل پلی',
      appPromoSubheading: 'برای تماشای جدیدترین آگهی‌ها، ارسال سریع رزومه و دریافت اعلان‌های آنی، همین حالا اپلیکیشن را دانلود کنید.',
      modalTitle: 'دانلود اپلیکیشن رسمی کاریابی در استانبول',
      modalSubtitle: 'اعلان‌های آنی فرصت‌های شغلی جدید را دریافت کنید و مستقیماً از گوشی خود رزومه بفرستید!',
      dontShowToday: 'امروز دیگر نشان نده',
      close: 'بستن'
    },
    ur: {
      siteName: 'استنبول میں ملازمتیں',
      tagline: 'استنبول میں بہترین ملازمتیں',
      findJob: 'ملازمت تلاش کریں',
      postJob: 'ملازمت کا اشتہار دیں',
      allJobs: 'تمام ملازمتیں',
      about: 'ہمارے بارے میں',
      contact: 'ہم سے رابطہ کریں',
      copyright: '© ۲۰۲۶ استنبول میں ملازمتیں. جملہ حقوق محفوظ ہیں۔',
      langLabel: 'اردو',
      home: 'ہوم',
      aiTools: 'مصنوعی ذہانت (AI) ٹولز',
      cvOptimizer: 'اے آئی سی وی آپٹیمائزر',
      atsScanner: 'اے آئی سی وی اے ٹی ایس اسکینر',
      coverLetter: 'اے آئی کور لیٹر جنریٹر',
      interviewPrep: 'اے آئی انٹرویو سمیلیٹر',
      toolsAndTests: 'ٹولز اور ٹیسٹ',
      workPermitEligibility: 'ورک پرمٹ اہلیت کیلکولیٹر 2026',
      investorCalculator: 'انوسٹر کمپنی اور ملازمین کیلکولیٹر',
      salaryCalculator2026: 'نیٹ سیلری اور SGK ٹیکس 2026',
      cvBuilder: 'انٹرایکٹو سی وی میکر',
      workPermit: 'ورک پرمٹ اور شہریت کاؤنٹر',
      salaryCalc: 'استنبول تنخواہ انڈیکس ۲۰۲۶',
      turkishTest: 'کاروباری ترکی زبان کا ٹیسٹ',
      workplaceQuiz: 'ترکی کام کے ماحول کا کوئز',
      currencyPrices: 'ترکی میں کرنسی کی قیمتیں',
      goldPrices: 'ترکی میں سونے کی قیمتیں',
      dutyPharmacies: 'استنبول ڈیوٹی فارمیسیز',
      kiraArtis: 'ترکی کرایہ اضافہ کیلکولیٹر',
      fuelPrices: 'استنبول میں ایندھن کی قیمتیں',
      severanceCalc: 'اختتامی سروس و نوٹس پے کیلکولیٹر (Kıdem)',
      insights: 'مارکیٹ کے اعداد و شمار',
      blog: 'کیریئر بلاگ',
      candidatePortal: 'امیدوار کا پورٹل',
      employerPortal: 'مالکِ ملازم کا پورٹل',
      savedJobs: 'پسندیدہ ملازمتیں',
      darkMode: 'ڈارک موڈ',
      telegram: 'ٹیلی گرام',
      platform: 'پلیٹ فارم',
      smartTools: 'اسمارٹ ٹولز',
      legal: 'قانونی معلومات',
      privacy: 'رازداری کی پالیسی',
      terms: 'شرایط و ضوابط',
      realOpportunities: 'حقیقی مواقع',
      footerTagline: 'بین الاقوامی اور اردو بولنے والے ہنرمندوں کو استنبول میں بہترین ملازمتوں سے جوڑنے والا سب سے بڑا پلیٹ فارم۔',
      joinTelegram: 'ہمارے ٹیلی گرام چینل میں شامل ہوں',
      mobileJoinTelegram: 'ٹیلی گرام چینل',
      installApp: 'موبائل ایپ انسٹال کریں',
      languages: 'زبانیں',
      getItOn: 'حاصل کریں',
      googlePlayBadgeSub: 'ڈاؤن لوڈ کریں',
      downloadOnPlayStore: 'گوگل پلے اسٹور سے ایپ ڈاؤن لوڈ کریں',
      googlePlayApp: 'آفیشل گوگل پلے ایپ',
      appPromoHeading: 'گوگل پلے پر استنبول جابز آفیشل ایپ',
      appPromoSubheading: 'تازہ ترین نوکریاں دیکھنے، فوری اپلائی کرنے اور ریئل ٹائم الرٹس حاصل کرنے کے لیے ہماری آفیشل ایپ ڈاؤن لوڈ کریں۔',
      modalTitle: 'آفیشل استنبول جابز ایپ ڈاؤن لوڈ کریں',
      modalSubtitle: 'تمام نئی نوکریوں کی فوری اطلاعات حاصل کریں اور اپنے موبائل سے ایک کلک میں اپلائی کریں!',
      dontShowToday: 'آج دوبارہ نہ دکھائیں',
      close: 'بند کریں'
    },
    id: {
      siteName: 'Lowongan Kerja Istanbul',
      tagline: 'Peluang Kerja di Istanbul',
      findJob: 'Cari Lowongan',
      postJob: 'Pasang Lowongan',
      allJobs: 'Semua Lowongan',
      about: 'Tentang Kami',
      contact: 'Hubungi Kami',
      copyright: '© 2026 Lowongan Kerja Istanbul. Hak cipta dilindungi.',
      langLabel: 'Bahasa Indonesia',
      home: 'Beranda',
      aiTools: 'Alat AI',
      cvOptimizer: 'Pengoptimal CV AI',
      atsScanner: 'Pemindai CV ATS',
      coverLetter: 'Pembuat Surat Lamaran AI',
      interviewPrep: 'Simulator Wawancara AI',
      toolsAndTests: 'Alat & Tes',
      workPermitEligibility: 'Kelayakan Izin Kerja 2026',
      investorCalculator: 'Kalkulator Investor & Karyawan',
      salaryCalculator2026: 'Kalkulator Gaji Bersih 2026',
      cvBuilder: 'Pembuat CV Interaktif',
      workPermit: 'Kalkulator Izin Kerja & Kewarganegaraan',
      salaryCalc: 'Estimator Gaji Istanbul',
      turkishTest: 'Tes Bahasa Turki Bisnis',
      workplaceQuiz: 'Kuis Budaya Kerja Turki',
      currencyPrices: 'Kurs Mata Uang Turki',
      goldPrices: 'Harga Emas di Turki',
      dutyPharmacies: 'Apotek Jaga di Istanbul',
      kiraArtis: 'Kalkulator Kenaikan Sewa Turki',
      insights: 'Analisis Pasar',
      blog: 'Blog Karier & Islami',
      candidatePortal: 'Portal Pelamar',
      employerPortal: 'Portal Perusahaan',
      savedJobs: 'Pekerjaan Tersimpan',
      darkMode: 'Mode Gelap',
      telegram: 'Telegram',
      platform: 'Platform',
      smartTools: 'Alat Pintar',
      legal: 'Hukum',
      privacy: 'Kebijakan Privasi',
      terms: 'Syarat & Ketentuan',
      realOpportunities: 'Peluang Nyata',
      footerTagline: 'Platform terdepan yang menghubungkan talenta global dengan peluang kerja terbaik di Istanbul.',
      joinTelegram: 'Gabung Channel Telegram',
      mobileJoinTelegram: 'Gabung Telegram',
      installApp: 'Pasang Aplikasi',
      languages: 'Bahasa',
      getItOn: 'TEMUKAN DI',
      googlePlayBadgeSub: 'TEMUKAN DI',
      downloadOnPlayStore: 'Download di Google Play Store',
      googlePlayApp: 'Aplikasi Google Play Resmi',
      appPromoHeading: 'Aplikasi Resmi Lowongan Kerja Istanbul di Google Play',
      appPromoSubheading: 'Unduh aplikasi resmi kami untuk menjelajahi lowongan, melamar langsung, dan menerima notifikasi.',
      modalTitle: 'Unduh Aplikasi Resmi Lowongan Kerja Istanbul',
      modalSubtitle: 'Dapatkan notifikasi instan untuk lowongan baru dan lamar dalam satu ketukan dari ponsel Anda!',
      dontShowToday: 'Jangan tampilkan lagi hari ini',
      close: 'Tutup'
    },
    fr: {
      siteName: 'Emplois à Istanbul',
      tagline: 'Opportunités d\'emploi à Istanbul',
      findJob: 'Trouver un emploi',
      postJob: 'Publier une offre',
      allJobs: 'Tous les emplois',
      about: 'À propos',
      contact: 'Contactez-nous',
      copyright: '© 2026 Emplois à Istanbul. Tous droits réservés.',
      langLabel: 'Français',
      home: 'Accueil',
      aiTools: 'Outils IA',
      cvOptimizer: 'Optimiseur de CV IA',
      atsScanner: 'Scanner ATS de CV',
      coverLetter: 'Générateur de lettre de motivation IA',
      interviewPrep: 'Simulateur d\'entretien IA',
      toolsAndTests: 'Outils & Tests',
      workPermitEligibility: 'Éligibilité au permis de travail 2026',
      investorCalculator: 'Simulateur d\'investissement et embauche',
      salaryCalculator2026: 'Calculateur de salaire net 2026',
      cvBuilder: 'Créateur de CV interactif',
      workPermit: 'Calculateur permis de travail & nationalité',
      salaryCalc: 'Estimateur de salaires à Istanbul',
      turkishTest: 'Test de turc professionnel',
      workplaceQuiz: 'Test d\'intégration en entreprise',
      currencyPrices: 'Taux de change en Turquie',
      goldPrices: 'Cours de l\'or en Turquie',
      dutyPharmacies: 'Pharmacies de garde à Istanbul',
      kiraArtis: 'Calculateur d\'augmentation de loyer',
      insights: 'Analyses du marché',
      blog: 'Blog Carrière & Vie',
      candidatePortal: 'Portail Candidat',
      employerPortal: 'Portail Employeur',
      savedJobs: 'Emplois enregistrés',
      darkMode: 'Mode Sombre',
      telegram: 'Telegram',
      platform: 'Plateforme',
      smartTools: 'Outils Intelligents',
      legal: 'Mentions Légales',
      privacy: 'Politique de confidentialité',
      terms: 'Conditions Générales',
      realOpportunities: 'Opportunités Réelles',
      footerTagline: 'La plateforme de référence reliant les talents internationaux aux meilleures opportunités d\'emploi à Istanbul.',
      joinTelegram: 'Rejoindre le canal Telegram',
      mobileJoinTelegram: 'Rejoindre Telegram',
      installApp: 'Installer l\'application',
      languages: 'Langues',
      getItOn: 'DISPONIBLE SUR',
      googlePlayBadgeSub: 'DISPONIBLE SUR',
      downloadOnPlayStore: 'Télécharger sur Google Play Store',
      googlePlayApp: 'Application Officielle Google Play',
      appPromoHeading: 'Application Officielle Emplois à Istanbul sur Google Play',
      appPromoSubheading: 'Téléchargez notre application officielle pour postuler instantanément et recevoir des alertes en temps réel.',
      modalTitle: 'Télécharger l\'application officielle Emplois à Istanbul',
      modalSubtitle: 'Recevez des alertes instantanées et postulez en un clic directement depuis votre mobile !',
      dontShowToday: 'Ne plus afficher aujourd\'hui',
      close: 'Fermer'
    },
    bn: {
      siteName: 'ইস্তাম্বুল জবস',
      tagline: 'ইস্তাম্বুলে সেরা চাকরির সুযোগ',
      findJob: 'চাকরি খুঁজুন',
      postJob: 'বিজ্ঞাপন দিন',
      allJobs: 'সকল চাকরি',
      about: 'আমাদের সম্পর্কে',
      contact: 'যোগাযোগ',
      copyright: '© ২০২৬ ইস্তাম্বুল জবস। সর্বস্বত্ব সংরক্ষিত।',
      langLabel: 'বাংলা',
      home: 'হোম',
      aiTools: 'এআই টুলস',
      cvOptimizer: 'এআই সিভি অপটিমাইজার',
      atsScanner: 'এআই এটিএস স্ক্যানার',
      coverLetter: 'এআই কভার লেটার',
      interviewPrep: 'এআই ইন্টারভিউ সিমুলেটর',
      toolsAndTests: 'টুলস ও টেস্ট',
      workPermitEligibility: 'কাজের অনুমতি যোগ্যতা ২০২৬',
      investorCalculator: 'বিনিয়োগ ও নিয়োগ ক্যালকুলেটর',
      salaryCalculator2026: 'নেট বেতন ও কর ক্যালকুলেটর ২০২৬',
      cvBuilder: 'ইন্টারেক্টিভ সিভি মেকার',
      workPermit: 'কাজের অনুমতি ক্যালকুলেটর',
      salaryCalc: 'ইস্তাম্বুল বেতন সূচক',
      turkishTest: 'তুর্কি ভাষা পরীক্ষা',
      workplaceQuiz: 'কর্মপরিবেশ কুইজ',
      currencyPrices: 'তুরস্কে মুদ্রার বিনিময় হার',
      goldPrices: 'তুরস্কে সোনার দাম',
      dutyPharmacies: 'ইস্তাম্বুলে অন-ডিউটি ফার্মেসি',
      kiraArtis: 'ভাড়া বৃদ্ধি ক্যালকুলেটর',
      insights: 'বাজার বিশ্লেষণ',
      blog: 'ক্যারিয়ার ও ইসলামিক ব্লগ',
      candidatePortal: 'প্রার্থী পোর্টাল',
      employerPortal: 'নিয়োগকারী পোর্টাল',
      savedJobs: 'সংরক্ষিত চাকরি',
      darkMode: 'ডার্ক মোড',
      telegram: 'টেলিগ্রাম',
      platform: 'প্ল্যাটফর্ম',
      smartTools: 'স্মার্ট টুলস',
      legal: 'আইনি তথ্য',
      privacy: 'গোপনীয়তা নীতি',
      terms: 'শর্তাবলী',
      realOpportunities: 'আসল সুযোগ',
      footerTagline: 'আন্তর্জাতিক প্রতিভাদের ইস্তাম্বুলের সেরা কর্মসংস্থানের সাথে যুক্ত করার বিশ্বস্ত প্ল্যাটফর্ম।',
      joinTelegram: 'টেলিগ্রাম চ্যানেলে যোগ দিন',
      mobileJoinTelegram: 'টেলিগ্রাম',
      installApp: 'অ্যাপ ইনস্টল করুন',
      languages: 'ভাষাসমূহ',
      getItOn: 'ডাউনলোড করুন',
      googlePlayBadgeSub: 'গুগল প্লে থেকে',
      downloadOnPlayStore: 'গুগল প্লে স্টোর থেকে অ্যাপ ডাউনলোড করুন',
      googlePlayApp: 'অফিসিয়াল গুগল প্লে অ্যাপ',
      appPromoHeading: 'গুগল প্লেতে অফিসিয়াল ইস্তাম্বুল জবস অ্যাপ',
      appPromoSubheading: 'চাকরি খুঁজতে এবং তাৎক্ষণিক আবেদন করতে আমাদের অফিসিয়াল অ্যাপ ডাউনলোড করুন।',
      modalTitle: 'অফিসিয়াল ইস্তাম্বুল জবস অ্যাপ ডাউনলোড করুন',
      modalSubtitle: 'নতুন চাকরির নোটিফিকেশন পান এবং মোবাইল থেকে এক ক্লিকে আবেদন করুন!',
      dontShowToday: 'আজ আর দেখাবেন না',
      close: 'বন্ধ করুন'
    },
    de: {
      siteName: 'Jobs in Istanbul',
      tagline: 'Jobmöglichkeiten in Istanbul',
      findJob: 'Job finden',
      postJob: 'Job inserieren',
      allJobs: 'Alle Jobs',
      about: 'Über uns',
      contact: 'Kontakt',
      copyright: '© 2026 Jobs in Istanbul. Alle Rechte vorbehalten.',
      langLabel: 'Deutsch',
      home: 'Startseite',
      aiTools: 'KI-Tools',
      cvOptimizer: 'KI-Lebenslauf-Optimierer',
      atsScanner: 'ATS-Lebenslauf-Scanner',
      coverLetter: 'KI-Anschreiben-Generator',
      interviewPrep: 'KI-Bewerbungssimulator',
      toolsAndTests: 'Tools & Tests',
      workPermitEligibility: 'Arbeitserlaubnis-Assistent 2026',
      investorCalculator: 'Investoren- & Einstellungsrechner',
      salaryCalculator2026: 'Nettogehalt & SGK Rechner 2026',
      cvBuilder: 'Interaktiver CV-Builder',
      workPermit: 'Arbeitserlaubnis-Rechner',
      salaryCalc: 'Istanbul Gehaltsindikator',
      turkishTest: 'Türkisch-Einstufungstest',
      workplaceQuiz: 'Arbeitskultur-Test',
      currencyPrices: 'Wechselkurse in der Türkei',
      goldPrices: 'Goldpreise in der Türkei',
      dutyPharmacies: 'Notdienstapotheken in Istanbul',
      kiraArtis: 'Mietsteigerungsrechner Türkei',
      insights: 'Marktanalysen',
      blog: 'Karriere & Lifestyle Blog',
      candidatePortal: 'Bewerberportal',
      employerPortal: 'Arbeitgeberportal',
      savedJobs: 'Gespeicherte Jobs',
      darkMode: 'Dunkelmodus',
      telegram: 'Telegram',
      platform: 'Plattform',
      smartTools: 'Smarte Tools',
      legal: 'Rechtliches',
      privacy: 'Datenschutz',
      terms: 'AGB',
      realOpportunities: 'Echte Chancen',
      footerTagline: 'Die führende Plattform für internationale Talente und beste Jobangebote in Istanbul.',
      joinTelegram: 'Telegram-Kanal beitreten',
      mobileJoinTelegram: 'Telegram beitreten',
      installApp: 'App installieren',
      languages: 'Sprachen',
      getItOn: 'JETZT BEI',
      googlePlayBadgeSub: 'JETZT BEI',
      downloadOnPlayStore: 'Im Google Play Store herunterladen',
      googlePlayApp: 'Offizielle Google Play App',
      appPromoHeading: 'Offizielle Jobs in Istanbul App bei Google Play',
      appPromoSubheading: 'Laden Sie unsere offizielle App herunter, um Jobs zu finden und sich sofort zu bewerben.',
      modalTitle: 'Offizielle Jobs in Istanbul App herunterladen',
      modalSubtitle: 'Erhalten Sie Benachrichtigungen über neue Jobs und bewerben Sie sich mit einem Fingertipp!',
      dontShowToday: 'Heute nicht mehr anzeigen',
      close: 'Schließen'
    }
  };

  const t = (translations as any)[locale] || translations['en'];
  const oppositeLocale = locale === 'ar' ? 'en' : 'ar';
  const requestPath = c.req.path;

  const getLangUrl = (path: string, targetLocale: string) => {
    let cleanPath = path;
    const knownLocales = ['/ar/', '/en/', '/tr/', '/ru/', '/fa/', '/ur/', '/id/', '/fr/', '/bn/', '/de/'];
    for (const prefix of knownLocales) {
      if (path.startsWith(prefix)) {
        cleanPath = path.substring(3);
        break;
      }
    }
    const exactLocales = ['/ar', '/en', '/tr', '/ru', '/fa', '/ur', '/id', '/fr', '/bn', '/de'];
    if (exactLocales.includes(path)) {
      cleanPath = '';
    }
    if (cleanPath && !cleanPath.startsWith('/')) {
      cleanPath = '/' + cleanPath;
    }
    return `/${targetLocale}${cleanPath}`;
  };

  // Calculate language switch URL
  let langSwitchUrl = `/${oppositeLocale}`;
  if (requestPath.includes('/jobs/')) {
    const slug = requestPath.split('/jobs/')[1];
    langSwitchUrl = `/${oppositeLocale}/jobs/${slug}`;
  } else if (requestPath.includes('/blog/')) {
    const slug = requestPath.split('/blog/')[1];
    langSwitchUrl = `/${oppositeLocale}/blog/${slug}`;
  } else if (requestPath.endsWith('/blog') || requestPath.endsWith('/blog/')) {
    langSwitchUrl = `/${oppositeLocale}/blog`;
  } else if (requestPath.includes('/insights')) {
    langSwitchUrl = `/${oppositeLocale}/insights`;
  } else if (requestPath.includes('/ats-scanner')) {
    langSwitchUrl = `/${oppositeLocale}/ats-scanner`;
  } else if (requestPath.includes('/currency-prices')) {
    langSwitchUrl = `/${oppositeLocale}/currency-prices`;
  } else if (requestPath.includes('/gold-prices')) {
    langSwitchUrl = `/${oppositeLocale}/gold-prices`;
  } else if (requestPath.includes('/nobetci-eczane') || requestPath.includes('/pharmacies-on-duty')) {
    langSwitchUrl = `/${oppositeLocale}/nobetci-eczane`;
  } else if (requestPath.includes('/kira-artis-orani') || requestPath.includes('/rent-calculator') || requestPath.includes('/rent-increase-calculator')) {
    langSwitchUrl = `/${oppositeLocale}/kira-artis-orani`;
  }

  void langSwitchUrl;

  const allowMonetizationAds = !(
    /\bnoindex\b/i.test(seoHtml || '') ||
    /(?:^|\/)(?:employer|candidate|admin|auth|login|register|verify|submit-job|install)(?:\/|$)/i.test(requestPath || '')
  );

  const googleFontHref = isRtl
    ? 'https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&display=swap'
    : 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;700;800&display=swap';

  return optimizeLayoutImages(`<!DOCTYPE html>
<html lang="${locale}" dir="${isRtl ? 'rtl' : 'ltr'}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  ${allowMonetizationAds ? `<!-- Ezoic Privacy / GateKeeper CMP (Must load before ad & analytics scripts) -->
  <link rel="preconnect" href="https://cmp.gatekeeperconsent.com" crossorigin>
  <link rel="preconnect" href="https://www.ezojs.com" crossorigin>
  <link rel="dns-prefetch" href="https://ezoicanalytics.com">
  <script data-cfasync="false" src="https://cmp.gatekeeperconsent.com/min.js"></script>
  <script data-cfasync="false" src="https://the.gatekeeperconsent.com/cmp.min.js"></script>
  <!-- Ezoic Standalone JavaScript Integration & Async Analytics -->
  <script async src="//www.ezojs.com/ezoic/sa.min.js"></script>
  <script>
    window.ezstandalone = window.ezstandalone || {};
    ezstandalone.cmd = ezstandalone.cmd || [];
  </script>
  <script async src="//ezoicanalytics.com/analytics.js"></script>` : ''}
  ${c.env?.GOOGLE_SITE_VERIFICATION && c.env.GOOGLE_SITE_VERIFICATION !== 'ADD_YOUR_GOOGLE_VERIFICATION_CODE_HERE' ? `<meta name="google-site-verification" content="${c.env.GOOGLE_SITE_VERIFICATION}" />` : ''}
  ${c.env?.BING_SITE_VERIFICATION ? `<meta name="msvalidate.01" content="${c.env.BING_SITE_VERIFICATION}" />` : ''}
  ${c.env?.YANDEX_SITE_VERIFICATION ? `<meta name="yandex-verification" content="${c.env.YANDEX_SITE_VERIFICATION}" />` : ''}
  ${c.env?.NAVER_SITE_VERIFICATION ? `<meta name="naver-site-verification" content="${c.env.NAVER_SITE_VERIFICATION}" />` : ''}
  <meta name="geo.region" content="TR-34">
  <meta name="geo.placename" content="Istanbul, Türkiye">
  <meta name="geo.position" content="41.0082;28.9784">
  <meta name="ICBM" content="41.0082, 28.9784">
  <link rel="alternate" type="application/rss+xml" title="${t.siteName} RSS" href="/${['ar', 'en', 'tr'].includes(locale) ? `${locale}/rss.xml` : 'rss.xml'}">
  <link rel="search" type="application/opensearchdescription+xml" title="Jobs in Istanbul" href="/opensearch.xml">
  <!-- Google Analytics 4 (GA4) -->
  <script async src="https://www.googletagmanager.com/gtag/js?id=${c.env?.GA4_MEASUREMENT_ID || 'G-9DQNV5MNFF'}"></script>
  <script>
    window.dataLayer = window.dataLayer || [];
    function gtag(){dataLayer.push(arguments);}
    gtag('js', new Date());
    gtag('config', '${c.env?.GA4_MEASUREMENT_ID || 'G-9DQNV5MNFF'}', { send_page_view: true });
  </script>
  ${seoHtml ? seoHtml : `<title>${title} | ${t.tagline}</title>`}

  <!-- كود ربط ملف معلومات التطبيق Manifest -->
  <link rel="manifest" href="/manifest.json">
  <link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png">
  <link rel="icon" type="image/x-icon" href="/favicon.ico">
  <link rel="apple-touch-icon" href="/icon-192.png">
  <meta name="theme-color" content="#0c1832">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
  <meta name="apple-mobile-web-app-title" content="Jobs in Istanbul">
  
  <!-- Preconnect for performance -->
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="preconnect" href="https://cdnjs.cloudflare.com" crossorigin>
  <link rel="dns-prefetch" href="https://images.unsplash.com">
  <link rel="stylesheet" href="${googleFontHref}" media="print" onload="this.media='all'">
  <noscript><link rel="stylesheet" href="${googleFontHref}"></noscript>
  
  <!-- FontAwesome Icons (non-blocking) -->
  <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.0/css/all.min.css" media="print" onload="this.media='all'">
  <noscript><link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.0/css/all.min.css"></noscript>
  
  <!-- Minified Stylesheets (content-hashed, immutable cached) -->
  <link rel="stylesheet" href="/css/theme.css?v=${THEME_CSS_VERSION}">
  <link rel="stylesheet" href="/css/layout.css?v=${LAYOUT_CSS_VERSION}">
  <style>body{font-family:${isRtl ? "'Cairo',system-ui,-apple-system,sans-serif" : "'Plus Jakarta Sans',system-ui,-apple-system,sans-serif"}}.site-footer{content-visibility:auto;contain-intrinsic-size:0 520px}</style>
</head>
<body class="${isRtl ? 'rtl' : ''}">
  <!-- Smart Mobile App Banner -->
  <div id="smart-app-banner" style="display: none; background: #0f172a; color: white; padding: 8px 16px; border-bottom: 1px solid rgba(255,255,255,0.1); position: relative; z-index: 9999;">
    <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; max-width: 1360px; margin: 0 auto;">
      <div style="display: flex; align-items: center; gap: 10px;">
        <button onclick="document.getElementById('smart-app-banner').style.display='none'; try{localStorage.setItem('hideAppBanner', '1');}catch(e){}" style="background: transparent; border: none; color: #94a3b8; font-size: 1.1rem; cursor: pointer; padding: 4px; line-height: 1;">
          <i class="fa-solid fa-xmark"></i>
        </button>
        <div style="width: 34px; height: 34px; background: linear-gradient(135deg, #01875f 0%, #006644 100%); border-radius: 8px; display: flex; align-items: center; justify-content: center; color: white; font-size: 1rem; box-shadow: 0 2px 8px rgba(0,0,0,0.3);">
          <i class="fa-brands fa-google-play"></i>
        </div>
        <div style="display: flex; flex-direction: column;">
          <strong style="font-size: 0.82rem; color: white; line-height: 1.2;">${t.siteName}</strong>
          <span style="font-size: 0.7rem; color: #94a3b8;">${t.googlePlayApp}</span>
        </div>
      </div>
      <a href="${PLAY_STORE_URL}" target="_blank" rel="noopener" style="background: #01875f; color: white !important; padding: 6px 14px; border-radius: 20px; font-weight: 700; font-size: 0.78rem; text-decoration: none; display: flex; align-items: center; gap: 6px; white-space: nowrap; box-shadow: 0 2px 8px rgba(1,135,95,0.4);">
        <i class="fa-brands fa-google-play"></i> ${t.getItOn}
      </a>
    </div>
  </div>
  <script>
    try {
      if (/Android/i.test(navigator.userAgent) && !localStorage.getItem('hideAppBanner')) {
        document.getElementById('smart-app-banner').style.display = 'block';
      }
    } catch(e) {}
  </script>
  <div class="page-wrapper">

  <!-- HEADER -->
  <header class="site-header" id="site-header">
    <div class="container header-inner" style="max-width:1360px">

      <!-- Logo -->
      <a href="/${locale}" class="logo">
        <div class="logo-icon">
          <img src="/public/images/logo-96.png" alt="${t.siteName}" class="logo-img" width="44" height="44" decoding="async">
        </div>
        <div class="logo-text">
          <strong>${t.siteName}</strong>
          <span>${t.tagline}</span>
        </div>
      </a>

      <!-- Desktop Nav -->
      <nav id="desktop-nav">
        <style>
          .nav-dropdown {
            position: relative;
          }
          .nav-link {
            display: inline-flex;
            align-items: center;
            gap: 7px;
            font-size: 0.88rem;
            font-weight: 600;
            color: var(--text-body);
            transition: var(--t-base);
          }
          .nav-link i.nav-icon {
            font-size: 0.95rem;
            opacity: 0.9;
            transition: transform 0.2s ease;
          }
          .nav-link:hover i.nav-icon {
            transform: translateY(-1px);
          }
          .nav-chevron {
            font-size: 0.65rem;
            opacity: 0.6;
            transition: transform 0.25s ease;
            margin-inline-start: 2px;
          }
          .nav-dropdown:hover .nav-chevron {
            transform: rotate(180deg);
          }
          .nav-dropdown-menu {
            display: none;
            position: absolute;
            top: 100%;
            left: 50%;
            transform: translateX(-50%);
            background: var(--bg-card);
            border: 1px solid var(--border);
            border-radius: var(--r-md);
            box-shadow: 0 10px 30px rgba(0,0,0,0.12);
            min-width: 250px;
            padding: 8px 0;
            z-index: 1000;
            margin-top: 4px;
            animation: dropdownFade 0.2s cubic-bezier(0.22, 1, 0.36, 1);
          }
          .nav-dropdown:hover .nav-dropdown-menu {
            display: block;
          }
          .dropdown-item {
            display: flex;
            align-items: center;
            gap: 10px;
            padding: 10px 16px;
            font-size: 0.85rem;
            font-weight: 600;
            color: var(--text-body);
            transition: var(--t-base);
          }
          .dropdown-item:hover {
            background: var(--primary-light);
            color: var(--primary);
            padding-inline-start: 19px;
          }
          .dropdown-item i {
            font-size: 0.95rem;
            width: 18px;
            text-align: center;
          }
          .nav-mega-tools {
            min-width: 740px;
            padding: 14px;
            max-height: 82vh;
            overflow-y: auto;
          }
          .mega-tools-grid {
            display: grid;
            grid-template-columns: repeat(3, minmax(0, 1fr));
            gap: 12px;
          }
          .mega-col-title {
            font-size: 0.72rem;
            font-weight: 800;
            text-transform: uppercase;
            letter-spacing: 0.04em;
            color: var(--text-muted);
            padding: 6px 10px 6px;
            margin-bottom: 4px;
            border-bottom: 1px solid var(--border);
            display: flex;
            align-items: center;
            gap: 6px;
          }
          .nav-mega-tools .dropdown-item {
            padding: 8px 10px;
            border-radius: 8px;
            font-size: 0.81rem;
            gap: 8px;
          }
          .nav-mega-tools .dropdown-item:hover {
            padding-inline-start: 13px;
          }
          @keyframes dropdownFade {
            from { opacity: 0; transform: translate(-50%, 8px); }
            to { opacity: 1; transform: translate(-50%, 0); }
          }
        </style>
        <ul class="nav-links">
          <li>
            <a href="/${locale}" class="nav-link">
              <i class="fa-solid fa-house-chimney nav-icon" style="color: var(--primary);"></i>
              <span>${t.home}</span>
            </a>
          </li>
          
          <!-- Dropdown: AI Tools -->
          <li class="nav-dropdown">
            <a href="#" class="nav-link" onclick="event.preventDefault()">
              <i class="fa-solid fa-wand-magic-sparkles nav-icon" style="color: #6366f1;"></i>
              <span>${t.aiTools}</span>
              <i class="fa-solid fa-chevron-down nav-chevron"></i>
            </a>
            <div class="nav-dropdown-menu">
              <a href="/${locale}/cv-optimizer" class="dropdown-item">
                <i class="fa-solid fa-wand-magic-sparkles" style="color: var(--primary);"></i>
                <span>${t.cvOptimizer}</span>
              </a>
              <a href="/${locale}/ats-scanner" class="dropdown-item">
                <i class="fa-solid fa-shield-halved" style="color: #6366f1;"></i>
                <span>${t.atsScanner}</span>
              </a>
              <a href="/${locale}/cover-letter-generator" class="dropdown-item">
                <i class="fa-solid fa-envelope-open-text" style="color: var(--accent);"></i>
                <span>${t.coverLetter}</span>
              </a>
              <a href="/${locale}/interview-prep" class="dropdown-item">
                <i class="fa-solid fa-comments" style="color: #10b981;"></i>
                <span>${t.interviewPrep}</span>
              </a>
            </div>
          </li>

          <!-- Dropdown: Career & Rules (Categorized Mega-Menu) -->
          <li class="nav-dropdown">
            <a href="/${locale}/tools" class="nav-link">
              <i class="fa-solid fa-toolbox nav-icon" style="color: #0ea5e9;"></i>
              <span>${t.toolsAndTests}</span>
              <i class="fa-solid fa-chevron-down nav-chevron"></i>
            </a>
            <div class="nav-dropdown-menu nav-mega-tools">
              <a href="/${locale}/tools" style="display:flex; align-items:center; justify-content:space-between; padding:10px 14px; margin-bottom:12px; border-radius:10px; background:linear-gradient(135deg, rgba(14,165,233,0.12), rgba(99,102,241,0.12)); border:1px solid var(--border); color:var(--primary); font-weight:800; font-size:0.86rem; text-decoration:none;">
                <span><i class="fa-solid fa-grid-2" style="margin-inline-end:8px;"></i>${locale === 'ar' ? 'مركز جميع الأدوات والحاسبات المجانية (22 أداة)' : (locale === 'tr' ? 'Tüm Ücretsiz Araçlar Merkezi (22 Araç)' : 'All 22 Free Istanbul & Turkey Tools Hub')}</span>
                <i class="fa-solid ${isRtl ? 'fa-arrow-left' : 'fa-arrow-right'}"></i>
              </a>
              <div class="mega-tools-grid">
                <div>
                  <div class="mega-col-title"><i class="fa-solid fa-briefcase" style="color:#2563eb;"></i><span>${locale === 'ar' ? 'العمل والرواتب والقانون' : (locale === 'tr' ? 'İş, Maaş & Hukuk' : 'Work, Salary & Legal')}</span></div>
                  <a href="/${locale}/dilekce-generator" class="dropdown-item">
                    <i class="fa-solid fa-file-signature" style="color: #2563eb;"></i>
                    <span style="font-weight: 700;">${locale === 'ar' ? 'مولّد خطابات تركية (Dilekçe PDF)' : (locale === 'tr' ? 'Resmi Dilekçe Oluşturucu (PDF)' : 'Turkish Dilekçe Studio (PDF)')}</span>
                  </a>
                  <a href="/${locale}/salary-calculator-2026" class="dropdown-item">
                    <img width="20" height="20" src="/public/images/3d-icons/calculator.png" alt="Calculator" class="icon-3d-img" style="width:20px; height:20px;">
                    <span style="font-weight: 700; color: #ec4899;">${t.salaryCalculator2026}</span>
                  </a>
                  <a href="/${locale}/kidem-tazminati-hesaplama" class="dropdown-item">
                    <img width="20" height="20" src="/public/images/3d-icons/justice.png" alt="Severance" class="icon-3d-img" style="width:20px; height:20px;">
                    <span style="font-weight: 700; color: #059669;">${t.severanceCalc || 'حاسبة تعويض نهاية الخدمة'}</span>
                  </a>
                  <a href="/${locale}/turkey-holidays" class="dropdown-item">
                    <i class="fa-solid fa-calendar-days" style="color: #dc2626;"></i>
                    <span style="font-weight: 700;">${locale === 'ar' ? 'العطل الرسمية وحاسبة أجر العطلة' : (locale === 'tr' ? '2026 Resmi Tatiller & Mesai' : 'Turkey Holidays & Pay Calc')}</span>
                  </a>
                  <a href="/${locale}/work-permit-eligibility" class="dropdown-item">
                    <img width="20" height="20" src="/public/images/3d-icons/justice.png" alt="Eligibility" class="icon-3d-img" style="width:20px; height:20px;">
                    <span style="font-weight: 700; color: var(--primary);">${t.workPermitEligibility}</span>
                  </a>
                  <a href="/${locale}/investor-calculator" class="dropdown-item">
                    <img width="20" height="20" src="/public/images/3d-icons/realestate.png" alt="Investor" class="icon-3d-img" style="width:20px; height:20px;">
                    <span style="font-weight: 700; color: #6366f1;">${t.investorCalculator}</span>
                  </a>
                  <a href="/${locale}/resume-builder" class="dropdown-item">
                    <img width="20" height="20" src="/public/images/3d-icons/document.png" alt="CV" class="icon-3d-img" style="width:20px; height:20px;">
                    <span>${t.cvBuilder}</span>
                  </a>
                  <a href="/${locale}/turkish-test" class="dropdown-item">
                    <img width="20" height="20" src="/public/images/3d-icons/quiz.png" alt="Turkish Test" class="icon-3d-img" style="width:20px; height:20px;">
                    <span>${t.turkishTest}</span>
                  </a>
                </div>
                <div>
                  <div class="mega-col-title"><i class="fa-solid fa-city" style="color:#7c3aed;"></i><span>${locale === 'ar' ? 'المعيشة والإقامة في إسطنبول' : (locale === 'tr' ? 'Yaşam & İkamet' : 'Living & Residence')}</span></div>
                  <a href="/${locale}/ikamet-calculator" class="dropdown-item">
                    <i class="fa-solid fa-passport" style="color: #7c3aed;"></i>
                    <span style="font-weight: 700;">${locale === 'ar' ? 'حاسبة تكاليف الإقامة والتأمين' : (locale === 'tr' ? 'İkamet İzni & Sigorta' : 'İkamet Cost Calculator')}</span>
                  </a>
                  <a href="/${locale}/istanbulkart-calculator" class="dropdown-item">
                    <i class="fa-solid fa-train-subway" style="color: #0284c7;"></i>
                    <span style="font-weight: 700;">${locale === 'ar' ? 'حاسبة كرت إسطنبول و Mavi Kart' : (locale === 'tr' ? 'İstanbulkart & Mavi Kart' : 'Istanbulkart & Mavi Kart')}</span>
                  </a>
                  <a href="/${locale}/imei-calculator" class="dropdown-item">
                    <i class="fa-solid fa-mobile-retro" style="color: #d97706;"></i>
                    <span style="font-weight: 700;">${locale === 'ar' ? 'حاسبة 120+120 يوم وتتريك IMEI' : (locale === 'tr' ? 'IMEI Kayıt & 120+120 Gün' : '120-Day & IMEI Tracker')}</span>
                  </a>
                  <a href="/${locale}/kira-artis-orani" class="dropdown-item">
                    <img width="20" height="20" src="/public/images/3d-icons/calculator.png" alt="Rent" class="icon-3d-img" style="width:20px; height:20px;">
                    <span>${t.kiraArtis}</span>
                  </a>
                  <a href="/${locale}/istanbul-guide-directory" class="dropdown-item">
                    <i class="fa-solid fa-envelopes-bulk" style="color: #4f46e5;"></i>
                    <span style="font-weight: 700;">${locale === 'ar' ? 'الرموز البريدية الـ 39 والطوارئ' : (locale === 'tr' ? 'İstanbul 39 İlçe Posta Kodu' : 'Istanbul 39 Zip Codes & 112')}</span>
                  </a>
                  <a href="/${locale}/work-permit-calculator" class="dropdown-item">
                    <img width="20" height="20" src="/public/images/3d-icons/justice.png" alt="Work Permit" class="icon-3d-img" style="width:20px; height:20px;">
                    <span>${t.workPermit}</span>
                  </a>
                  <a href="/${locale}/salary-calculator" class="dropdown-item">
                    <img width="20" height="20" src="/public/images/3d-icons/calculator.png" alt="Salary" class="icon-3d-img" style="width:20px; height:20px;">
                    <span>${t.salaryCalc}</span>
                  </a>
                </div>
                <div>
                  <div class="mega-col-title"><i class="fa-solid fa-bolt" style="color:#059669;"></i><span>${locale === 'ar' ? 'الأسعار والخدمات اليومية' : (locale === 'tr' ? 'Canlı Fiyatlar & Günlük' : 'Live Daily Trackers')}</span></div>
                  <a href="/${locale}/prayer-times" class="dropdown-item">
                    <i class="fa-solid fa-mosque" style="color: #059669;"></i>
                    <span style="font-weight: 700; color: #059669;">${locale === 'ar' ? 'مواقيت الصلاة في تركيا (الديانة)' : (locale === 'tr' ? 'Diyanet Namaz Vakitleri' : 'Turkey Diyanet Prayer Times')}</span>
                  </a>
                  <a href="/${locale}/currency-prices" class="dropdown-item">
                    <img width="20" height="20" src="/public/images/3d-icons/coins.png" alt="Currency" class="icon-3d-img" style="width:20px; height:20px;">
                    <span style="font-weight: 700; color: #0284c7;">${t.currencyPrices}</span>
                  </a>
                  <a href="/${locale}/gold-prices" class="dropdown-item">
                    <img width="20" height="20" src="/public/images/3d-icons/gold.png" alt="Gold" class="icon-3d-img" style="width:20px; height:20px;">
                    <span style="font-weight: 700; color: #d97706;">${t.goldPrices}</span>
                  </a>
                  <a href="/${locale}/akaryakit-fiyatlari" class="dropdown-item">
                    <img width="20" height="20" src="/public/images/3d-icons/fuel.png" alt="Fuel" class="icon-3d-img" style="width:20px; height:20px;">
                    <span style="font-weight: 700; color: #ea580c;">${t.fuelPrices}</span>
                  </a>
                  <a href="/${locale}/nobetci-eczane" class="dropdown-item">
                    <img width="20" height="20" src="/public/images/3d-icons/pharmacy.png" alt="Pharmacy" class="icon-3d-img" style="width:20px; height:20px;">
                    <span style="font-weight: 700; color: #059669;">${t.dutyPharmacies}</span>
                  </a>
                  <a href="/${locale}/install" class="dropdown-item">
                    <img width="20" height="20" src="/public/images/3d-icons/globe.png" alt="App" class="icon-3d-img" style="width:20px; height:20px;">
                    <span>${t.installApp}</span>
                  </a>
                </div>
              </div>
            </div>
          </li>
          
          <li>
            <a href="/${locale}/insights" class="nav-link">
              <i class="fa-solid fa-chart-column nav-icon" style="color: #10b981;"></i>
              <span>${t.insights}</span>
            </a>
          </li>
          <li>
            <a href="/${locale}/apps" class="nav-link" style="color: #6366f1; font-weight: 700;">
              <i class="fa-solid fa-shapes nav-icon" style="color: #6366f1;"></i>
              <span>${locale === 'ar' ? 'تطبيقاتنا' : (locale === 'tr' ? 'Uygulamalarımız' : 'Our Apps')}</span>
              <span style="font-size: 0.65rem; background: linear-gradient(135deg, #6366f1, #a855f7); color: white; padding: 2px 7px; border-radius: 999px; margin-inline-start: 4px; font-weight: 800; box-shadow: 0 2px 6px rgba(99, 102, 241, 0.35);">${locale === 'ar' ? 'جديد' : 'NEW'}</span>
            </a>
          </li>
          <li>
            <a href="/${locale}/blog" class="nav-link">
              <i class="fa-solid fa-newspaper nav-icon" style="color: #f59e0b;"></i>
              <span>${t.blog}</span>
            </a>
          </li>
          <li>
            <a href="/${locale}/about" class="nav-link">
              <i class="fa-solid fa-circle-info nav-icon" style="color: #3b82f6;"></i>
              <span>${t.about}</span>
            </a>
          </li>
          <li>
            <a href="/${locale}/contact" class="nav-link">
              <i class="fa-solid fa-envelope nav-icon" style="color: #10b981;"></i>
              <span>${t.contact}</span>
            </a>
          </li>
          <li>
            <a href="/${locale}/candidate/dashboard" class="nav-link" style="color: var(--primary);">
              <i class="fa-solid fa-user-graduate nav-icon" style="color: var(--primary);"></i>
              <span>${t.candidatePortal}</span>
            </a>
          </li>
          <li>
            <a href="/${locale}/employer/dashboard" class="nav-link nav-cta">
              <i class="fa-solid fa-user-tie" style="margin-inline-end: 4px;"></i>
              <span>${t.employerPortal}</span>
            </a>
          </li>
          <li>
            <a href="https://t.me/jobsistanbul" target="_blank" rel="noopener" class="nav-link nav-cta" style="background: linear-gradient(135deg, #10b981 0%, #059669 100%) !important; color: white !important; font-weight: 800; border-radius: var(--r-sm) !important; padding: 7px 16px !important; display: flex; align-items: center; gap: 8px;">
              <i class="fa-solid fa-paper-plane" style="font-size: 0.9rem;"></i>
              <span>${locale === 'ar' ? 'أضف إعلانك مجاناً' : (locale === 'tr' ? 'Ücretsiz İlan Ekle' : 'Post a Job Free')}</span>
            </a>
          </li>
        </ul>
      </nav>

      <!-- Header Actions -->
      <div class="header-actions">
        <a href="/${locale}?favorites=1" class="icon-btn" title="${t.savedJobs}">
          <i class="fa-regular fa-heart"></i>
          <span class="badge" id="fav-count-badge">0</span>
        </a>
        <button id="dark-mode-toggle" class="icon-btn" title="${t.darkMode}">
          <i class="fa-solid fa-moon"></i>
        </button>
        <a href="${PLAY_STORE_URL}" target="_blank" rel="noopener" class="header-playstore-btn" title="${t.downloadOnPlayStore}">
          <i class="fa-brands fa-google-play"></i>
          <span>Google Play</span>
        </a>
        <a href="/${locale}/install" class="header-install-btn" title="${t.installApp}">
          <i class="fa-solid fa-mobile-screen-button"></i>
          <span>${t.installApp}</span>
        </a>
        <a href="https://t.me/jobsistanbul" target="_blank" rel="noopener" class="header-telegram-btn" title="${t.joinTelegram}">
          <i class="fa-brands fa-telegram"></i>
          <span>${t.telegram}</span>
        </a>
        <!-- Desktop Language Dropdown -->
        <div class="nav-dropdown">
          <a href="#" class="lang-btn" onclick="event.preventDefault()">
            <img width="18" height="13" src="${locale === 'ar' ? 'https://flagcdn.com/w20/sa.png' : (locale === 'tr' ? 'https://flagcdn.com/w20/tr.png' : (locale === 'ru' ? 'https://flagcdn.com/w20/ru.png' : (locale === 'fa' ? 'https://flagcdn.com/w20/ir.png' : (locale === 'ur' ? 'https://flagcdn.com/w20/pk.png' : 'https://flagcdn.com/w20/gb.png'))))}" alt="${locale}" style="width: 18px; height: 13px; border-radius: 1px; object-fit: cover;">
            <span>${locale === 'ar' ? 'العربية' : (locale === 'tr' ? 'Türkçe' : (locale === 'ru' ? 'Русский' : (locale === 'fa' ? 'فارسی' : (locale === 'ur' ? 'اردو' : 'English'))))}</span>
            <i class="fa-solid fa-chevron-down" style="font-size: 0.65rem; opacity: 0.7;"></i>
          </a>
          <div class="nav-dropdown-menu" style="min-width: 140px; padding: 6px 0; ${isRtl ? 'right: auto; left: 50%; transform: translateX(-50%);' : 'left: auto; right: 50%; transform: translateX(50%);'}">
            <a href="${getLangUrl(requestPath, 'ar')}" class="dropdown-item" style="gap: 8px; justify-content: flex-start;">
              <img width="18" height="13" src="https://flagcdn.com/w20/sa.png" alt="العربية" style="width: 18px; height: 13px; border-radius: 1px;">
              <span>العربية</span>
            </a>
            <a href="${getLangUrl(requestPath, 'tr')}" class="dropdown-item" style="gap: 8px; justify-content: flex-start;">
              <img width="18" height="13" src="https://flagcdn.com/w20/tr.png" alt="Türkçe" style="width: 18px; height: 13px; border-radius: 1px;">
              <span>Türkçe</span>
            </a>
            <a href="${getLangUrl(requestPath, 'en')}" class="dropdown-item" style="gap: 8px; justify-content: flex-start;">
              <img width="18" height="13" src="https://flagcdn.com/w20/gb.png" alt="English" style="width: 18px; height: 13px; border-radius: 1px;">
              <span>English</span>
            </a>
            <a href="${getLangUrl(requestPath, 'ru')}" class="dropdown-item" style="gap: 8px; justify-content: flex-start;">
              <img width="18" height="13" src="https://flagcdn.com/w20/ru.png" alt="Русский" style="width: 18px; height: 13px; border-radius: 1px;">
              <span>Русский</span>
            </a>
            <a href="${getLangUrl(requestPath, 'fa')}" class="dropdown-item" style="gap: 8px; justify-content: flex-start;">
              <img width="18" height="13" src="https://flagcdn.com/w20/ir.png" alt="فارسی" style="width: 18px; height: 13px; border-radius: 1px;">
              <span>فارسی</span>
            </a>
            <a href="${getLangUrl(requestPath, 'ur')}" class="dropdown-item" style="gap: 8px; justify-content: flex-start;">
              <img width="18" height="13" src="https://flagcdn.com/w20/pk.png" alt="اردو" style="width: 18px; height: 13px; border-radius: 1px;">
              <span>اردو</span>
            </a>
          </div>
        </div>
        <!-- Mobile hamburger -->
        <button class="icon-btn" id="mobile-menu-btn" onclick="document.getElementById('mobile-nav').style.display='block'" title="${locale === 'ar' ? 'القائمة' : (locale === 'tr' ? 'Menü' : 'Menu')}" aria-label="Menu">
          <i class="fa-solid fa-bars"></i>
        </button>
      </div>

    </div>
  </header>

  <!-- Mobile Nav Drawer -->
  <div id="mobile-nav" style="display:none; position:fixed; inset:0; z-index:9995; background:rgba(0,0,0,0.5)" onclick="closeMobileNav(this,event)">
    <div style="position:absolute; ${isRtl ? 'right:0' : 'left:0'}; top:0; bottom:0; width:min(300px,85vw); background:var(--bg-card); padding:24px; overflow-y:auto; box-shadow:var(--shadow-xl); animation: slideIn${isRtl ? 'Right' : 'Left'} 0.3s var(--ease-out);">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:28px;">
        <a href="/${locale}" class="logo" style="font-size:1.2rem">
          <div class="logo-icon"><img src="/public/images/logo-96.png" alt="${t.siteName}" class="logo-img" width="40" height="40" loading="lazy" decoding="async"></div>
          <div class="logo-text"><strong>${t.siteName}</strong></div>
        </a>
        <button onclick="document.getElementById('mobile-nav').style.display='none'" class="icon-btn"><i class="fa-solid fa-xmark"></i></button>
      </div>

      <nav style="display:flex; flex-direction:column; gap:6px;">
        <a href="/${locale}" style="padding:12px 16px; border-radius:var(--r-md); color:var(--text-heading); font-weight:600; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><i class="fa-solid fa-house-chimney" style="color: var(--primary); width: 20px; text-align: center;"></i><span>${t.home}</span></a>
        <a href="/${locale}/apps" style="padding:12px 16px; border-radius:var(--r-md); color:#6366f1; font-weight:700; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><i class="fa-solid fa-shapes" style="color: #6366f1; width: 20px; text-align: center;"></i><span>${locale === 'ar' ? 'تطبيقاتنا على Google Play' : (locale === 'tr' ? 'Mobil Uygulamalarımız' : 'Our Mobile Apps')}</span><span style="font-size: 0.65rem; background: #6366f1; color: white; padding: 2px 7px; border-radius: 999px; margin-inline-start: auto; font-weight: 800;">${locale === 'ar' ? 'جديد' : 'NEW'}</span></a>
        <a href="/${locale}/insights" style="padding:12px 16px; border-radius:var(--r-md); color:var(--text-heading); font-weight:600; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><i class="fa-solid fa-chart-column" style="color: #10b981; width: 20px; text-align: center;"></i><span>${t.insights}</span></a>
        <a href="/${locale}/blog" style="padding:12px 16px; border-radius:var(--r-md); color:var(--text-heading); font-weight:600; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><i class="fa-solid fa-newspaper" style="color: #f59e0b; width: 20px; text-align: center;"></i><span>${t.blog}</span></a>
        <a href="/${locale}/about" style="padding:12px 16px; border-radius:var(--r-md); color:var(--text-heading); font-weight:600; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><i class="fa-solid fa-circle-info" style="color: #3b82f6; width: 20px; text-align: center;"></i><span>${t.about}</span></a>
        <a href="/${locale}/contact" style="padding:12px 16px; border-radius:var(--r-md); color:var(--text-heading); font-weight:600; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><i class="fa-solid fa-envelope" style="color: #10b981; width: 20px; text-align: center;"></i><span>${t.contact}</span></a>
        
        <div style="font-size:0.72rem; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin-top:14px; margin-bottom:6px; padding-inline-start:16px; letter-spacing:0.05em; display:flex; align-items:center; gap:6px;"><i class="fa-solid fa-wand-magic-sparkles" style="color: #6366f1;"></i><span>${t.aiTools}</span></div>
        <a href="/${locale}/cv-optimizer" style="padding:10px 16px; border-radius:var(--r-md); color:var(--text-heading); font-weight:600; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><i class="fa-solid fa-wand-magic-sparkles" style="color: var(--primary); width: 20px; text-align: center;"></i> <span>${t.cvOptimizer}</span></a>
        <a href="/${locale}/ats-scanner" style="padding:10px 16px; border-radius:var(--r-md); color:var(--text-heading); font-weight:600; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><i class="fa-solid fa-shield-halved" style="color: #6366f1; width: 20px; text-align: center;"></i> <span>${t.atsScanner}</span></a>
        <a href="/${locale}/cover-letter-generator" style="padding:10px 16px; border-radius:var(--r-md); color:var(--text-heading); font-weight:600; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><i class="fa-solid fa-envelope-open-text" style="color: var(--accent); width: 20px; text-align: center;"></i> <span>${t.coverLetter}</span></a>
        <a href="/${locale}/interview-prep" style="padding:10px 16px; border-radius:var(--r-md); color:var(--text-heading); font-weight:600; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><i class="fa-solid fa-comments" style="color: #10b981; width: 20px; text-align: center;"></i> <span>${t.interviewPrep}</span></a>

        <a href="/${locale}/tools" style="margin-top:12px; padding:11px 14px; border-radius:var(--r-md); background:linear-gradient(135deg, rgba(14,165,233,0.14), rgba(99,102,241,0.14)); border:1px solid var(--border); color:var(--primary); font-weight:800; display:flex; align-items:center; justify-content:space-between; gap:8px; text-decoration:none;">
          <span style="display:flex;align-items:center;gap:8px;"><i class="fa-solid fa-toolbox"></i>${locale === 'ar' ? 'مركز جميع الأدوات (22)' : (locale === 'tr' ? 'Tüm Araçlar Merkezi (22)' : 'All 22 Tools Hub')}</span>
          <i class="fa-solid ${isRtl ? 'fa-arrow-left' : 'fa-arrow-right'}"></i>
        </a>

        <div style="font-size:0.72rem; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin-top:14px; margin-bottom:6px; padding-inline-start:16px; letter-spacing:0.05em; display:flex; align-items:center; gap:6px;"><i class="fa-solid fa-briefcase" style="color: #2563eb;"></i><span>${locale === 'ar' ? 'العمل والرواتب والقانون' : (locale === 'tr' ? 'İş, Maaş & Hukuk' : 'Work, Salary & Legal')}</span></div>
        <a href="/${locale}/dilekce-generator" style="padding:10px 16px; border-radius:var(--r-md); color:var(--text-heading); font-weight:700; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><i class="fa-solid fa-file-signature" style="color:#2563eb; width:24px; text-align:center;"></i> <span>${locale === 'ar' ? 'مولّد خطابات تركية (Dilekçe PDF)' : (locale === 'tr' ? 'Resmi Dilekçe Oluşturucu' : 'Turkish Dilekçe Studio')}</span></a>
        <a href="/${locale}/salary-calculator-2026" style="padding:10px 16px; border-radius:var(--r-md); color:#ec4899; font-weight:700; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><img width="24" height="24" src="/public/images/3d-icons/calculator.png" alt="Calculator" class="icon-3d-img" style="width:24px; height:24px;"> <span>${t.salaryCalculator2026}</span></a>
        <a href="/${locale}/kidem-tazminati-hesaplama" style="padding:10px 16px; border-radius:var(--r-md); color:#059669; font-weight:700; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><img width="24" height="24" src="/public/images/3d-icons/justice.png" alt="Severance" class="icon-3d-img" style="width:24px; height:24px;"> <span>${t.severanceCalc || 'حاسبة تعويض نهاية الخدمة'}</span></a>
        <a href="/${locale}/turkey-holidays" style="padding:10px 16px; border-radius:var(--r-md); color:var(--text-heading); font-weight:700; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><i class="fa-solid fa-calendar-days" style="color:#dc2626; width:24px; text-align:center;"></i> <span>${locale === 'ar' ? 'العطل الرسمية وحاسبة أجر العطلة' : (locale === 'tr' ? 'Resmi Tatiller & Mesai' : 'Turkey Public Holidays')}</span></a>
        <a href="/${locale}/work-permit-eligibility" style="padding:10px 16px; border-radius:var(--r-md); color:var(--primary); font-weight:700; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><img width="24" height="24" src="/public/images/3d-icons/justice.png" alt="Eligibility" class="icon-3d-img" style="width:24px; height:24px;"> <span>${t.workPermitEligibility}</span></a>
        <a href="/${locale}/investor-calculator" style="padding:10px 16px; border-radius:var(--r-md); color:#6366f1; font-weight:700; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><img width="24" height="24" src="/public/images/3d-icons/realestate.png" alt="Investor" class="icon-3d-img" style="width:24px; height:24px;"> <span>${t.investorCalculator}</span></a>
        <a href="/${locale}/resume-builder" style="padding:10px 16px; border-radius:var(--r-md); color:var(--text-heading); font-weight:600; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><img width="24" height="24" src="/public/images/3d-icons/document.png" alt="CV" class="icon-3d-img" style="width:24px; height:24px;"> <span>${t.cvBuilder}</span></a>
        <a href="/${locale}/turkish-test" style="padding:10px 16px; border-radius:var(--r-md); color:var(--text-heading); font-weight:600; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><img width="24" height="24" src="/public/images/3d-icons/quiz.png" alt="Quiz" class="icon-3d-img" style="width:24px; height:24px;"> <span>${t.turkishTest}</span></a>

        <div style="font-size:0.72rem; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin-top:14px; margin-bottom:6px; padding-inline-start:16px; letter-spacing:0.05em; display:flex; align-items:center; gap:6px;"><i class="fa-solid fa-city" style="color: #7c3aed;"></i><span>${locale === 'ar' ? 'المعيشة والإقامة في إسطنبول' : (locale === 'tr' ? 'Yaşam & İkamet' : 'Living & Residence')}</span></div>
        <a href="/${locale}/ikamet-calculator" style="padding:10px 16px; border-radius:var(--r-md); color:var(--text-heading); font-weight:700; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><i class="fa-solid fa-passport" style="color:#7c3aed; width:24px; text-align:center;"></i> <span>${locale === 'ar' ? 'حاسبة تكاليف الإقامة في تركيا' : (locale === 'tr' ? 'İkamet İzni Hesaplama' : 'Ikamet Cost Calculator')}</span></a>
        <a href="/${locale}/istanbulkart-calculator" style="padding:10px 16px; border-radius:var(--r-md); color:var(--text-heading); font-weight:700; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><i class="fa-solid fa-train-subway" style="color:#0284c7; width:24px; text-align:center;"></i> <span>${locale === 'ar' ? 'حاسبة كرت إسطنبول والمواصلات' : (locale === 'tr' ? 'İstanbulkart Hesaplama' : 'Istanbulkart Calculator')}</span></a>
        <a href="/${locale}/imei-calculator" style="padding:10px 16px; border-radius:var(--r-md); color:var(--text-heading); font-weight:700; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><i class="fa-solid fa-mobile-retro" style="color:#d97706; width:24px; text-align:center;"></i> <span>${locale === 'ar' ? 'حاسبة تتريك الهاتف IMEI' : (locale === 'tr' ? 'IMEI 120+120 Gün Takibi' : 'IMEI & 120-Day Tracker')}</span></a>
        <a href="/${locale}/kira-artis-orani" style="padding:10px 16px; border-radius:var(--r-md); color:var(--text-heading); font-weight:600; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><img width="24" height="24" src="/public/images/3d-icons/calculator.png" alt="Rent" class="icon-3d-img" style="width:24px; height:24px;"> <span>${t.kiraArtis}</span></a>
        <a href="/${locale}/istanbul-guide-directory" style="padding:10px 16px; border-radius:var(--r-md); color:var(--text-heading); font-weight:700; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><i class="fa-solid fa-envelopes-bulk" style="color:#4f46e5; width:24px; text-align:center;"></i> <span>${locale === 'ar' ? 'الرموز البريدية وأرقام الطوارئ' : (locale === 'tr' ? 'İstanbul Posta Kodları' : 'Istanbul Postal Codes')}</span></a>
        <a href="/${locale}/work-permit-calculator" style="padding:10px 16px; border-radius:var(--r-md); color:var(--text-heading); font-weight:600; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><img width="24" height="24" src="/public/images/3d-icons/justice.png" alt="Work Permit" class="icon-3d-img" style="width:24px; height:24px;"> <span>${t.workPermit}</span></a>
        <a href="/${locale}/salary-calculator" style="padding:10px 16px; border-radius:var(--r-md); color:var(--text-heading); font-weight:600; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><img width="24" height="24" src="/public/images/3d-icons/calculator.png" alt="Salary" class="icon-3d-img" style="width:24px; height:24px;"> <span>${t.salaryCalc}</span></a>

        <div style="font-size:0.72rem; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin-top:14px; margin-bottom:6px; padding-inline-start:16px; letter-spacing:0.05em; display:flex; align-items:center; gap:6px;"><i class="fa-solid fa-bolt" style="color: #059669;"></i><span>${locale === 'ar' ? 'الأسعار والخدمات اليومية' : (locale === 'tr' ? 'Canlı Fiyatlar & Günlük' : 'Live Daily Trackers')}</span></div>
        <a href="/${locale}/prayer-times" style="padding:10px 16px; border-radius:var(--r-md); color:#059669; font-weight:700; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><i class="fa-solid fa-mosque" style="color:#059669; width:24px; text-align:center;"></i> <span>${locale === 'ar' ? 'مواقيت الصلاة في تركيا' : (locale === 'tr' ? 'Diyanet Namaz Vakitleri' : 'Turkey Prayer Times')}</span></a>
        <a href="/${locale}/currency-prices" style="padding:10px 16px; border-radius:var(--r-md); color:var(--text-heading); font-weight:600; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><img width="24" height="24" src="/public/images/3d-icons/coins.png" alt="Currency" class="icon-3d-img" style="width:24px; height:24px;"> <span style="font-weight:700; color:#0284c7;">${t.currencyPrices}</span></a>
        <a href="/${locale}/gold-prices" style="padding:10px 16px; border-radius:var(--r-md); color:var(--text-heading); font-weight:600; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><img width="24" height="24" src="/public/images/3d-icons/gold.png" alt="Gold" class="icon-3d-img" style="width:24px; height:24px;"> <span style="font-weight:700; color:#d97706;">${t.goldPrices}</span></a>
        <a href="/${locale}/akaryakit-fiyatlari" style="padding:10px 16px; border-radius:var(--r-md); color:#ea580c; font-weight:700; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><img width="24" height="24" src="/public/images/3d-icons/fuel.png" alt="Fuel" class="icon-3d-img" style="width:24px; height:24px;"> <span>${t.fuelPrices}</span></a>
        <a href="/${locale}/nobetci-eczane" style="padding:10px 16px; border-radius:var(--r-md); color:var(--text-heading); font-weight:600; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><img width="24" height="24" src="/public/images/3d-icons/pharmacy.png" alt="Pharmacy" class="icon-3d-img" style="width:24px; height:24px;"> <span style="font-weight:700; color:#059669;">${t.dutyPharmacies}</span></a>
        <a href="/${locale}/install" style="padding:10px 16px; border-radius:var(--r-md); color:var(--text-heading); font-weight:600; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><img width="24" height="24" src="/public/images/3d-icons/globe.png" alt="App" class="icon-3d-img" style="width:24px; height:24px;"> <span>${t.installApp}</span></a>

        <div style="margin-top:14px; border-top:1px solid var(--border); padding-top:10px; display:flex; flex-direction:column; gap:6px;">
          <a href="/${locale}/submit-job" style="padding:12px 16px; border-radius:var(--r-md); color:var(--text-heading); font-weight:600; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><i class="fa-solid fa-bullhorn" style="color: #f59e0b; width: 20px; text-align: center;"></i> <span>${t.postJob}</span></a>
          <a href="https://t.me/jobsistanbul" target="_blank" rel="noopener" style="margin-top:6px; padding:14px 16px; border-radius:var(--r-md); background:linear-gradient(135deg, #10b981 0%, #059669 100%); color:white; font-weight:700; display:flex; align-items:center; gap:10px; justify-content:center;"><i class="fa-solid fa-paper-plane"></i> ${locale === 'ar' ? 'أضف إعلانك مجاناً' : (locale === 'tr' ? 'Ücretsiz İlan Ekle' : 'Post a Job Free')}</a>
          <a href="/${locale}/candidate/dashboard" style="padding:12px 16px; border-radius:var(--r-md); color:var(--primary); font-weight:700; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><i class="fa-solid fa-graduation-cap" style="width: 20px; text-align: center;"></i> ${t.candidatePortal}</a>
          <a href="/${locale}/employer/dashboard" style="margin-top:6px; padding:14px 16px; border-radius:var(--r-md); background:var(--primary); color:white; font-weight:700; display:flex; align-items:center; gap:10px; justify-content:center;"><i class="fa-solid fa-user-tie"></i> ${t.employerPortal}</a>
        </div>
        
        <a href="https://t.me/jobsistanbul" target="_blank" rel="noopener" style="margin-top:12px; display:flex; align-items:center; justify-content:center; gap:8px; background:#0088cc; color:white; padding:12px; border-radius:var(--r-md); font-weight:700; font-size:0.875rem; text-decoration:none; box-shadow:0 4px 12px rgba(0, 136, 204, 0.15);">
          <i class="fa-brands fa-telegram" style="font-size:1.2rem;"></i>
          ${t.mobileJoinTelegram}
        </a>

        <!-- Permanent Google Display Ad in Mobile Navigation Drawer (القائمة الرئيسية) -->
        ${renderPermanentJobPromoAd(locale, 'drawer')}

        <!-- Mobile Actions inside Drawer -->
        <div style="margin-top:24px; padding-top:20px; border-top:1px solid var(--border); display:flex; flex-direction:column; gap:16px; width:100%;">
          <div style="display:flex; justify-content:space-between; align-items:center; width:100%;">
            <div style="font-size:0.72rem; font-weight:800; color:var(--text-muted); text-transform:uppercase; padding-inline-start:4px; letter-spacing:0.05em; display:flex; align-items:center; gap:6px;"><i class="fa-solid fa-globe" style="color: var(--primary);"></i><span>${locale === 'ar' ? 'اللغة' : (locale === 'tr' ? 'Dil' : 'Language')}</span></div>
            <button id="dark-mode-toggle-mobile" style="width:36px; height:36px; border-radius:var(--r-md); border:1.5px solid var(--border); background:transparent; display:flex; align-items:center; justify-content:center; color:var(--text-body); cursor:pointer; transition:var(--t-base);" title="${t.darkMode}">
              <i class="fa-solid fa-moon"></i>
            </button>
          </div>
          <div style="display:flex; gap:8px; width:100%; flex-wrap:wrap;">
            <a href="${getLangUrl(requestPath, 'ar')}" style="flex:1; display:flex; align-items:center; justify-content:center; gap:6px; padding:10px 8px; border-radius:var(--r-md); border:1.5px solid ${locale === 'ar' ? 'var(--primary)' : 'var(--border)'}; background: ${locale === 'ar' ? 'var(--primary-light)' : 'transparent'}; color:${locale === 'ar' ? 'var(--primary)' : 'var(--text-body)'}; font-size:0.8rem; font-weight:700; transition:var(--t-base); text-decoration:none;">
              <img width="18" height="13" src="https://flagcdn.com/w20/sa.png" alt="العربية" style="width: 18px; height: 13px; border-radius: 1px;">
              <span>العربية</span>
            </a>
            <a href="${getLangUrl(requestPath, 'tr')}" style="flex:1; display:flex; align-items:center; justify-content:center; gap:6px; padding:10px 8px; border-radius:var(--r-md); border:1.5px solid ${locale === 'tr' ? 'var(--primary)' : 'var(--border)'}; background: ${locale === 'tr' ? 'var(--primary-light)' : 'transparent'}; color:${locale === 'tr' ? 'var(--primary)' : 'var(--text-body)'}; font-size:0.8rem; font-weight:700; transition:var(--t-base); text-decoration:none;">
              <img width="18" height="13" src="https://flagcdn.com/w20/tr.png" alt="Türkçe" style="width: 18px; height: 13px; border-radius: 1px;">
              <span>Türkçe</span>
            </a>
            <a href="${getLangUrl(requestPath, 'en')}" style="flex:1; display:flex; align-items:center; justify-content:center; gap:6px; padding:10px 8px; border-radius:var(--r-md); border:1.5px solid ${locale === 'en' ? 'var(--primary)' : 'var(--border)'}; background: ${locale === 'en' ? 'var(--primary-light)' : 'transparent'}; color:${locale === 'en' ? 'var(--primary)' : 'var(--text-body)'}; font-size:0.8rem; font-weight:700; transition:var(--t-base); text-decoration:none;">
              <img width="18" height="13" src="https://flagcdn.com/w20/gb.png" alt="English" style="width: 18px; height: 13px; border-radius: 1px;">
              <span>English</span>
            </a>
            <a href="${getLangUrl(requestPath, 'ru')}" style="flex:1; display:flex; align-items:center; justify-content:center; gap:6px; padding:10px 8px; border-radius:var(--r-md); border:1.5px solid ${locale === 'ru' ? 'var(--primary)' : 'var(--border)'}; background: ${locale === 'ru' ? 'var(--primary-light)' : 'transparent'}; color:${locale === 'ru' ? 'var(--primary)' : 'var(--text-body)'}; font-size:0.8rem; font-weight:700; transition:var(--t-base); text-decoration:none;">
              <img width="18" height="13" src="https://flagcdn.com/w20/ru.png" alt="Русский" style="width: 18px; height: 13px; border-radius: 1px;">
              <span>Русский</span>
            </a>
            <a href="${getLangUrl(requestPath, 'fa')}" style="flex:1; display:flex; align-items:center; justify-content:center; gap:6px; padding:10px 8px; border-radius:var(--r-md); border:1.5px solid ${locale === 'fa' ? 'var(--primary)' : 'var(--border)'}; background: ${locale === 'fa' ? 'var(--primary-light)' : 'transparent'}; color:${locale === 'fa' ? 'var(--primary)' : 'var(--text-body)'}; font-size:0.8rem; font-weight:700; transition:var(--t-base); text-decoration:none;">
              <img width="18" height="13" src="https://flagcdn.com/w20/ir.png" alt="فارسی" style="width: 18px; height: 13px; border-radius: 1px;">
              <span>فارسی</span>
            </a>
            <a href="${getLangUrl(requestPath, 'ur')}" style="flex:1; display:flex; align-items:center; justify-content:center; gap:6px; padding:10px 8px; border-radius:var(--r-md); border:1.5px solid ${locale === 'ur' ? 'var(--primary)' : 'var(--border)'}; background: ${locale === 'ur' ? 'var(--primary-light)' : 'transparent'}; color:${locale === 'ur' ? 'var(--primary)' : 'var(--text-body)'}; font-size:0.8rem; font-weight:700; transition:var(--t-base); text-decoration:none;">
              <img width="18" height="13" src="https://flagcdn.com/w20/pk.png" alt="اردو" style="width: 18px; height: 13px; border-radius: 1px;">
              <span>اردو</span>
            </a>
          </div>
        </div>
      </nav>
    </div>
  </div>

  <main>
    ${contentHtml}
  </main>

  <!-- FOOTER -->
  <footer class="site-footer">
    <div class="container footer-inner" style="max-width:1360px">
      <div class="footer-brand">
        <div class="logo" style="margin-bottom:16px; color:white;">
          <div class="logo-icon"><img src="/public/images/logo.png" alt="${t.siteName}" class="logo-img" width="44" height="44"></div>
          <div class="logo-text" style="color:white;">
            <strong style="color:white;">${t.siteName}</strong>
            <span style="color:rgba(255,255,255,0.5);">${t.realOpportunities}</span>
          </div>
        </div>
        <p>${t.footerTagline}</p>
        <div class="footer-social" style="display:flex; gap:10px; align-items:center; margin-bottom:14px;">
          <a href="https://t.me/jobsistanbul" target="_blank" rel="noopener" class="social-btn" title="Telegram"><i class="fa-brands fa-telegram"></i></a>
          <a href="${PLAY_STORE_URL}" target="_blank" rel="noopener" class="social-btn" title="Google Play"><i class="fa-brands fa-google-play"></i></a>
        </div>
        <div style="margin-top:12px;">
          ${renderGooglePlayBadge(t, 'sm')}
        </div>
      </div>
      <div class="footer-links-group">
        <ul class="footer-links">
          <li class="footer-col-title">${t.platform}</li>
          <li><a href="/${locale}">${t.allJobs}</a></li>
          <li><a href="/${locale}/companies"><i class="fa-solid fa-building" style="margin-inline-end:6px;opacity:.75"></i>${locale === 'ar' ? 'دليل الشركات الموظِّفة' : (locale === 'tr' ? 'İşveren Şirketler' : 'Hiring Companies')}</a></li>
          <li><a href="/${locale}/jobs-for-arabs">${locale === 'ar' ? 'وظائف للعرب في إسطنبول' : (locale === 'tr' ? 'Arapça Bilenler İçin İşler' : 'Jobs for Arabic Speakers')}</a></li>
          <li><a href="/${locale}/jobs-without-turkish">${locale === 'ar' ? 'وظائف بدون لغة تركية' : (locale === 'tr' ? 'Türkçe Şartsız İş İlanları' : 'Jobs Without Turkish')}</a></li>
          <li><a href="/${locale}/jobs-in-fatih">${locale === 'ar' ? 'وظائف في الفاتح' : (locale === 'tr' ? 'Fatih İş İlanları' : 'Jobs in Fatih')}</a></li>
          <li><a href="/${locale}/jobs-in-basaksehir">${locale === 'ar' ? 'وظائف في باشاك شهير' : (locale === 'tr' ? 'Başakşehir İş İlanları' : 'Jobs in Basaksehir')}</a></li>
          <li><a href="/${locale}/jobs-in-sisli">${locale === 'ar' ? 'وظائف في شيشلي' : (locale === 'tr' ? 'Şişli İş İlanları' : 'Jobs in Sisli')}</a></li>
          <li><a href="/${locale}/medical-tourism-jobs">${locale === 'ar' ? 'وظائف السياحة العلاجية' : (locale === 'tr' ? 'Sağlık Turizmi İş İlanları' : 'Medical Tourism Jobs')}</a></li>
          <li><a href="/${locale}/apps" style="color: #818cf8; font-weight: 800; display:inline-flex; align-items:center; gap:6px;"><i class="fa-solid fa-shapes"></i><span>${locale === 'ar' ? 'تطبيقاتنا الذكية' : (locale === 'tr' ? 'Uygulamalarımız' : 'Our Mobile Apps')}</span></a></li>
          <li><a href="/${locale}/blog">${t.blog}</a></li>
          <li><a href="/${locale}/workplace-quiz" style="color: #38bdf8; font-weight: 700; display:inline-flex; align-items:center; gap:6px;"><img width="16" height="16" src="/public/images/3d-icons/quiz.png" alt="" class="icon-3d-img" style="width:16px; height:16px;"><span>${locale === 'ar' ? 'اختبار لغة العمل التركية' : (locale === 'tr' ? 'İş Türkçesi Testi' : 'Workplace Turkish Quiz')}</span></a></li>
          <li><a href="/${locale}/insights">${t.insights}</a></li>
          <li><a href="/${locale}/about">${t.about}</a></li>
          <li><a href="/${locale}/contact">${t.contact}</a></li>
          <li><a href="/${locale}/submit-job">${t.postJob}</a></li>
        </ul>
        <ul class="footer-links">
          <li class="footer-col-title">${t.smartTools}</li>
          <li><a href="/${locale}/tools" style="font-weight: 800; color: #38bdf8; display:inline-flex; align-items:center; gap:6px;"><i class="fa-solid fa-toolbox"></i><span>${locale === 'ar' ? 'مركز جميع الأدوات المجانية (22 أداة)' : (locale === 'tr' ? 'Tüm Ücretsiz Araçlar Merkezi (22)' : 'All 22 Free Tools Hub')}</span></a></li>
          <li><a href="/${locale}/apps" style="font-weight: 800; color: #818cf8; display:inline-flex; align-items:center; gap:6px;"><i class="fa-solid fa-mobile-screen-button"></i><span>${locale === 'ar' ? 'باقة تطبيقاتنا على Google Play' : (locale === 'tr' ? 'Google Play Uygulamalarımız' : 'Our Google Play Apps')}</span></a></li>
          <li><a href="https://play.google.com/store/apps/dev?id=6308543008922541479" target="_blank" rel="noopener" style="font-weight: 800; color: #38bdf8; display:inline-flex; align-items:center; gap:6px;"><i class="fa-brands fa-google-play"></i><span>${locale === 'ar' ? 'متجر تطبيقاتنا الرسمي' : (locale === 'tr' ? 'Resmi Geliştirici Mağazamız' : 'Official Developer Store')}</span></a></li>
          <li><a href="${PLAY_STORE_URL}" target="_blank" rel="noopener" style="font-weight: 800; color: #4ade80;"><i class="fa-brands fa-google-play" style="margin-inline-end:6px;"></i>${locale === 'ar' ? 'تطبيق إسطنبول للوظائف (Google Play)' : (locale === 'tr' ? 'İstanbul İş İlanları Uygulaması' : 'Jobs in Istanbul App')}</a></li>
          <li><a href="${TURKEY_TRAVEL_GUIDE_PLAY_STORE_URL}" target="_blank" rel="noopener" style="font-weight: 800; color: #34d399;"><i class="fa-solid fa-map-location-dot" style="margin-inline-end:6px;"></i>${locale === 'ar' ? 'دليل تركيا السياحي بدون نت (Google Play)' : (locale === 'tr' ? 'İnternetsiz Türkiye Gezi Rehberi' : 'Turkey Offline Travel Guide App')}</a></li>
          <li><a href="/${locale}/work-permit-eligibility" style="font-weight: 700; color: #22c55e;"><i class="fa-solid fa-clipboard-check" style="margin-inline-end:6px;"></i>${t.workPermitEligibility}</a></li>
          <li><a href="/${locale}/investor-calculator" style="font-weight: 700; color: #6366f1;"><i class="fa-solid fa-building-user" style="margin-inline-end:6px;"></i>${t.investorCalculator}</a></li>
          <li><a href="/${locale}/salary-calculator-2026" style="font-weight: 700; color: #ec4899;"><img width="16" height="16" src="/public/images/3d-icons/calculator.png" alt="" class="icon-3d-img" style="width:16px; height:16px; margin-inline-end:6px; vertical-align:middle;"><span>${t.salaryCalculator2026}</span></a></li>
          <li><a href="/${locale}/cv-optimizer">${t.cvOptimizer}</a></li>
          <li><a href="/${locale}/ats-scanner">${t.atsScanner}</a></li>
          <li><a href="/${locale}/resume-builder">${t.cvBuilder}</a></li>
          <li><a href="/${locale}/salary-calculator">${t.salaryCalc}</a></li>
          <li><a href="/${locale}/currency-prices" style="display:inline-flex; align-items:center; gap:6px;"><img width="16" height="16" src="/public/images/3d-icons/coins.png" alt="" class="icon-3d-img" style="width:16px; height:16px;"><span>${t.currencyPrices}</span></a></li>
          <li><a href="/${locale}/gold-prices" style="display:inline-flex; align-items:center; gap:6px;"><img width="16" height="16" src="/public/images/3d-icons/gold.png" alt="" class="icon-3d-img" style="width:16px; height:16px;"><span>${t.goldPrices}</span></a></li>
          <li><a href="/${locale}/nobetci-eczane" style="color: #34d399; font-weight: 700; display:inline-flex; align-items:center; gap:6px;"><img width="16" height="16" src="/public/images/3d-icons/pharmacy.png" alt="" class="icon-3d-img" style="width:16px; height:16px;"><span>${t.dutyPharmacies}</span></a></li>
          <li><a href="/${locale}/kira-artis-orani" style="color: #38bdf8; font-weight: 700; display:inline-flex; align-items:center; gap:6px;"><img width="16" height="16" src="/public/images/3d-icons/calculator.png" alt="" class="icon-3d-img" style="width:16px; height:16px;"><span>${t.kiraArtis}</span></a></li>
          <li><a href="/${locale}/akaryakit-fiyatlari" style="color: #fb923c; font-weight: 700; display:inline-flex; align-items:center; gap:6px;"><img width="16" height="16" src="/public/images/3d-icons/fuel.png" alt="" class="icon-3d-img" style="width:16px; height:16px;"><span>${t.fuelPrices}</span></a></li>
          <li><a href="/${locale}/kidem-tazminati-hesaplama" style="color: #34d399; font-weight: 700; display:inline-flex; align-items:center; gap:6px;"><img width="16" height="16" src="/public/images/3d-icons/justice.png" alt="" class="icon-3d-img" style="width:16px; height:16px;"><span>${t.severanceCalc || 'حاسبة تعويض نهاية الخدمة'}</span></a></li>
          <li><a href="/${locale}/dilekce-generator" style="color: #60a5fa; font-weight: 700;"><i class="fa-solid fa-file-signature" style="margin-inline-end:6px;"></i>${locale === 'ar' ? 'مولّد خطابات تركية (Dilekçe PDF)' : (locale === 'tr' ? 'Resmi Dilekçe Oluşturucu' : 'Turkish Official Letter Studio')}</a></li>
          <li><a href="/${locale}/istanbulkart-calculator" style="color: #38bdf8; font-weight: 700;"><i class="fa-solid fa-train-subway" style="margin-inline-end:6px;"></i>${locale === 'ar' ? 'حاسبة كرت إسطنبول و Mavi Kart' : (locale === 'tr' ? 'İstanbulkart & Mavi Kart' : 'Istanbulkart Fare Calculator')}</a></li>
          <li><a href="/${locale}/ikamet-calculator" style="color: #a78bfa; font-weight: 700;"><i class="fa-solid fa-passport" style="margin-inline-end:6px;"></i>${locale === 'ar' ? 'حاسبة تكاليف الإقامة والتأمين' : (locale === 'tr' ? 'İkamet İzni Maliyet' : 'Residence Permit Calculator')}</a></li>
          <li><a href="/${locale}/imei-calculator" style="color: #fbbf24; font-weight: 700;"><i class="fa-solid fa-mobile-retro" style="margin-inline-end:6px;"></i>${locale === 'ar' ? 'حاسبة 120+120 يوم وتتريك IMEI' : (locale === 'tr' ? 'IMEI Kayıt & 120 Gün' : 'Turkey IMEI 120-Day Tracker')}</a></li>
          <li><a href="/${locale}/prayer-times" style="color: #34d399; font-weight: 700;"><i class="fa-solid fa-mosque" style="margin-inline-end:6px;"></i>${locale === 'ar' ? 'مواقيت الصلاة في تركيا (الديانة)' : (locale === 'tr' ? 'Diyanet Namaz Vakitleri' : 'Turkey Diyanet Prayer Times')}</a></li>
          <li><a href="/${locale}/turkey-holidays" style="color: #f87171; font-weight: 700;"><i class="fa-solid fa-calendar-days" style="margin-inline-end:6px;"></i>${locale === 'ar' ? 'العطل الرسمية وحاسبة أجر العطلة' : (locale === 'tr' ? '2026 Resmi Tatiller' : 'Turkey Holidays & Pay Calc')}</a></li>
          <li><a href="/${locale}/istanbul-guide-directory" style="color: #818cf8; font-weight: 700;"><i class="fa-solid fa-envelopes-bulk" style="margin-inline-end:6px;"></i>${locale === 'ar' ? 'الرموز البريدية لإسطنبول والطوارئ' : (locale === 'tr' ? 'İstanbul Posta Kodları' : 'Istanbul Postal Codes & 112')}</a></li>
          <li><a href="/${locale}/install" style="font-weight: 700; color: var(--primary);"><i class="fa-solid fa-mobile-screen-button" style="margin-inline-end:6px;"></i>${t.installApp}</a></li>
        </ul>
        <ul class="footer-links">
          <li class="footer-col-title">${t.legal}</li>
          <li><a href="/${locale}/privacy">${t.privacy}</a></li>
          <li><a href="/${locale}/terms">${t.terms}</a></li>
          <li><a href="/${locale}/sitemap"><i class="fa-solid fa-sitemap" style="margin-inline-end:6px;opacity:.75"></i>${locale === 'ar' ? 'خريطة الموقع الشاملة' : (locale === 'tr' ? 'Site Haritası' : 'HTML Sitemap')}</a></li>
          <li><a href="/${['ar', 'en', 'tr'].includes(locale) ? `${locale}/rss.xml` : 'rss.xml'}"><i class="fa-solid fa-rss" style="margin-inline-end:6px;color:#f59e0b"></i>${locale === 'ar' ? 'خلاصة الوظائف الفورية (RSS)' : (locale === 'tr' ? 'Canlı İş Akışı (RSS)' : 'Live Jobs RSS Feed')}</a></li>
          <li><a href="mailto:info@jobs-in-istanbul.com"><i class="fa-solid fa-envelope" style="margin-inline-end:6px;opacity:.6"></i>info@jobs-in-istanbul.com</a></li>
        </ul>
        <ul class="footer-links">
          <li class="footer-col-title">${t.languages}</li>
          <li><a href="${getLangUrl(requestPath, 'ar')}"><img width="16" height="11" src="https://flagcdn.com/w20/sa.png" alt="العربية" style="width: 16px; height: 11px; margin-inline-end: 8px; border-radius: 1px; vertical-align: middle;">العربية</a></li>
          <li><a href="${getLangUrl(requestPath, 'tr')}"><img width="16" height="11" src="https://flagcdn.com/w20/tr.png" alt="Türkçe" style="width: 16px; height: 11px; margin-inline-end: 8px; border-radius: 1px; vertical-align: middle;">Türkçe</a></li>
          <li><a href="${getLangUrl(requestPath, 'en')}"><img width="16" height="11" src="https://flagcdn.com/w20/gb.png" alt="English" style="width: 16px; height: 11px; margin-inline-end: 8px; border-radius: 1px; vertical-align: middle;">English</a></li>
          <li><a href="${getLangUrl(requestPath, 'ru')}"><img width="16" height="11" src="https://flagcdn.com/w20/ru.png" alt="Русский" style="width: 16px; height: 11px; margin-inline-end: 8px; border-radius: 1px; vertical-align: middle;">Русский</a></li>
          <li><a href="${getLangUrl(requestPath, 'fa')}"><img width="16" height="11" src="https://flagcdn.com/w20/ir.png" alt="فارسی" style="width: 16px; height: 11px; margin-inline-end: 8px; border-radius: 1px; vertical-align: middle;">فارسی</a></li>
          <li><a href="${getLangUrl(requestPath, 'ur')}"><img width="16" height="11" src="https://flagcdn.com/w20/pk.png" alt="اردو" style="width: 16px; height: 11px; margin-inline-end: 8px; border-radius: 1px; vertical-align: middle;">اردو</a></li>
        </ul>
      </div>
    </div>
    <div class="container footer-bottom" style="max-width:1360px">
      <p>${t.copyright}</p>
    </div>
  </footer>
  </div>

  <style>
    @keyframes slideInLeft  { from { transform: translateX(-100%); } to { transform: translateX(0); } }
    @keyframes slideInRight { from { transform: translateX(100%); }  to { transform: translateX(0); } }
    
    .header-playstore-btn {
      display: flex;
      align-items: center;
      gap: 6px;
      background: linear-gradient(135deg, #01875f 0%, #006644 100%);
      color: white !important;
      padding: 8px 14px;
      border-radius: var(--r-full);
      font-size: 0.82rem;
      font-weight: 700;
      transition: var(--t-base);
      text-decoration: none;
      box-shadow: 0 4px 12px rgba(1, 135, 95, 0.2);
    }
    .header-playstore-btn:hover {
      background: linear-gradient(135deg, #02a373 0%, #01875f 100%);
      transform: translateY(-1px);
      box-shadow: 0 6px 16px rgba(1, 135, 95, 0.35);
    }
    .header-turkey-guide-btn {
      display: flex;
      align-items: center;
      gap: 6px;
      background: linear-gradient(135deg, #047857 0%, #065f46 100%);
      color: white !important;
      padding: 8px 14px;
      border-radius: var(--r-full);
      font-size: 0.82rem;
      font-weight: 700;
      transition: var(--t-base);
      text-decoration: none;
      box-shadow: 0 4px 12px rgba(4, 120, 87, 0.25);
    }
    .header-turkey-guide-btn:hover {
      background: linear-gradient(135deg, #059669 0%, #047857 100%);
      transform: translateY(-1px);
      box-shadow: 0 6px 16px rgba(4, 120, 87, 0.4);
    }
    .header-telegram-btn {
      display: flex;
      align-items: center;
      gap: 6px;
      background: #0088cc;
      color: white !important;
      padding: 8px 14px;
      border-radius: var(--r-full);
      font-size: 0.82rem;
      font-weight: 700;
      transition: var(--t-base);
      text-decoration: none;
      box-shadow: 0 4px 12px rgba(0, 136, 204, 0.15);
    }
    .header-telegram-btn:hover {
      background: #1d90f3;
      transform: translateY(-1px);
      box-shadow: 0 6px 16px rgba(0, 136, 204, 0.25);
    }
    .header-install-btn {
      display: flex;
      align-items: center;
      gap: 6px;
      background: var(--primary);
      color: white !important;
      padding: 8px 14px;
      border-radius: var(--r-full);
      font-size: 0.82rem;
      font-weight: 700;
      transition: var(--t-base);
      text-decoration: none;
      box-shadow: 0 4px 12px var(--primary-light);
    }
    .header-install-btn:hover {
      opacity: 0.9;
      transform: translateY(-1px);
      box-shadow: 0 6px 16px var(--primary-light);
    }
    @media (max-width: 768px) {
      .header-telegram-btn, .header-install-btn, .header-turkey-guide-btn, .header-playstore-btn {
        display: none !important;
      }
      #mobile-menu-btn {
        display: inline-flex !important;
        align-items: center;
        justify-content: center;
      }
    }
    .floating-post-job-badge {
      position: fixed;
      bottom: 24px;
      left: 24px;
      z-index: 150;
      display: flex;
      align-items: center;
      gap: 10px;
      background: linear-gradient(135deg, #0088cc 0%, #00a2ff 100%);
      color: white !important;
      padding: 12px 20px;
      border-radius: var(--r-full);
      font-weight: 800;
      font-size: 0.85rem;
      box-shadow: 0 8px 24px rgba(0, 136, 204, 0.4);
      transition: var(--t-spring);
      text-decoration: none;
      border: 1px solid rgba(255, 255, 255, 0.15);
    }
    .floating-post-job-badge:hover {
      transform: scale(1.05) translateY(-2px);
      box-shadow: 0 12px 28px rgba(0, 136, 204, 0.5);
    }
    .floating-post-job-badge i {
      font-size: 1.25rem;
    }
    @media (max-width: 768px) {
      .floating-post-job-badge {
        bottom: 18px !important;
        left: 16px !important;
        width: 46px !important;
        height: 46px !important;
        min-width: 46px !important;
        max-width: 46px !important;
        padding: 0 !important;
        border-radius: 50% !important;
        justify-content: center !important;
        overflow: hidden !important;
        z-index: 150 !important;
        box-shadow: 0 4px 16px rgba(0, 136, 204, 0.35) !important;
      }
      .floating-post-job-badge span {
        display: none !important;
      }
      .floating-post-job-badge i {
        font-size: 1.25rem !important;
        margin: 0 !important;
      }
    }
  </style>

  <script>
    // ---- Favorites ----
    function getFavorites() {
      try { return JSON.parse(localStorage.getItem('fav_jobs') || '[]'); } catch { return []; }
    }
    function toggleFavorite(jobId, event) {
      if (event) { event.preventDefault(); event.stopPropagation(); }
      let favs = getFavorites();
      const index = favs.indexOf(jobId);
      const btns = document.querySelectorAll('.btn-fav[data-job-id="' + jobId + '"]');
      let isAdded = false;
      if (index > -1) {
        favs.splice(index, 1);
        btns.forEach(btn => {
          btn.classList.remove('active');
          const icon = btn.querySelector('i');
          if (icon) icon.className = 'fa-regular fa-heart';
        });
      } else {
        favs.push(jobId);
        isAdded = true;
        btns.forEach(btn => {
          btn.classList.add('active');
          const icon = btn.querySelector('i');
          if (icon) icon.className = 'fa-solid fa-heart';
        });
      }
      localStorage.setItem('fav_jobs', JSON.stringify(favs));
      updateFavCounter();
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.get('favorites') === '1' && !isAdded) {
        const card = document.querySelector('.job-card[data-job-id="' + jobId + '"]');
        if (card) { card.style.display = 'none'; }
      }
    }
    function updateFavCounter() {
      const count = getFavorites().length;
      const badge = document.getElementById('fav-count-badge');
      if (badge) { badge.textContent = count; badge.style.display = count > 0 ? 'flex' : 'none'; }
    }

    // ---- SPA Filtering ----
    async function fetchFilteredJobs(url) {
      const jobsList = document.querySelector('.jobs-list');
      const countLabel = document.querySelector('.jobs-count');
      if (!jobsList) return;
      jobsList.style.opacity = '0.45';
      jobsList.style.transition = 'opacity 0.2s ease';
      try {
        const res = await fetch(url);
        const htmlText = await res.text();
        const parser = new DOMParser();
        const doc = parser.parseFromString(htmlText, 'text/html');
        const newJobsList = doc.querySelector('.jobs-list');
        const newCountLabel = doc.querySelector('.jobs-count');
        if (newJobsList) {
          jobsList.innerHTML = newJobsList.innerHTML;
          const favs = getFavorites();
          favs.forEach(id => {
            const btns = document.querySelectorAll('.btn-fav[data-job-id="' + id + '"]');
            btns.forEach(btn => { btn.classList.add('active'); const icon = btn.querySelector('i'); if (icon) icon.className = 'fa-solid fa-heart'; });
          });
        }
        if (countLabel && newCountLabel) countLabel.innerHTML = newCountLabel.innerHTML;
        const newDistGrid = doc.querySelector('.district-grid');
        const oldDistGrid = document.querySelector('.district-grid');
        if (oldDistGrid && newDistGrid) { oldDistGrid.innerHTML = newDistGrid.innerHTML; setupDistrictClickListeners(); }
        window.history.pushState({}, '', url);
      } catch (err) { console.error('Error filtering jobs:', err); }
      finally { jobsList.style.opacity = '1'; }
    }

    function setupDistrictClickListeners() {
      document.querySelectorAll('.district-card').forEach(card => {
        card.addEventListener('click', (e) => {
          const href = card.getAttribute('href') || '';
          // Clean SEO district pages (/:locale/district/:slug) must navigate natively; only intercept query-filtered links
          if (href.includes('district=')) {
            e.preventDefault();
            fetchFilteredJobs(href);
          }
        });
      });
    }

    // ---- Mobile Nav ----
    function closeMobileNav(overlay, event) {
      if (event.target === overlay) overlay.style.display = 'none';
    }

    // ---- Init ----
    document.addEventListener('DOMContentLoaded', () => {
      // Favorites
      const favs = getFavorites();
      favs.forEach(id => {
        const btns = document.querySelectorAll('.btn-fav[data-job-id="' + id + '"]');
        btns.forEach(btn => { btn.classList.add('active'); const icon = btn.querySelector('i'); if (icon) icon.className = 'fa-solid fa-heart'; });
      });
      updateFavCounter();

      // Categories drawer initialization
      const urlParams = new URLSearchParams(window.location.search);
      const activeCategory = urlParams.get('category');
      if (activeCategory) {
        const content = document.getElementById('categories-collapse-content');
        if (content) {
          content.style.maxHeight = content.scrollHeight + 'px';
          const icon = document.getElementById('categories-toggle-icon');
          if (icon) icon.style.transform = 'rotate(180deg)';
          const btn = document.getElementById('categories-toggle-btn');
          if (btn) {
            btn.style.borderColor = 'var(--primary)';
            btn.style.boxShadow = '0 8px 24px var(--primary-glow)';
          }
        }
      }

      // Districts drawer initialization
      const activeDistrict = urlParams.get('district');
      if (activeDistrict) {
        const content = document.getElementById('districts-collapse-content');
        if (content) {
          content.style.maxHeight = content.scrollHeight + 'px';
          const icon = document.getElementById('districts-toggle-icon');
          if (icon) icon.style.transform = 'rotate(180deg)';
          const btn = document.getElementById('districts-toggle-btn');
          if (btn) {
            btn.style.borderColor = 'var(--primary)';
            btn.style.boxShadow = '0 8px 24px var(--primary-glow)';
          }
        }
      }

      // Fav filter page
      if (urlParams.get('favorites') === '1') {
        const jobCards = document.querySelectorAll('.job-card');
        let visibleCount = 0;
        jobCards.forEach(card => {
          const jobId = card.getAttribute('data-job-id');
          if (favs.includes(jobId)) { card.style.display = 'grid'; visibleCount++; }
          else card.style.display = 'none';
        });
        const countLabel = document.querySelector('.jobs-count');
        if (countLabel) countLabel.innerHTML = '<strong>' + visibleCount + '</strong> ' + (locale === 'ar' ? 'وظيفة محفوظة' : (locale === 'tr' ? 'kaydedilen ilan' : 'saved jobs'));
      }

      // Dark Mode
      const darkToggle = document.getElementById('dark-mode-toggle');
      const darkToggleMobile = document.getElementById('dark-mode-toggle-mobile');
      if (darkToggle || darkToggleMobile) {
        const applyTheme = (isDark) => {
          document.body.classList.toggle('dark-mode', isDark);
          const iconHtml = isDark ? '<i class="fa-solid fa-sun"></i>' : '<i class="fa-solid fa-moon"></i>';
          if (darkToggle) darkToggle.innerHTML = iconHtml;
          if (darkToggleMobile) darkToggleMobile.innerHTML = iconHtml;
        };
        const toggleAction = () => {
          const isDark = !document.body.classList.contains('dark-mode');
          localStorage.setItem('theme', isDark ? 'dark' : 'light');
          applyTheme(isDark);
        };
        if (darkToggle) darkToggle.addEventListener('click', toggleAction);
        if (darkToggleMobile) darkToggleMobile.addEventListener('click', toggleAction);
        const savedTheme = localStorage.getItem('theme');
        if (savedTheme === 'dark' || (!savedTheme && window.matchMedia('(prefers-color-scheme: dark)').matches)) applyTheme(true);
      }

      // Sticky header scroll effect
      const header = document.getElementById('site-header');
      if (header) {
        window.addEventListener('scroll', () => {
          header.classList.toggle('scrolled', window.scrollY > 10);
        }, { passive: true });
      }

      // Mobile menu btn show on small screens
      const mobileBtn = document.getElementById('mobile-menu-btn');
      const desktopNav = document.getElementById('desktop-nav');
      const mobileNav = document.getElementById('mobile-nav');
      const checkWidth = () => {
        if (window.innerWidth <= 768) {
          mobileBtn.style.display = 'flex';
          if (desktopNav) desktopNav.style.display = 'none';
        } else {
          mobileBtn.style.display = 'none';
          if (desktopNav) desktopNav.style.display = '';
          if (mobileNav) mobileNav.style.display = 'none';
        }
      };
      checkWidth();
      window.addEventListener('resize', checkWidth, { passive: true });
      if (mobileBtn && mobileNav) {
        mobileBtn.addEventListener('click', () => { mobileNav.style.display = 'block'; });
      }

      // SPA Filters
      const filterForm = document.querySelector('.filters-sidebar form');
      if (filterForm) {
        filterForm.querySelectorAll('input').forEach(input => {
          input.addEventListener('change', () => {
            const formData = new FormData(filterForm);
            const params = new URLSearchParams(formData);
            const action = filterForm.getAttribute('action') || window.location.pathname;
            fetchFilteredJobs(action + '?' + params.toString());
          });
        });
      }

      const searchForm = document.querySelector('.search-card');
      if (searchForm) {
        searchForm.addEventListener('submit', (e) => {
          e.preventDefault();
          const query = searchForm.querySelector('input[name="search"]').value;
          const url = new URL(window.location.href);
          if (query) url.searchParams.set('search', query);
          else url.searchParams.delete('search');
          const distEl = searchForm.querySelector('select[name="district"]');
          if (distEl && distEl.value) url.searchParams.set('district', distEl.value);
          fetchFilteredJobs(url.pathname + url.search);
        });
      }

      setupDistrictClickListeners();

      // Active nav link
      const currentPath = window.location.pathname;
      document.querySelectorAll('.nav-links a').forEach(link => {
        link.classList.toggle('active', link.getAttribute('href') === currentPath);
      });

      // Quick search tags
      document.querySelectorAll('.sq-tag').forEach(tag => {
        tag.addEventListener('click', () => {
          const input = document.querySelector('input[name="search"]');
          if (input) { input.value = tag.textContent.trim(); const form = input.closest('form'); if (form) form.dispatchEvent(new Event('submit', {bubbles:true})); }
        });
      });

      // Category cards SPA
      document.querySelectorAll('.category-card').forEach(card => {
        card.addEventListener('click', (e) => { e.preventDefault(); fetchFilteredJobs(card.getAttribute('href')); });
      });
    });

    function copyToClipboard(text) {
      navigator.clipboard.writeText(text).then(() => {
        const msg = document.createElement('div');
        msg.textContent = locale === 'ar' ? '✅ تم نسخ الرابط!' : (locale === 'tr' ? '✅ Bağlantı kopyalandı!' : '✅ Link copied!');
        msg.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:var(--text-heading);color:white;padding:10px 24px;border-radius:var(--r-full);font-weight:600;z-index:9999;font-size:.9rem;box-shadow:var(--shadow-lg);';
        document.body.appendChild(msg);
        setTimeout(() => msg.remove(), 2500);
      });
    }

    function toggleCategoriesCollapse(e) {
      if (e) e.preventDefault();
      const content = document.getElementById('categories-collapse-content');
      const icon = document.getElementById('categories-toggle-icon');
      const btn = document.getElementById('categories-toggle-btn');
      
      const isCollapsed = content.style.maxHeight === '0px' || content.style.maxHeight === '';
      if (isCollapsed) {
        content.style.maxHeight = content.scrollHeight + 'px';
        icon.style.transform = 'rotate(180deg)';
        btn.style.borderColor = 'var(--primary)';
        btn.style.boxShadow = '0 8px 24px var(--primary-glow)';
      } else {
        content.style.maxHeight = '0px';
        icon.style.transform = 'rotate(0deg)';
        btn.style.borderColor = 'var(--border)';
        btn.style.boxShadow = 'var(--shadow-sm)';
      }
    }

    function toggleDistrictsCollapse(e) {
      if (e) e.preventDefault();
      const content = document.getElementById('districts-collapse-content');
      const icon = document.getElementById('districts-toggle-icon');
      const btn = document.getElementById('districts-toggle-btn');
      
      const isCollapsed = content.style.maxHeight === '0px' || content.style.maxHeight === '';
      if (isCollapsed) {
        content.style.maxHeight = content.scrollHeight + 'px';
        icon.style.transform = 'rotate(180deg)';
        btn.style.borderColor = 'var(--primary)';
        btn.style.boxShadow = '0 8px 24px var(--primary-glow)';
      } else {
        content.style.maxHeight = '0px';
        icon.style.transform = 'rotate(0deg)';
        btn.style.borderColor = 'var(--border)';
        btn.style.boxShadow = 'var(--shadow-sm)';
      }
    }

    function toggleToolsCollapse(e) {
      if (e) e.preventDefault();
      const content = document.getElementById('tools-collapse-content');
      const icon = document.getElementById('tools-toggle-icon');
      const btn = document.getElementById('tools-toggle-btn');
      
      const isCollapsed = content.style.maxHeight === '0px' || content.style.maxHeight === '';
      if (isCollapsed) {
        content.style.maxHeight = content.scrollHeight + 'px';
        icon.style.transform = 'rotate(180deg)';
        btn.style.borderColor = 'var(--primary)';
        btn.style.boxShadow = '0 8px 24px var(--primary-glow)';
      } else {
        content.style.maxHeight = '0px';
        icon.style.transform = 'rotate(0deg)';
        btn.style.borderColor = 'var(--border)';
        btn.style.boxShadow = 'var(--shadow-sm)';
      }
    }

    // كود تشغيل وتفعيل التطبيق في المتصفح
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function() {
        navigator.serviceWorker.register('/sw.js')
          .then(function(registration) {
            console.log('تم تفعيل تطبيق PWA بنجاح في النطاق: ', registration.scope);
          })
          .catch(function(error) {
            console.log('فشل تسجيل الـ Service Worker: ', error);
          });
      });
    }
  </script>
  <!-- Floating Telegram Job Posting Badge -->
  <a href="https://t.me/jobsistanbul" target="_blank" rel="noopener" class="floating-post-job-badge" title="${locale === 'ar' ? 'أضف إعلانك مجاناً عبر تلغرام' : 'Post a Job Free via Telegram'}">
    <i class="fa-brands fa-telegram"></i>
    <span>${locale === 'ar' ? 'أضف إعلانك مجاناً' : (locale === 'tr' ? 'Ücretsiz İlan Ekle' : 'Post a Job Free')}</span>
  </a>

  <!-- Cookie Consent Banner for Ezoic, Analytics & GDPR/KVKK Compliance -->
  <div id="cookie-consent-banner" style="display: none; position: fixed; bottom: 0; left: 0; right: 0; z-index: 99999; background: rgba(15, 23, 42, 0.96); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); color: #f8fafc; padding: 16px 24px; border-top: 1px solid rgba(255,255,255,0.12); box-shadow: 0 -8px 24px rgba(0,0,0,0.25);">
    <div style="max-width: 1200px; margin: 0 auto; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px;">
      <div style="flex: 1 1 500px; display: flex; align-items: flex-start; gap: 12px;">
        <span style="font-size: 1.5rem; line-height: 1;">🍪</span>
        <div style="font-size: 0.9rem; line-height: 1.6; color: #e2e8f0;">
          ${locale === 'ar' 
            ? `نحن نستخدم ملفات تعريف الارتباط (Cookies) بما في ذلك شبكة إعلانات Ezoic وGoogle Analytics لتحسين تجربتك، وتخصيص الإعلانات والمحتوى، وتحليل حركة الزوار. لمزيد من التفاصيل، يرجى مراجعة <a href="/${locale}/privacy" style="color: #60a5fa; text-decoration: underline; font-weight: 600;">سياسة الخصوصية وملفات تعريف الارتباط</a>.`
            : locale === 'tr'
            ? `Web sitemizde gezinme deneyiminizi geliştirmek, Ezoic reklam ağı ve Google Analytics ile kişiselleştirilmiş reklam ve içerikler sunmak ve ziyaretçi trafiğini analiz etmek için çerezler (cookies) kullanılmaktadır. Detaylar: <a href="/${locale}/privacy" style="color: #60a5fa; text-decoration: underline; font-weight: 600;">Gizlilik ve Çerez Politikası</a>.`
            : `We use cookies (including Ezoic advertising services and Google Analytics) to improve your experience, serve personalized ads and content, and analyze our web traffic. For details, please review our <a href="/${locale}/privacy" style="color: #60a5fa; text-decoration: underline; font-weight: 600;">Privacy & Cookie Policy</a>.`
          }
        </div>
      </div>
      <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
        <button id="btn-accept-cookies" onclick="acceptAllCookies()" style="background: #2563eb; color: #ffffff; border: none; padding: 9px 20px; border-radius: 8px; font-weight: 700; font-size: 0.88rem; cursor: pointer; transition: background 0.2s;">
          ${locale === 'ar' ? 'قبول الكل' : (locale === 'tr' ? 'Tümünü Kabul Et' : 'Accept All')}
        </button>
        <button id="btn-essential-cookies" onclick="acceptEssentialCookies()" style="background: rgba(255,255,255,0.1); color: #cbd5e1; border: 1px solid rgba(255,255,255,0.2); padding: 9px 18px; border-radius: 8px; font-weight: 600; font-size: 0.88rem; cursor: pointer; transition: background 0.2s;">
          ${locale === 'ar' ? 'الضرورية فقط' : (locale === 'tr' ? 'Yalnızca Zorunlu' : 'Essential Only')}
        </button>
      </div>
    </div>
  </div>
  <script>
    (function() {
      try {
        var consent = localStorage.getItem('site_cookie_consent');
        if (!consent) {
          setTimeout(function() {
            var banner = document.getElementById('cookie-consent-banner');
            if (banner) banner.style.display = 'block';
          }, 600);
        }
      } catch (e) {}
    })();
    function acceptAllCookies() {
      try { localStorage.setItem('site_cookie_consent', 'all'); } catch(e) {}
      var banner = document.getElementById('cookie-consent-banner');
      if (banner) banner.style.display = 'none';
    }
    function acceptEssentialCookies() {
      try { localStorage.setItem('site_cookie_consent', 'essential'); } catch(e) {}
      var banner = document.getElementById('cookie-consent-banner');
      if (banner) banner.style.display = 'none';
    }
  </script>
  ${allowMonetizationAds ? `<script>
    window.ezstandalone = window.ezstandalone || {};
    ezstandalone.cmd = ezstandalone.cmd || [];
    ezstandalone.cmd.push(function () {
      if (typeof ezstandalone.showAds === 'function') {
        ezstandalone.showAds();
      }
    });
  </script>` : ''}
</body>
</html>`);
}

export function renderNotFoundPage(
  c: any,
  locale: 'ar' | 'en' | 'tr' | 'ru' | 'fa' | 'ur' = 'ar',
  customMessage?: string
) {
  const copy: Record<string, { title: string; heading: string; desc: string; searchPlh: string; searchBtn: string; homeBtn: string; arabsBtn: string; companiesBtn: string; blogBtn: string }> = {
    ar: {
      title: 'الصفحة غير موجودة (404)',
      heading: 'عذراً، الرابط الذي تبحث عنه غير متاح أو انتهت صلاحيته',
      desc: customMessage || 'ربما تم شغل هذه الوظيفة أو نقل الصفحة إلى عنوان جديد. يمكنك البحث مباشرةً في آلاف الوظائف النشطة في إسطنبول أدناه.',
      searchPlh: 'ابحث عن وظيفة، تخصص، أو حي في إسطنبول...',
      searchBtn: 'بحث في الوظائف',
      homeBtn: 'أحدث الوظائف اليوم',
      arabsBtn: 'وظائف للعرب في إسطنبول',
      companiesBtn: 'دليل الشركات الموظِّفة',
      blogBtn: 'أدلة العمل والإقامة'
    },
    tr: {
      title: 'Sayfa Bulunamadı (404)',
      heading: 'Aradığınız ilan veya sayfa bulunamadı',
      desc: customMessage || 'Bu iş ilanı yayından kaldırılmış veya taşınmış olabilir. İstanbul genelindeki güncel iş ilanlarını aşağıdan arayabilirsiniz.',
      searchPlh: 'Pozisyon, sektör veya ilçe ara...',
      searchBtn: 'İlanlarda Ara',
      homeBtn: 'Güncel İş İlanları',
      arabsBtn: 'Yabancı Dil İş İlanları',
      companiesBtn: 'İşveren Şirketler',
      blogBtn: 'Çalışma Rehberleri'
    },
    en: {
      title: 'Page Not Found (404)',
      heading: 'The page or job listing could not be found',
      desc: customMessage || 'This vacancy may have been filled or moved. Search active job openings across Istanbul below.',
      searchPlh: 'Search job title, sector, or district...',
      searchBtn: 'Search Jobs',
      homeBtn: 'Latest Open Jobs',
      arabsBtn: 'Jobs for Expats & Arabs',
      companiesBtn: 'Hiring Companies',
      blogBtn: 'Work Permit Guides'
    }
  };
  const t404 = copy[locale] || copy.en;
  const seoHtml = `
    <title>${t404.title} | Jobs in Istanbul</title>
    <meta name="robots" content="noindex, nofollow">
  `;
  const bodyHtml = `
    <div class="container" style="max-width: 780px; padding: 64px 20px 80px; text-align: center;">
      <div class="glass-card" style="padding: 48px 32px; border-radius: 24px; border: 1px solid var(--border); background: var(--bg-card); box-shadow: var(--shadow-md);">
        <div style="width: 76px; height: 76px; margin: 0 auto 20px; border-radius: 20px; background: rgba(37, 99, 235, 0.1); color: var(--primary); display: flex; align-items: center; justify-content: center; font-size: 2rem; font-weight: 900;">404</div>
        <h1 style="font-size: clamp(1.35rem, 3.5vw, 1.85rem); font-weight: 900; color: var(--text-heading); margin: 0 0 12px 0; line-height: 1.35;">${t404.heading}</h1>
        <p style="font-size: 0.98rem; color: var(--text-muted); max-width: 560px; margin: 0 auto 28px; line-height: 1.7;">${t404.desc}</p>
        <form method="GET" action="/${locale}" style="display: flex; gap: 10px; max-width: 540px; margin: 0 auto 28px; flex-wrap: wrap;">
          <input type="text" name="search" placeholder="${t404.searchPlh}" style="flex: 1 1 260px; padding: 13px 16px; border-radius: 12px; border: 1.5px solid var(--border); background: var(--bg-site); color: var(--text-heading); font-size: 0.95rem;">
          <button type="submit" class="btn-primary" style="padding: 13px 22px; border-radius: 12px; border: none; cursor: pointer; font-weight: 800;">
            <i class="fa-solid fa-magnifying-glass"></i> ${t404.searchBtn}
          </button>
        </form>
        <div style="display: flex; flex-wrap: wrap; justify-content: center; gap: 10px;">
          <a href="/${locale}" style="padding: 10px 18px; border-radius: 999px; background: var(--bg-subtle); border: 1px solid var(--border); color: var(--text-heading); font-weight: 700; font-size: 0.88rem; text-decoration: none;">${t404.homeBtn}</a>
          <a href="/${locale}/jobs-for-arabs" style="padding: 10px 18px; border-radius: 999px; background: var(--bg-subtle); border: 1px solid var(--border); color: var(--primary); font-weight: 700; font-size: 0.88rem; text-decoration: none;">${t404.arabsBtn}</a>
          <a href="/${locale}/companies" style="padding: 10px 18px; border-radius: 999px; background: var(--bg-subtle); border: 1px solid var(--border); color: var(--text-heading); font-weight: 700; font-size: 0.88rem; text-decoration: none;">${t404.companiesBtn}</a>
          <a href="/${locale}/blog" style="padding: 10px 18px; border-radius: 999px; background: var(--bg-subtle); border: 1px solid var(--border); color: var(--text-heading); font-weight: 700; font-size: 0.88rem; text-decoration: none;">${t404.blogBtn}</a>
        </div>
      </div>
    </div>
  `;
  return c.html(renderLayout(c, t404.title, bodyHtml, locale, seoHtml), 404);
}

// Direct Root Homepage - Serves 200 OK directly for Google AdSense automated site verification
publicRouter.get(
  '/',
  (c) => {
    const acceptLang = (c.req.header('accept-language') || '').toLowerCase();
    let loc: 'ar' | 'en' | 'tr' | 'ru' | 'fa' | 'ur' = 'ar';
    if (acceptLang.startsWith('en')) loc = 'en';
    else if (acceptLang.startsWith('tr')) loc = 'tr';
    else if (acceptLang.startsWith('ru')) loc = 'ru';
    else if (acceptLang.startsWith('fa')) loc = 'fa';
    else if (acceptLang.startsWith('ur')) loc = 'ur';
    return homeHandler(c, loc);
  }
)

// Isolate-level hot RAM cache (60s TTL) so repeated homepage requests skip KV/D1 reads completely
let memHomeCategories: any[] | null = null;
let memHomeCategoriesExp = 0;
let memHomeCompanies: any[] | null = null;
let memHomeCompaniesExp = 0;

// Homepage for listing jobs
const homeHandler = async (c: any, locale: 'ar' | 'en' | 'tr' | 'ru' | 'fa' | 'ur') => {
  const db = c.env.DB;
  const nowMs = Date.now();

  // Get query parameters
  const querySearch = c.req.query('search') || '';
  const queryCategory = c.req.query('category') || '';
  const queryJobType = c.req.query('type') || '';
  const queryDistrict = c.req.query('district') || '';
  const queryTransit = c.req.query('transit') || '';
  const isUnfiltered = !queryCategory && !queryJobType && !queryDistrict && !queryTransit && !querySearch;

  // 1-3. Fetch Categories, Companies & Recent Jobs in PARALLEL (RAM -> KV -> DB -> Fallback)
  let categories: any[] = (memHomeCategories && nowMs < memHomeCategoriesExp) ? memHomeCategories : [];
  let companiesList: any[] = (memHomeCompanies && nowMs < memHomeCompaniesExp) ? memHomeCompanies : [];
  let jobs: any[] = [];

  if (c.env?.CACHE_KV) {
    const [kvCats, kvComps, kvJobs] = await Promise.all([
      categories.length === 0 ? c.env.CACHE_KV.get('kv_categories', 'json').catch(() => null) : Promise.resolve(null),
      companiesList.length === 0 ? c.env.CACHE_KV.get('kv_companies', 'json').catch(() => null) : Promise.resolve(null),
      isUnfiltered ? c.env.CACHE_KV.get('kv_jobs_recent', 'json').catch(() => null) : Promise.resolve(null)
    ]);
    if (Array.isArray(kvCats) && kvCats.length > 0) {
      categories = kvCats;
      memHomeCategories = kvCats;
      memHomeCategoriesExp = nowMs + 60_000;
    }
    if (Array.isArray(kvComps) && kvComps.length > 0) {
      companiesList = kvComps;
      memHomeCompanies = kvComps;
      memHomeCompaniesExp = nowMs + 60_000;
    }
    if (Array.isArray(kvJobs) && kvJobs.length > 0) {
      jobs = kvJobs;
    }
  }

  // Parallel D1 fallback only for datasets that missed RAM + KV
  const [catRows, compRows] = await Promise.all([
    categories.length === 0
      ? safeQuery(() => db.prepare(
          `SELECT id, slug, data FROM documents WHERE type_id = 'categories' AND status = 'published' AND is_published = 1`
        ).all(), 1, 50).catch(() => { console.warn('[HOME] DB categories query fallback'); return null; })
      : Promise.resolve(null),
    companiesList.length === 0
      ? safeQuery(() => db.prepare(
          `SELECT id, slug, data FROM documents WHERE type_id = 'companies' AND status = 'published' AND is_published = 1`
        ).all(), 1, 50).catch(() => { console.warn('[HOME] DB companies query fallback'); return null; })
      : Promise.resolve(null)
  ]);

  if (categories.length === 0 && catRows?.results && catRows.results.length > 0) {
    categories = catRows.results.map((row: any) => ({
      id: row.id,
      slug: row.slug,
      ...JSON.parse(row.data)
    }));
    memHomeCategories = categories;
    memHomeCategoriesExp = nowMs + 60_000;
    if (c.env?.CACHE_KV) {
      c.env.CACHE_KV.put('kv_categories', JSON.stringify(categories), { expirationTtl: 3600 }).catch(() => {});
    }
  }
  if (categories.length === 0) {
    categories = getFallbackCategories();
  }

  if (companiesList.length === 0 && compRows?.results && compRows.results.length > 0) {
    companiesList = compRows.results.map((row: any) => ({
      id: row.id,
      slug: row.slug,
      ...JSON.parse(row.data)
    }));
    memHomeCompanies = companiesList;
    memHomeCompaniesExp = nowMs + 60_000;
    if (c.env?.CACHE_KV) {
      c.env.CACHE_KV.put('kv_companies', JSON.stringify(companiesList), { expirationTtl: 3600 }).catch(() => {});
    }
  }
  if (companiesList.length === 0) {
    companiesList = getFallbackCompanies();
  }

  const companiesMap = new Map();
  for (const comp of companiesList) {
    companiesMap.set(comp.id, comp);
  }

  if (jobs.length === 0) {
    try {
      let sql = `
        SELECT j.id, j.slug, j.data, j.published_at
        FROM documents j
        WHERE j.type_id = 'jobs' AND j.status = 'published' AND j.is_published = 1
      `;

      const params: any[] = [];

      // Filter by Category
      if (queryCategory) {
        const matchedCategory = categories.find((c: any) => c.id === queryCategory || c.slug === queryCategory);
        const categoryId = matchedCategory ? matchedCategory.id : queryCategory;
        sql += ` AND EXISTS (
          SELECT 1 FROM document_references ref 
          WHERE ref.from_document_id = j.id AND ref.field_name = 'category' AND ref.to_root_id = ?
        )`;
        params.push(categoryId);
      }

      // Filter by Job Type
      if (queryJobType) {
        sql += ` AND json_extract(j.data, '$.jobType') = ?`;
        params.push(queryJobType);
      }

      sql += ` ORDER BY j.published_at DESC LIMIT 200`;

      const jobRows = await safeQuery(() => db.prepare(sql).bind(...params).all(), 1, 50);
      if (jobRows?.results && jobRows.results.length > 0) {
        jobs = jobRows.results.map((row: any) => ({
          id: row.id,
          slug: row.slug,
          publishedAt: row.published_at,
          ...JSON.parse(row.data)
        }));
        if (isUnfiltered && c.env?.CACHE_KV && jobs.length > 0) {
          c.env.CACHE_KV.put('kv_jobs_recent', JSON.stringify(jobs), { expirationTtl: 1800 }).catch(() => {});
        }
      }
    } catch (e) {
      console.warn('[HOME] DB jobs query fallback');
    }
  }

  if (jobs.length === 0) {
    jobs = getFallbackJobs();
  }


  // Filter by Keyword (search) client-side or parse company logos
  if (querySearch) {
    const kw = querySearch.toLowerCase();
    jobs = jobs.filter((job: any) =>
      (job.title_ar || '').toLowerCase().includes(kw) ||
      (job.title_en || '').toLowerCase().includes(kw) ||
      (job.title_tr && job.title_tr.toLowerCase().includes(kw)) ||
      (job.description_ar || '').toLowerCase().includes(kw) ||
      (job.description_en || '').toLowerCase().includes(kw) ||
      (job.description_tr && job.description_tr.toLowerCase().includes(kw)) ||
      (job.location_ar || '').toLowerCase().includes(kw) ||
      (job.location_en || '').toLowerCase().includes(kw) ||
      (job.location_tr && job.location_tr.toLowerCase().includes(kw))
    );
  }

  // Filter by District client-side
  if (queryDistrict) {
    const kw = queryDistrict.toLowerCase();
    jobs = jobs.filter((job: any) =>
      job.location_ar.toLowerCase().includes(kw) ||
      job.location_en.toLowerCase().includes(kw) ||
      (job.location_tr && job.location_tr.toLowerCase().includes(kw))
    );
  }

  // Filter by Transit line
  if (queryTransit && queryTransit !== 'all') {
    jobs = jobs.filter((job: any) => job.transitLine === queryTransit);
  }

  // Map company & category relations to job
  for (const job of jobs) {
    job.companyObj = companiesMap.get(job.company) || { name: job.company || 'Company', logo: '' };
    job.categoryObj = categories.find((c: any) => c.id === job.category) || { name_ar: '', name_en: '' };
  }

  // Pagination logic
  const totalJobsCount = jobs.length;
  const itemsPerPage = 15;
  const totalPages = Math.ceil(totalJobsCount / itemsPerPage) || 1;
  const requestedPage = Math.max(1, parseInt(c.req.query('page') || '1', 10) || 1);
  const currentPage = Math.max(1, Math.min(totalPages, requestedPage));
  const startIndex = (currentPage - 1) * itemsPerPage;
  const endIndex = startIndex + itemsPerPage;
  const paginatedJobs = jobs.slice(startIndex, endIndex);

  // Helper to build pagination links
  const getPageUrl = (pageNum: number) => {
    const paramsObj: any = {};
    if (querySearch) paramsObj.search = querySearch;
    if (queryCategory) paramsObj.category = queryCategory;
    if (queryJobType) paramsObj.type = queryJobType;
    if (queryDistrict) paramsObj.district = queryDistrict;
    if (queryTransit) paramsObj.transit = queryTransit;
    if (pageNum > 1) paramsObj.page = pageNum.toString();
    const searchParams = new URLSearchParams(paramsObj);
    const qs = searchParams.toString();
    return qs ? `/${locale}?${qs}` : `/${locale}`;
  };

  let paginationHtml = '';
  if (totalPages > 1) {
    paginationHtml = `
    <style>
      .pag-num:hover, .btn-pag:hover {
        border-color: var(--primary) !important;
        color: var(--primary) !important;
        transform: translateY(-2px);
      }
    </style>
    <div class="pagination" style="display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 8px; margin-top: 40px; margin-bottom: 20px;">`;
    
    // Previous Page
    if (currentPage > 1) {
      paginationHtml += `<a href="${getPageUrl(currentPage - 1)}" class="btn-pag" style="display: inline-flex; align-items: center; justify-content: center; width: 40px; height: 40px; border-radius: var(--r-sm); border: 1.5px solid var(--border); background: var(--bg-card); color: var(--text-dark); text-decoration: none; font-weight: 700; transition: var(--t-fast);"><i class="fa-solid fa-chevron-${locale === 'ar' ? 'right' : 'left'}"></i></a>`;
    }
    
    // Windowed Page Numbers (1 ... p-2 p-1 p p+1 p+2 ... totalPages)
    const pagesToRender: Array<number | '...'> = [];
    for (let i = 1; i <= totalPages; i++) {
      if (i === 1 || i === totalPages || Math.abs(i - currentPage) <= 2) {
        pagesToRender.push(i);
      } else if (pagesToRender[pagesToRender.length - 1] !== '...') {
        pagesToRender.push('...');
      }
    }
    for (const item of pagesToRender) {
      if (item === '...') {
        paginationHtml += `<span class="pag-ellipsis" style="display: inline-flex; align-items: center; justify-content: center; min-width: 28px; height: 40px; color: var(--text-muted); font-weight: 700;">…</span>`;
      } else if (item === currentPage) {
        paginationHtml += `<span class="pag-current" style="display: inline-flex; align-items: center; justify-content: center; width: 40px; height: 40px; border-radius: var(--r-sm); background: var(--primary); color: white; font-weight: 700;">${item}</span>`;
      } else {
        paginationHtml += `<a href="${getPageUrl(item)}" class="pag-num" style="display: inline-flex; align-items: center; justify-content: center; width: 40px; height: 40px; border-radius: var(--r-sm); border: 1.5px solid var(--border); background: var(--bg-card); color: var(--text-dark); text-decoration: none; font-weight: 700; transition: var(--t-fast);">${item}</a>`;
      }
    }
    
    // Next Page
    if (currentPage < totalPages) {
      paginationHtml += `<a href="${getPageUrl(currentPage + 1)}" class="btn-pag" style="display: inline-flex; align-items: center; justify-content: center; width: 40px; height: 40px; border-radius: var(--r-sm); border: 1.5px solid var(--border); background: var(--bg-card); color: var(--text-dark); text-decoration: none; font-weight: 700; transition: var(--t-fast);"><i class="fa-solid fa-chevron-${locale === 'ar' ? 'left' : 'right'}"></i></a>`;
    }
    
    paginationHtml += `</div>`;
  }

  // Translations
  const t = {
    ar: {
      heroEyebrow: `أكثر من ${totalJobsCount || '2,600'} وظيفة شاغرة في إسطنبول الآن`,
      heroTitle: 'اعثر على وظيفتك <span class="gradient-word">المثالية</span><br>في إسطنبول',
      heroSubtitle: 'فرص عمل مميزة للعرب والأجانب في مختلف القطاعات بمدينة إسطنبول الكبرى',
      searchPlh: 'ابحث عن مسمى وظيفي، كلمات مفتاحية...',
      locPlh: 'كل المناطق',
      allCats: 'جميع التصنيفات',
      filterTitle: 'تصفية النتائج',
      jobType: 'نوع العمل',
      fullTime: 'دوام كامل',
      partTime: 'دوام جزئي',
      remote: 'عمل عن بعد',
      internship: 'تدريب عملي',
      resultsCount: `تم العثور على ${totalJobsCount} وظيفة شاغرة`,
      featuredBadge: 'مميزة',
      applyBtn: 'تقدم الآن',
      noJobs: 'لا توجد وظائف تطابق خيارات البحث الحالية.',
      googlePlayApp: 'تطبيق غوغل بلاي الرسمي',
      appPromoHeading: 'تطبيق فرص عمل في إسطنبول على Google Play',
      appPromoSubheading: 'حمل التطبيق الرسمي الآن لتصفح أحدث الوظائف الشاغرة والتقديم فوراً وإشعارك بالفرص الجديدة أولاً بأول.',
      getItOn: 'حمله من',
      downloadOnPlayStore: 'تنزيل التطبيق من متجر Google Play'
    },
    en: {
      heroEyebrow: `Over ${totalJobsCount || '2,600'} jobs in Istanbul right now`,
      heroTitle: 'Find Your <span class="gradient-word">Dream Job</span><br>in Istanbul',
      heroSubtitle: 'Premium job vacancies for locals and internationals in Istanbul metropolitan area',
      searchPlh: 'Search job title, keywords...',
      locPlh: 'All districts',
      allCats: 'All categories',
      filterTitle: 'Filter Results',
      jobType: 'Job Type',
      fullTime: 'Full Time',
      partTime: 'Part Time',
      remote: 'Remote',
      internship: 'Internship',
      resultsCount: `Found ${totalJobsCount} vacant jobs`,
      featuredBadge: 'Featured',
      applyBtn: 'Apply Now',
      noJobs: 'No jobs match your search filters.',
      googlePlayApp: 'Official Google Play App',
      appPromoHeading: 'Jobs in Istanbul Official Google Play App',
      appPromoSubheading: 'Download our official app now to browse jobs, apply instantly, and get real-time alerts.',
      getItOn: 'GET IT ON',
      downloadOnPlayStore: 'Download App on Google Play Store'
    },
    tr: {
      heroEyebrow: `İstanbul'da şu anda ${totalJobsCount || '2.600'}'den fazla açık iş ilanı`,
      heroTitle: 'İstanbul\'da <span class="gradient-word">Mükemmel</span><br>İşinizi Bulun',
      heroSubtitle: 'İstanbul metropol bölgesindeki yerli ve uluslararası yetenekler için özel iş ilanları',
      searchPlh: 'İş unvanı, anahtar kelime arayın...',
      locPlh: 'Tüm ilçeler',
      allCats: 'Tüm kategoriler',
      filterTitle: 'Filtrele',
      jobType: 'Çalışma Şekli',
      fullTime: 'Tam Zamanlı',
      partTime: 'Yarı Zamanlı',
      remote: 'Uzaktan (Remote)',
      internship: 'Staj',
      resultsCount: `${totalJobsCount} açık iş ilanı bulundu`,
      featuredBadge: 'Öne Çıkan',
      applyBtn: 'Hemen Başvur',
      noJobs: 'Arama kriterlerinize uygun iş ilanı bulunamadı.',
      googlePlayApp: 'Resmi Google Play Uygulaması',
      appPromoHeading: 'İstanbul İş İlanları Resmi Google Play Uygulaması',
      appPromoSubheading: 'İş ilanlarını incelemek, anında başvurmak ve yeni fırsatlardan bildirim almak için resmi uygulamamızı indirin.',
      getItOn: 'İNDİRİN',
      downloadOnPlayStore: 'Google Play Mağazasından İndir'
    },
    ru: {
      heroEyebrow: `Более ${totalJobsCount || '2 600'} вакансий в Стамбуле сейчас`,
      heroTitle: 'Найдите свою <span class="gradient-word">идеальную работу</span><br>в Стамбуле',
      heroSubtitle: 'Отличные вакансии для иностранцев и русскоязычных специалистов в различных секторах Стамбула',
      searchPlh: 'Поиск по названию вакансии, ключевым словам...',
      locPlh: 'Все районы',
      allCats: 'Все категории',
      filterTitle: 'Фильтр результатов',
      jobType: 'Тип работы',
      fullTime: 'Полный день',
      partTime: 'Частичная занятость',
      remote: 'Удаленная работа',
      internship: 'Стажировка',
      resultsCount: `Найдено ${totalJobsCount} вакансий`,
      featuredBadge: 'Премиум',
      applyBtn: 'Откликнуться',
      noJobs: 'По вашему запросу вакансий не найдено.',
      googlePlayApp: 'Официальное приложение Google Play',
      appPromoHeading: 'Приложение Работа в Стамбуле на Google Play',
      appPromoSubheading: 'Скачайте официальное приложение прямо сейчас для просмотра вакансий и мгновенных откликов.',
      getItOn: 'СКАЧАТЬ В',
      downloadOnPlayStore: 'Скачать приложение в Google Play'
    },
    fa: {
      heroEyebrow: `بیش از ${totalJobsCount || '۲۶۰۰'} شغل در استانبول در حال حاضر`,
      heroTitle: 'کار و استخدام <span class="gradient-word">رویایی خود</span> را در استانبول بیابید',
      heroSubtitle: 'فرصت‌های شغلی برتر برای ایرانیان، کارجویان بین‌المللی و فارسی‌زبانان در مناطق مختلف استانبول بزرگ',
      searchPlh: 'عنوان شغلی، مهارت یا کلمات کلیدی...',
      locPlh: 'همه محله‌ها',
      allCats: 'همه دسته‌بندی‌ها',
      filterTitle: 'فیلتر کردن نتایج',
      jobType: 'نوع همکاری',
      fullTime: 'تمام وقت',
      partTime: 'پاره وقت',
      remote: 'دورکاری',
      internship: 'کارآموزی',
      resultsCount: `تعداد ${totalJobsCount} موقعیت شغلی فعال یافت شد`,
      featuredBadge: 'ویژه',
      applyBtn: 'ثبت درخواست و ارسال رزومه',
      noJobs: 'هیچ شغلی مطابق با فیلترهای جستجوی شما پیدا نشد.',
      googlePlayApp: 'اپلیکیشن رسمی گوگل پلی',
      appPromoHeading: 'اپلیکیشن کاریابی در استانبول در گوگل پلی',
      appPromoSubheading: 'برای تماشای جدیدترین آگهی‌ها، ارسال سریع رزومه و دریافت اعلان‌های آنی، همین حالا اپلیکیشن را دانلود کنید.',
      getItOn: 'دریافت از',
      downloadOnPlayStore: 'دانلود اپلیکیشن از گوگل پلی'
    },
    ur: {
      heroEyebrow: `استنبول میں اس وقت ${totalJobsCount || '2,600'} سے زائد ملازمتیں`,
      heroTitle: 'استنبول میں اپنی <span class="gradient-word">مثالی ملازمت</span> تلاش کریں',
      heroSubtitle: 'اردو بولنے والوں اور بین الاقوامی امیدواروں کے لیے استنبول کے بہترین علاقوں میں ملازمت کے مواقع',
      searchPlh: 'ملازمت کا عنوان، مہارت یا کلیدی الفاظ...',
      locPlh: 'تمام اضلاع',
      allCats: 'تمام کیٹیگریز',
      filterTitle: 'نتائج فلٹر کریں',
      jobType: 'ملازمت کی قسم',
      fullTime: 'فل ٹائم',
      partTime: 'پارٹ ٹائم',
      remote: 'ریموٹ (دور سے کام)',
      internship: 'انٹرنشپ',
      resultsCount: `کل ${totalJobsCount} فعال ملازمتیں ملیں`,
      featuredBadge: 'نمایاں',
      applyBtn: 'درخواست دیں اور سی وی بھیجیں',
      noJobs: 'آپ کے فلٹرز کے مطابق کوئی ملازمت نہیں ملی۔',
      googlePlayApp: 'آفیشل گوگل پلے ایپ',
      appPromoHeading: 'گوگل پلے پر استنبول جابز آفیشل ایپ',
      appPromoSubheading: 'تازہ ترین نوکریاں دیکھنے، فوری اپلائی کرنے اور ریئل ٹائم الرٹس حاصل کرنے کے لیے ہماری آفیشل ایپ ڈاؤن لوڈ کریں۔',
      getItOn: 'حاصل کریں',
      downloadOnPlayStore: 'گوگل پلے اسٹور سے ایپ ڈاؤن لوڈ کریں'
    }
  }[locale];

  // Render Categories HTML with 3D Squircle Icons
  const categoriesHtml = categories.map((cat: any) => {
    const name = locale === 'ar' ? (cat.name_ar || cat.name_en) : (locale === 'tr' ? (cat.name_tr || cat.name_en) : (locale === 'fa' ? (cat.name_fa || cat.name_en) : (locale === 'ur' ? (cat.name_ur || cat.name_en) : (locale === 'ru' ? (cat.name_ru || cat.name_en) : cat.name_en))));
    const activeClass = (queryCategory === cat.id || queryCategory === cat.slug) ? 'active' : '';
    const catParam = cat.slug || cat.id;

    // 3D icon mapping
    let icon3d = '/public/images/3d-icons/it-software.png';
    const catSlug = (cat.slug || cat.id || '').toLowerCase();
    if (catSlug.includes('tour') || catSlug.includes('hotel') || catSlug.includes('hospit')) {
      icon3d = '/public/images/3d-icons/tourism.png';
    } else if (catSlug.includes('real') || catSlug.includes('estate') || catSlug.includes('sale') || catSlug.includes('build')) {
      icon3d = '/public/images/3d-icons/realestate.png';
    } else if (catSlug.includes('edu') || catSlug.includes('teach') || catSlug.includes('school')) {
      icon3d = '/public/images/3d-icons/education.png';
    } else if (catSlug.includes('cust') || catSlug.includes('translat') || catSlug.includes('call') || catSlug.includes('service')) {
      icon3d = '/public/images/3d-icons/customer.png';
    } else if (catSlug.includes('it') || catSlug.includes('soft') || catSlug.includes('tech') || catSlug.includes('dev')) {
      icon3d = '/public/images/3d-icons/it-software.png';
    } else if (catSlug.includes('med') || catSlug.includes('health') || catSlug.includes('pharm')) {
      icon3d = '/public/images/3d-icons/pharmacy.png';
    } else if (catSlug.includes('finan') || catSlug.includes('account')) {
      icon3d = '/public/images/3d-icons/calculator.png';
    }

    return `<a href="/${locale}?category=${catParam}" class="category-card ${activeClass}">
      <div class="cat-3d-icon-wrap">
        <img src="${icon3d}" alt="${name}" class="cat-3d-icon" loading="lazy" />
      </div>
      <div class="category-name">${name}</div>
    </a>`;
  }).join('');

  const activeCategoryObj = categories.find((c: any) => c.id === queryCategory || c.slug === queryCategory);
  const activeCategoryName = activeCategoryObj ? (locale === 'ar' ? (activeCategoryObj.name_ar || activeCategoryObj.name_en) : (locale === 'tr' ? (activeCategoryObj.name_tr || activeCategoryObj.name_en) : (locale === 'fa' ? (activeCategoryObj.name_fa || activeCategoryObj.name_en) : (locale === 'ur' ? (activeCategoryObj.name_ur || activeCategoryObj.name_en) : (locale === 'ru' ? (activeCategoryObj.name_ru || activeCategoryObj.name_en) : activeCategoryObj.name_en))))) : '';

  // Render Jobs HTML
  const jobsHtml = paginatedJobs.length > 0 ? paginatedJobs.map((job: any, index: number) => {
    const title = locale === 'ar' ? (job.title_ar || job.title_en) : (locale === 'tr' ? (job.title_tr || job.title_en) : (locale === 'fa' ? (job.title_fa || job.title_en) : (locale === 'ur' ? (job.title_ur || job.title_en) : (locale === 'ru' ? (job.title_ru || job.title_en) : job.title_en))));
    const location = locale === 'ar' ? (job.location_ar || job.location_en) : (locale === 'tr' ? (job.location_tr || job.location_en) : (locale === 'fa' ? (job.location_fa || job.location_en) : (locale === 'ur' ? (job.location_ur || job.location_en) : (locale === 'ru' ? (job.location_ru || job.location_en) : job.location_en))));
    const typeKey = job.jobType === 'full-time' ? 'fullTime' : job.jobType === 'part-time' ? 'partTime' : job.jobType === 'remote' ? 'remote' : 'internship';
    const typeLabel = t[typeKey];
    const isRemote = job.jobType === 'remote';
    const timeAgo = new Date(job.publishedAt).toLocaleDateString(locale === 'ar' ? 'ar-EG' : 'en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const logoPlaceholder = job.companyObj.name.charAt(0).toUpperCase();
    const isNew = (Date.now() - new Date(job.publishedAt).getTime()) < 3 * 24 * 60 * 60 * 1000;

    let card = `
    <div class="job-card ${job.featured ? 'featured' : ''}" data-job-id="${job.id}">
      <div class="co-logo">
        ${job.companyObj.logo
        ? `<img src="${job.companyObj.logo}" alt="${job.companyObj.name}" loading="lazy" onerror="this.style.display='none'; this.parentElement.innerHTML='<span>${logoPlaceholder}</span>';">`
        : `<span>${logoPlaceholder}</span>`}
      </div>
      <div class="job-body">
        <div class="job-top">
          <div class="job-title-wrap">
            <a href="/${locale}/jobs/${job.slug}" class="job-card-title">${title}</a>
            ${job.featured ? `<span class="job-badge badge-featured">⭐ ${t.featuredBadge}</span>` : ''}
            ${isNew && !job.featured ? `<span class="job-badge badge-new">${locale === 'ar' ? 'جديد' : 'New'}</span>` : ''}
          </div>
          <button class="btn-fav" data-job-id="${job.id}" onclick="toggleFavorite('${job.id}', event)" title="${locale === 'ar' ? 'حفظ في المفضلة' : 'Save to Favorites'}">
            <i class="fa-regular fa-heart"></i>
          </button>
        </div>
        <div class="job-company"><i class="fa-regular fa-building" style="margin-inline-end: 6px; opacity: 0.65; font-size: 0.82rem;"></i>${job.companyObj.name}</div>
        <div class="job-tags">
          <span class="jtag jtag-type">${typeLabel}</span>
          <span class="jtag jtag-loc"><i class="fa-solid fa-location-dot"></i> ${location}</span>
          ${isRemote ? `<span class="jtag jtag-remote"><i class="fa-solid fa-wifi"></i> ${locale === 'ar' ? 'عن بُعد' : 'Remote'}</span>` : ''}
          ${['ar', 'en', 'tr'].includes(job.language) ? `<span class="jtag jtag-lang"><i class="fa-solid fa-language"></i> ${String(job.language).toUpperCase()}</span>` : ''}
        </div>
        <div class="job-footer">
          <div class="job-meta">
            <span class="job-meta-item"><i class="fa-regular fa-clock"></i> ${timeAgo}</span>
            <span class="job-salary"><i class="fa-solid fa-turkish-lira-sign"></i> ${extractSalaryFromText(job.salary, title, job.description_ar || job.description_en || job.description_tr) || (locale === 'ar' ? 'تنافسي' : 'Competitive')}</span>
          </div>
          <a href="/${locale}/jobs/${job.slug}" class="btn-apply">${t.applyBtn} <i class="fa-solid fa-arrow-${locale === 'ar' ? 'left' : 'right'}"></i></a>
        </div>
      </div>
    </div>`;

    // Seamless In-Feed Google Play Travel Guide Ad (after 3rd job or after last job if <3 jobs)
    if (index === 2 || (paginatedJobs.length < 3 && index === paginatedJobs.length - 1)) {
      card += renderTravelGuideInFeedAd(locale);
    }

    return card;
  }).join('') : `<div class="jobs-empty">
    <i class="fa-solid fa-magnifying-glass-minus"></i>
    <p>${t.noJobs}</p>
    <a href="/${locale}">${locale === 'ar' ? 'إعادة تعيين الفلاتر' : 'Reset filters'}</a>
  </div>`;

  const html = `
    <!-- HERO -->
    <section class="hero">
      <div class="hero-bg"></div>
      <div class="hero-grid"></div>
      <div class="container hero-content">
        <div class="hero-eyebrow animate-fadeup">
          <span class="live-dot"></span>
          ${t.heroEyebrow}
        </div>
        <h1 class="hero-title animate-fadeup animate-delay-1">
          ${t.heroTitle}
        </h1>
        <p class="hero-subtitle animate-fadeup animate-delay-2">${t.heroSubtitle}</p>
        <div class="hero-stats animate-fadeup animate-delay-3">
          <div class="hero-stat">
            <div class="hero-stat-value">${totalJobsCount}+</div>
            <div class="hero-stat-label">${locale === 'ar' ? 'وظيفة شاغرة' : 'Open Positions'}</div>
          </div>
          <div class="hero-stat-divider"></div>
          <div class="hero-stat">
            <div class="hero-stat-value">${categories.length}+</div>
            <div class="hero-stat-label">${locale === 'ar' ? 'قطاع مهني' : 'Sectors'}</div>
          </div>
          <div class="hero-stat-divider"></div>
          <div class="hero-stat">
            <div class="hero-stat-value">24/7</div>
            <div class="hero-stat-label">${locale === 'ar' ? 'تحديث يومي' : (locale === 'tr' ? 'Günlük Güncelleme' : 'Updated Daily')}</div>
          </div>
        </div>
      </div>
    </section>

    <div class="container" style="max-width:1360px">

      <!-- SEARCH -->
      <div class="search-section">
        <form class="search-card" method="GET" action="/${locale}">
          <div class="search-field-wrap">
            <i class="fa-solid fa-magnifying-glass s-icon"></i>
            <input type="text" name="search" placeholder="${t.searchPlh}" value="${querySearch}" autocomplete="off">
          </div>
          <div class="search-field-wrap search-district-wrap">
            <i class="fa-solid fa-location-dot s-icon" style="color: #0284c7;"></i>
            <select name="district" style="border: none; background: transparent; font-size: 0.95rem; color: var(--text-heading); font-weight: 600; width: 100%; cursor: pointer;">
              <option value="">${locale === 'ar' ? 'جميع المناطق والأحياء' : (locale === 'tr' ? 'Tüm İlçeler' : 'All Districts')}</option>
              ${ISTANBUL_DISTRICTS.map(d => `<option value="${d.en}" ${queryDistrict.toLowerCase() === d.en.toLowerCase() ? 'selected' : ''}>${locale === 'ar' ? d.ar : d.en}</option>`).join('')}
            </select>
          </div>
          <button type="submit" class="btn-search">
            <i class="fa-solid fa-magnifying-glass"></i>
            ${locale === 'ar' ? 'بحث' : 'Search'}
          </button>
        </form>
        <div class="search-quick-tags">
          <span class="sq-label">${locale === 'ar' ? 'بحث سريع:' : 'Quick search:'}</span>
          ${locale === 'ar'
      ? ['مطوّر', 'محاسب', 'ترجمة', 'فندقي', 'مبيعات'].map(k => `<span class="sq-tag">${k}</span>`).join('')
      : ['Developer', 'Accountant', 'Sales', 'Hotel', 'Marketing'].map(k => `<span class="sq-tag">${k}</span>`).join('')
    }
        </div>
      </div>

      <!-- CATEGORIES -->
      <section class="categories-sec" style="margin-bottom: 24px;">
        <button id="categories-toggle-btn" style="width: 100%; display: flex; justify-content: space-between; align-items: center; background: var(--bg-card); border: 1.5px solid var(--border); padding: 16px 24px; border-radius: var(--r-md); font-weight: 800; font-size: 1.05rem; color: var(--text-heading); cursor: pointer; transition: var(--t-fast); box-shadow: var(--shadow-sm);" onclick="toggleCategoriesCollapse(event)">
          <span style="display: flex; align-items: center; gap: 10px;">
            <i class="fa-solid fa-folder-open" style="color: var(--primary); font-size: 1.2rem;"></i>
            <span>${locale === 'ar' ? 'تصفح بالقطاعات والوظائف' : (locale === 'tr' ? 'Sektörlere Göre Göz At' : 'Browse by Job Sectors')}</span>
            <span style="background: var(--primary-light); color: var(--primary); font-size: 0.8rem; font-weight: 700; padding: 2px 10px; border-radius: var(--r-full); margin-inline-start: 6px;">${categories.length}</span>
            ${queryCategory && activeCategoryName ? `<span style="background: var(--accent-light); color: var(--accent-hover); font-size: 0.8rem; font-weight: 700; padding: 2px 10px; border-radius: var(--r-full); display: inline-flex; align-items: center; gap: 6px; margin-inline-start: 10px;"><i class="fa-solid fa-check"></i> ${activeCategoryName}</span>` : ''}
          </span>
          <div style="display: flex; align-items: center; gap: 12px;">
            ${queryCategory ? `<a href="/${locale}" style="font-size: 0.85rem; color: var(--danger); font-weight: 700; text-decoration: none; display: inline-flex; align-items: center; gap: 4px;" onclick="event.stopPropagation()"><i class="fa-solid fa-circle-xmark"></i> ${locale === 'ar' ? 'إلغاء الفلتر' : (locale === 'tr' ? 'Filtreyi Temizle' : 'Clear Filter')}</a>` : ''}
            <span id="categories-toggle-icon" style="transition: transform 0.25s ease-out; font-size: 0.9rem; opacity: 0.7;">
              <i class="fa-solid fa-chevron-down"></i>
            </span>
          </div>
        </button>
        
        <div id="categories-collapse-content" style="max-height: 0px; overflow: hidden; transition: max-height 0.3s ease-out; margin-bottom: 0px;">
          <div class="categories-grid" style="padding: 20px 0 10px;">
            ${categoriesHtml}
          </div>
        </div>
      </section>

      <!-- TRANSIT CHIPS -->
      <section class="chips-section" style="margin-bottom:40px">
        <div class="sec-header">
          <h2 class="sec-title">${locale === 'ar' ? 'خطوط المواصلات' : 'Transit Lines'}</h2>
        </div>
        <div class="chips-group">
          <a href="/${locale}?search=${querySearch}&category=${queryCategory}&type=${queryJobType}" class="chip ${!queryTransit || queryTransit === 'all' ? 'active' : ''}">
            <span class="chip-icon">🚇</span> ${locale === 'ar' ? 'جميع الخطوط' : 'All Lines'}
          </a>
          <a href="/${locale}?search=${querySearch}&category=${queryCategory}&type=${queryJobType}&transit=metrobus" class="chip ${queryTransit === 'metrobus' ? 'active' : ''}">
            <span class="chip-icon">🚌</span> ${locale === 'ar' ? 'متروبوس (E-5)' : 'Metrobus (E-5)'}
          </a>
          <a href="/${locale}?search=${querySearch}&category=${queryCategory}&type=${queryJobType}&transit=m2" class="chip ${queryTransit === 'm2' ? 'active' : ''}">
            <span class="chip-icon">🚇</span> M2 ${locale === 'ar' ? '(تقسيم/شيشلي)' : '(Taksim/Sisli)'}
          </a>
          <a href="/${locale}?search=${querySearch}&category=${queryCategory}&type=${queryJobType}&transit=m4" class="chip ${queryTransit === 'm4' ? 'active' : ''}">
            <span class="chip-icon">🚇</span> M4 ${locale === 'ar' ? '(الجانب الآسيوي)' : '(Asian Side)'}
          </a>
          <a href="/${locale}?search=${querySearch}&category=${queryCategory}&type=${queryJobType}&transit=m11" class="chip ${queryTransit === 'm11' ? 'active' : ''}">
            <span class="chip-icon">✈️</span> M11 ${locale === 'ar' ? '(مطار إسطنبول)' : '(Airport)'}
          </a>
        </div>
      </section>

      <!-- DISTRICTS -->
      <section class="chips-section" style="margin-bottom: 24px;">
        <button id="districts-toggle-btn" style="width: 100%; display: flex; justify-content: space-between; align-items: center; background: var(--bg-card); border: 1.5px solid var(--border); padding: 16px 24px; border-radius: var(--r-md); font-weight: 800; font-size: 1.05rem; color: var(--text-heading); cursor: pointer; transition: var(--t-fast); box-shadow: var(--shadow-sm);" onclick="toggleDistrictsCollapse(event)">
          <span style="display: flex; align-items: center; gap: 10px;">
            <i class="fa-solid fa-map-location-dot" style="color: var(--primary); font-size: 1.2rem;"></i>
            <span>${locale === 'ar' ? 'البحث بالأحياء والمناطق' : (locale === 'tr' ? 'İlçelere Göre Ara' : 'Filter by District/Neighborhood')}</span>
            <span style="background: var(--primary-light); color: var(--primary); font-size: 0.8rem; font-weight: 700; padding: 2px 10px; border-radius: var(--r-full); margin-inline-start: 6px;">${ISTANBUL_DISTRICTS.length}</span>
            ${queryDistrict ? `<span style="background: var(--accent-light); color: var(--accent-hover); font-size: 0.8rem; font-weight: 700; padding: 2px 10px; border-radius: var(--r-full); display: inline-flex; align-items: center; gap: 6px; margin-inline-start: 10px;"><i class="fa-solid fa-check"></i> ${locale === 'ar' ? (ISTANBUL_DISTRICTS.find(d => d.en.toLowerCase() === queryDistrict.toLowerCase())?.ar || queryDistrict) : queryDistrict}</span>` : ''}
          </span>
          <div style="display: flex; align-items: center; gap: 12px;">
            ${queryDistrict ? `<a href="/${locale}?search=${querySearch}&category=${queryCategory}&type=${queryJobType}" style="font-size: 0.85rem; color: var(--danger); font-weight: 700; text-decoration: none; display: inline-flex; align-items: center; gap: 4px;" onclick="event.stopPropagation()"><i class="fa-solid fa-circle-xmark"></i> ${locale === 'ar' ? 'إلغاء الفلتر' : (locale === 'tr' ? 'Filtreyi Temizle' : 'Clear Filter')}</a>` : ''}
            <span id="districts-toggle-icon" style="transition: transform 0.25s ease-out; font-size: 0.9rem; opacity: 0.7;">
              <i class="fa-solid fa-chevron-down"></i>
            </span>
          </div>
        </button>
        
        <div id="districts-collapse-content" style="max-height: 0px; overflow: hidden; transition: max-height 0.3s ease-out; margin-bottom: 0px;">
          <div class="district-grid" style="padding: 20px 0 10px;">
            <a href="/${locale}" class="district-card ${!queryDistrict ? 'active' : ''}">
              ${locale === 'ar' ? 'الكل' : 'All'}
            </a>
            ${ISTANBUL_DISTRICTS.map(dist => {
      const name = locale === 'ar' ? dist.ar : dist.en;
      const distSlug = dist.en.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const distHref = (!querySearch && !queryCategory && !queryJobType && !queryTransit)
        ? `/${locale}/district/${distSlug}`
        : `/${locale}?search=${encodeURIComponent(querySearch)}&category=${encodeURIComponent(queryCategory)}&type=${encodeURIComponent(queryJobType)}&district=${encodeURIComponent(dist.en)}`;
      return `<a href="${distHref}" class="district-card ${queryDistrict.toLowerCase() === dist.en.toLowerCase() ? 'active' : ''}">${name}</a>`;
    }).join('')}
          </div>
        </div>
      </section>

      <!-- SMART CAREER TOOLS SECTION -->
      <section class="career-tools-section" style="margin-bottom: 32px; position: relative;">
        <button id="tools-toggle-btn" style="width: 100%; display: flex; justify-content: space-between; align-items: center; background: var(--bg-card); border: 1.5px solid var(--border); padding: 16px 24px; border-radius: var(--r-md); font-weight: 800; font-size: 1.05rem; color: var(--text-heading); cursor: pointer; transition: var(--t-fast); box-shadow: var(--shadow-sm);" onclick="toggleToolsCollapse(event)">
          <span style="display: flex; align-items: center; gap: 10px;">
            <i class="fa-solid fa-wand-magic-sparkles" style="color: var(--primary); font-size: 1.2rem;"></i>
            <span>${locale === 'ar' ? 'أدوات التوظيف الذكية والآلية' : (locale === 'tr' ? 'Akıllı Kariyer Araçları' : 'Smart Career & Job Tools')}</span>
            <span style="background: var(--primary-light); color: var(--primary); font-size: 0.8rem; font-weight: 700; padding: 2px 10px; border-radius: var(--r-full); margin-inline-start: 6px;">4</span>
          </span>
          <span id="tools-toggle-icon" style="transition: transform 0.25s ease-out; font-size: 0.9rem; opacity: 0.7;">
            <i class="fa-solid fa-chevron-down"></i>
          </span>
        </button>
        
        <div id="tools-collapse-content" style="max-height: 0px; overflow: hidden; transition: max-height 0.3s ease-out; margin-bottom: 0px;">
          <div style="padding: 24px 0 10px;">
            <p style="color: var(--text-muted); font-size: 0.95rem; margin-bottom: 20px;">
              ${locale === 'ar' ? 'استخدم أدواتنا المتطورة لزيادة فرص قبولك وحساب راتبك ومعرفة القوانين.' : 'Use our advanced career tools to double your hiring chance, calculate your salary, and read guides.'}
            </p>
            <div class="tools-grid" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 24px;">
              
              <!-- Tool 1: Resume Builder -->
              <div class="tool-card glass-card" style="padding: 24px; border-radius: var(--radius-lg); border: 1px solid var(--border); transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1); display: flex; flex-direction: column; justify-content: space-between; position: relative; overflow: hidden; background: rgba(255, 255, 255, 0.45); backdrop-filter: blur(10px);">
                <div>
                  <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 16px;">
                    <img width="52" height="52" src="/public/images/3d-icons/document.png" alt="Resume Builder" class="icon-3d-img" style="width:52px; height:52px;">
                    <span class="tag-status" style="font-size: 0.75rem; font-weight: 700; background: #fef08a; color: #854d0e; padding: 4px 10px; border-radius: var(--r-full);">
                      ${locale === 'ar' ? 'مجاني 100%' : '100% Free'}
                    </span>
                  </div>
                  <h3 style="font-size: 1.15rem; font-weight: 800; color: var(--text-dark); margin: 0 0 10px 0;">
                    ${locale === 'ar' ? 'منشئ السيرة الذاتية' : 'Interactive Resume Builder'}
                  </h3>
                  <p style="font-size: 0.875rem; color: var(--text-main); line-height: 1.5; margin: 0 0 20px 0;">
                    ${locale === 'ar'
      ? 'أنشئ سيرة ذاتية احترافية ثنائية اللغة (عربي/تركي/إنجليزي) مصممة خصيصاً لسوق العمل في إسطنبول وقم بتحميلها كـ PDF.'
      : 'Build a job-winning, bilingual resume (English/Turkish) optimized for Istanbul employers and download as print-ready PDF.'}
                  </p>
                </div>
                <a href="/${locale}/resume-builder" class="btn-primary" style="font-size: 0.85rem; padding: 10px 16px; width: fit-content; text-decoration: none;">
                  ${locale === 'ar' ? 'جرب المنشئ التفاعلي ←' : 'Start Builder ←'}
                </a>
              </div>

              <!-- Tool 2: Salary Calculator -->
              <div class="tool-card glass-card" style="padding: 24px; border-radius: var(--radius-lg); border: 1px solid var(--border); transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1); display: flex; flex-direction: column; justify-content: space-between; position: relative; overflow: hidden; background: rgba(255, 255, 255, 0.45); backdrop-filter: blur(10px);">
                <div>
                  <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 16px;">
                    <img width="52" height="52" src="/public/images/3d-icons/calculator.png" alt="Salary Calculator" class="icon-3d-img" style="width:52px; height:52px;">
                    <span class="tag-status" style="font-size: 0.75rem; font-weight: 700; background: #d1fae5; color: #065f46; padding: 4px 10px; border-radius: var(--r-full);">
                      ${locale === 'ar' ? 'مؤشر محدّث' : 'Live Index'}
                    </span>
                  </div>
                  <h3 style="font-size: 1.15rem; font-weight: 800; color: var(--text-dark); margin: 0 0 10px 0;">
                    ${locale === 'ar' ? 'حاسبة ومؤشر الرواتب' : 'Salary Index Calculator'}
                  </h3>
                  <p style="font-size: 0.875rem; color: var(--text-main); line-height: 1.5; margin: 0 0 20px 0;">
                    ${locale === 'ar'
      ? 'اعرف مستحقاتك وقارن متوسط الرواتب المتوقع في إسطنبول بالليرة التركية والدولار مقسمة حسب القطاع المهني ومستوى خبرتك.'
      : 'Check average salaries in Istanbul in TRY/USD. Get insights by sector, career level, and exact job industry.'}
                  </p>
                </div>
                <a href="/${locale}/salary-calculator" class="btn-primary" style="font-size: 0.85rem; padding: 10px 16px; width: fit-content; text-decoration: none; background: #10b981;">
                  ${locale === 'ar' ? 'احسب راتبك المتوقع ←' : 'Calculate Salary ←'}
                </a>
              </div>

              <!-- Tool 3: Infinite Scroll & Search -->
              <div class="tool-card glass-card" style="padding: 24px; border-radius: var(--radius-lg); border: 1px solid var(--border); transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1); display: flex; flex-direction: column; justify-content: space-between; position: relative; overflow: hidden; background: rgba(255, 255, 255, 0.45); backdrop-filter: blur(10px);">
                <div>
                  <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 16px;">
                    <img width="52" height="52" src="/public/images/3d-icons/globe.png" alt="Smart Search" class="icon-3d-img" style="width:52px; height:52px;">
                    <span class="tag-status" style="font-size: 0.75rem; font-weight: 700; background: #e0e7ff; color: #3730a3; padding: 4px 10px; border-radius: var(--r-full);">
                      ${locale === 'ar' ? 'تصفح ذكي' : 'Smart Search'}
                    </span>
                  </div>
                  <h3 style="font-size: 1.15rem; font-weight: 800; color: var(--text-dark); margin: 0 0 10px 0;">
                    ${locale === 'ar' ? 'التصفح والتمرير اللانهائي' : 'Instant Search & Filter'}
                  </h3>
                  <p style="font-size: 0.875rem; color: var(--text-main); line-height: 1.5; margin: 0 0 20px 0;">
                    ${locale === 'ar'
      ? 'ابحث بسلاسة دون الحاجة للتنقل بين الصفحات. استعمل الفلترة الجغرافية حسب الأحياء والربط المباشر مع خطوط مواصلات المتروبوس والمترو.'
      : 'Search jobs without page-load friction. Instantly filter positions by Istanbul districts and metro/metrobus transit routes.'}
                  </p>
                </div>
                <a href="#jobs-anchor" onclick="document.querySelector('.main-layout').scrollIntoView({behavior:'smooth'}); return false;" class="btn-primary" style="font-size: 0.85rem; padding: 10px 16px; width: fit-content; text-decoration: none; background: #6366f1;">
                  ${locale === 'ar' ? 'ابدأ البحث المتقدم ↓' : 'Explore Jobs ↓'}
                </a>
              </div>

              <!-- Tool 4: Career Guides -->
              <div class="tool-card glass-card" style="padding: 24px; border-radius: var(--radius-lg); border: 1px solid var(--border); transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1); display: flex; flex-direction: column; justify-content: space-between; position: relative; overflow: hidden; background: rgba(255, 255, 255, 0.45); backdrop-filter: blur(10px);">
                <div>
                  <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 16px;">
                    <img width="52" height="52" src="/public/images/3d-icons/justice.png" alt="Career Guides" class="icon-3d-img" style="width:52px; height:52px;">
                    <span class="tag-status" style="font-size: 0.75rem; font-weight: 700; background: #ffedd5; color: #9a3412; padding: 4px 10px; border-radius: var(--r-full);">
                      ${locale === 'ar' ? 'أدلة مهنية' : 'Career Guides'}
                    </span>
                  </div>
                  <h3 style="font-size: 1.15rem; font-weight: 800; color: var(--text-dark); margin: 0 0 10px 0;">
                    ${locale === 'ar' ? 'أدلة العمل والإقامة بتركيا' : 'Work Permits & Residency'}
                  </h3>
                  <p style="font-size: 0.875rem; color: var(--text-main); line-height: 1.5; margin: 0 0 20px 0;">
                    ${locale === 'ar'
      ? 'اعرف إجراءات الحصول على إذن عمل (Çalışma İzni) والإقامة السياحية، ونصائح تحسين ملفك المهني لتخطي اختبارات أنظمة ATS التلقائية.'
      : 'Get legal work permit instructions, residency details, and professional tips to optimize your CV for ATS parsing in Turkey.'}
                  </p>
                </div>
                <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                  <a href="/${locale}/blog" class="btn-primary" style="font-size: 0.82rem; padding: 8px 12px; text-decoration: none; background: #f97316;">
                    ${locale === 'ar' ? 'أدلة المهنة ←' : 'Read Guides ←'}
                  </a>
                  <a href="/${locale}/turkish-test" class="btn-primary" style="font-size: 0.82rem; padding: 8px 12px; text-decoration: none; background: #14b8a6;">
                    ${locale === 'ar' ? 'اختبار الكفاءة 🎓' : 'Turkish Test 🎓'}
                  </a>
                  <a href="/${locale}/workplace-quiz" class="btn-primary" style="font-size: 0.82rem; padding: 8px 12px; text-decoration: none; background: var(--primary);">
                    ${locale === 'ar' ? 'تدريب سريع ✍️' : 'Quick Quiz ✍️'}
                  </a>
                </div>
              </div>

        </div>

        <style>
          .tool-card:hover {
            transform: translateY(-5px);
            box-shadow: var(--shadow-md) !important;
            border-color: var(--primary) !important;
          }
        </style>
      </section>

      <!-- MAIN LAYOUT: SIDEBAR + JOBS -->
      <div class="main-layout">
        <aside class="filters-sidebar">
          <div class="filter-header">
            <div class="filter-main-title"><i class="fa-solid fa-sliders"></i> ${t.filterTitle}</div>
            ${queryJobType ? `<a href="/${locale}?search=${querySearch}&category=${queryCategory}" class="filter-clear">${locale === 'ar' ? 'مسح' : 'Clear'}</a>` : ''}
          </div>
          <form method="GET" action="/${locale}">
            <input type="hidden" name="search" value="${querySearch}">
            <input type="hidden" name="category" value="${queryCategory}">
            <input type="hidden" name="district" value="${queryDistrict}">
            <input type="hidden" name="transit" value="${queryTransit}">
            <div class="filter-group">
              <div class="filter-group-title">${t.jobType}</div>
              <div class="filter-options">
                <label class="filter-radio ${!queryJobType ? 'selected' : ''}">
                  <input type="radio" name="type" value="" ${!queryJobType ? 'checked' : ''} onchange="this.form.submit()">
                  <span>${locale === 'ar' ? 'جميع الأنواع' : 'All Types'}</span>
                </label>
                <label class="filter-radio ${queryJobType === 'full-time' ? 'selected' : ''}">
                  <input type="radio" name="type" value="full-time" ${queryJobType === 'full-time' ? 'checked' : ''} onchange="this.form.submit()">
                  <span>⏱ ${t.fullTime}</span>
                </label>
                <label class="filter-radio ${queryJobType === 'part-time' ? 'selected' : ''}">
                  <input type="radio" name="type" value="part-time" ${queryJobType === 'part-time' ? 'checked' : ''} onchange="this.form.submit()">
                  <span>🕐 ${t.partTime}</span>
                </label>
                <label class="filter-radio ${queryJobType === 'remote' ? 'selected' : ''}">
                  <input type="radio" name="type" value="remote" ${queryJobType === 'remote' ? 'checked' : ''} onchange="this.form.submit()">
                  <span>🌐 ${t.remote}</span>
                </label>
                <label class="filter-radio ${queryJobType === 'internship' ? 'selected' : ''}">
                  <input type="radio" name="type" value="internship" ${queryJobType === 'internship' ? 'checked' : ''} onchange="this.form.submit()">
                  <span>🎓 ${t.internship}</span>
                </label>
              </div>
            </div>
          </form>

          <!-- Quick CTA -->
          <div style="margin-top:24px; padding-top:20px; border-top:1px solid var(--border);">
            <a href="/${locale}/submit-job" class="btn-primary" style="width:100%; justify-content:center; font-size:.875rem;">
              <i class="fa-solid fa-plus"></i> ${locale === 'ar' ? 'نشر وظيفة' : 'Post a Job'}
            </a>
          </div>

          <!-- Permanent Google Display Ad in Desktop Filters Sidebar -->
          ${renderPermanentJobPromoAd(locale, 'sidebar')}

          <!-- Telegram Promo Card -->
          <div class="telegram-cta" style="margin-top:20px; padding:20px; border-radius:var(--radius-lg); background:linear-gradient(135deg, #1d90f3 0%, #0088cc 100%); color:white; position:relative; overflow:hidden; box-shadow:0 8px 24px rgba(0, 136, 204, 0.2); transition:all 0.3s ease;">
            <div style="position:absolute; right:-20px; bottom:-20px; font-size:120px; opacity:0.1; transform:rotate(-15deg); color:white; pointer-events:none;">
              <i class="fa-brands fa-telegram"></i>
            </div>
            <h3 style="font-size:1.1rem; font-weight:800; margin:0 0 8px 0; color:white; display:flex; align-items:center; gap:8px;">
              <i class="fa-brands fa-telegram" style="font-size:1.3rem;"></i>
              ${locale === 'ar' ? 'قناتنا على تلغرام' : 'Telegram Channel'}
            </h3>
            <p style="font-size:0.82rem; line-height:1.4; opacity:0.95; margin:0 0 16px 0; color:rgba(255,255,255,0.9);">
              ${locale === 'ar'
      ? 'انضم لأكثر من ٢٠ ألف مشترك واحصل على أحدث الوظائف الشاغرة في إسطنبول فوراً!'
      : 'Join 20k+ subscribers and get the latest job postings in Istanbul instantly!'
    }
            </p>
            <a href="https://t.me/jobsistanbul" target="_blank" rel="noopener" class="telegram-btn" style="display:flex; align-items:center; justify-content:center; gap:8px; background:white; color:#0088cc; padding:10px 16px; border-radius:var(--radius-md); font-weight:700; font-size:0.875rem; text-decoration:none; box-shadow:0 4px 12px rgba(0,0,0,0.1); transition:all 0.2s ease;">
              ${locale === 'ar' ? 'انضم الآن مجاناً' : 'Join Free Now'}
              <i class="fa-solid fa-paper-plane"></i>
            </a>
          </div>
          
          <style>
            .telegram-cta:hover {
              transform: translateY(-4px);
              box-shadow: 0 12px 30px rgba(0, 136, 204, 0.35) !important;
            }
            .telegram-cta:hover .telegram-btn {
              background: #f0f9ff !important;
            }
            .gplay-cta:hover {
              transform: translateY(-4px);
              box-shadow: 0 12px 30px rgba(1, 135, 95, 0.4) !important;
            }
          </style>
        </aside>

        <section>
          <div class="jobs-header">
            <p class="jobs-count"><strong>${totalJobsCount}</strong> ${locale === 'ar' ? 'وظيفة متاحة' : 'jobs available'}</p>
            ${querySearch || queryCategory || queryJobType || queryDistrict || queryTransit ? `<a href="/${locale}" style="font-size:.82rem; color:var(--danger); font-weight:600;"><i class="fa-solid fa-xmark"></i> ${locale === 'ar' ? 'مسح الفلاتر' : 'Clear filters'}</a>` : ''}
          </div>
          <div class="jobs-list">
            ${jobsHtml}
          </div>
          ${paginationHtml}

          <!-- FEATURED CAREER GUIDES & WORKPLACE INTELLIGENCE 2026 -->
          <div class="career-guides-section" style="margin-top: 40px; margin-bottom: 24px; padding: 28px 24px; border-radius: 20px; background: var(--bg-card); border: 1px solid var(--border); box-shadow: var(--shadow-sm);">
            <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 24px; padding-bottom: 16px; border-bottom: 1px solid var(--border);">
              <div>
                <div style="display: inline-flex; align-items: center; gap: 6px; background: rgba(59, 130, 246, 0.1); border: 1px solid rgba(59, 130, 246, 0.3); padding: 4px 12px; border-radius: 20px; font-size: 0.78rem; font-weight: 700; color: #2563eb; margin-bottom: 8px;">
                  <i class="fa-solid fa-graduation-cap"></i> ${locale === 'ar' ? 'أدلة التوظيف وقوانين العمل 2026' : (locale === 'tr' ? 'Kariyer ve Çalışma Rehberleri 2026' : 'Career & Labor Law Guides 2026')}
                </div>
                <h2 style="font-size: clamp(1.2rem, 3.5vw, 1.45rem); font-weight: 800; color: var(--text-heading); margin: 0 0 4px 0; line-height: 1.3;">
                  ${locale === 'ar' ? 'أهم المقالات والإرشادات القانونية والمهنية للباحثين عن عمل' : (locale === 'tr' ? 'İş Arayanlar ve Çalışanlar İçin Kapsamlı Rehberler' : 'Essential Legal & Professional Guides for Job Seekers')}
                </h2>
                <p style="font-size: 0.88rem; color: var(--text-muted); margin: 0; line-height: 1.5;">
                  ${locale === 'ar' ? 'كل ما تحتاج معرفته عن إذن العمل، قوانين الإقامة، ومتوسط الرواتب في السوق التركي' : (locale === 'tr' ? 'Çalışma izni, asgari ücret maliyetleri ve kariyer ipuçları' : 'Work permit regulations, salary benchmarks, and expat living in Istanbul')}
                </p>
              </div>
              <a href="/${locale}/blog" style="display: inline-flex; align-items: center; gap: 8px; font-weight: 700; font-size: 0.88rem; color: var(--primary); text-decoration: none; padding: 8px 16px; border-radius: 10px; background: var(--bg-subtle); border: 1px solid var(--border);">
                <span>${locale === 'ar' ? 'تصفح كل مقالات المدونة' : (locale === 'tr' ? 'Tüm Rehberleri Gör' : 'View All Guides')}</span>
                <i class="fa-solid fa-arrow-left" style="${locale === 'en' ? 'transform: rotate(180deg);' : ''}"></i>
              </a>
            </div>

            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 20px;">
              <!-- Guide Card 1: Work Permit -->
              <div style="display: flex; flex-direction: column; background: var(--bg-subtle); border-radius: 14px; padding: 20px; border: 1px solid var(--border); transition: transform 0.2s ease, box-shadow 0.2s ease;">
                <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 12px;">
                  <img width="36" height="36" src="/public/images/3d-icons/justice.png" alt="Labor Regulations" class="icon-3d-img" style="width: 36px; height: 36px; flex-shrink: 0;">
                  <span style="font-size: 0.75rem; font-weight: 700; color: #059669; text-transform: uppercase;">
                    ${locale === 'ar' ? 'قانون العمل التركي' : (locale === 'tr' ? 'Çalışma Mevzuatı' : 'Labor Regulations')}
                  </span>
                </div>
                <h3 style="font-size: 1.05rem; font-weight: 800; line-height: 1.4; margin: 0 0 8px 0;">
                  <a href="/${locale}/blog/${locale === 'tr' ? 'turkey-work-permit-residency-laws' : (locale === 'ar' ? 'turkey-work-permit-guide-2026' : 'work-permit-turkey-syrians-arabs-2026-guide')}" style="color: var(--text-heading); text-decoration: none;">
                    ${locale === 'ar' ? 'دليل استخراج إذن وتصريح العمل في تركيا للأجانب 2026: الشروط والخطوات' : (locale === 'tr' ? 'Yabancılar İçin Türkiye Çalışma İzni ve İkamet Yönetmeliği (2026)' : 'How to Get a Work Permit in Turkey for Foreigners (2026): Procedures & Fees')}
                  </a>
                </h3>
                <p style="font-size: 0.84rem; color: var(--text-muted); line-height: 1.5; margin: 0 0 16px 0; flex-grow: 1;">
                  ${locale === 'ar' ? 'شروط الـ 5 أتراك والاستثناءات الجديدة، ورسوم إذن العمل، وحسابات الضمان الاجتماعي SGK.' : (locale === 'tr' ? '5 Türk istihdam şartı, muafiyetler ve e-İzin sistemi üzerinden resmi başvuru süreci.' : 'The 5-Turkish employee rule, exemptions, official e-İzin portal steps, and SGK social security.')}
                </p>
                <a href="/${locale}/blog/${locale === 'tr' ? 'turkey-work-permit-residency-laws' : (locale === 'ar' ? 'turkey-work-permit-guide-2026' : 'work-permit-turkey-syrians-arabs-2026-guide')}" style="color: var(--primary); font-weight: 700; font-size: 0.85rem; text-decoration: none; display: inline-flex; align-items: center; gap: 6px;">
                  <span>${locale === 'ar' ? 'قراءة الدليل القانوني' : (locale === 'tr' ? 'Rehberi Oku' : 'Read Guide')}</span>
                  <i class="fa-solid fa-angle-left" style="${locale === 'en' ? 'transform: rotate(180deg);' : ''}"></i>
                </a>
              </div>

              <!-- Guide Card 2: Salaries & Cost of Living -->
              <div style="display: flex; flex-direction: column; background: var(--bg-subtle); border-radius: 14px; padding: 20px; border: 1px solid var(--border); transition: transform 0.2s ease, box-shadow 0.2s ease;">
                <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 12px;">
                  <img width="36" height="36" src="/public/images/3d-icons/coins.png" alt="Salary Benchmarks" class="icon-3d-img" style="width: 36px; height: 36px; flex-shrink: 0;">
                  <span style="font-size: 0.75rem; font-weight: 700; color: #2563eb; text-transform: uppercase;">
                    ${locale === 'ar' ? 'تقرير الرواتب' : (locale === 'tr' ? 'Ücret İstatistikleri' : 'Salary Benchmarks')}
                  </span>
                </div>
                <h3 style="font-size: 1.05rem; font-weight: 800; line-height: 1.4; margin: 0 0 8px 0;">
                  <a href="/${locale}/blog/${locale === 'tr' ? 'turkey-minimum-wage-employer-cost-2026' : (locale === 'ar' ? 'istanbul-salaries-guide-2026' : 'cost-of-living-istanbul-2026-guide')}" style="color: var(--text-heading); text-decoration: none;">
                    ${locale === 'ar' ? 'دليل رواتب المهن والحد الأدنى للأجور في إسطنبول لعام 2026' : (locale === 'tr' ? 'Türkiye Asgari Ücret ve İşveren Maliyeti 2026: Kapsamlı Rehber' : 'Cost of Living in Istanbul vs Average Salaries Benchmark 2026')}
                  </a>
                </h3>
                <p style="font-size: 0.84rem; color: var(--text-muted); line-height: 1.5; margin: 0 0 16px 0; flex-grow: 1;">
                  ${locale === 'ar' ? 'جدول رواتب المهن الحرفية والتقنية والإدارية، وتكاليف المعيشة وتأمين السكن والمواصلات.' : (locale === 'tr' ? 'Net asgari ücret, brüt maliyet, SGK primleri ve sektörlere göre ortalama maaş dağılımı.' : 'Detailed net salary breakdown across tech, hospitality, logistics, and real living cost in Istanbul.')}
                </p>
                <a href="/${locale}/blog/${locale === 'tr' ? 'turkey-minimum-wage-employer-cost-2026' : (locale === 'ar' ? 'istanbul-salaries-guide-2026' : 'cost-of-living-istanbul-2026-guide')}" style="color: var(--primary); font-weight: 700; font-size: 0.85rem; text-decoration: none; display: inline-flex; align-items: center; gap: 6px;">
                  <span>${locale === 'ar' ? 'عرض جدول الرواتب' : (locale === 'tr' ? 'Raporu İncele' : 'View Salaries')}</span>
                  <i class="fa-solid fa-angle-left" style="${locale === 'en' ? 'transform: rotate(180deg);' : ''}"></i>
                </a>
              </div>

              <!-- Guide Card 3: Jobs without Turkish / Resume Tips -->
              <div style="display: flex; flex-direction: column; background: var(--bg-subtle); border-radius: 14px; padding: 20px; border: 1px solid var(--border); transition: transform 0.2s ease, box-shadow 0.2s ease;">
                <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 12px;">
                  <img width="36" height="36" src="/public/images/3d-icons/document.png" alt="Career Advices" class="icon-3d-img" style="width: 36px; height: 36px; flex-shrink: 0;">
                  <span style="font-size: 0.75rem; font-weight: 700; color: #d97706; text-transform: uppercase;">
                    ${locale === 'ar' ? 'نصائح التوظيف' : (locale === 'tr' ? 'Kariyer Tavsiyesi' : 'Career Advices')}
                  </span>
                </div>
                <h3 style="font-size: 1.05rem; font-weight: 800; line-height: 1.4; margin: 0 0 8px 0;">
                  <a href="/${locale}/blog/${locale === 'tr' ? 'optimize-resume-to-pass-ats-systems' : (locale === 'ar' ? 'jobs-without-turkish-in-turkey-2026' : 'how-to-write-cv-for-turkish-companies')}" style="color: var(--text-heading); text-decoration: none;">
                    ${locale === 'ar' ? 'أفضل وظائف في إسطنبول للعرب بدون لغة تركية لعام 2026' : (locale === 'tr' ? 'Modern ATS Yazılımlarını Geçmek İçin Özgeçmişinizi Optimize Edin' : 'How to Write a CV for Turkish Companies? Resume Guide 2026')}
                  </a>
                </h3>
                <p style="font-size: 0.84rem; color: var(--text-muted); line-height: 1.5; margin: 0 0 16px 0; flex-grow: 1;">
                  ${locale === 'ar' ? 'أكثر من 10 مجالات وظيفية مثل الكول سنتر، السياحة العلاجية، الترجمة، البرمجة، والتسويق.' : (locale === 'tr' ? 'İK ve ATS filtrelerini aşan profesyonel CV hazırlama teknikleri ve anahtar kelime ipuçları.' : 'Resume formatting standards for HR in Turkey, ATS keyword strategies, and interview tips.')}
                </p>
                <a href="/${locale}/blog/${locale === 'tr' ? 'optimize-resume-to-pass-ats-systems' : (locale === 'ar' ? 'jobs-without-turkish-in-turkey-2026' : 'how-to-write-cv-for-turkish-companies')}" style="color: var(--primary); font-weight: 700; font-size: 0.85rem; text-decoration: none; display: inline-flex; align-items: center; gap: 6px;">
                  <span>${locale === 'ar' ? 'قراءة النصائح' : (locale === 'tr' ? 'İpuçlarını Oku' : 'Read Tips')}</span>
                  <i class="fa-solid fa-angle-left" style="${locale === 'en' ? 'transform: rotate(180deg);' : ''}"></i>
                </a>
              </div>
            </div>
          </div>
        </section>
      </div>

      <!-- POPULAR JOB HUBS BY DISTRICT & SECTOR (Internal PageRank Hub for 21 Specialized Pages + Companies) -->
      <section class="seo-hub-section" style="margin-top: 44px; margin-bottom: 16px; padding: 28px 24px; border-radius: 20px; background: var(--bg-card); border: 1px solid var(--border); box-shadow: var(--shadow-sm);">
        <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 18px;">
          <div>
            <h2 style="font-size: clamp(1.15rem, 3vw, 1.35rem); font-weight: 800; color: var(--text-heading); margin: 0 0 4px 0;">
              ${locale === 'ar' ? 'عمليات البحث الأكثر طلباً حسب الحي والمهنة في إسطنبول' : (locale === 'tr' ? 'İstanbul\'da İlçe ve Sektöre Göre Popüler İş Aramaları' : 'Popular Job Searches by Istanbul District & Sector')}
            </h2>
            <p style="font-size: 0.86rem; color: var(--text-muted); margin: 0;">
              ${locale === 'ar' ? 'تصفح الوظائف المتخصصة مباشرةً في أهم المناطق والقطاعات المهنية' : (locale === 'tr' ? 'En çok aranan semt ve meslek gruplarındaki güncel iş ilanlarına doğrudan ulaşın' : 'Direct access to specialized job listings across top Istanbul neighborhoods and industries')}
            </p>
          </div>
          <a href="/${locale}/companies" style="display: inline-flex; align-items: center; gap: 8px; padding: 8px 16px; border-radius: 999px; background: var(--primary-light); color: var(--primary); font-weight: 800; font-size: 0.85rem; text-decoration: none;">
            <i class="fa-solid fa-building"></i>
            <span>${locale === 'ar' ? 'دليل الشركات الموظِّفة في إسطنبول' : (locale === 'tr' ? 'İstanbul İşveren Şirketler Rehberi' : 'Istanbul Hiring Companies Directory')}</span>
          </a>
        </div>
        <div style="display: flex; flex-wrap: wrap; gap: 8px;">
          ${SPECIALIZED_PAGES.map(sp => {
            const labelLocale = (locale === 'tr' || locale === 'ar') ? locale : 'en';
            const rawTitle = (sp.titles as any)[labelLocale] || sp.titles.en;
            const shortLabel = rawTitle.split('|')[0].replace(/\s*2026\s*/g, '').trim();
            return `<a href="/${locale}/${sp.type}" style="display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 999px; background: var(--bg-subtle); border: 1px solid var(--border); color: var(--text-heading); font-size: 0.83rem; font-weight: 700; text-decoration: none; transition: border-color 0.2s, color 0.2s;" onmouseover="this.style.borderColor='var(--primary)'; this.style.color='var(--primary)'" onmouseout="this.style.borderColor='var(--border)'; this.style.color='var(--text-heading)'"><i class="${sp.icon}" style="color: var(--primary); font-size: 0.8rem;"></i><span>${shortLabel}</span></a>`;
          }).join('')}
        </div>
      </section>

      <!-- OFFICIAL GOOGLE PLAY APPS ECOSYSTEM SECTION -->
      <section class="home-apps-ecosystem" style="margin-top: 50px; margin-bottom: 50px;">
        <div style="background: linear-gradient(135deg, #0f172a 0%, #1e1b4b 50%, #090d16 100%); border-radius: 24px; padding: 40px 32px; color: #ffffff; position: relative; overflow: hidden; box-shadow: 0 20px 50px rgba(0,0,0,0.18); border: 1px solid rgba(255,255,255,0.12);">
          <div style="position: absolute; inset: 0; background: radial-gradient(circle at 10% 20%, rgba(56, 189, 248, 0.18) 0%, transparent 40%), radial-gradient(circle at 90% 80%, rgba(99, 102, 241, 0.22) 0%, transparent 40%); pointer-events: none;"></div>
          
          <div style="position: relative; z-index: 2;">
            <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 20px; margin-bottom: 32px; padding-bottom: 24px; border-bottom: 1px solid rgba(255,255,255,0.12);">
              <div>
                <div style="display: inline-flex; align-items: center; gap: 8px; background: rgba(56, 189, 248, 0.15); border: 1px solid rgba(56, 189, 248, 0.35); padding: 5px 14px; border-radius: 9999px; font-size: 0.78rem; font-weight: 800; color: #38bdf8; margin-bottom: 10px;">
                  <i class="fa-brands fa-google-play"></i>
                  <span>${locale === 'ar' ? 'منظومة تطبيقاتنا الذكية المعتمدة' : (locale === 'tr' ? 'Resmi Google Play Uygulamalarımız' : 'Official Google Play Mobile Apps')}</span>
                </div>
                <h2 style="font-size: clamp(1.4rem, 3.5vw, 1.85rem); font-weight: 900; margin: 0 0 6px 0; color: #ffffff;">
                  ${locale === 'ar' ? 'تطبيقاتنا المجانية لنظام أندرويد على Google Play' : (locale === 'tr' ? 'Türkiye ve İstanbul İçin Akıllı Android Uygulamalarımız' : 'Smart Android Apps for Living & Working in Turkey')}
                </h2>
                <p style="font-size: 0.92rem; color: #cbd5e1; margin: 0; max-width: 720px; line-height: 1.6;">
                  ${locale === 'ar' ? 'باقة متكاملة من التطبيقات الخدمية التي تعمل بدون إنترنت وتلبي احتياجات العمل، السياحة، التسوق، والقرآن الكريم.' : (locale === 'tr' ? 'İş arama, internetsiz seyahat, haftalık indirim katalogları ve Kur\'an-ı Kerim içeren resmi mobil uygulamalarımız.' : 'High-utility Android apps designed for job searching, offline travel, supermarket discount catalogs, and Holy Quran.')}
                </p>
              </div>
              <div style="display: flex; gap: 12px; align-items: center; flex-wrap: wrap;">
                <a href="/${locale}/apps" style="display: inline-flex; align-items: center; gap: 8px; background: #38bdf8; color: #0f172a !important; padding: 12px 22px; border-radius: 12px; font-weight: 800; font-size: 0.92rem; text-decoration: none; transition: transform 0.2s, box-shadow 0.2s; box-shadow: 0 6px 20px rgba(56, 189, 248, 0.35);">
                  <span>${locale === 'ar' ? 'استعراض جميع التطبيقات' : (locale === 'tr' ? 'Tüm Uygulamaları Gör' : 'View All Apps')}</span>
                  <i class="fa-solid fa-arrow-${locale === 'ar' ? 'left' : 'right'}"></i>
                </a>
              </div>
            </div>

            <!-- 4 Apps Grid -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(270px, 1fr)); gap: 20px;">
              
              <!-- App 1: Jobs in Istanbul -->
              <div style="background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(255, 255, 255, 0.12); border-radius: 18px; padding: 22px; display: flex; flex-direction: column; justify-content: space-between; transition: transform 0.25s, border-color 0.25s; backdrop-filter: blur(10px);" onmouseover="this.style.transform='translateY(-4px)'; this.style.borderColor='#38bdf8';" onmouseout="this.style.transform='none'; this.style.borderColor='rgba(255, 255, 255, 0.12)';">
                <div>
                  <div style="display: flex; gap: 14px; align-items: center; margin-bottom: 14px;">
                    <img width="58" height="58" src="https://play-lh.googleusercontent.com/cncHf5ZsgFZ3ufzi278St6Y_0NuT46X4MYzgbsxR31-a2bfE_ufiJBu_-MS_MsQ5Z_Yl3qc47jTGxf5Z2HUR7Q=w240-h480" alt="Jobs App" style="width: 58px; height: 58px; border-radius: 14px; object-fit: cover; box-shadow: 0 4px 14px rgba(0,0,0,0.3); border: 1.5px solid rgba(255,255,255,0.2);">
                    <div>
                      <span style="font-size: 0.7rem; font-weight: 800; background: rgba(56, 189, 248, 0.2); color: #38bdf8; padding: 2px 8px; border-radius: 6px;">${locale === 'ar' ? 'التطبيق الرسمي' : (locale === 'tr' ? 'Resmi Uygulama' : 'Official App')}</span>
                      <h3 style="font-size: 1.05rem; font-weight: 800; color: #ffffff; margin: 4px 0 2px 0;">${locale === 'ar' ? 'وظائف تركيا وإسطنبول' : (locale === 'tr' ? 'İstanbul İş İlanları' : 'Turkey & Istanbul Jobs')}</h3>
                      <div style="font-size: 0.75rem; color: #38bdf8; font-weight: 700;"><i class="fa-brands fa-google-play"></i> 500+ <span style="color:#94a3b8; font-weight:500;">${locale === 'ar' ? 'تحميل' : (locale === 'tr' ? 'İndirme' : 'Installs')}</span></div>
                    </div>
                  </div>
                  <p style="font-size: 0.84rem; color: #cbd5e1; line-height: 1.5; margin: 0 0 16px 0;">
                    ${locale === 'ar' ? 'تصفح آلاف الوظائف اليومية في إسطنبول مع فلترة الأحياء والمتروبوس وتنبيهات فورية.' : (locale === 'tr' ? 'İstanbul’da binlerce güncel iş ilanı, ilçe/metrobüs filtreleri ve anlık bildirimler.' : 'Daily Istanbul job openings, transit route filters, and instant push notifications.')}
                  </p>
                </div>
                <a href="https://play.google.com/store/apps/details?id=com.jobsistanbul.app" target="_blank" rel="noopener" style="display: flex; align-items: center; justify-content: center; gap: 8px; background: #000000; color: #ffffff !important; padding: 10px 14px; border-radius: 10px; font-weight: 700; font-size: 0.84rem; text-decoration: none; border: 1px solid rgba(255,255,255,0.2); transition: background 0.2s;">
                  <i class="fa-brands fa-google-play" style="color: #38bdf8;"></i>
                  <span>Google Play</span>
                </a>
              </div>

              <!-- App 2: Turkey Travel Guide Offline -->
              <div style="background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(255, 255, 255, 0.12); border-radius: 18px; padding: 22px; display: flex; flex-direction: column; justify-content: space-between; transition: transform 0.25s, border-color 0.25s; backdrop-filter: blur(10px);" onmouseover="this.style.transform='translateY(-4px)'; this.style.borderColor='#10b981';" onmouseout="this.style.transform='none'; this.style.borderColor='rgba(255, 255, 255, 0.12)';">
                <div>
                  <div style="display: flex; gap: 14px; align-items: center; margin-bottom: 14px;">
                    <img width="58" height="58" src="https://play-lh.googleusercontent.com/a0oo3fGEydn_MFhagwEWQVZK9SFCennjy3L2wrsAlMrFZHWKsg5CoBX7aJJv7wTOD-PkYkfwKZ4Ds34aa1AXPW0=w240-h480" alt="Travel Guide App" style="width: 58px; height: 58px; border-radius: 14px; object-fit: cover; box-shadow: 0 4px 14px rgba(0,0,0,0.3); border: 1.5px solid rgba(255,255,255,0.2);">
                    <div>
                      <span style="font-size: 0.7rem; font-weight: 800; background: rgba(16, 185, 129, 0.2); color: #10b981; padding: 2px 8px; border-radius: 6px;">${locale === 'ar' ? '100% بدون إنترنت' : (locale === 'tr' ? '%100 Çevrimdışı' : '100% Offline')}</span>
                      <h3 style="font-size: 1.05rem; font-weight: 800; color: #ffffff; margin: 4px 0 2px 0;">${locale === 'ar' ? 'دليل تركيا السياحي' : (locale === 'tr' ? 'Türkiye Gezi Rehberi' : 'Turkey Travel Guide')}</h3>
                      <div style="font-size: 0.75rem; color: #10b981; font-weight: 700;"><i class="fa-brands fa-google-play"></i> 1,000+ <span style="color:#94a3b8; font-weight:500;">${locale === 'ar' ? 'تحميل' : (locale === 'tr' ? 'İndirme' : 'Installs')}</span></div>
                    </div>
                  </div>
                  <p style="font-size: 0.84rem; color: #cbd5e1; line-height: 1.5; margin: 0 0 16px 0;">
                    ${locale === 'ar' ? 'دليلك السياحي لإسطنبول وطرابزون والشمال بخرائط GPS وجداول يومية تعمل بدون نت.' : (locale === 'tr' ? 'Trabzon, Karadeniz ve İstanbul için internetsiz GPS haritaları ve gezi rotaları.' : 'Offline travel guide for Istanbul, Trabzon, and Black Sea with offline GPS maps.')}
                  </p>
                </div>
                <a href="https://play.google.com/store/apps/details?id=com.trabzon.turkey.travel.guide" target="_blank" rel="noopener" style="display: flex; align-items: center; justify-content: center; gap: 8px; background: #000000; color: #ffffff !important; padding: 10px 14px; border-radius: 10px; font-weight: 700; font-size: 0.84rem; text-decoration: none; border: 1px solid rgba(255,255,255,0.2); transition: background 0.2s;">
                  <i class="fa-brands fa-google-play" style="color: #10b981;"></i>
                  <span>Google Play</span>
                </a>
              </div>

              <!-- App 3: Aktüel Deals -->
              <div style="background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(255, 255, 255, 0.12); border-radius: 18px; padding: 22px; display: flex; flex-direction: column; justify-content: space-between; transition: transform 0.25s, border-color 0.25s; backdrop-filter: blur(10px);" onmouseover="this.style.transform='translateY(-4px)'; this.style.borderColor='#f59e0b';" onmouseout="this.style.transform='none'; this.style.borderColor='rgba(255, 255, 255, 0.12)';">
                <div>
                  <div style="display: flex; gap: 14px; align-items: center; margin-bottom: 14px;">
                    <img width="58" height="58" src="https://play-lh.googleusercontent.com/SCJlCWjQ979y8qDWUu_6_Fd5tQhBNa6cGoxOzVZm4SUZR_tEoxqUbqQcKR4_ADs9TjmUv3sjvsevsAiIiHEN8vA=w240-h480" alt="Aktuel Deals" style="width: 58px; height: 58px; border-radius: 14px; object-fit: cover; box-shadow: 0 4px 14px rgba(0,0,0,0.3); border: 1.5px solid rgba(255,255,255,0.2);">
                    <div>
                      <span style="font-size: 0.7rem; font-weight: 800; background: rgba(245, 158, 11, 0.2); color: #f59e0b; padding: 2px 8px; border-radius: 6px;">${locale === 'ar' ? 'تخفيضات أسبوعية' : (locale === 'tr' ? 'Haftalık İndirimler' : 'Weekly Deals')}</span>
                      <h3 style="font-size: 1.05rem; font-weight: 800; color: #ffffff; margin: 4px 0 2px 0;">${locale === 'ar' ? 'عروض بيم A101 و ŞOK' : (locale === 'tr' ? 'Aktüel: BİM, A101, ŞOK' : 'Aktüel: BİM & A101 Deals')}</h3>
                      <div style="font-size: 0.75rem; color: #f59e0b; font-weight: 700;"><i class="fa-brands fa-google-play"></i> 1,000+ <span style="color:#94a3b8; font-weight:500;">${locale === 'ar' ? 'تحميل' : (locale === 'tr' ? 'İndirme' : 'Installs')}</span></div>
                    </div>
                  </div>
                  <p style="font-size: 0.84rem; color: #cbd5e1; line-height: 1.5; margin: 0 0 16px 0;">
                    ${locale === 'ar' ? 'كتالوجات وبروشورات التخفيضات الأسبوعية لأشهر ماركت تركيا بدقة فائقة وتنبيهات.' : (locale === 'tr' ? 'BİM, A101, ŞOK aktüel ürün katalogları ve indirim broşürleri tek uygulamada.' : 'Weekly discount catalogs and flyers for top Turkish supermarkets in ultra-HD.')}
                  </p>
                </div>
                <a href="https://play.google.com/store/apps/details?id=com.aktuel.bim.a101.sok" target="_blank" rel="noopener" style="display: flex; align-items: center; justify-content: center; gap: 8px; background: #000000; color: #ffffff !important; padding: 10px 14px; border-radius: 10px; font-weight: 700; font-size: 0.84rem; text-decoration: none; border: 1px solid rgba(255,255,255,0.2); transition: background 0.2s;">
                  <i class="fa-brands fa-google-play" style="color: #f59e0b;"></i>
                  <span>Google Play</span>
                </a>
              </div>

              <!-- App 4: Diya Al Quran -->
              <div style="background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(255, 255, 255, 0.12); border-radius: 18px; padding: 22px; display: flex; flex-direction: column; justify-content: space-between; transition: transform 0.25s, border-color 0.25s; backdrop-filter: blur(10px);" onmouseover="this.style.transform='translateY(-4px)'; this.style.borderColor='#818cf8';" onmouseout="this.style.transform='none'; this.style.borderColor='rgba(255, 255, 255, 0.12)';">
                <div>
                  <div style="display: flex; gap: 14px; align-items: center; margin-bottom: 14px;">
                    <img width="58" height="58" src="https://play-lh.googleusercontent.com/IfWtdWTOPQo3GSK4ipturd4W50ekNd8aVMJ1myX2W2ItASr8GPy_jipvCpz-96gWDS_Vv_Nck0pw8Gk_IhPu=w240-h480" alt="Diya Quran" style="width: 58px; height: 58px; border-radius: 14px; object-fit: cover; box-shadow: 0 4px 14px rgba(0,0,0,0.3); border: 1.5px solid rgba(255,255,255,0.2);">
                    <div>
                      <span style="font-size: 0.7rem; font-weight: 800; background: rgba(99, 102, 241, 0.2); color: #818cf8; padding: 2px 8px; border-radius: 6px;">${locale === 'ar' ? 'كامل بدون نت' : (locale === 'tr' ? 'Tamamı İnternetsiz' : 'Full Offline')}</span>
                      <h3 style="font-size: 1.05rem; font-weight: 800; color: #ffffff; margin: 4px 0 2px 0;">${locale === 'ar' ? 'ضياء القرآن الكريم' : (locale === 'tr' ? 'Diya Kur\'an-ı Kerim' : 'Diya Al-Quran Offline')}</h3>
                      <div style="font-size: 0.75rem; color: #f59e0b; font-weight: 700;"><i class="fa-solid fa-star"></i> 4.7 ⭐ <span style="color:#94a3b8; font-weight:500;">(10,000+)</span></div>
                    </div>
                  </div>
                  <p style="font-size: 0.84rem; color: #cbd5e1; line-height: 1.5; margin: 0 0 16px 0;">
                    ${locale === 'ar' ? 'المصحف الشريف كاملاً بدون نت مع تلاوات خاشعة، مواقيت الصلاة، القبلة، وحصن المسلم.' : (locale === 'tr' ? 'İnternetsiz Kur\'an-ı Kerim Mushafı, ünlü hafızlardan sesli dinleme ve namaz vakitleri.' : 'Complete Holy Quran offline with recitations, accurate prayer times, and supplications.')}
                  </p>
                </div>
                <a href="https://play.google.com/store/apps/details?id=com.quran.karim.kamel.bidon.net.murtal.tilaat.smart" target="_blank" rel="noopener" style="display: flex; align-items: center; justify-content: center; gap: 8px; background: #000000; color: #ffffff !important; padding: 10px 14px; border-radius: 10px; font-weight: 700; font-size: 0.84rem; text-decoration: none; border: 1px solid rgba(255,255,255,0.2); transition: background 0.2s;">
                  <i class="fa-brands fa-google-play" style="color: #818cf8;"></i>
                  <span>Google Play</span>
                </a>
              </div>

            </div>

          </div>
        </div>
      </section>
    </div>
  `;

  const matchedCategory = categories.find((c: any) => c.id === queryCategory || c.slug === queryCategory);
  const hasAdhocFilters = Boolean(
    querySearch ||
    queryDistrict ||
    queryJobType ||
    queryTransit ||
    (queryCategory && !matchedCategory) ||
    requestedPage > totalPages
  );
  const seoMetaOpts: any = {};
  if (matchedCategory) {
    seoMetaOpts.category = matchedCategory.slug;
    if (currentPage === 1 && !hasAdhocFilters) {
      seoMetaOpts.title = locale === 'ar'
        ? `وظائف ${activeCategoryName} في إسطنبول 2026 | فرص عمل شاغرة`
        : (locale === 'tr'
          ? `İstanbul ${activeCategoryName} İş İlanları 2026 | Güncel Fırsatlar`
          : `${activeCategoryName} Jobs in Istanbul 2026 | Open Vacancies`);
      seoMetaOpts.description = locale === 'ar'
        ? `تصفح أحدث وظائف ${activeCategoryName} في إسطنبول لعام 2026 مع التقديم المباشر للشركات في تركيا.`
        : (locale === 'tr'
          ? `İstanbul'daki en güncel ${activeCategoryName} iş ilanlarını inceleyin ve doğrudan başvurun.`
          : `Browse the latest ${activeCategoryName} job vacancies in Istanbul for 2026 and apply directly.`);
    }
  }
  if (hasAdhocFilters || (currentPage > 1 && matchedCategory)) {
    seoMetaOpts.robots = 'noindex, follow';
  } else if (currentPage > 1) {
    seoMetaOpts.canonical = `https://jobs-in-istanbul.com/${locale}?page=${currentPage}`;
    const pageSuffix = locale === 'ar'
      ? ` - الصفحة ${currentPage}`
      : (locale === 'tr' ? ` - Sayfa ${currentPage}` : ` - Page ${currentPage}`);
    const baseHomeTitle: Record<string, string> = {
      ar: 'فرص عمل في إسطنبول اليوم 2026 | وظائف شاغرة في تركيا للعرب والأجانب',
      en: 'Jobs in Istanbul 2026 | English & Arabic Speaking Vacancies in Turkey',
      tr: 'İstanbul İş İlanları 2026 | Güncel Kariyer ve İş Fırsatları',
      ru: 'Работа в Стамбуле 2026 | Свежие вакансии в Турции для иностранцев',
      fa: 'کار در استانبول ۲۰۲۶ | جدیدترین فرصت‌های شغلی و استخدام در ترکیه',
      ur: 'استنبول میں ملازمتیں 2026 | ترکی میں تازہ ترین نوکریاں اور روزگار کے مواقع'
    };
    seoMetaOpts.title = `${baseHomeTitle[locale] || baseHomeTitle.en}${pageSuffix}`;
  }
  const seoHtml = generateMetaTags(locale, 'home', seoMetaOpts) + (currentPage === 1 && !hasAdhocFilters ? generateJsonLd(locale, 'home', seoMetaOpts) : '');
  c.header('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=3600');
  c.header('CDN-Cache-Control', 'public, max-age=300, stale-while-revalidate=3600');
  return c.html(renderLayout(c, locale === 'ar' ? 'فرص عمل في إسطنبول' : 'Istanbul Jobs Vacancies', html, locale, seoHtml));
}

publicRouter.get('/ar', (c) => homeHandler(c, 'ar'))
publicRouter.get('/en', (c) => homeHandler(c, 'en'))
publicRouter.get('/tr', (c) => homeHandler(c, 'tr'))
publicRouter.get('/ru', (c) => homeHandler(c, 'ru'))
publicRouter.get('/fa', (c) => homeHandler(c, 'fa'))
publicRouter.get('/ur', (c) => homeHandler(c, 'ur'))

// Detail view for a job (uses versioned Cloudflare Edge cache in src/index.ts so deploys invalidate instantly)
publicRouter.get(
  '/:locale/jobs/:slug',
  async (c) => {
    const locale = c.req.param('locale') as 'ar' | 'en' | 'tr' | 'ru' | 'fa' | 'ur';
    const slug = c.req.param('slug');
    const db = (c.env as any).DB;

    if (locale !== 'ar' && locale !== 'en' && locale !== 'tr' && locale !== 'ru' && locale !== 'fa' && locale !== 'ur') {
      return c.redirect('/ar');
    }

    // 1. Try KV Cache first for job detail, company, and related jobs (Fastest & 0 D1 reads)
    let job: any = null;
    let company: any = { name: 'Company', description: '' };
    let relatedJobs: any[] = [];
    let relatedCompanies: Record<string, any> = {};
    const kvJobKey = `kv_job_detail_${slug}`;

    const cacheKv = (c.env as any)?.CACHE_KV;
    if (cacheKv) {
      try {
        const cached: any = await cacheKv.get(kvJobKey, 'json');
        if (cached && cached.job) {
          job = cached.job;
          company = cached.company || company;
          relatedJobs = cached.relatedJobs || [];
          relatedCompanies = cached.relatedCompanies || {};
        }
      } catch (e) {}
    }

    if (!job) {
      // Fetch job document matching the slug (DB -> Fallback)
      let jobRow: any = null;
      try {
        jobRow = await safeQuery(() => db.prepare(
          `SELECT id, data, published_at FROM documents WHERE type_id = 'jobs' AND slug = ? AND status = 'published' AND is_published = 1`
        ).bind(slug).first(), 1, 50);
      } catch (e) {
        console.warn('[JOB DETAIL] DB query fallback for slug:', slug);
      }

      if (jobRow) {
        job = {
          id: jobRow.id,
          publishedAt: jobRow.published_at,
          ...JSON.parse(jobRow.data)
        };
      } else {
        const fallbackJob = getFallbackJobBySlug(slug);
        if (fallbackJob) {
          job = fallbackJob;
        }
      }

      if (!job) {
        return renderNotFoundPage(
          c,
          locale,
          locale === 'ar' ? 'الوظيفة غير موجودة أو انتهت صلاحيتها.' : (locale === 'tr' ? 'İş ilanı bulunamadı veya süresi doldu.' : 'Job not found or expired.')
        );
      }

      // Fetch Company
      company = { name: job.company_name || job.company || 'Company', description: '' };
      try {
        if (job.company && db) {
          const compRow = await safeQuery(() => db.prepare(
            `SELECT data FROM documents WHERE id = ?`
          ).bind(job.company).first(), 1, 50);
          if (compRow) {
            company = JSON.parse(compRow.data);
          }
        }
      } catch (e) {}

      if (!company.name || company.name === 'Company') {
        const fallbackComps = getFallbackCompanies();
        const matchedComp = fallbackComps.find(c => c.id === job.company || c.slug === job.company);
        if (matchedComp) {
          company = matchedComp;
        }
      }

      // Fetch related jobs in the same category
      try {
        if (job.category && db) {
          const relatedRows = await safeQuery(() => db.prepare(
            `SELECT id, slug, data, published_at FROM documents 
             WHERE type_id = 'jobs' 
               AND status = 'published' 
               AND is_published = 1 
               AND id != ? 
               AND EXISTS (
                 SELECT 1 FROM document_references ref 
                 WHERE ref.from_document_id = documents.id 
                   AND ref.field_name = 'category' 
                   AND ref.to_root_id = ?
               )
             ORDER BY published_at DESC LIMIT 3`
          ).bind(job.id, job.category).all());

          relatedJobs = (relatedRows?.results || []).map((row: any) => ({
            id: row.id,
            slug: row.slug,
            publishedAt: row.published_at,
            ...JSON.parse(row.data)
          }));
        }
      } catch (err) {}

      // Fallback to static fallback jobs if not enough related jobs (avoids extra D1 scan)
      if (relatedJobs.length < 3) {
        try {
          const fallbackMatches = getFallbackJobs((j: any) => j.id !== job.id && j.slug !== job.slug);
          const needed = 3 - relatedJobs.length;
          relatedJobs = [...relatedJobs, ...fallbackMatches.slice(0, needed)];
        } catch (err) {}
      }

      // Resolve companies for related jobs from fallback or memory
      const relCompanyIds = [...new Set(relatedJobs.map((j: any) => j.company).filter(Boolean))];
      if (relCompanyIds.length > 0) {
        try {
          const fallbackComps = getFallbackCompanies();
          for (const compId of relCompanyIds) {
            const found = fallbackComps.find(fc => fc.id === compId || fc.slug === compId);
            if (found) {
              relatedCompanies[compId] = found;
            }
          }
        } catch (err) {}
      }

      // Cache in KV for 24 hours
      if (cacheKv && job) {
        cacheKv.put(kvJobKey, JSON.stringify({
          job,
          company,
          relatedJobs,
          relatedCompanies
        }), { expirationTtl: 86400 }).catch(() => {});
      }
    }

    const companyName = formatPublicEmployerName(company.name || job.company_name || job.company, locale);
    company = { ...company, name: companyName };
    const companyLogo = company.logo || '';
    const companyDesc = isPlaceholderCompanyDesc(company.description) ? '' : (company.description || '');
    const companyInitial = (companyName.charAt(0) || 'C').toUpperCase();

    const title = locale === 'ar' ? (job.title_ar || job.title_en) : (locale === 'tr' ? (job.title_tr || job.title_en) : (locale === 'fa' ? (job.title_fa || job.title_en) : (locale === 'ur' ? (job.title_ur || job.title_en) : (locale === 'ru' ? (job.title_ru || job.title_en) : job.title_en))));
    const description = locale === 'ar' ? (job.description_ar || job.description_en) : (locale === 'tr' ? (job.description_tr || job.description_en) : (locale === 'fa' ? (job.description_fa || job.description_en) : (locale === 'ur' ? (job.description_ur || job.description_en) : (locale === 'ru' ? (job.description_ru || job.description_en) : job.description_en))));
    const location = locale === 'ar' ? (job.location_ar || job.location_en) : (locale === 'tr' ? (job.location_tr || job.location_en) : (locale === 'fa' ? (job.location_fa || job.location_en) : (locale === 'ur' ? (job.location_ur || job.location_en) : (locale === 'ru' ? (job.location_ru || job.location_en) : job.location_en))));

    const shareUrl = `https://jobs-in-istanbul.com/${locale}/jobs/${job.slug}`;
    const shareText = locale === 'ar'
      ? `🔥 فرصة عمل مميزة في إسطنبول!\n\n📌 المسمى الوظيفي: ${title}\n🏢 الشركة: ${company.name}\n\nالتفاصيل والتقديم عبر الرابط المباشر:\n📍 ${shareUrl}\n\n#وظائف_إسطنبول #عمل_في_تركيا`
      : (locale === 'tr'
        ? `🔥 İstanbul'da Harika İş Fırsatı!\n\n📌 Pozisyon: ${title}\n🏢 Şirket: ${company.name}\n\nDetaylar ve başvuru için linke tıklayın:\n📍 ${shareUrl}\n\n#IstanbulIsIlanlari #TurkiyedeCalismak`
        : `🔥 Hot Job Opening in Istanbul!\n\n📌 Role: ${title}\n🏢 Company: ${company.name}\n\nCheck details and apply here:\n📍 ${shareUrl}\n\n#IstanbulJobs #TurkeyJobs`);

    let quizQuestionsRaw = [];
    try {
      if (job.screeningQuestionsJson) {
        quizQuestionsRaw = JSON.parse(job.screeningQuestionsJson);
      }
    } catch (err) { }

    const translations = {
      ar: {
        jobType: 'نوع العمل',
        location: 'الموقع',
        published: 'تاريخ النشر',
        salary: 'الراتب المتوقع',
        applyNow: 'تقدم للوظيفة الآن',
        companyDetails: 'عن جهة العمل',
        requirements: 'الوصف والمهام المطلوبة',
        backToList: '← العودة لقائمة الوظائف',
        fullTime: 'دوام كامل',
        partTime: 'دوام جزئي',
        remote: 'عمل عن بعد',
        internship: 'تدريب عملي',
        featured: 'وظيفة مميزة'
      },
      en: {
        jobType: 'Job Type',
        location: 'Location',
        published: 'Published At',
        salary: 'Offered Salary',
        applyNow: 'Apply For Job',
        companyDetails: 'About Company',
        requirements: 'Description & Requirements',
        backToList: '← Back to all jobs',
        fullTime: 'Full Time',
        partTime: 'Part Time',
        remote: 'Remote',
        internship: 'Internship',
        featured: 'Featured Job'
      },
      tr: {
        jobType: 'Çalışma Şekli',
        location: 'Konum',
        published: 'Yayınlanma Tarihi',
        salary: 'Tahmini Maaş',
        applyNow: 'Şimdi Başvur',
        companyDetails: 'Şirket Hakkında',
        requirements: 'İş Tanımı & Gereksinimler',
        backToList: '← Tüm iş ilanlarına geri dön',
        fullTime: 'Tam Zamanlı',
        partTime: 'Yarı Zamanlı',
        remote: 'Uzaktan (Remote)',
        internship: 'Staj',
        featured: 'Öne Çıkan İlan'
      },
      ru: {
        jobType: 'Тип работы',
        location: 'Расположение',
        published: 'Опубликовано',
        salary: 'Ожидаемая зарплата',
        applyNow: 'Откликнуться сейчас',
        companyDetails: 'О компании',
        requirements: 'Описание и требования',
        backToList: '← Назад к вакансиям',
        fullTime: 'Полный день',
        partTime: 'Частичная занятость',
        remote: 'Удаленно',
        internship: 'Стажировка',
        featured: 'Премиум вакансия'
      },
      fa: {
        jobType: 'نوع همکاری',
        location: 'موقعیت مکانی',
        published: 'تاریخ انتشار',
        salary: 'حقوق پیشنهادی',
        applyNow: 'همین حالا اقدام کنید',
        companyDetails: 'درباره شرکت',
        requirements: 'توضیحات و شرایط احراز شغل',
        backToList: '← بازگشت به لیست مشاغل',
        fullTime: 'تمام وقت',
        partTime: 'پاره وقت',
        remote: 'دورکاری',
        internship: 'کارآموزی',
        featured: 'آگهی ویژه استخدام'
      },
      ur: {
        jobType: 'ملازمت کی قسم',
        location: 'مقام',
        published: 'تاریخ اشاعت',
        salary: 'پیشکش کردہ تنخواہ',
        applyNow: 'ابھی درخواست دیں',
        companyDetails: 'کمپنی کے بارے میں',
        requirements: 'ملازمت کی تفصیلات اور شرائط',
        backToList: '← ملازمتوں کی فہرست میں واپس جائیں',
        fullTime: 'فل ٹائم',
        partTime: 'پارٹ ٹائم',
        remote: 'ریموٹ',
        internship: 'انٹرنشپ',
        featured: 'نمایاں ملازمت'
      }
    }[locale];

    const typeLabel = translations[job.jobType === 'full-time' ? 'fullTime' : job.jobType === 'part-time' ? 'partTime' : job.jobType === 'remote' ? 'remote' : 'internship'];
    const pubDate = new Date(job.publishedAt).toLocaleDateString(locale === 'ar' ? 'ar-EG' : 'en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    // Format description paragraphs
    const formattedDescription = description.split('\n').map((p: string) => p.trim() ? `<p style="margin-bottom: 16px;">${p}</p>` : '').join('');

    const relatedJobsHtml = relatedJobs.length > 0 ? `
      <!-- RELATED JOBS SECTION -->
      <section class="related-jobs-sec" style="margin-top: 48px; border-top: 1px solid var(--border); padding-top: 40px; margin-bottom: 40px;">
        <h2 style="font-size: 1.45rem; font-weight: 800; color: var(--text-heading); margin-bottom: 24px; display: flex; align-items: center; gap: 8px;">
          <i class="fa-solid fa-briefcase" style="color: var(--primary);"></i>
          ${locale === 'ar' ? 'وظائف مقترحة قد تهمك' : (locale === 'tr' ? 'İlginizi Çekebilecek Benzer İlanlar' : 'Suggested Jobs You May Like')}
        </h2>
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 24px;">
          ${relatedJobs.map((relJob: any) => {
      const relTitle = locale === 'ar' ? (relJob.title_ar || relJob.title_en) : (locale === 'tr' ? (relJob.title_tr || relJob.title_en) : (locale === 'fa' ? (relJob.title_fa || relJob.title_en) : (locale === 'ur' ? (relJob.title_ur || relJob.title_en) : (locale === 'ru' ? (relJob.title_ru || relJob.title_en) : relJob.title_en))));
      const relLocation = locale === 'ar' ? (relJob.location_ar || relJob.location_en) : (locale === 'tr' ? (relJob.location_tr || relJob.location_en) : (locale === 'fa' ? (relJob.location_fa || relJob.location_en) : (locale === 'ur' ? (relJob.location_ur || relJob.location_en) : (locale === 'ru' ? (relJob.location_ru || relJob.location_en) : relJob.location_en))));
      const relCompany = relatedCompanies[relJob.company] || { name: relJob.company || 'Company' };
      const typeKey = relJob.jobType === 'full-time' ? 'fullTime' : relJob.jobType === 'part-time' ? 'partTime' : relJob.jobType === 'remote' ? 'remote' : 'internship';
      const relTypeLabel = translations[typeKey] || relJob.jobType;
      const viewJobLabel = locale === 'ar' ? 'عرض الوظيفة ←' : (locale === 'tr' ? 'İlanı Görüntüle ←' : 'View Job ←');

      return `
            <a href="/${locale}/jobs/${relJob.slug}" style="display: flex; flex-direction: column; justify-content: space-between; background: var(--bg-card); border: 1.5px solid var(--border); border-radius: var(--r-md); padding: 24px; transition: var(--t-fast); text-decoration: none; box-shadow: var(--shadow-xs); position: relative; height: 100%;"
               onmouseover="this.style.transform='translateY(-4px)'; this.style.borderColor='var(--primary)'; this.style.boxShadow='var(--shadow-md)';"
               onmouseout="this.style.transform='none'; this.style.borderColor='var(--border)'; this.style.boxShadow='var(--shadow-xs)';"
               onclick="window.location.href='/${locale}/jobs/${relJob.slug}'">
              <div>
                <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 16px;">
                  <div style="width: 44px; height: 44px; border-radius: var(--r-sm); background: var(--bg-subtle); display: flex; align-items: center; justify-content: center; font-weight: 800; color: var(--primary); font-size: 1.25rem; overflow: hidden; border: 1px solid var(--border);">
                    ${relCompany.logo ? `<img src="${relCompany.logo}" alt="${relCompany.name}" style="width:100%; height:100%; object-fit:cover;">` : relCompany.name.charAt(0).toUpperCase()}
                  </div>
                  <span style="font-size: 0.72rem; font-weight: 700; background: var(--primary-light); color: var(--primary); padding: 4px 8px; border-radius: var(--r-full);">
                    ${relTypeLabel}
                  </span>
                </div>
                <h3 style="font-size: 1.05rem; font-weight: 800; color: var(--text-heading); margin-bottom: 6px; line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; height: 2.8em;">
                  ${relTitle}
                </h3>
                <div style="font-size: 0.85rem; color: var(--text-muted); margin-bottom: 12px; font-weight: 600;">
                  <i class="fa-solid fa-building" style="font-size: 0.8rem; margin-inline-end: 4px;"></i> ${relCompany.name}
                </div>
              </div>
              <div style="display: flex; align-items: center; justify-content: space-between; font-size: 0.82rem; color: var(--text-muted); font-weight: 500; border-top: 1px solid var(--border); padding-top: 12px; margin-top: 12px;">
                <span><i class="fa-solid fa-location-dot" style="margin-inline-end: 4px;"></i> ${relLocation}</span>
                <span style="color: var(--primary); font-weight: 700; display: inline-flex; align-items: center; gap: 4px;">
                  ${viewJobLabel}
                </span>
              </div>
            </a>
            `;
    }).join('')}
        </div>
      </section>
    ` : '';

    const html = `
    <div class="container">
      <div style="margin: 30px 0 10px;">
        <a href="/${locale}" style="color: var(--primary); font-weight: 600;">${translations.backToList}</a>
      </div>

      <div class="job-detail-layout">
        <article class="detail-main">
          ${job.imageUrl ? `<div class="detail-banner-wrapper" style="margin-bottom: 24px; border-radius: var(--radius-lg); overflow: hidden; max-height: 300px; box-shadow: var(--shadow-sm); border: 1px solid var(--border);">
            <img src="${job.imageUrl.startsWith('http') ? job.imageUrl : '/api/jobs/image?key=' + encodeURIComponent(job.imageUrl)}" alt="${title}" style="width: 100%; height: 300px; object-fit: cover;" onerror="this.parentElement.style.display='none'">
          </div>` : ''}

          <!-- Anti-Fraud Scam Warning Banner -->
          <div class="anti-scam-banner" style="background: linear-gradient(135deg, rgba(239, 68, 68, 0.08) 0%, rgba(220, 38, 38, 0.03) 100%); border: 1px solid rgba(239, 68, 68, 0.25); border-inline-start: 5px solid #ef4444; padding: 14px 18px; border-radius: var(--radius-md); margin-bottom: 20px; display: flex; align-items: center; gap: 14px;">
            <i class="fa-solid fa-shield-halved" style="font-size: 1.5rem; color: #ef4444; flex-shrink: 0;"></i>
            <div style="font-size: 0.88rem; color: var(--text-dark); line-height: 1.5;">
              <strong style="color: #dc2626; display: block; font-size: 0.92rem; margin-bottom: 2px;">
                ${locale === 'ar' ? '⚠️ تنبيه أمني لمكافحة الاحتيال الوظيفي:' : (locale === 'tr' ? '⚠️ Güvenlik Uyarısı (Dolandırıcılık Önleme):' : '⚠️ Job Safety & Anti-Fraud Notice:')}
              </strong>
              ${locale === 'ar' 
                ? 'لا تدفع أي مبالغ مالية مقابل الحصول على وظيفة أو تأشيرة عمل. أصحاب العمل الحقيقيون لا يطلبون أي رسوم مسبقة مطلقاً.' 
                : (locale === 'tr' 
                  ? 'İşe alım veya çalışma izni için kesinlikle para ödemeyin. Güvenilir işverenler asla ön ücret talep etmez.' 
                  : 'Never pay any fees for job placement or work permits. Legitimate employers never request money from job seekers.')}
            </div>
          </div>

          <div class="detail-header" data-job-id="${job.id}">
            <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px;">
              ${job.featured ? `<span class="tag tag-feat">${translations.featured}</span>` : ''}
              ${company.verified === true ? `<span class="tag" style="background: rgba(16, 185, 129, 0.12); color: #059669; border: 1px solid rgba(16, 185, 129, 0.25); font-weight: 700; display: inline-flex; align-items: center; gap: 5px;">
                <i class="fa-solid fa-circle-check"></i> ${locale === 'ar' ? 'جهة عمل موثقة' : (locale === 'tr' ? 'Doğrulanmış İşveren' : 'Verified Employer')}
              </span>` : ''}
            </div>

            <div style="display: flex; align-items: center; justify-content: space-between; gap: 20px; flex-wrap: wrap; margin-bottom: 16px;">
              <h1 class="detail-title" style="margin-bottom: 0;">${title}</h1>
              <button class="btn-fav" data-job-id="${job.id}" onclick="toggleFavorite('${job.id}', event)" style="font-size: 1.8rem; width: 50px; height: 50px;" title="${locale === 'ar' ? 'حفظ في المفضلة' : 'Save to Favorites'}">
                <i class="fa-regular fa-heart"></i>
              </button>
            </div>
            <div class="detail-meta">
              <span><i class="fa-solid fa-building"></i> ${company.name}</span>
              <span><i class="fa-solid fa-location-dot"></i> ${location}</span>
              <span><i class="fa-regular fa-clock"></i> ${pubDate}</span>
            </div>

            <!-- Job facts: built only from the posting's real data. Benefits appear only when the
                 posting text actually mentions them (never assumed for every job). -->
            ${(() => {
              const L = (ar: string, tr: string, en: string) => locale === 'ar' ? ar : (locale === 'tr' ? tr : en);
              const postingText = [title, description, job.description_en, job.description_ar, job.description_tr]
                .filter(Boolean).join(' ').replace(/<[^>]*>/g, ' ').toLowerCase();
              const mentions = (re: RegExp) => re.test(postingText);
              // 'both' is the scraper's default when the posting doesn't say, so only explicit values are shown
              const langLabel = ({ ar: L('العربية', 'Arapça', 'Arabic'), tr: L('التركية', 'Türkçe', 'Turkish'), en: L('الإنجليزية', 'İngilizce', 'English') } as Record<string, string>)[job.language] || '';
              const salaryDisplay = extractSalaryFromText(job.salary, title, description) || L('غير مذكور في الإعلان', 'İlanda belirtilmemiş', 'Not stated in posting');
              const facts: Array<[string, string, string, string]> = [
                ['fa-solid fa-briefcase', '#3b82f6', L('نوع الدوام', 'Çalışma Şekli', 'Job Type'), typeLabel],
                ['fa-solid fa-money-bill-wave', '#10b981', L('الراتب', 'Maaş', 'Salary'), salaryDisplay],
                ['fa-solid fa-location-dot', '#ef4444', L('الموقع', 'Konum', 'Location'), location || 'Istanbul'],
                ['fa-solid fa-language', '#ec4899', L('اللغة المطلوبة', 'Dil', 'Language'), langLabel]
              ];
              const benefits: Array<[RegExp, string, string, string]> = [
                [/\bsgk\b|sigorta|تأمين|insurance/, 'fa-solid fa-shield-heart', '#10b981', L('تأمين SGK', 'SGK Sigortası', 'SGK Insurance')],
                [/servis|سيرفيس|مواصلات|ulaşım|transport/, 'fa-solid fa-van-shuttle', '#f59e0b', L('مواصلات', 'Servis / Ulaşım', 'Transport')],
                [/yemek|وجب|طعام|meal|lunch/, 'fa-solid fa-utensils', '#8b5cf6', L('وجبات', 'Yemek', 'Meals')],
                [/konaklama|lojman|سكن|accommodation|housing/, 'fa-solid fa-house-chimney', '#3b82f6', L('سكن', 'Konaklama', 'Housing')],
                [/çalışma izni|calisma izni|إذن عمل|اذن عمل|إذن العمل|work permit/, 'fa-solid fa-passport', '#06b6d4', L('إذن عمل', 'Çalışma İzni', 'Work Permit')]
              ];
              const found = benefits.filter(([re]) => mentions(re));
              const pill = (icon: string, color: string, label: string, value?: string) => `
                <div style="display: flex; align-items: center; gap: 8px; font-size: 0.85rem; color: var(--text-dark);">
                  <i class="${icon}" style="color: ${color};"></i>
                  <span>${value !== undefined ? `<strong>${label}:</strong> ${value}` : label}</span>
                </div>`;
              return `
            <div class="job-rich-pills-grid" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 10px; margin-top: 20px; padding: 14px; background: var(--bg-site); border-radius: var(--radius-md); border: 1px solid var(--border);">
              ${facts.filter(f => f[3]).map(([i, c, l, v]) => pill(i, c, l, v)).join('')}
            </div>
            ${found.length ? `
            <div style="margin-top: 10px; font-size: 0.82rem; color: var(--text-muted);">
              <span style="font-weight: 700;">${L('مزايا مذكورة في الإعلان:', 'İlanda belirtilen haklar:', 'Benefits mentioned in the posting:')}</span>
              <div style="display: flex; gap: 14px; flex-wrap: wrap; margin-top: 6px;">
                ${found.map(([, i, c, l]) => pill(i, c, l)).join('')}
              </div>
            </div>` : ''}`;
            })()}
          </div>

          <div class="detail-body">
            <h3 style="font-weight: 700; border-bottom: 2px solid var(--bg-site); padding-bottom: 8px; margin-bottom: 16px;">${translations.requirements}</h3>
            ${formattedDescription}

            <!-- AI Compatibility Quick Checker Widget -->
            <div class="ai-match-inline-widget" style="margin-top: 32px; background: linear-gradient(135deg, rgba(0, 123, 255, 0.05) 0%, rgba(16, 185, 129, 0.05) 100%); border: 1px dashed var(--primary); padding: 24px; border-radius: var(--radius-lg); text-align: start;">
              <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 10px;">
                <i class="fa-solid fa-robot" style="font-size: 1.4rem; color: var(--primary);"></i>
                <h4 style="font-size: 1.1rem; font-weight: 800; color: var(--text-dark); margin: 0;">
                  ${locale === 'ar' ? 'فحص مدى ملاءمتك للوظيفة بالذكاء الاصطناعي 🤖' : (locale === 'tr' ? 'Yapay Zeka ile İlan Uygunluk Testi 🤖' : 'AI Job Fit Compatibility Check 🤖')}
                </h4>
              </div>
              <p style="font-size: 0.88rem; color: var(--text-muted); margin-bottom: 16px;">
                ${locale === 'ar' ? 'الصق مهاراتك أو نص سيرتك الذاتية لمعرفة نسبة التوافق % فوراً مع هذه الوظيفة قبل التقديم.' : 'Paste your resume or skills summary to calculate your instant match percentage % with this specific role.'}
              </p>
              <div style="display: flex; gap: 10px; flex-wrap: wrap;">
                <input type="text" id="inline-candidate-skills" placeholder="${locale === 'ar' ? 'اكتب مهاراتك وخبراتك هنا (مثال: كول سنتر، لغة عربية، مبيعات...)' : 'Type your skills (e.g. Sales, English, Arabic, Excel)...'}" style="flex: 1; min-width: 240px; padding: 10px 14px; border: 1px solid var(--border); border-radius: var(--radius-md); font-size: 0.9rem;">
                <button type="button" onclick="calculateInlineMatch()" id="btn-inline-match" class="btn-sidebar-apply" style="margin-top: 0; padding: 10px 20px; font-size: 0.9rem; border: none; white-space: nowrap;">
                  ${locale === 'ar' ? 'احسب نسبة التوافق ⚡' : 'Check Match ⚡'}
                </button>
              </div>
              <div id="inline-match-result" style="display: none; margin-top: 16px; padding: 12px; border-radius: var(--radius-sm); background: white; border: 1px solid var(--border); font-size: 0.9rem;"></div>
            </div>
          </div>
        </article>

        <aside class="detail-sidebar">
          <div class="sidebar-box" style="text-align: center;">
            <div class="sidebar-company-logo">
              ${companyLogo ? `<img src="${companyLogo}" alt="${companyName}" onerror="this.onerror=null; this.parentElement.innerHTML='${companyInitial}';">` : companyInitial}
            </div>
            <div class="sidebar-company-name">
              <a href="/${locale}/companies/${company.slug || (companyName.toLowerCase().replace(/[^a-z0-9]+/g, '-'))}" style="color: inherit; text-decoration: none; display: inline-flex; align-items: center; gap: 6px;">
                ${companyName}${company.verified === true ? ` <i class="fa-solid fa-circle-check" style="color: #10b981; font-size: 0.85rem;" title="${locale === 'ar' ? 'شركة موثقة' : 'Verified Company'}"></i>` : ''}
              </a>
            </div>
            ${companyDesc ? `<div class="sidebar-company-desc">${companyDesc}</div>` : ''}
            
            <div style="display: flex; flex-direction: column; gap: 8px; margin-top: 12px;">
              <a href="/${locale}/companies/${company.slug || (companyName.toLowerCase().replace(/[^a-z0-9]+/g, '-'))}" style="color: var(--primary); font-weight: 700; font-size: 0.88rem; text-decoration: underline;">
                ${locale === 'ar' ? '🏢 عرض صفحة الشركة وجميع وظائفها' : '🏢 View Company Profile & All Jobs'}
              </a>
              ${company.website ? `<a href="${company.website}" target="_blank" rel="noopener" style="color: var(--text-muted); font-weight: 600; font-size: 0.85rem; display: block;">${locale === 'ar' ? 'زيارة الموقع الرسمي' : 'Visit Website'} <i class="fa-solid fa-external-link" style="font-size: 0.75rem;"></i></a>` : ''}
            </div>
          </div>

          <div class="sidebar-box">
            <div style="margin-bottom: 16px;">
              <span style="font-weight: 700; color: var(--text-dark); display: block; font-size: 0.9rem;">${translations.jobType}</span>
              <span style="color: var(--text-main); font-size: 1rem;">${typeLabel}</span>
            </div>
            <div style="margin-bottom: 16px;">
              <span style="font-weight: 700; color: var(--text-dark); display: block; font-size: 0.9rem;">${translations.salary}</span>
              <span style="color: var(--text-main); font-size: 1rem;">
                ${job.salary || (locale === 'ar' ? 'تنافسي (تقديري ٢٨,٠٠٠ - ٤٥,٠٠٠ ل.ت / شهر)' : 'Competitive (Estimated 28,000 - 45,000 TRY / Month)')}
              </span>
            </div>
            <div style="margin-bottom: 24px;">
              <span style="font-weight: 700; color: var(--text-dark); display: block; font-size: 0.9rem;">${translations.published}</span>
              <span style="color: var(--text-main); font-size: 1rem;">${pubDate}</span>
            </div>
            ${job.phone ? `<div style="margin-bottom: 20px; border-top: 1px solid var(--border); padding-top: 16px;">
              <span style="font-weight: 700; color: var(--text-dark); display: block; font-size: 0.9rem; margin-bottom: 4px;">
                ${locale === 'ar' ? '📞 هاتف التواصل:' : '📞 Contact Phone:'}
              </span>
              <a href="tel:${job.phone}" style="color: var(--primary); font-weight: 600; font-size: 1.05rem; text-decoration: none; display: flex; align-items: center; gap: 6px;">
                <i class="fa-solid fa-phone"></i> ${job.phone}
              </a>
              ${job.phone.replace(/[^0-9]/g, '').length >= 10 ? `
              <a href="https://wa.me/${job.phone.replace(/[^0-9]/g, '')}" target="_blank" rel="noopener" style="color: #25d366; font-weight: 600; font-size: 0.9rem; text-decoration: none; display: flex; align-items: center; gap: 6px; margin-top: 8px;">
                <i class="fa-brands fa-whatsapp" style="font-size: 1.15rem;"></i> ${locale === 'ar' ? 'تواصل عبر واتساب' : 'Chat on WhatsApp'}
              </a>` : ''}
            </div>` : ''}
            <button onclick="openApplyModal()" class="btn-sidebar-apply" style="margin-bottom: 12px; border: none; cursor: pointer; display: block; width: 100%;">${translations.applyNow}</button>
            
            <!-- Report Job Button -->
            <button onclick="openReportModal()" style="background: transparent; border: 1px dashed rgba(239,68,68,0.4); color: #dc2626; padding: 8px 12px; border-radius: var(--radius-md); font-size: 0.82rem; font-weight: 700; width: 100%; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 6px; margin-bottom: 20px;">
              <i class="fa-solid fa-triangle-exclamation"></i>
              <span>${locale === 'ar' ? 'الإبلاغ عن وظيفة مشبوهة / احتيال' : (locale === 'tr' ? 'Şüpheli İlanı Bildir' : 'Report Suspicious / Fake Job')}</span>
            </button>
            
            <!-- Social Share Widget -->
            <div class="share-widget" style="border-top: 1px solid var(--border); padding-top: 20px;">
              <div class="share-widget-title" style="font-weight: 700; color: var(--text-dark); margin-bottom: 12px; font-size: 0.95rem;">
                ${locale === 'ar' ? 'مشاركة هذه الوظيفة:' : 'Share this Job:'}
              </div>
              <div class="share-buttons" style="display: flex; flex-direction: column; gap: 8px;">
                <a href="https://api.whatsapp.com/send?text=${encodeURIComponent(shareText)}" target="_blank" 
                   style="display: flex; align-items: center; justify-content: center; gap: 10px; padding: 12px; border-radius: var(--r-sm); background: #25D366; color: white; font-weight: 700; font-size: 0.95rem; text-decoration: none; transition: var(--t-base); box-shadow: var(--shadow-xs);"
                   onmouseover="this.style.transform='translateY(-2px)'; this.style.boxShadow='var(--shadow-sm)'"
                   onmouseout="this.style.transform='none'; this.style.boxShadow='var(--shadow-xs)'">
                  <i class="fa-brands fa-whatsapp" style="font-size: 1.25rem;"></i>
                  <span>${locale === 'ar' ? 'مشاركة عبر واتساب' : 'Share on WhatsApp'}</span>
                </a>
                
                <a href="https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareText)}" target="_blank" 
                   style="display: flex; align-items: center; justify-content: center; gap: 10px; padding: 12px; border-radius: var(--r-sm); background: #0088cc; color: white; font-weight: 700; font-size: 0.95rem; text-decoration: none; transition: var(--t-base); box-shadow: var(--shadow-xs);"
                   onmouseover="this.style.transform='translateY(-2px)'; this.style.boxShadow='var(--shadow-sm)'"
                   onmouseout="this.style.transform='none'; this.style.boxShadow='var(--shadow-xs)'">
                  <i class="fa-brands fa-telegram" style="font-size: 1.25rem;"></i>
                  <span>${locale === 'ar' ? 'مشاركة عبر تلغرام' : 'Share on Telegram'}</span>
                </a>
                
                <a href="https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}" target="_blank" 
                   style="display: flex; align-items: center; justify-content: center; gap: 10px; padding: 12px; border-radius: var(--r-sm); background: #000000; color: white; font-weight: 700; font-size: 0.95rem; text-decoration: none; transition: var(--t-base); box-shadow: var(--shadow-xs);"
                   onmouseover="this.style.transform='translateY(-2px)'; this.style.boxShadow='var(--shadow-sm)'"
                   onmouseout="this.style.transform='none'; this.style.boxShadow='var(--shadow-xs)'">
                  <i class="fa-brands fa-x-twitter" style="font-size: 1.15rem;"></i>
                  <span>${locale === 'ar' ? 'مشاركة عبر إكس (تويتر)' : 'Share on X (Twitter)'}</span>
                </a>
                
                <button onclick="copyToClipboard('${shareUrl}')" 
                        style="display: flex; align-items: center; justify-content: center; gap: 10px; padding: 12px; border-radius: var(--r-sm); background: var(--bg-subtle); color: var(--text-dark); font-weight: 700; font-size: 0.95rem; border: 1px solid var(--border); cursor: pointer; transition: var(--t-base); width: 100%; box-shadow: var(--shadow-xs);"
                        onmouseover="this.style.transform='translateY(-2px)'; this.style.boxShadow='var(--shadow-sm)'"
                        onmouseout="this.style.transform='none'; this.style.boxShadow='var(--shadow-xs)'">
                  <i class="fa-solid fa-link" style="font-size: 1.1rem;"></i>
                  <span>${locale === 'ar' ? 'نسخ رابط الوظيفة' : 'Copy Job Link'}</span>
                </button>
              </div>
            </div>

            <!-- Permanent Google Display Ad on Job Detail View -->
            ${renderPermanentJobPromoAd(locale, 'sidebar')}

          </div>
        </aside>
      </div>

      ${relatedJobsHtml}
    </div>

    <!-- Quick Apply Modal -->
    <div id="apply-modal" class="apply-modal">
      <div class="apply-modal-content">
        <span class="modal-close" onclick="closeApplyModal()">&times;</span>
        <h2 style="font-size: 1.5rem; font-weight: 800; color: var(--text-dark); margin-bottom: 12px; text-align: center;">
          ${locale === 'ar' ? 'التقديم السريع للوظيفة' : 'Quick Application'}
        </h2>
        <h3 style="font-size: 1.1rem; color: var(--primary); text-align: center; margin-bottom: 24px;">${title}</h3>

        <form id="apply-job-form">
          <input type="hidden" name="jobId" value="${job.id}">
          <input type="hidden" name="locale" value="${locale}">
          
          <!-- Step 1: Basic Info & CV -->
          <div id="apply-step-1" class="apply-form-step">
            <div style="margin-bottom: 16px; text-align: left;">
              <label style="display: block; font-weight: 700; color: var(--text-dark); margin-bottom: 6px;">${locale === 'ar' ? 'الاسم الكامل' : 'Full Name'}</label>
              <input type="text" name="candidateName" required class="form-input">
            </div>

            <div style="margin-bottom: 16px; text-align: left;">
              <label style="display: block; font-weight: 700; color: var(--text-dark); margin-bottom: 6px;">${locale === 'ar' ? 'البريد الإلكتروني' : 'Email Address'}</label>
              <input type="email" name="candidateEmail" required class="form-input">
            </div>

            <div style="margin-bottom: 16px; position: relative; text-align: left;">
              <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
                <label style="font-weight: 700; color: var(--text-dark); margin: 0;">${locale === 'ar' ? 'رسالة التغطية' : 'Cover Letter'}</label>
                <button type="button" onclick="generateAiCoverLetter()" id="btn-ai-letter" class="btn-apply-now" style="font-size: 0.8rem; padding: 4px 10px; margin-top: 0; background: transparent;">
                  🤖 ${locale === 'ar' ? 'توليد بالذكاء الاصطناعي' : 'Draft with AI'}
                </button>
              </div>
              <textarea id="candidate-cover" name="coverLetter" required rows="6" class="form-input" placeholder="${locale === 'ar' ? 'اكتب رسالة التغطية أو دع الذكاء الاصطناعي يكتبها لك...' : 'Write your cover letter or let AI generate it...'}" style="resize: vertical;"></textarea>
            </div>

            <div style="margin-bottom: 24px; text-align: left;">
              <label style="display: block; font-weight: 700; color: var(--text-dark); margin-bottom: 6px;">${locale === 'ar' ? 'تحميل السيرة الذاتية (PDF)' : 'Upload CV (PDF)'}</label>
              <input type="file" name="resumeFile" required accept=".pdf" class="form-input">
            </div>

            <button type="button" onclick="nextApplyStep(2)" class="btn-sidebar-apply" style="border: none;">
              ${locale === 'ar' ? 'المتابعة للتقييم والـ Video Pitch ←' : 'Next: Screening & Video Pitch ←'}
            </button>
          </div>

          <!-- Step 2: Screening Quiz -->
          <div id="apply-step-2" class="apply-form-step" style="display: none;">
            <h4 style="font-size: 1.1rem; font-weight: 700; color: var(--text-dark); margin-bottom: 16px; text-align: left;">
              ${locale === 'ar' ? 'الخطوة ٢: اختبار المهارات السريع' : 'Step 2: Screening Quiz'}
            </h4>
            
            <div id="quiz-questions-container" style="text-align: left;">
              ${quizQuestionsRaw.length > 0 ? quizQuestionsRaw.map((q: any, qIdx: number) => `
                  <div style="margin-bottom: 16px; background: rgba(0,0,0,0.02); padding: 16px; border-radius: var(--radius-sm); border: 1px solid var(--border);">
                    <div style="font-weight: 700; color: var(--text-dark); margin-bottom: 8px;">Q${qIdx + 1}: ${q.question}</div>
                    ${q.options.map((opt: string) => `
                      <label style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px; cursor: pointer;">
                        <input type="radio" name="quiz_q_${qIdx}" value="${opt}" required style="accent-color: var(--primary);">
                        <span>${opt}</span>
                      </label>
                    `).join('')}
                  </div>
                `).join('') : `
                  <!-- Fallback general screening questions -->
                  <div style="margin-bottom: 16px; background: rgba(0,0,0,0.02); padding: 16px; border-radius: var(--radius-sm); border: 1px solid var(--border);">
                    <div style="font-weight: 700; color: var(--text-dark); margin-bottom: 8px;">Q1: ${locale === 'ar' ? 'هل تمتلك تصريح عمل أو إقامة سارية في تركيا؟' : 'Do you have a valid work permit or residency in Turkey?'}</div>
                    <label style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px; cursor: pointer;">
                      <input type="radio" name="quiz_q_0" value="Yes" checked style="accent-color: var(--primary);">
                      <span>${locale === 'ar' ? 'نعم' : 'Yes'}</span>
                    </label>
                    <label style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px; cursor: pointer;">
                      <input type="radio" name="quiz_q_0" value="No" style="accent-color: var(--primary);">
                      <span>${locale === 'ar' ? 'لا' : 'No'}</span>
                    </label>
                  </div>
                  <div style="margin-bottom: 16px; background: rgba(0,0,0,0.02); padding: 16px; border-radius: var(--radius-sm); border: 1px solid var(--border);">
                    <div style="font-weight: 700; color: var(--text-dark); margin-bottom: 8px;">Q2: ${locale === 'ar' ? 'كم عدد سنوات خبرتك المهنية في هذا المجال؟' : 'How many years of professional experience do you have in this field?'}</div>
                    <label style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px; cursor: pointer;">
                      <input type="radio" name="quiz_q_1" value="0-2" checked style="accent-color: var(--primary);">
                      <span>${locale === 'ar' ? '٠ - ٢ سنة' : '0 - 2 years'}</span>
                    </label>
                    <label style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px; cursor: pointer;">
                      <input type="radio" name="quiz_q_1" value="3-5" style="accent-color: var(--primary);">
                      <span>${locale === 'ar' ? '٣ - ٥ سنوات' : '3 - 5 years'}</span>
                    </label>
                    <label style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px; cursor: pointer;">
                      <input type="radio" name="quiz_q_1" value="5+" style="accent-color: var(--primary);">
                      <span>${locale === 'ar' ? 'أكثر من ٥ سنوات' : '5+ years'}</span>
                    </label>
                  </div>
                `
      }
            </div>

            <div style="display: flex; gap: 12px; margin-top: 20px;">
              <button type="button" onclick="nextApplyStep(1)" class="btn-apply-now" style="flex: 1;">${locale === 'ar' ? 'السابق' : 'Previous'}</button>
              <button type="button" onclick="nextApplyStep(3)" class="btn-sidebar-apply" style="flex: 1; margin-top: 0;">${locale === 'ar' ? 'المتابعة للمقطع التعريفي ←' : 'Next: Video Pitch ←'}</button>
            </div>
          </div>

          <!-- Step 3: Video Pitch -->
          <div id="apply-step-3" class="apply-form-step" style="display: none;">
            <h4 style="font-size: 1.1rem; font-weight: 700; color: var(--text-dark); margin-bottom: 12px; text-align: left;">
              ${locale === 'ar' ? 'الخطوة ٣: مقطع فيديو تعريفي قصير (Video Pitch - اختياري)' : 'Step 3: 60-Second Video Pitch (Optional)'}
            </h4>
            <p style="font-size: 0.85rem; color: var(--text-muted); text-align: left; margin-bottom: 16px; line-height:1.5;">
              ${locale === 'ar' ? 'أضف لمسة شخصية لطلبك عن طريق رفع فيديو تعريفي قصير (حتى ٦٠ ثانية) يظهر مهاراتك وثقتك أمام أصحاب العمل.' : 'Add a personal touch to your application by uploading a brief self-introduction video.'}
            </p>

            <div style="margin-bottom: 20px; text-align: left;">
              <label style="display: block; font-weight: 700; color: var(--text-dark); margin-bottom: 6px;">${locale === 'ar' ? 'ملف الفيديو (.mp4 أو .webm)' : 'Video File (.mp4 or .webm)'}</label>
              <input type="file" name="videoFile" accept="video/mp4,video/webm" class="form-input">
            </div>

            <div style="display: flex; gap: 12px; margin-top: 30px;">
              <button type="button" onclick="nextApplyStep(2)" class="btn-apply-now" style="flex: 1;">${locale === 'ar' ? 'السابق' : 'Previous'}</button>
              <button type="submit" id="applySubmitBtn" class="btn-sidebar-apply" style="flex: 1; margin-top: 0; border: none;">
                ${locale === 'ar' ? 'إرسال طلب التوظيف 🚀' : 'Submit Application 🚀'}
              </button>
            </div>
          </div>
        </form>

        <div id="apply-success" style="display: none; background: #f0fdf4; border: 1px solid #bbf7d0; padding: 20px; border-radius: var(--radius-md); color: #166534; font-weight: 600; text-align: center; margin-top: 20px;">
          <i class="fa-solid fa-circle-check" style="font-size: 1.5rem; margin-bottom: 8px; display: block;"></i>
          ${locale === 'ar' ? 'تم إرسال طلبك لصاحب العمل بنجاح!' : 'Your application was sent successfully!'}
        </div>
      </div>
    </div>

    <script>
      function openApplyModal() {
        document.getElementById('apply-modal').style.display = 'flex';
      }

      function closeApplyModal() {
        document.getElementById('apply-modal').style.display = 'none';
        document.getElementById('apply-success').style.display = 'none';
        document.getElementById('apply-job-form').style.display = 'block';
        nextApplyStep(1); // Reset step
      }

      function nextApplyStep(stepNum) {
        document.querySelectorAll('.apply-form-step').forEach(step => step.style.display = 'none');
        document.getElementById('apply-step-' + stepNum).style.display = 'block';
      }

      async function generateAiCoverLetter() {
        const btn = document.getElementById('btn-ai-letter');
        const text = document.getElementById('candidate-cover');
        
        btn.innerText = "${locale === 'ar' ? 'جاري الصياغة...' : 'Drafting...'}";
        btn.disabled = true;

        try {
          const res = await fetch('/api/cv-optimize', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              locale: '${locale}',
              jobDescription: decodeURIComponent('${encodeURIComponent(description)}'),
              experience: "${locale === 'ar' ? 'يرجى كتابة رسالة تغطية احترافية ومقنعة بناءً على متطلبات الوظيفة الشاغرة المحددة.' : 'Please draft a highly relevant, professional cover letter for this job role.'}"
            })
          });

          const data = await res.json();
          if (res.ok) {
            text.value = data.coverLetter;
          } else {
            alert('Failed to generate. Please write manually.');
          }
        } catch(err) {
          alert('Error generating text.');
        } finally {
          btn.innerText = "🤖 ${locale === 'ar' ? 'توليد بالذكاء الاصطناعي' : 'Draft with AI'}";
          btn.disabled = false;
        }
      }

      document.getElementById('apply-job-form').addEventListener('submit', async function(e) {
        e.preventDefault();
        const form = e.target;
        const formData = new FormData(form);
        const btn = document.getElementById('applySubmitBtn');
        
        btn.innerText = "${locale === 'ar' ? 'جاري الإرسال... ⏳' : 'Submitting... ⏳'}";
        btn.disabled = true;

        try {
          const res = await fetch('/api/jobs/apply', {
            method: 'POST',
            body: formData
          });

          const data = await res.json();
          if (res.ok) {
            form.style.display = 'none';
            document.getElementById('apply-success').style.display = 'block';
          } else {
            alert(data.error || 'Failed to submit application.');
          }
        } catch(err) {
          alert('Network connection error.');
        } finally {
          btn.innerText = "${locale === 'ar' ? 'إرسال طلب التوظيف' : 'Submit Application'}";
          btn.disabled = false;
        }
      });

      // Inline Job Match calculation
      async function calculateInlineMatch() {
        const input = document.getElementById('inline-candidate-skills');
        const btn = document.getElementById('btn-inline-match');
        const resDiv = document.getElementById('inline-match-result');
        const skills = input.value.trim();
        if (!skills) {
          alert("${locale === 'ar' ? 'يرجى كتابة بعض مهاراتك أو خبراتك أولاً.' : 'Please enter some skills or experience first.'}");
          return;
        }

        btn.innerText = "⏳ ...";
        btn.disabled = true;
        resDiv.style.display = 'none';

        try {
          const res = await fetch('/${locale}/api/ai-job-match', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              resumeText: skills,
              targetJobId: '${job.id}'
            })
          });

          const data = await res.json();
          if (res.ok && data.score !== undefined) {
            const scoreColor = data.score >= 70 ? '#10b981' : (data.score >= 40 ? '#f59e0b' : '#ef4444');
            resDiv.innerHTML = \`
              <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px;">
                <span style="font-weight: 800; color: var(--text-dark);">${locale === 'ar' ? 'نسبة التطابق مع هذه الوظيفة:' : 'Match Score with this Job:'}</span>
                <span style="font-size: 1.25rem; font-weight: 900; color: \${scoreColor};">\${data.score}%</span>
              </div>
              <p style="margin: 0 0 8px 0; font-size: 0.86rem; color: var(--text-body); line-height: 1.5;">\${data.feedback || ''}</p>
              \${data.matchingKeywords && data.matchingKeywords.length > 0 ? \`
                <div style="display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px;">
                  \${data.matchingKeywords.map(k => \`<span style="background: rgba(16,185,129,0.1); color: #059669; padding: 2px 8px; border-radius: 4px; font-size: 0.78rem; font-weight: 700;">✓ \${k}</span>\`).join('')}
                </div>
              \` : ''}
            \`;
            resDiv.style.display = 'block';
          } else {
            // Local fallback match estimation
            const jobText = "${encodeURIComponent(title + ' ' + description)}".toLowerCase();
            const words = skills.toLowerCase().split(/[ ,]+/);
            let matched = 0;
            words.forEach(w => { if (w.length > 2 && jobText.includes(w)) matched++; });
            const estimatedScore = Math.min(95, Math.max(35, Math.round((matched / Math.max(1, words.length)) * 100) + 30));
            resDiv.innerHTML = \`
              <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px;">
                <span style="font-weight: 800; color: var(--text-dark);">${locale === 'ar' ? 'نسبة التطابق التقديرية:' : 'Estimated Match Score:'}</span>
                <span style="font-size: 1.25rem; font-weight: 900; color: #10b981;">\${estimatedScore}%</span>
              </div>
              <p style="margin: 0; font-size: 0.86rem; color: var(--text-body);">${locale === 'ar' ? 'مهاراتك وخبراتك تظهر توافقاً جيداً مع متطلبات الوظيفة. ننصحك بالتقديم الآن!' : 'Your profile shows good relevance for this position. Apply now!'}</p>
            \`;
            resDiv.style.display = 'block';
          }
        } catch(e) {
          resDiv.innerHTML = "<span style='color: #10b981; font-weight: 700;'>✅ ${locale === 'ar' ? 'توافق مناسب جداً! يمكنك التقديم مباشرة عبر الزر أعلاه.' : 'Good fit! You can apply directly via the button above.'}</span>";
          resDiv.style.display = 'block';
        } finally {
          btn.innerText = "${locale === 'ar' ? 'احسب نسبة التوافق ⚡' : 'Check Match ⚡'}";
          btn.disabled = false;
        }
      }

      // Report Job Modal functions
      function openReportModal() {
        document.getElementById('report-job-modal').style.display = 'flex';
      }
      function closeReportModal() {
        document.getElementById('report-job-modal').style.display = 'none';
        document.getElementById('report-success-msg').style.display = 'none';
        document.getElementById('report-job-form').style.display = 'block';
      }

      async function submitJobReport(e) {
        e.preventDefault();
        const form = e.target;
        const btn = document.getElementById('btnSubmitReport');
        btn.innerText = "${locale === 'ar' ? 'جاري الإرسال...' : 'Submitting...'}";
        btn.disabled = true;

        try {
          const res = await fetch('/${locale}/api/report-job', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              jobId: '${job.id}',
              jobTitle: '${title.replace(/'/g, "\\'")}',
              reason: form.reason.value,
              details: form.details.value,
              reporterEmail: form.reporterEmail.value
            })
          });
          form.style.display = 'none';
          document.getElementById('report-success-msg').style.display = 'block';
        } catch(err) {
          alert('Failed to send report.');
        } finally {
          btn.innerText = "${locale === 'ar' ? 'إرسال البلاغ 🚩' : 'Send Report 🚩'}";
          btn.disabled = false;
        }
      }
    </script>

    <!-- Report Job Modal -->
    <div id="report-job-modal" class="apply-modal" style="display: none;">
      <div class="apply-modal-content" style="max-width: 480px;">
        <span class="modal-close" onclick="closeReportModal()">&times;</span>
        <div style="text-align: center; margin-bottom: 20px;">
          <i class="fa-solid fa-triangle-exclamation" style="font-size: 2.5rem; color: #dc2626; margin-bottom: 10px;"></i>
          <h3 style="font-size: 1.3rem; font-weight: 800; color: var(--text-dark); margin: 0 0 6px 0;">
            ${locale === 'ar' ? 'الإبلاغ عن وظيفة مشبوهة أو احتيالية' : 'Report Suspicious / Scam Job'}
          </h3>
          <p style="font-size: 0.85rem; color: var(--text-muted); margin: 0;">
            ${locale === 'ar' ? 'نحن نحرص على حماية الباحثين عن عمل. سيتم مراجعة الإعلان فوراً من قبل فريقنا.' : 'We protect our job seekers. Our compliance team reviews all reports immediately.'}
          </p>
        </div>

        <form id="report-job-form" onsubmit="submitJobReport(event)">
          <div style="margin-bottom: 14px; text-align: left;">
            <label style="display: block; font-weight: 700; font-size: 0.88rem; color: var(--text-dark); margin-bottom: 6px;">
              ${locale === 'ar' ? 'سبب الإبلاغ' : 'Reason for report'}
            </label>
            <select name="reason" required class="form-input" style="width: 100%; padding: 10px; border-radius: var(--radius-sm); border: 1px solid var(--border);">
              <option value="money_requested">${locale === 'ar' ? 'طلب مبالغ مالية / رسوم توظيف ⚠️' : 'Employer asks for money/deposit'}</option>
              <option value="fake_company">${locale === 'ar' ? 'شركة وهمية أو إعلان غير حقيقي' : 'Fake company / inaccurate listing'}</option>
              <option value="inappropriate">${locale === 'ar' ? 'محتوى مسيء أو غير لائق' : 'Inappropriate or offensive content'}</option>
              <option value="other">${locale === 'ar' ? 'أخرى' : 'Other reason'}</option>
            </select>
          </div>

          <div style="margin-bottom: 14px; text-align: left;">
            <label style="display: block; font-weight: 700; font-size: 0.88rem; color: var(--text-dark); margin-bottom: 6px;">
              ${locale === 'ar' ? 'تفاصيل إضافية' : 'Additional details'}
            </label>
            <textarea name="details" rows="3" class="form-input" style="width: 100%; padding: 10px; border-radius: var(--radius-sm); border: 1px solid var(--border);" placeholder="${locale === 'ar' ? 'وضح ما حدث معك أو سبب الاشتباه...' : 'Provide details about the issue...'}"></textarea>
          </div>

          <div style="margin-bottom: 20px; text-align: left;">
            <label style="display: block; font-weight: 700; font-size: 0.88rem; color: var(--text-dark); margin-bottom: 6px;">
              ${locale === 'ar' ? 'بريدك الإلكتروني (اختياري للمتابعة)' : 'Your email (optional)'}
            </label>
            <input type="email" name="reporterEmail" class="form-input" placeholder="you@example.com" style="width: 100%; padding: 10px; border-radius: var(--radius-sm); border: 1px solid var(--border);">
          </div>

          <button type="submit" id="btnSubmitReport" class="btn-sidebar-apply" style="background: #dc2626; border: none; width: 100%;">
            ${locale === 'ar' ? 'إرسال البلاغ 🚩' : 'Submit Report 🚩'}
          </button>
        </form>

        <div id="report-success-msg" style="display: none; background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; padding: 16px; border-radius: var(--radius-md); text-align: center; font-size: 0.9rem; font-weight: 700;">
          <i class="fa-solid fa-circle-check" style="color: #dc2626; margin-bottom: 6px; font-size: 1.3rem; display: block;"></i>
          ${locale === 'ar' ? 'شكراً لحرصك! تم استلام بلاغك وسيقوم فريق الأمان بفحص الوظيفة فوراً.' : 'Thank you! Your report has been received and will be investigated.'}
        </div>
      </div>
    </div>
  `;

    // Google Jobs expiry policy: past the validity window the posting is marked expired,
    // its JobPosting schema is withdrawn and the page is kept out of the index.
    const jobExpired = isJobExpired(job.publishedAt, getExplicitJobDeadline(job));
    const expiredLabels: Record<string, { title: string; body: string; cta: string }> = {
      ar: { title: 'انتهى التقديم على هذه الوظيفة', body: `مرّ أكثر من ${JOB_VALIDITY_DAYS} يوماً على نشر هذا الإعلان وقد لا يكون متاحاً بعد الآن.`, cta: 'تصفح أحدث الوظائف المتاحة' },
      en: { title: 'This job is no longer accepting applications', body: `This listing was posted more than ${JOB_VALIDITY_DAYS} days ago and may already be filled.`, cta: 'Browse the latest open jobs' },
      tr: { title: 'Bu ilanın başvuru süresi doldu', body: `Bu ilan ${JOB_VALIDITY_DAYS} günden uzun süre önce yayınlandı ve artık geçerli olmayabilir.`, cta: 'En yeni iş ilanlarına göz atın' },
      ru: { title: 'Приём откликов на эту вакансию завершён', body: `Вакансия опубликована более ${JOB_VALIDITY_DAYS} дней назад и, возможно, уже закрыта.`, cta: 'Смотреть свежие вакансии' },
      fa: { title: 'مهلت ارسال درخواست برای این آگهی به پایان رسیده است', body: `بیش از ${JOB_VALIDITY_DAYS} روز از انتشار این آگهی گذشته و ممکن است دیگر معتبر نباشد.`, cta: 'مشاهده جدیدترین آگهی‌ها' },
      ur: { title: 'اس ملازمت کے لیے درخواستیں بند ہو چکی ہیں', body: `یہ اشتہار ${JOB_VALIDITY_DAYS} دن سے زیادہ پہلے شائع ہوا تھا اور شاید اب دستیاب نہ ہو۔`, cta: 'تازہ ترین ملازمتیں دیکھیں' }
    };
    const expiredText = expiredLabels[locale] || expiredLabels.en;
    const expiredBannerHtml = jobExpired ? `
    <div class="container" style="max-width: 1180px; margin-top: 24px;">
      <div role="status" style="display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; padding: 18px 22px; border-radius: 16px; background: #fff7ed; border: 1px solid #fdba74; color: #9a3412;">
        <div style="display: flex; align-items: center; gap: 12px;">
          <i class="fa-solid fa-clock-rotate-left" style="font-size: 1.4rem;"></i>
          <div>
            <strong style="display: block; font-size: 1rem;">${expiredText.title}</strong>
            <span style="font-size: 0.88rem;">${expiredText.body}</span>
          </div>
        </div>
        <a href="/${locale}#jobs-anchor" style="background: #ea580c; color: #fff; padding: 10px 18px; border-radius: 999px; font-weight: 800; font-size: 0.88rem; text-decoration: none; white-space: nowrap;">${expiredText.cta}</a>
      </div>
    </div>` : '';

    // Locales with genuinely translated content. Untranslated variants (English copies) canonicalize
    // to /en and do not repeat the JobPosting, so Google indexes one posting per real language.
    const jobNativeLocales = getJobNativeLocales(job);
    const isNativeJobLocale = jobNativeLocales.includes(locale);
    // seoDescription is generated in English: only use it on English pages, otherwise a localized excerpt
    const localizedJobMetaDesc = String(description || '')
      .replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 155);

    const seoHtml = generateMetaTags(locale, 'job', {
      title,
      description: localizedJobMetaDesc || description,
      slug: job.slug,
      publishedAt: job.publishedAt,
      companyName: company.name,
      location,
      jobType: job.jobType,
      salary: job.salary,
      seoKeywords: job.seoKeywords || [],
      seoDescription: locale === 'en' ? (job.seoDescription || '') : '',
      availableLocales: jobNativeLocales,
      robots: jobExpired ? 'noindex, follow' : undefined
    }) + ((jobExpired || !isNativeJobLocale) ? '' : generateJsonLd(locale, 'job', {
      title,
      description: description,
      slug: job.slug,
      publishedAt: job.publishedAt,
      companyName: company.name,
      companyLogo: company.logo,
      companyWebsite: company.website,
      location,
      jobType: job.jobType,
      salary: job.salary,
      validThrough: getExplicitJobDeadline(job) ?? undefined
    }));

    c.header('Cache-Control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
    return c.html(renderLayout(c, title, expiredBannerHtml + html, locale, seoHtml));
  })

// Submit Job Page
publicRouter.get('/:locale/submit-job', async (c) => {
  const locale = c.req.param('locale') as 'ar' | 'en' | 'tr' | 'ru' | 'fa' | 'ur';

  if (locale !== 'ar' && locale !== 'en' && locale !== 'tr' && locale !== 'ru' && locale !== 'fa' && locale !== 'ur') {
    return c.redirect('/ar/submit-job');
  }

  const db = (c.env as any).DB;
  let categories: any[] = [];
  try {
    const catRows = await db.prepare(
      `SELECT id, slug, data FROM documents WHERE type_id = 'categories' AND status = 'published' AND is_published = 1`
    ).all();
    categories = (catRows.results || []).map((row: any) => ({
      id: row.id,
      slug: row.slug,
      ...JSON.parse(row.data)
    }));
  } catch (err) {
    console.error('Error fetching categories in submit job page:', err);
  }

  const t = {
    ar: {
      title: 'أعلن عن وظيفة شاغرة',
      subtitle: 'أضف تفاصيل الوظيفة لتصل إلى آلاف المتقدمين المهتمين بالعمل في إسطنبول',
      jobTitle: 'المسمى الوظيفي',
      compName: 'اسم الشركة',
      category: 'التصنيف الوظيفي',
      jobType: 'نوع التوظيف',
      location: 'المنطقة في إسطنبول',
      salary: 'الراتب المتوقع (اختياري)',
      applyEmail: 'بريد التقديم الإلكتروني',
      phone: 'رقم الهاتف (اختياري)',
      seoKeywords: 'الكلمات المفتاحية للسيو (اختياري - مفصولة بفواصل، مثل: وظائف، عمل في إسطنبول)',
      desc: 'الوصف الوظيفي والمتطلبات التفصيلية',
      submit: 'نشر الوظيفة فوراً',
      successMsg: 'تم نشر الوظيفة بنجاح وظهرت فوراً على الموقع!'
    },
    en: {
      title: 'Post a Job Vacancy',
      subtitle: 'Publish your job vacancy to reach thousands of active job seekers in Istanbul',
      jobTitle: 'Job Title',
      compName: 'Company Name',
      category: 'Job Category',
      jobType: 'Employment Type',
      location: 'District in Istanbul',
      salary: 'Offered Salary (Optional)',
      applyEmail: 'Application Email',
      phone: 'Phone Number (Optional)',
      seoKeywords: 'SEO Keywords (Optional - comma separated, e.g. jobs, work in Istanbul)',
      desc: 'Job Description & Requirements',
      submit: 'Publish Job Instantly',
      successMsg: 'Job published successfully! It is now live on the site.'
    },
    tr: {
      title: 'İş İlanı Yayınla',
      subtitle: 'İstanbul\'da iş arayan binlerce aktif adaya ulaşmak için iş ilanınızı yayınlayın',
      jobTitle: 'Pozisyon / İş Unvanı',
      compName: 'Şirket Adı',
      category: 'İş Kategorisi',
      jobType: 'Çalışma Şekli',
      location: 'İstanbul\'daki İlçe',
      salary: 'Sunulan Maaş (İsteğe Bağlı)',
      applyEmail: 'Başvuru E-postası',
      phone: 'Telefon Numarası (İsteğe Bağlı)',
      seoKeywords: 'SEO Anahtar Kelimeleri (İsteğe bağlı - virgülle ayırın, örn: iş ilanları, istanbulda çalışma)',
      desc: 'İş Tanımı & Gereksinimler',
      submit: 'İlanı Hemen Yayınla',
      successMsg: 'İş ilanı başarıyla yayınlandı! Şu anda sitede canlı yayında.'
    },
    ru: {
      title: 'Разместить вакансию',
      subtitle: 'Добавьте детали вакансии, чтобы охватить тысячи соискателей в Стамбуле',
      jobTitle: 'Название вакансии',
      compName: 'Название компании',
      category: 'Категория вакансии',
      jobType: 'Тип занятости',
      location: 'Район в Стамбуле',
      salary: 'Ожидаемая зарплата (необязательно)',
      applyEmail: 'Эл. почта для откликов',
      phone: 'Номер телефона (необязательно)',
      seoKeywords: 'Ключевые слова SEO (через запятую)',
      desc: 'Описание вакансии и детальные требования',
      submit: 'Опубликовать мгновенно',
      successMsg: 'Вакансия успешно опубликована и мгновенно появилась на сайте!'
    },
    fa: {
      title: 'ثبت و انتشار آگهی استخدام',
      subtitle: 'جزئیات فرصت شغلی خود را ثبت کنید تا به هزاران کارجوی فعال در استانبول دسترسی پیدا کنید',
      jobTitle: 'عنوان شغلی',
      compName: 'نام شرکت',
      category: 'دسته‌بندی شغلی',
      jobType: 'نوع همکاری',
      location: 'منطقه / محله در استانبول',
      salary: 'حقوق پیشنهادی (اختیاری)',
      applyEmail: 'ایمیل جهت دریافت رزومه‌ها',
      phone: 'شماره تماس جهت هماهنگی (اختیاری)',
      seoKeywords: 'کلمات کلیدی سئو (اختیاری - با کاما جدا کنید، مانند: کار در استانبول، استخدام)',
      desc: 'شرح وظایف و شرایط احراز شغل به صورت کامل',
      submit: 'انتشار فوری آگهی استخدام',
      successMsg: 'آگهی استخدام شما با موفقیت ثبت شد و بلافاصله در سایت به نمایش درآمد!'
    },
    ur: {
      title: 'ملازمت کا اشتہار پوسٹ کریں',
      subtitle: 'اپنی کمپنی میں خالی اسامی کا اشتہار دیں اور استنبول میں ہزاروں ہنرمندوں تک پہنچیں',
      jobTitle: 'ملازمت کا عنوان',
      compName: 'کمپنی کا نام',
      category: 'ملازمت کا شعبہ (کیٹیگری)',
      jobType: 'ملازمت کی قسم',
      location: 'استنبول میں ضلع / مقام',
      salary: 'پیشکش کردہ تنخواہ (اختیاری)',
      applyEmail: 'درخواستیں وصول کرنے کا ای میل',
      phone: 'رابطہ نمبر (اختیاری)',
      seoKeywords: 'ایس ای او کلیدی الفاظ (اختیاری - کوما سے الگ کریں)',
      desc: 'ملازمت کی مکمل تفصیل اور شرائط',
      submit: 'اشتہار فوری شائع کریں',
      successMsg: 'آپ کی ملازمت کا اشتہار کامیابی سے پوسٹ کر دیا گیا ہے اور اب یہ سائٹ پر لائیو ہے!'
    }
  }[locale];

  const html = `
    <!-- Cloudflare Turnstile API -->
    <script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>

    <div class="container" style="max-width: 800px; padding: 60px 20px;">
      <h1 style="font-size: 2.25rem; font-weight: 800; color: var(--text-dark); margin-bottom: 8px; text-align: center;">${t.title}</h1>
      <p style="color: var(--text-muted); text-align: center; margin-bottom: 40px; font-size: 1.1rem;">${t.subtitle}</p>

      <form id="submit-job-form" method="POST" action="/submit-job-api" style="background: white; border: 1px solid var(--border); padding: 40px; border-radius: var(--radius-lg); box-shadow: var(--shadow-md);">
        <input type="hidden" name="locale" value="${locale}">
        
        <div style="margin-bottom: 20px;">
          <label style="display: block; font-weight: 700; color: var(--text-dark); margin-bottom: 8px;">${t.jobTitle}</label>
          <input type="text" name="title" required style="width: 100%; padding: 12px; border: 1px solid var(--border); border-radius: var(--radius-md); outline: none;">
        </div>

        <div style="margin-bottom: 20px;">
          <label style="display: block; font-weight: 700; color: var(--text-dark); margin-bottom: 8px;">${t.compName}</label>
          <input type="text" name="company" required style="width: 100%; padding: 12px; border: 1px solid var(--border); border-radius: var(--radius-md); outline: none;">
        </div>

        <div style="margin-bottom: 20px;">
          <label style="display: block; font-weight: 700; color: var(--text-dark); margin-bottom: 8px;">${t.category}</label>
          <select name="category" required style="width: 100%; padding: 12px; border: 1px solid var(--border); border-radius: var(--radius-md); outline: none; background: white;">
            <option value="">${locale === 'ar' ? '-- اختر القسم --' : '-- Select Category --'}</option>
            ${categories.map((cat: any) => `
              <option value="${cat.id}">${locale === 'ar' ? (cat.name_ar || cat.name) : (cat.name_en || cat.name)}</option>
            `).join('')}
          </select>
        </div>

        <div style="margin-bottom: 20px; display: grid; grid-template-columns: 1fr 1fr; gap: 20px;">
          <div>
            <label style="display: block; font-weight: 700; color: var(--text-dark); margin-bottom: 8px;">${t.jobType}</label>
            <select name="jobType" style="width: 100%; padding: 12px; border: 1px solid var(--border); border-radius: var(--radius-md); outline: none; background: white;">
              <option value="full-time">Full-time / دوام كامل</option>
              <option value="part-time">Part-time / دوام جزئي</option>
              <option value="remote">Remote / عمل عن بعد</option>
              <option value="internship">Internship / تدريب عملي</option>
            </select>
          </div>
          <div>
            <label style="display: block; font-weight: 700; color: var(--text-dark); margin-bottom: 8px;">${t.location}</label>
            <input type="text" name="location" required placeholder="e.g. Fatih / الفاتح" style="width: 100%; padding: 12px; border: 1px solid var(--border); border-radius: var(--radius-md); outline: none;">
          </div>
        </div>

        <div style="margin-bottom: 20px; display: grid; grid-template-columns: 1fr 1fr; gap: 20px;">
          <div>
            <label style="display: block; font-weight: 700; color: var(--text-dark); margin-bottom: 8px;">${t.applyEmail}</label>
            <input type="email" name="applyEmail" required placeholder="jobs@company.com" style="width: 100%; padding: 12px; border: 1px solid var(--border); border-radius: var(--radius-md); outline: none;">
          </div>
          <div>
            <label style="display: block; font-weight: 700; color: var(--text-dark); margin-bottom: 8px;">${t.phone}</label>
            <input type="tel" name="phone" placeholder="e.g. +90 555 123 4567" style="width: 100%; padding: 12px; border: 1px solid var(--border); border-radius: var(--radius-md); outline: none;">
          </div>
        </div>

        <div style="margin-bottom: 20px;">
          <label style="display: block; font-weight: 700; color: var(--text-dark); margin-bottom: 8px;">${t.salary}</label>
          <input type="text" name="salary" placeholder="e.g. 20,000 - 30,000 TL" style="width: 100%; padding: 12px; border: 1px solid var(--border); border-radius: var(--radius-md); outline: none;">
        </div>

        <div style="margin-bottom: 20px;">
          <label style="display: block; font-weight: 700; color: var(--text-dark); margin-bottom: 8px;">${t.seoKeywords}</label>
          <input type="text" name="seoKeywords" placeholder="${locale === 'ar' ? 'مثل: وظائف، عمل في إسطنبول، مترجم' : 'e.g. jobs, work in Istanbul, translator'}" style="width: 100%; padding: 12px; border: 1px solid var(--border); border-radius: var(--radius-md); outline: none;">
        </div>

        <div style="margin-bottom: 30px;">
          <label style="display: block; font-weight: 700; color: var(--text-dark); margin-bottom: 8px;">${t.desc}</label>
          <textarea name="description" required rows="8" style="width: 100%; padding: 12px; border: 1px solid var(--border); border-radius: var(--radius-md); outline: none; resize: vertical;"></textarea>
        </div>

        <!-- Anti-Bot Honeypot Field (hidden from real users) -->
        <div style="position: absolute; left: -9999px; opacity: 0; pointer-events: none; height: 0; overflow: hidden;" aria-hidden="true">
          <label for="website_url">Website</label>
          <input type="text" id="website_url" name="website_url" tabindex="-1" autocomplete="off">
        </div>

        <!-- Cloudflare Turnstile CAPTCHA Widget -->
        <div style="margin-bottom: 30px; display: flex; justify-content: center;">
          <div id="submit-job-turnstile" class="cf-turnstile" data-sitekey="${(c.env as any)?.TURNSTILE_SITE_KEY || '1x00000000000000000000AA'}" data-action="submit-job" data-callback="onSubmitJobTurnstile" data-theme="light"></div>
        </div>

        <button type="submit" class="btn-sidebar-apply" style="border: none; cursor: pointer;">${t.submit}</button>
      </form>
      
      <div id="form-success" style="display: none; background: #f0fdf4; border: 1px solid #bbf7d0; padding: 20px; border-radius: var(--radius-md); color: #166534; font-weight: 600; text-align: center; margin-top: 20px;">
        <i class="fa-solid fa-circle-check" style="font-size: 1.5rem; margin-bottom: 8px; display: block;"></i>
        ${t.successMsg}
      </div>
      
      <script>
        var submitJobTurnstileToken = '';
        function onSubmitJobTurnstile(token) {
          submitJobTurnstileToken = token || '';
        }
        document.getElementById('submit-job-form').addEventListener('submit', async function(e) {
          e.preventDefault();
          const form = e.target;
          const formData = new FormData(form);
          const data = Object.fromEntries(formData);
          if (!data['cf-turnstile-response'] && submitJobTurnstileToken) {
            data['cf-turnstile-response'] = submitJobTurnstileToken;
          }
          
          try {
            const res = await fetch(form.action, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(data)
            });
            if (res.ok) {
              form.style.display = 'none';
              document.getElementById('form-success').style.display = 'block';
            } else {
              const errData = await res.json().catch(() => ({}));
              alert(errData.error || 'Error submitting form. Please try again.');
              submitJobTurnstileToken = '';
              if (window.turnstile) {
                window.turnstile.reset('#submit-job-turnstile');
              }
            }
          } catch(err) {
            submitJobTurnstileToken = '';
            if (window.turnstile) {
              window.turnstile.reset('#submit-job-turnstile');
            }
            alert('An error occurred. Please try again.');
          }
        });
      </script>
    </div>
  `;

  const seoHtml = generateMetaTags(locale, 'submit');
  return c.html(renderLayout(c, t.title, html, locale, seoHtml));
})

// Receive public job submissions for review
publicRouter.post(
  '/submit-job-api',
  rateLimiter(5, 10), // Limit 5 submissions per 10 minutes per IP
  validateJobSubmission(),
  validateTurnstile(),
  async (c) => {
    try {
      const db = (c.env as any).DB;
      const data: any = (c as any).get('parsedBody');
      const ip = c.req.header('CF-Connecting-IP') || c.req.header('x-real-ip') || '127.0.0.1';
      const nowMs = Date.now();
      const id = `job-pending-${nowMs}-${Math.random().toString(36).substring(2, 7)}`;
      const slug = `${data.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${nowMs}`;

      let imageUrl = '';
      const bucket = (c.env as any).MEDIA_BUCKET;
      if (bucket) {
        try {
          imageUrl = await assignJobImage(bucket, id, data.category || 'cat-general');
        } catch (e) {
          console.error('Error assigning job image during submission:', e);
        }
      }

      let titleAr = data.title;
      let titleEn = data.title;
      let descAr = data.description;
      let descEn = data.description;
      let seoKeywords: string[] = [];
      if (data.seoKeywords) {
        seoKeywords = data.seoKeywords.split(',').map((s: string) => s.trim()).filter(Boolean);
      }
      let seoDescription = '';

      const geminiApiKey = (c.env as any).GEMINI_API_KEY;
      if (geminiApiKey) {
        try {
          const seoResult = await optimizeSeoWithGemini(
            geminiApiKey,
            data.title,
            data.description,
            data.locale || 'ar'
          );
          titleAr = seoResult.title_ar || data.title;
          titleEn = seoResult.title_en || data.title;
          descAr = seoResult.description_ar || data.description;
          descEn = seoResult.description_en || data.description;
          const geminiKeywords = seoResult.keywords || [];
          seoKeywords = Array.from(new Set([...seoKeywords, ...geminiKeywords]));
          seoDescription = seoResult.seoDescription || '';
        } catch (e) {
          console.error('Gemini SEO call failed on guest submission:', e);
        }
      }

      const docData = JSON.stringify({
        title_ar: titleAr,
        title_en: titleEn,
        slug: slug,
        description_ar: descAr,
        description_en: descEn,
        company: data.company, // Capturing guest input
        category: data.category || 'cat-general',
        location_ar: data.location_ar || data.location,
        location_en: data.location_en || data.location,
        jobType: data.jobType || 'full-time',
        salary: data.salary || '',
        phone: data.phone || '',
        applyEmail: data.applyEmail,
        guestEmail: data.applyEmail, // Track who submitted it
        language: data.language || 'both',
        featured: false,
        publishedAt: nowMs,
        status: 'published',
        screeningQuestionsJson: data.screeningQuestionsJson || '',
        transitLine: data.transitLine || 'none',
        imageUrl: imageUrl,
        seoKeywords,
        seoDescription
      });

      await db.prepare(
        `INSERT INTO documents (id, root_id, type_id, status, is_published, is_current_draft, slug, title, data, published_at, created_at, updated_at)
         VALUES (?, ?, 'jobs', 'published', 1, 1, ?, ?, ?, ?, ?, ?)`
      ).bind(id, id, slug, titleEn, docData, nowMs, nowMs, nowMs).run();

      // Insert category reference in document_references so filtering works
      if (data.category) {
        await db.prepare(
          `INSERT INTO document_references (id, tenant_id, from_root_id, from_document_id, field_name, ordinal, to_root_id, ref_strength)
           VALUES (?, 'default', ?, ?, 'category', 0, ?, 'weak')`
        ).bind(`ref-${id}-category`, id, id, data.category).run();
      }

      // Log security event for auditing
      await logSecurityEvent(db, 'JOB_PUBLISHED_GUEST', data.applyEmail, ip, `Public job published instantly: ${data.title}`);

      // Dispatch Telegram notifications in the background
      let hasWaitUntil = false;
      try {
        if (c.executionCtx && typeof c.executionCtx.waitUntil === 'function') {
          hasWaitUntil = true;
        }
      } catch (e) { }

      if (hasWaitUntil) {
        c.executionCtx.waitUntil(
          sendTelegramAlert(c.env, data.title, data.company, data.location, slug).catch((err) =>
            console.error('Telegram alert async dispatch error:', err)
          )
        );
        c.executionCtx.waitUntil(
          autoIndexAndNotifyJob(c.env, {
            slug,
            title: data.title,
            companyName: data.company,
            location: data.location
          }).catch((err) =>
            console.error('Auto Indexing async dispatch error:', err)
          )
        );
      } else {
        sendTelegramAlert(c.env, data.title, data.company, data.location, slug).catch((err) =>
          console.error('Telegram alert fallback error:', err)
        );
        autoIndexAndNotifyJob(c.env, {
          slug,
          title: data.title,
          companyName: data.company,
          location: data.location
        }).catch((err) =>
          console.error('Auto Indexing fallback error:', err)
        );
      }

      // Invalidate recent jobs cache and edge cache so newly published job shows immediately on homepage
      const envAny = c.env as any;
      if (envAny?.CACHE_KV) {
        if (typeof envAny.CACHE_KV.delete === 'function') {
          await envAny.CACHE_KV.delete('kv_jobs_recent').catch(() => {});
        }
        if (typeof envAny.CACHE_KV.put === 'function') {
          await envAny.CACHE_KV.put('edge_cache_version', 'v_' + Date.now()).catch(() => {});
        }
      }

      return c.json({ success: true, slug, id });
    } catch (error) {
      console.error('Error submitting job form:', error);
      return c.json({ success: false, error: 'Database insertion failed' }, 500);
    }
  }
)

// Direct Job Application with R2 PDF Upload
publicRouter.post('/api/jobs/apply', rateLimiter(10, 5), async (c) => {
  const env: any = c.env;
  const db = env.DB;
  const bucket = env.MEDIA_BUCKET;

  if (!bucket) {
    return c.json({ error: 'R2 Media Bucket binding missing' }, 500);
  }

  try {
    const body = await c.req.parseBody();
    const jobId = body.jobId as string;
    const candidateName = body.candidateName as string;
    const candidateEmail = body.candidateEmail as string;
    const coverLetter = body.coverLetter as string;
    const resumeFile = body.resumeFile as File;

    if (!jobId || !candidateName || !candidateEmail || !coverLetter || !resumeFile) {
      return c.json({ error: 'All fields are required' }, 400);
    }

    const timestamp = Date.now();

    // 1. Upload CV PDF to Cloudflare R2
    const fileExtension = resumeFile.name.split('.').pop() || 'pdf';
    const r2Key = `resumes/${jobId}/${timestamp}-${Math.random().toString(36).substring(2, 7)}.${fileExtension}`;

    const fileBuffer = await resumeFile.arrayBuffer();
    await bucket.put(r2Key, fileBuffer, {
      httpMetadata: {
        contentType: resumeFile.type || 'application/pdf',
      }
    });

    // 2. Optional: Upload Video Pitch to Cloudflare R2
    const videoFile = body.videoFile as any;
    let videoPitchUrl = '';
    if (videoFile && typeof videoFile === 'object' && 'size' in videoFile && videoFile.size > 0) {
      const vFile = videoFile as File;
      const videoExtension = vFile.name.split('.').pop() || 'mp4';
      const r2VideoKey = `videos/${jobId}/${timestamp}-${Math.random().toString(36).substring(2, 7)}.${videoExtension}`;
      const videoBuffer = await vFile.arrayBuffer();
      await bucket.put(r2VideoKey, videoBuffer, {
        httpMetadata: {
          contentType: vFile.type || 'video/mp4',
        }
      });
      videoPitchUrl = r2VideoKey;
    }

    // 3. Score Quiz Answers
    const jobRow = await db.prepare(
      `SELECT data FROM documents WHERE id = ? AND type_id = 'jobs'`
    ).bind(jobId).first();

    let quizScore = '--';
    let screeningQuestions: any[] = [];
    if (jobRow) {
      try {
        const jobData = JSON.parse(jobRow.data);
        if (jobData.screeningQuestionsJson) {
          screeningQuestions = JSON.parse(jobData.screeningQuestionsJson);
        }
      } catch (e) {
        console.error('Error parsing job screeningQuestionsJson:', e);
      }
    }

    if (Array.isArray(screeningQuestions) && screeningQuestions.length > 0) {
      let correctCount = 0;
      for (let i = 0; i < screeningQuestions.length; i++) {
        const q = screeningQuestions[i];
        const submittedAnswer = body[`quiz_q_${i}`];
        if (submittedAnswer !== undefined) {
          const correctAnswerKey = q.correct || q.correctAnswer || q.answer || q.correctOption || q.correct_answer;
          if (!correctAnswerKey || String(submittedAnswer).trim().toLowerCase() === String(correctAnswerKey).trim().toLowerCase()) {
            correctCount++;
          }
        }
      }
      quizScore = `${correctCount}/${screeningQuestions.length}`;
    } else {
      // Fallback questions validation
      let correctCount = 0;
      const ans0 = body['quiz_q_0'];
      const ans1 = body['quiz_q_1'];
      if (ans0 === 'Yes' || ans0 === 'نعم') {
        correctCount++;
      }
      if (ans1 === '3-5' || ans1 === '5+' || ans1 === '٣ - ٥ سنوات' || ans1 === 'أكثر من ٥ سنوات') {
        correctCount++;
      }
      quizScore = `${correctCount}/2`;
    }

    // 4. Insert document of type 'applications' into D1 documents table
    const appDocId = `app-${timestamp}-${Math.random().toString(36).substring(2, 7)}`;
    const docData = JSON.stringify({
      jobId,
      candidateName,
      candidateEmail,
      coverLetter,
      resumeUrl: r2Key,
      status: 'applied',
      createdAt: timestamp,
      quizScore,
      videoPitchUrl
    });

    await db.prepare(
      `INSERT INTO documents (id, root_id, type_id, status, is_published, is_current_draft, slug, title, data, created_at, updated_at)
       VALUES (?, ?, 'applications', 'published', 1, 1, ?, ?, ?, ?, ?)`
    ).bind(appDocId, appDocId, appDocId, candidateName, docData, timestamp, timestamp).run();

    return c.json({ success: true });

  } catch (err: any) {
    console.error('Quick Apply Endpoint Error:', err);
    return c.json({ error: 'Application submission failed: ' + err.message }, 500);
  }
})

// Serve job cover images from R2
publicRouter.get('/api/jobs/image', async (c) => {
  const env: any = c.env;
  const key = c.req.query('key');

  if (!key) {
    return c.text('Missing key parameter', 400);
  }

  try {
    const bucket = env.MEDIA_BUCKET;
    if (!bucket) {
      return c.text('R2 Media Bucket binding missing.', 500);
    }

    const object = await bucket.get(key);
    if (!object) {
      return c.text('Image not found.', 404);
    }

    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set('etag', object.httpEtag);
    headers.set('Content-Type', 'image/webp');
    headers.set('Cache-Control', 'public, max-age=86400');

    return c.body(object.body, 200, Object.fromEntries(headers.entries()));
  } catch (err: any) {
    return c.text('Failed to load image: ' + err.message, 500);
  }
});

// Serve Quran App images from R2 bucket
publicRouter.get('/public/images/quran-app/:filename', async (c) => {
  const env: any = c.env;
  const rawFilename = c.req.param('filename');
  const filename = decodeURIComponent(rawFilename);
  const key = `public/images/quran-app/${filename}`;

  try {
    const bucket = env.MEDIA_BUCKET;
    if (bucket) {
      const object = await bucket.get(key);
      if (object) {
        const headers = new Headers();
        object.writeHttpMetadata(headers);
        headers.set('etag', object.httpEtag);
        const contentType = filename.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
        headers.set('Content-Type', contentType);
        headers.set('Cache-Control', 'public, max-age=31536000, immutable');
        return c.body(object.body, 200, Object.fromEntries(headers.entries()));
      }
    }
  } catch (err: any) {
    console.error('Failed to load quran-app image from R2:', err);
  }

  return c.text('Image not found.', 404);
});

// Serve Aktuel App images from R2 bucket
publicRouter.get('/public/images/aktuel-app/:filename', async (c) => {
  const env: any = c.env;
  const rawFilename = c.req.param('filename');
  const filename = decodeURIComponent(rawFilename);
  const key = `public/images/aktuel-app/${filename}`;

  try {
    const bucket = env.MEDIA_BUCKET;
    if (bucket) {
      const object = await bucket.get(key);
      if (object) {
        const headers = new Headers();
        object.writeHttpMetadata(headers);
        headers.set('etag', object.httpEtag);
        const contentType = filename.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
        headers.set('Content-Type', contentType);
        headers.set('Cache-Control', 'public, max-age=31536000, immutable');
        return c.body(object.body, 200, Object.fromEntries(headers.entries()));
      }
    }
  } catch (err: any) {
    console.error('Failed to load aktuel-app image from R2:', err);
  }

  return c.text('Image not found.', 404);
});

// Lazy memoized binary buffers for zero-reallocation fallback & R2 backfill
let memoPromoBannerBuf: Buffer | null = null;
let memoLogoBuf: Buffer | null = null;
let memoTurkeyGuideBuf: Buffer | null = null;
let memoFaviconBuf: Buffer | null = null;
const memo3dIconBufs: Record<string, Buffer> = {};

async function serveR2OrBuffer(c: any, r2Key: string, contentType: string, getFallbackBuf: () => Buffer) {
  const bucket = (c.env as any)?.MEDIA_BUCKET;
  if (bucket) {
    try {
      const object = await bucket.get(r2Key);
      if (object && object.body) {
        return c.body(object.body, 200, {
          'Content-Type': contentType,
          'Cache-Control': 'public, max-age=31536000, immutable'
        });
      }
    } catch (e) {}
  }

  const buf = getFallbackBuf();
  if (bucket) {
    try {
      c.executionCtx?.waitUntil?.(
        bucket.put(r2Key, buf, { httpMetadata: { contentType } }).catch(() => {})
      );
    } catch (e) {}
  }

  return c.body(buf, 200, {
    'Content-Type': contentType,
    'Cache-Control': 'public, max-age=31536000, immutable'
  });
}

// Serve Jobs in Istanbul App images (with R2 primary + memoized fallback for featured promo banner)
publicRouter.get('/public/images/istanbul-app/:filename', async (c) => {
  const env: any = c.env;
  const rawFilename = c.req.param('filename');
  const filename = decodeURIComponent(rawFilename);

  // Instant R2 or memoized serving for the permanent featured 150K job promo ad
  if (filename === 'featured_job_promo_150k.jpg' || filename.includes('featured_job_promo')) {
    return serveR2OrBuffer(
      c,
      'public/images/istanbul-app/featured_job_promo_150k.jpg',
      'image/jpeg',
      () => memoPromoBannerBuf || (memoPromoBannerBuf = Buffer.from(PROMO_BANNER_150K_BASE64, 'base64'))
    );
  }

  const key = `public/images/istanbul-app/${filename}`;

  try {
    const bucket = env.MEDIA_BUCKET;
    if (bucket) {
      const object = await bucket.get(key);
      if (object) {
        const headers = new Headers();
        object.writeHttpMetadata(headers);
        headers.set('etag', object.httpEtag);
        const contentType = filename.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
        headers.set('Content-Type', contentType);
        headers.set('Cache-Control', 'public, max-age=31536000, immutable');
        return c.body(object.body, 200, Object.fromEntries(headers.entries()));
      }
    }
  } catch (err: any) {
    console.error('Failed to load istanbul-app image from R2:', err);
  }

  return c.text('Image not found.', 404);
});

// Alias route for root images path
publicRouter.get('/images/featured_job_promo_150k.jpg', (c) => {
  return serveR2OrBuffer(
    c,
    'public/images/istanbul-app/featured_job_promo_150k.jpg',
    'image/jpeg',
    () => memoPromoBannerBuf || (memoPromoBannerBuf = Buffer.from(PROMO_BANNER_150K_BASE64, 'base64'))
  );
});

// Serve 3D Glossy Squircle Icons (R2 primary + memoized buffer fallback)
publicRouter.get('/public/images/3d-icons/:filename', async (c) => {
  const rawFilename = c.req.param('filename');
  const name = decodeURIComponent(rawFilename).replace(/\.png$/i, '');
  const b64 = ICONS_3D_BASE64[name];
  if (!b64) {
    return c.text('3D Icon not found.', 404);
  }
  return serveR2OrBuffer(
    c,
    `public/images/3d-icons/${name}.png`,
    'image/png',
    () => memo3dIconBufs[name] || (memo3dIconBufs[name] = Buffer.from(b64, 'base64'))
  );
});

// Serve Trabzon App images from R2 bucket
publicRouter.get('/public/images/trabzon-app/:filename', async (c) => {
  const env: any = c.env;
  const rawFilename = c.req.param('filename');
  const filename = decodeURIComponent(rawFilename);
  const key = `public/images/trabzon-app/${filename}`;

  try {
    const bucket = env.MEDIA_BUCKET;
    if (bucket) {
      const object = await bucket.get(key);
      if (object) {
        const headers = new Headers();
        object.writeHttpMetadata(headers);
        headers.set('etag', object.httpEtag);
        const contentType = filename.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
        headers.set('Content-Type', contentType);
        headers.set('Cache-Control', 'public, max-age=31536000, immutable');
        return c.body(object.body, 200, Object.fromEntries(headers.entries()));
      }
    }
  } catch (err: any) {
    console.error('Failed to load trabzon-app image from R2:', err);
  }

  return c.text('Image not found.', 404);
});

// Serve logo.png with R2 primary + memoized delivery and immutable cache
publicRouter.get('/public/images/logo.png', async (c) => {
  return serveR2OrBuffer(
    c,
    'public/images/logo.png',
    'image/png',
    () => memoLogoBuf || (memoLogoBuf = Buffer.from(LOGO_BASE64, 'base64'))
  );
});

// Serve lightweight 96x96 header logo (~24 KB instead of 480 KB) for fast mobile LCP
publicRouter.get('/public/images/logo-96.png', async (c) => {
  return serveR2OrBuffer(
    c,
    'public/images/favicon.ico',
    'image/png',
    () => memoFaviconBuf || (memoFaviconBuf = Buffer.from(FAVICON_BASE64, 'base64'))
  );
});

// Serve turkey-guide-app.png with R2 primary + memoized delivery and immutable cache
publicRouter.get('/public/images/turkey-guide-app.png', async (c) => {
  return serveR2OrBuffer(
    c,
    'public/images/turkey-guide-app.png',
    'image/png',
    () => memoTurkeyGuideBuf || (memoTurkeyGuideBuf = Buffer.from(TURKEY_GUIDE_APP_ICON_BASE64, 'base64'))
  );
});

publicRouter.get('/images/turkey-guide-app.png', async (c) => {
  return serveR2OrBuffer(
    c,
    'public/images/turkey-guide-app.png',
    'image/png',
    () => memoTurkeyGuideBuf || (memoTurkeyGuideBuf = Buffer.from(TURKEY_GUIDE_APP_ICON_BASE64, 'base64'))
  );
});

// Serve favicon.ico with R2 primary + memoized delivery and immutable cache
publicRouter.get('/favicon.ico', async (c) => {
  return serveR2OrBuffer(
    c,
    'public/images/favicon.ico',
    'image/png',
    () => memoFaviconBuf || (memoFaviconBuf = Buffer.from(FAVICON_BASE64, 'base64'))
  );
});

// Serve og-share.png from R2 bucket
publicRouter.get('/public/images/og-share.png', async (c) => {
  const env: any = c.env;
  try {
    const bucket = env.MEDIA_BUCKET;
    if (!bucket) return c.text('R2 Media Bucket binding missing.', 500);
    const object = await bucket.get('public/images/og-share.png');
    if (!object) return c.text('OG image not found.', 404);

    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set('etag', object.httpEtag);
    headers.set('Content-Type', 'image/png');
    headers.set('Cache-Control', 'public, max-age=86400');
    return c.body(object.body, 200, Object.fromEntries(headers.entries()));
  } catch (err: any) {
    return c.text('Failed to load OG image: ' + err.message, 500);
  }
});

// Backfill stock images & Gemini SEO for existing jobs in D1 and R2
publicRouter.get('/admin-api/backfill-images', async (c) => {
  const env: any = c.env;
  const authHeader = c.req.header('Authorization');
  if (authHeader !== `Bearer ${env.JWT_SECRET}`) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const db = env.DB;
  const bucket = env.MEDIA_BUCKET;
  const geminiApiKey = env.GEMINI_API_KEY;
  if (!db || !bucket) {
    return c.json({ error: 'Database or R2 bindings missing' }, 500);
  }

  try {
    const jobRows = await db.prepare(
      `SELECT id, data FROM documents WHERE type_id = 'jobs'`
    ).all();

    let updatedCount = 0;
    for (const row of jobRows.results || []) {
      const jobData = JSON.parse(row.data);
      let changed = false;

      // 1. Image backfill
      if (!jobData.imageUrl) {
        const categoryId = jobData.category || 'cat-general';
        const categoryMap: Record<string, string> = {
          'cat-it': 'it-software',
          'cat-tourism': 'tourism-hospitality',
          'cat-realestate': 'real-estate-sales',
          'cat-education': 'education-teaching',
          'cat-customer': 'customer-service-translation'
        };
        const categorySlug = categoryMap[categoryId] || 'general';

        const r2Key = await assignJobImage(bucket, row.id, categorySlug);
        jobData.imageUrl = r2Key;
        changed = true;
      }

      // 2. Gemini SEO & grammar corrections backfill
      if (!jobData.seoKeywords || !jobData.seoDescription) {
        if (geminiApiKey) {
          try {
            await new Promise(resolve => setTimeout(resolve, 1500));
            const seoResult = await optimizeSeoWithGemini(
              geminiApiKey,
              jobData.title_en || jobData.title_ar,
              jobData.description_en || jobData.description_ar,
              jobData.language === 'ar' ? 'ar' : 'en'
            );
            jobData.seoKeywords = seoResult.keywords || [];
            jobData.seoDescription = seoResult.seoDescription || '';
            if (seoResult.correctedTitle) {
              jobData.title_en = seoResult.correctedTitle;
            }
            if (seoResult.correctedDesc) {
              jobData.description_en = seoResult.correctedDesc;
            }
            changed = true;
          } catch (e) {
            console.error(`Gemini backfill failed for job ${row.id}:`, e);
          }
        }
      }

      if (changed) {
        await db.prepare(
          `UPDATE documents SET data = ? WHERE id = ?`
        ).bind(JSON.stringify(jobData), row.id).run();
        updatedCount++;
      }
    }

    return c.json({ success: true, updated: updatedCount });
  } catch (err: any) {
    return c.json({ success: false, error: err.message }, 500);
  }
});

// About Us Page
publicRouter.get('/:locale/about', (c) => {
  const locale = c.req.param('locale') as 'ar' | 'en' | 'tr' | 'ru' | 'fa' | 'ur';
  if (locale !== 'ar' && locale !== 'en' && locale !== 'tr' && locale !== 'ru' && locale !== 'fa' && locale !== 'ur') return c.redirect('/ar/about');

  const t = {
    ar: {
      title: 'من نحن - فرص عمل في إسطنبول',
      heading: 'من نحن',
      subtitle: 'المنصة المهنية الرائدة لفرص العمل والحلول الذكية في إسطنبول',
      missionTitle: 'رسالتنا وهدفنا',
      missionText: 'نعمل على سد الفجوة بين الباحثين عن عمل المتميزين وأصحاب الأعمال الرائدين في إسطنبول. هدفنا هو تسهيل العثور على وظائف وتوظيف المواهب عبر توفير حلول مبتكرة وموثوقة بنسبة ١٠٠٪.',
      featureTitle: 'لماذا تختار منصتنا؟',
      feat1Title: 'أدوات الذكاء الاصطناعي 🤖',
      feat1Desc: 'نقدم فاحصاً ذكياً ومحسناً للسير الذاتية ومولداً مخصصاً لرسائل التغطية بالإضافة إلى محاكٍ واقعي لمقابلات العمل.',
      feat2Title: 'التوظيف الفوري ⚡',
      feat2Desc: 'نمكن الشركات والأفراد من نشر إعلانات وظيفية تظهر فوراً على الموقع والوصول لآلاف المهتمين في دقائق.',
      feat3Title: 'شفافية وموثوقية 🤝',
      feat3Desc: 'يتم فحص الوظائف وتحديث الرواتب ومراجعة الطلبات لضمان تجربة آمنة وجدية لجميع المستخدمين.',
      statsTitle: 'أرقام تتحدث عنا',
      stat1Val: '+٥٠٠',
      stat1Lbl: 'وظيفة شاغرة نشطة',
      stat2Val: '+١٠ آلاف',
      stat2Lbl: 'متقدم للوظائف شهرياً',
      stat3Val: '١٠٠٪',
      stat3Lbl: 'مجاني للباحثين عن عمل'
    },
    en: {
      title: 'About Us - Istanbul Jobs',
      heading: 'About Us',
      subtitle: 'The leading career platform and smart employment solution in Istanbul',
      missionTitle: 'Our Mission & Goal',
      missionText: 'We strive to bridge the gap between outstanding job seekers and leading employers in Istanbul. Our goal is to make career matching easy, accessible, and 100% verified through cutting-edge technology and AI integrations.',
      featureTitle: 'Why Choose Our Platform?',
      feat1Title: 'AI-Powered Tools 🤖',
      feat1Desc: 'Optimize your CV, generate professional cover letters, and practice with our realistic AI Interview Simulator.',
      feat2Title: 'Instant Job Posting ⚡',
      feat2Desc: 'Empower companies and individuals to post job listings that go live immediately to reach thousands of candidates.',
      feat3Title: 'Transparency & Trust 🤝',
      feat3Desc: 'We verify job postings, support salary transparency, and ensure a reliable hiring experience for all.',
      statsTitle: 'Our Impact in Numbers',
      stat1Val: '500+',
      stat1Lbl: 'Active Vacancies',
      stat2Val: '10K+',
      stat2Lbl: 'Monthly Job Seekers',
      stat3Val: '100%',
      stat3Lbl: 'Free for Job Seekers'
    },
    tr: {
      title: 'Hakkımızda - İstanbul İş İlanları',
      heading: 'Hakkımızda',
      subtitle: 'İstanbul\'daki lider kariyer platformu ve akıllı istihdam çözümü',
      missionTitle: 'Misyonumuz & Amacımız',
      missionText: 'İstanbul\'daki seçkin iş arayanlar ile öncü işverenler arasında bir köprü oluşturmak için çalışıyoruz. Amacımız, en son teknoloji ve yapay zeka entegrasyonları ile iş eşleştirmeyi kolay, erişilebilir ve %100 doğrulanmış hale getirmektir.',
      featureTitle: 'Neden Bizim Platformumuz?',
      feat1Title: 'Yapay Zeka Destekli Araçlar 🤖',
      feat1Desc: 'Özgeçmişinizi geliştirin, profesyonel ön yazılar oluşturun ve gerçekçi yapay zeka mülakat simülatörümüzle pratik yapın.',
      feat2Title: 'Anında İş İlanı Verme ⚡',
      feat2Desc: 'Şirketlerin ve bireylerin binlerce adaya ulaşmak için anında canlı yayına geçen iş ilanları yayınlamasını sağlıyoruz.',
      feat3Title: 'Şeffaflık & Güven 🤝',
      feat3Desc: 'Güvenilir bir işe alım deneyimi sağlamak için iş ilanlarını doğrular, maaş şeffaflığını destekleriz.',
      statsTitle: 'Sayılarla Etkimiz',
      stat1Val: '500+',
      stat1Lbl: 'Aktif İş İlanı',
      stat2Val: '10B+',
      stat2Lbl: 'Aylık Ziyaretçi',
      stat3Val: '100%',
      stat3Lbl: 'İş Arayanlar İçin Ücretsiz'
    },
    ru: {
      title: 'О нас - Работа в Стамбуле',
      heading: 'О нас',
      subtitle: 'Ведущая карьерная платформа и умные решения для трудоустройства в Стамбуле',
      missionTitle: 'Наша миссия и цель',
      missionText: 'Мы стремимся сократить разрыв между выдающимися соискателями и ведущими работодателями в Стамбуле. Наша цель — сделать поиск работы легким, доступным и на 100% проверенным благодаря передовым технологиям и интеграции ИИ.',
      featureTitle: 'Почему выбирают нашу платформу?',
      feat1Title: 'Инструменты на базе ИИ 🤖',
      feat1Desc: 'Оптимизируйте резюме, создавайте сопроводительные письма и тренируйтесь с нашим реалистичным ИИ-симулятором собеседований.',
      feat2Title: 'Мгновенная публикация вакансий ⚡',
      feat2Desc: 'Работодатели могут публиковать вакансии, которые мгновенно появляются на сайте для охвата тысяч кандидатов.',
      feat3Title: 'Прозрачность и доверие 🤝',
      feat3Desc: 'Мы верифицируем вакансии, поддерживаем прозрачность зарплат и обеспечиваем надежный опыт найма для всех.',
      statsTitle: 'Наши показатели',
      stat1Val: '500+',
      stat1Lbl: 'Активных вакансий',
      stat2Val: '10K+',
      stat2Lbl: 'Соискателей ежемесячно',
      stat3Val: '100%',
      stat3Lbl: 'Бесплатно для соискателей'
    },
    fa: {
      title: 'درباره ما - کاریابی در استانبول',
      heading: 'درباره ما',
      subtitle: 'پلتفرم پیشرو کار و راه‌حل‌های هوشمند استخدام در استانبول بزرگ',
      missionTitle: 'ماموریت و اهداف ما',
      missionText: 'ما مشتاقانه برای پر کردن شکاف بین کارجویان برجسته فارسی‌زبان و بین‌المللی با کارفرمایان مطرح در استانبول تلاش می‌کنیم. هدف ما این است که جستجو و تطبیق شغلی را از طریق فناوری‌های مدرن و ادغام هوش مصنوعی، آسان، در دسترس و ۱۰۰٪ تایید شده کنیم.',
      featureTitle: 'چرا پلتفرم ما را انتخاب کنید؟',
      feat1Title: 'ابزارهای هوش مصنوعی 🤖',
      feat1Desc: 'رزومه خود را بهینه‌سازی کنید، انگیزه‌نامه‌های حرفه‌ای بنویسید و با شبیه‌ساز مصاحبه هوش مصنوعی ما تمرین کنید.',
      feat2Title: 'انتشار فوری آگهی استخدام ⚡',
      feat2Desc: 'به شرکت‌ها و اشخاص اجازه می‌دهیم آگهی‌های شغلی خود را فورا ثبت و منتشر کنند تا به هزاران نامزد برسند.',
      feat3Title: 'شفافیت و اعتماد 🤝',
      feat3Desc: 'ما آگهی‌های شغلی را بررسی می‌کنیم، از شفافیت حقوق و دستمزد حمایت می‌کنیم و تجربه استخدام مطمئنی را تضمین می‌کنیم.',
      statsTitle: 'آمار و ارقام ما',
      stat1Val: '+۵۰۰',
      stat1Lbl: 'موقعیت شغلی فعال',
      stat2Val: '+۱۰ هزار',
      stat2Lbl: 'کارجوی ماهانه',
      stat3Val: '100%',
      stat3Lbl: 'رایگان برای کارجویان'
    },
    ur: {
      title: 'ہمارے بارے میں - استنبول میں ملازمتیں',
      heading: 'ہمارے بارے میں',
      subtitle: 'استنبول میں ملازمت تلاش کرنے اور بھرتی کے اسمارٹ حل کا سب سے بڑا پلیٹ فارم',
      missionTitle: 'ہمارا مشن اور مقصد',
      missionText: 'ہم استنبول میں بین الاقوامی اور اردو بولنے والے ہنرمندوں اور بہترین کمپنیوں کے درمیان فرق کو ختم کرنے کے لیے کوشاں ہیں۔ ہمارا مقصد جدید ٹیکنالوجی اور مصنوعی ذہانت (AI) کے ذریعے ملازمت کی تلاش اور بھرتی کے عمل کو آسان اور قابلِ اعتماد بنانا ہے۔',
      featureTitle: 'ہمارا پلیٹ فارم کیوں منتخب کریں؟',
      feat1Title: 'اے آئی ٹولز 🤖',
      feat1Desc: 'اپنے سی وی کو اپٹیمائز کریں، اے آئی کے ذریعے پروفیشنل کور لیٹر لکھیں اور انٹرویو کی مشق کریں۔',
      feat2Title: 'فوری اشاعت ⚡',
      feat2Desc: 'کاروباری اداروں کو اپنی اسامیاں سیکنڈوں میں پوسٹ کرنے اور ہزاروں امیدواروں تک پہنچنے کی سہولت فراہم کرتے ہیں۔',
      feat3Title: 'شفافیت اور اعتماد 🤝',
      feat3Desc: 'ہم اشتہارات کی تصدیق کرتے ہیں، تنخواہ کی شفافیت کی وکالت کرتے ہیں اور ایک محفوظ ماحول فراہم کرتے ہیں۔',
      statsTitle: 'ہمارے اچیومنٹس',
      stat1Val: '+۵۰۰',
      stat1Lbl: 'فعال ملازمتیں',
      stat2Val: '+۱۰ ہزار',
      stat2Lbl: 'ماہانہ کارجو',
      stat3Val: '100%',
      stat3Lbl: 'ملازمت کے متلاشیوں کے لیے مفت'
    }
  }[locale];

  const html = `
    <div class="container" style="max-width: 900px; padding: 60px 20px;">
      <div class="glass-card" style="padding: 40px; border-radius: var(--radius-lg); text-align: center; margin-bottom: 40px;">
        <h1 class="hero-title-gradient" style="font-size: 2.5rem; font-weight: 800; margin-bottom: 12px;">${t.heading}</h1>
        <p style="color: var(--text-muted); font-size: 1.15rem; max-width: 700px; margin: 0 auto 30px;">${t.subtitle}</p>
        
        <div style="text-align: ${locale === 'ar' ? 'right' : 'left'}; border-top: 1px solid var(--border); padding-top: 30px; margin-top: 30px;">
          <h2 style="font-size: 1.4rem; font-weight: 800; color: var(--text-dark); margin-bottom: 12px;">🎯 ${t.missionTitle}</h2>
          <p style="color: var(--text-body); line-height: 1.7; font-size: 1.05rem;">${t.missionText}</p>
        </div>
      </div>

      <!-- Stats Grid -->
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 20px; margin-bottom: 40px;">
        <div class="glass-card" style="padding: 24px; border-radius: var(--radius-md); text-align: center;">
          <div style="font-size: 2.2rem; font-weight: 900; color: var(--primary); margin-bottom: 6px;">${t.stat1Val}</div>
          <div style="font-size: 0.95rem; font-weight: 700; color: var(--text-muted);">${t.stat1Lbl}</div>
        </div>
        <div class="glass-card" style="padding: 24px; border-radius: var(--radius-md); text-align: center;">
          <div style="font-size: 2.2rem; font-weight: 900; color: var(--accent); margin-bottom: 6px;">${t.stat2Val}</div>
          <div style="font-size: 0.95rem; font-weight: 700; color: var(--text-muted);">${t.stat2Lbl}</div>
        </div>
        <div class="glass-card" style="padding: 24px; border-radius: var(--radius-md); text-align: center;">
          <div style="font-size: 2.2rem; font-weight: 900; color: #10b981; margin-bottom: 6px;">${t.stat3Val}</div>
          <div style="font-size: 0.95rem; font-weight: 700; color: var(--text-muted);">${t.stat3Lbl}</div>
        </div>
      </div>

      <!-- Features -->
      <div class="glass-card" style="padding: 40px; border-radius: var(--radius-lg);">
        <h2 style="font-size: 1.6rem; font-weight: 800; color: var(--text-dark); margin-bottom: 24px; text-align: center;">${t.featureTitle}</h2>
        <div style="display: flex; flex-direction: column; gap: 24px; text-align: ${locale === 'ar' ? 'right' : 'left'};">
          <div style="border-bottom: 1px solid var(--border); padding-bottom: 20px;">
            <h3 style="font-size: 1.15rem; font-weight: 700; color: var(--primary); margin-bottom: 8px;">${t.feat1Title}</h3>
            <p style="color: var(--text-body); line-height: 1.6; margin: 0;">${t.feat1Desc}</p>
          </div>
          <div style="border-bottom: 1px solid var(--border); padding-bottom: 20px;">
            <h3 style="font-size: 1.15rem; font-weight: 700; color: var(--accent); margin-bottom: 8px;">${t.feat2Title}</h3>
            <p style="color: var(--text-body); line-height: 1.6; margin: 0;">${t.feat2Desc}</p>
          </div>
          <div>
            <h3 style="font-size: 1.15rem; font-weight: 700; color: #10b981; margin-bottom: 8px;">${t.feat3Title}</h3>
            <p style="color: var(--text-body); line-height: 1.6; margin: 0;">${t.feat3Desc}</p>
          </div>
        </div>
      </div>

      <!-- Editorial & Job Verification Policy (AdSense & E-E-A-T Transparency) -->
      <div class="glass-card" style="padding: 36px; border-radius: var(--radius-lg); margin-top: 32px; text-align: ${locale === 'ar' || locale === 'fa' || locale === 'ur' ? 'right' : 'left'};">
        <h2 style="font-size: 1.45rem; font-weight: 800; color: var(--text-dark); margin: 0 0 16px 0;">
          ${locale === 'ar'
            ? 'السياسة التحريرية ومعايير مراجعة الوظائف والمحتوى'
            : locale === 'tr'
            ? 'Editoryal İlkeler ve İlan İnceleme Politikamız'
            : 'Editorial Standards & Job Review Policy'}
        </h2>
        <p style="color: var(--text-body); line-height: 1.8; font-size: 0.98rem; margin: 0 0 16px 0;">
          ${locale === 'ar'
            ? 'تلتزم منصة فرص عمل في إسطنبول (jobs-in-istanbul.com) بتقديم محتوى مهني وقانوني أصلي يخدم الباحثين عن عمل والمقيمين في إسطنبول وتركيا. يتم إعداد أدلة إذن العمل، حاسبات صافي الأجور وضرائب الضمان الاجتماعي (SGK)، تعويض نهاية الخدمة (Kıdem Tazminatı)، ونسب زيادة الإيجار استناداً إلى القوانين واللوائح التركية الرسمية المعلنة لعام 2026.'
            : locale === 'tr'
            ? 'İstanbul İş İlanları (jobs-in-istanbul.com), İstanbul ve Türkiye genelindeki iş arayanlar ile çalışanlar için özgün kariyer rehberleri, güncel iş ilanları ve 2026 Türk iş hukukuna dayalı maaş, SGK, kıdem tazminatı ve kira artış oranı hesaplama araçları sunar.'
            : 'Jobs in Istanbul (jobs-in-istanbul.com) publishes original career guides, Turkish labor-law calculators (2026 net-to-gross SGK payroll, severance pay, legal rent increase, and work permit eligibility), and curated Istanbul job listings for local and international talent.'}
        </p>
        <ul style="color: var(--text-body); line-height: 1.8; font-size: 0.96rem; padding-inline-start: 22px; margin: 0 0 18px 0;">
          <li style="margin-bottom: 8px;">
            ${locale === 'ar'
              ? 'مكافحة الاحتيال الوظيفي: نرفض أي إعلان يطلب رسوماً مالية من المتقدمين أو يحتوي على بيانات مضللة، ونوفر زر إبلاغ فوري على كل صفحة وظيفة.'
              : locale === 'tr'
              ? 'Dolandırıcılıkla Mücadele: Başvuru ücreti talep eden veya yanıltıcı içerik barındıran ilanlara kesinlikle izin verilmez; her ilanda anlık bildirim/şikayet mekanizması bulunur.'
              : 'Anti-Fraud Screening: Listings requesting upfront candidate fees or containing misleading claims are strictly prohibited and can be reported on every job page.'}
          </li>
          <li style="margin-bottom: 8px;">
            ${locale === 'ar'
              ? 'صلاحية الإعلانات: تُغلق الوظائف تلقائياً بعد مرور 30 يوماً من تاريخ النشر لضمان عدم إضاعة وقت الباحثين عن عمل.'
              : locale === 'tr'
              ? 'Güncellik Kuralı: İş ilanları yayından 30 gün sonra otomatik olarak kapanır ve arşivlenir.'
              : 'Listing Freshness: Job postings automatically expire after 30 days so candidates only browse active opportunities.'}
          </li>
          <li>
            ${locale === 'ar'
              ? 'حق التعديل والإزالة: يحق لأي شركة أو صاحب عمل طلب تحديث أو حذف أي إعلان فوراً عبر صفحة اتصل بنا أو البريد support@jobs-in-istanbul.com.'
              : locale === 'tr'
              ? 'Düzenleme ve Kaldırma Hakkı: İşverenler diledikleri zaman support@jobs-in-istanbul.com üzerinden ilan güncelleme veya kaldırma talebinde bulunabilirler.'
              : 'Employer Corrections & Takedowns: Employers or rights holders may request immediate updates or removal at any time via support@jobs-in-istanbul.com.'}
          </li>
        </ul>
        <div style="display: flex; flex-wrap: wrap; gap: 12px;">
          <a href="/${locale}/contact" style="color: var(--primary); font-weight: 700; text-decoration: underline;">${locale === 'ar' ? 'تواصل مع فريق التحرير والدعم' : (locale === 'tr' ? 'İletişim ve Destek' : 'Contact Editorial & Support')}</a>
          <span>&bull;</span>
          <a href="/${locale}/privacy" style="color: var(--primary); font-weight: 700; text-decoration: underline;">${locale === 'ar' ? 'سياسة الخصوصية وملفات الارتباط' : (locale === 'tr' ? 'Gizlilik Politikası' : 'Privacy Policy')}</a>
          <span>&bull;</span>
          <a href="/${locale}/terms" style="color: var(--primary); font-weight: 700; text-decoration: underline;">${locale === 'ar' ? 'الشروط والأحكام' : (locale === 'tr' ? 'Kullanım Şartları' : 'Terms & Conditions')}</a>
        </div>
      </div>
    </div>
  `;

  return c.html(renderLayout(c, t.title, html, locale));
});

// Contact Us Page
publicRouter.get('/:locale/contact', (c) => {
  const locale = c.req.param('locale') as 'ar' | 'en' | 'tr' | 'ru' | 'fa' | 'ur';
  if (locale !== 'ar' && locale !== 'en' && locale !== 'tr' && locale !== 'ru' && locale !== 'fa' && locale !== 'ur') return c.redirect('/ar/contact');

  const t = {
    ar: {
      title: 'اتصل بنا - إسطنبول للوظائف',
      heading: 'اتصل بنا',
      subtitle: 'نحن هنا للإجابة على استفساراتكم ومساعدتكم. تواصلوا معنا عبر القنوات المتاحة.',
      formTitle: 'أرسل لنا رسالة مباشرة',
      name: 'الاسم الكامل',
      email: 'البريد الإلكتروني',
      subject: 'الموضوع',
      message: 'نص الرسالة',
      sendBtn: 'إرسال الرسالة ✉️',
      successMsg: 'تم إرسال رسالتك بنجاح! سنتواصل معك في أقرب وقت ممكن.',
      cardEmail: 'البريد الإلكتروني العام',
      cardPhone: 'الدعم الفني وإزالة الإعلانات',
      cardLoc: 'العنوان والمقر'
    },
    en: {
      title: 'Contact Us - Istanbul Jobs',
      heading: 'Contact Us',
      subtitle: 'We are here to answer your questions and help you. Get in touch with us through our active channels.',
      formTitle: 'Send Us a Message',
      name: 'Full Name',
      email: 'Email Address',
      subject: 'Subject',
      message: 'Message Content',
      sendBtn: 'Send Message ✉️',
      successMsg: 'Your message has been sent successfully! We will get back to you shortly.',
      cardEmail: 'General Inquiries',
      cardPhone: 'Support & Listing Corrections',
      cardLoc: 'Office Address'
    },
    tr: {
      title: 'İletişim - İstanbul İş İlanları',
      heading: 'İletişim',
      subtitle: 'Sorularınızı yanıtlamak ve size yardımcı olmak için buradayız. Bizimle aktif kanallarımız üzerinden iletişime geçin.',
      formTitle: 'Bize Doğrudan Mesaj Gönderin',
      name: 'Ad Soyad',
      email: 'E-posta Adresi',
      subject: 'Konu',
      message: 'Mesaj İçeriği',
      sendBtn: 'Mesajı Gönder ✉️',
      successMsg: 'Mesajınız başarıyla gönderildi! En kısa sürede sizinle iletişime geçeceğiz.',
      cardEmail: 'Genel İletişim',
      cardPhone: 'Destek ve İlan Düzeltme',
      cardLoc: 'Ofis Adresi'
    },
    ru: {
      title: 'Контакты - Работа в Стамбуле',
      heading: 'Контакты',
      subtitle: 'Мы здесь, чтобы ответить на ваши вопросы и помочь вам. Свяжитесь с нами через наши каналы.',
      formTitle: 'Отправьте нам сообщение',
      name: 'Полное имя',
      email: 'Электронная почта',
      subject: 'Тема письма',
      message: 'Содержание сообщения',
      sendBtn: 'Отправить ✉️',
      successMsg: 'Ваше сообщение успешно отправлено! Мы свяжемся с вами в ближайшее время.',
      cardEmail: 'Электронная почта',
      cardPhone: 'WhatsApp и Поддержка',
      cardLoc: 'Адрес офиса'
    },
    fa: {
      title: 'تماس با ما - کاریابی در استانبول',
      heading: 'تماس با ما',
      subtitle: 'ما اینجاییم تا به سوالات شما پاسخ دهیم و به شما کمک کنیم. از طریق کانال‌های ارتباطی با ما در تماس باشید.',
      formTitle: 'برای ما پیام ارسال کنید',
      name: 'نام و نام خانوادگی',
      email: 'آدرس ایمیل',
      subject: 'موضوع پیام',
      message: 'متن پیام شما',
      sendBtn: 'ارسال پیام ✉️',
      successMsg: 'پیام شما با موفقیت ارسال شد! در اسرع وقت با شما تماس خواهیم گرفت.',
      cardEmail: 'پشتیبانی ایمیلی',
      cardPhone: 'واتساپ و تلگرام',
      cardLoc: 'نشانی دفتر مرکزی'
    },
    ur: {
      title: 'ہم سے رابطہ کریں - استنبول میں ملازمتیں',
      heading: 'ہم سے رابطہ کریں',
      subtitle: 'ہم آپ کی مدد کے لیے ہمیشہ تیار ہیں۔ کسی بھی سوال یا رہنمائی کے لیے ہم سے رابطہ کریں۔',
      formTitle: 'ہمیں پیغام بھیجیں',
      name: 'پورا نام',
      email: 'ای میل ایڈریس',
      subject: 'پیغام کا عنوان',
      message: 'پیغام کا متن',
      sendBtn: 'پیغام بھیجیں ✉️',
      successMsg: 'آپ کا پیغام کامیابی سے موصول ہو گیا ہے! ہم جلد ہی آپ سے رابطہ کریں گے۔',
      cardEmail: 'ای میل سپورٹ',
      cardPhone: 'واٹس ایپ اور ٹیلی گرام',
      cardLoc: 'مرکزی دفتر کا پتہ'
    }
  }[locale];

  const html = `
    <style>
      .contact-grid {
        display: grid;
        grid-template-columns: 1fr 1.5fr;
        gap: 30px;
        align-items: start;
      }
      .contact-card-box {
        padding: 24px;
        border-radius: var(--radius-md);
        display: flex;
        align-items: center;
        gap: 16px;
        text-align: ${locale === 'ar' ? 'right' : 'left'};
      }
      .contact-form-box {
        padding: 40px;
        border-radius: var(--radius-lg);
      }
      @media (max-width: 768px) {
        .contact-grid {
          grid-template-columns: 1fr;
          gap: 20px;
        }
        .contact-card-box {
          padding: 16px;
        }
        .contact-form-box {
          padding: 24px 16px;
        }
      }
    </style>

    <div class="container" style="max-width: 1000px; padding: 60px 20px;">
      <h1 class="hero-title-gradient" style="text-align: center; margin-bottom: 12px; font-size: 2.5rem; font-weight: 800;">${t.heading}</h1>
      <p style="color: var(--text-muted); text-align: center; margin-bottom: 40px; font-size: 1.1rem; max-width: 600px; margin-left: auto; margin-right: auto;">${t.subtitle}</p>

      <div class="contact-grid">
        <!-- Contact Cards -->
        <div style="display: flex; flex-direction: column; gap: 20px;">
          <div class="glass-card contact-card-box">
            <div style="width: 46px; height: 46px; border-radius: var(--r-full); background: var(--primary-light); color: var(--primary); display: flex; align-items: center; justify-content: center; font-size: 1.25rem; flex-shrink: 0;"><i class="fa-solid fa-envelope"></i></div>
            <div>
              <div style="font-weight: 800; color: var(--text-dark); margin-bottom: 2px;">${t.cardEmail}</div>
              <a href="mailto:info@jobs-in-istanbul.com" style="color: var(--primary); font-weight: 600; font-size: 0.92rem;">info@jobs-in-istanbul.com</a>
            </div>
          </div>
          <div class="glass-card contact-card-box">
            <div style="width: 46px; height: 46px; border-radius: var(--r-full); background: #f0fdf4; color: #166534; display: flex; align-items: center; justify-content: center; font-size: 1.35rem; flex-shrink: 0;"><i class="fa-solid fa-headset"></i></div>
            <div>
              <div style="font-weight: 800; color: var(--text-dark); margin-bottom: 2px;">${t.cardPhone}</div>
              <a href="mailto:support@jobs-in-istanbul.com" style="color: #166534; font-weight: 600; font-size: 0.92rem;">support@jobs-in-istanbul.com</a>
            </div>
          </div>
          <div class="glass-card contact-card-box">
            <div style="width: 46px; height: 46px; border-radius: var(--r-full); background: var(--accent-light); color: var(--accent); display: flex; align-items: center; justify-content: center; font-size: 1.25rem; flex-shrink: 0;"><i class="fa-solid fa-location-dot"></i></div>
            <div>
              <div style="font-weight: 800; color: var(--text-dark); margin-bottom: 2px;">${t.cardLoc}</div>
              <span style="color: var(--text-muted); font-size: 0.9rem;">Şişli, Istanbul, Turkey</span>
            </div>
          </div>
        </div>

        <!-- Contact Form -->
        <div class="glass-card contact-form-box">
          <h2 style="font-size: 1.3rem; font-weight: 800; color: var(--text-dark); margin-bottom: 24px; text-align: ${locale === 'ar' ? 'right' : 'left'};">${t.formTitle}</h2>
          
          <form id="contact-form" onsubmit="handleContactSubmit(event)">
            <div style="margin-bottom: 16px; text-align: ${locale === 'ar' ? 'right' : 'left'};">
              <label style="display: block; font-weight: 700; color: var(--text-dark); margin-bottom: 6px;">${t.name}</label>
              <input type="text" name="name" required style="width: 100%; padding: 12px; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--bg-site); outline: none;">
            </div>
            <div style="margin-bottom: 16px; text-align: ${locale === 'ar' ? 'right' : 'left'};">
              <label style="display: block; font-weight: 700; color: var(--text-dark); margin-bottom: 6px;">${t.email}</label>
              <input type="email" name="email" required style="width: 100%; padding: 12px; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--bg-site); outline: none;">
            </div>
            <div style="margin-bottom: 16px; text-align: ${locale === 'ar' ? 'right' : 'left'};">
              <label style="display: block; font-weight: 700; color: var(--text-dark); margin-bottom: 6px;">${t.subject}</label>
              <input type="text" name="subject" required style="width: 100%; padding: 12px; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--bg-site); outline: none;">
            </div>
            <div style="margin-bottom: 24px; text-align: ${locale === 'ar' ? 'right' : 'left'};">
              <label style="display: block; font-weight: 700; color: var(--text-dark); margin-bottom: 6px;">${t.message}</label>
              <textarea name="message" required rows="5" style="width: 100%; padding: 12px; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--bg-site); outline: none; resize: vertical;"></textarea>
            </div>
            <div style="position:absolute;left:-9999px;opacity:0;pointer-events:none;height:0;overflow:hidden;" aria-hidden="true">
              <input type="text" name="website_url" tabindex="-1" autocomplete="off">
            </div>
            <button type="submit" id="contact-submit-btn" class="btn-sidebar-apply" style="border: none; cursor: pointer; width: 100%;">${t.sendBtn}</button>
          </form>

          <div id="contact-success" style="display: none; background: #f0fdf4; border: 1px solid #bbf7d0; padding: 20px; border-radius: var(--radius-md); color: #166534; font-weight: 600; text-align: center; margin-top: 20px;">
            <i class="fa-solid fa-circle-check" style="font-size: 1.5rem; margin-bottom: 8px; display: block;"></i>
            ${t.successMsg}
          </div>
          <div id="contact-error" style="display: none; background: #fef2f2; border: 1px solid #fecaca; padding: 14px; border-radius: var(--radius-md); color: #991b1b; font-weight: 600; text-align: center; margin-top: 14px;"></div>
        </div>
      </div>

      <div class="glass-card" style="padding: 24px 28px; border-radius: var(--radius-md); margin-top: 28px; text-align: ${locale === 'ar' ? 'right' : 'left'};">
        <p style="margin: 0; font-size: 0.94rem; line-height: 1.7; color: var(--text-body);">
          ${locale === 'ar'
            ? '⏱️ يرد فريق الدعم والتحرير عادةً خلال 24 إلى 48 ساعة عمل. لطلبات إزالة أو تعديل إعلان وظيفة أو استفسارات حقوق الملكية الفكرية وخصوصية البيانات (KVKK / GDPR)، يُرجى إرسال رابط الصفحة مباشرةً إلى support@jobs-in-istanbul.com.'
            : locale === 'tr'
            ? '⏱️ Destek ve editoryal ekibimiz mesajlarınıza genellikle 24–48 iş saati içinde yanıt verir. İlan kaldırma, telif hakkı veya KVKK/GDPR başvuruları için ilgili sayfa bağlantısını doğrudan support@jobs-in-istanbul.com adresine iletebilirsiniz.'
            : '⏱️ Our editorial and support team typically responds within 24–48 business hours. For job listing corrections, takedown requests, copyright notices, or GDPR/KVKK inquiries, please include the exact page URL when emailing support@jobs-in-istanbul.com.'}
        </p>
      </div>
    </div>

    <script>
      async function handleContactSubmit(e) {
        e.preventDefault();
        const form = e.target;
        const btn = document.getElementById('contact-submit-btn');
        const errBox = document.getElementById('contact-error');
        if (errBox) errBox.style.display = 'none';
        if (btn) btn.disabled = true;
        try {
          const fd = new FormData(form);
          const res = await fetch('/contact-api', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: fd.get('name'),
              email: fd.get('email'),
              subject: fd.get('subject'),
              message: fd.get('message'),
              website_url: fd.get('website_url'),
              locale: '${locale}'
            })
          });
          if (res.ok) {
            form.style.display = 'none';
            document.getElementById('contact-success').style.display = 'block';
          } else {
            const data = await res.json().catch(() => ({}));
            if (errBox) {
              errBox.textContent = data.error || 'Could not send message. Please email info@jobs-in-istanbul.com directly.';
              errBox.style.display = 'block';
            }
          }
        } catch (err) {
          if (errBox) {
            errBox.textContent = 'Network error. Please email info@jobs-in-istanbul.com directly.';
            errBox.style.display = 'block';
          }
        } finally {
          if (btn) btn.disabled = false;
        }
      }
    </script>
  `;

  return c.html(renderLayout(c, t.title, html, locale));
});

// Real Contact Form Submission Endpoint (persists inquiries to D1 with rate-limit & honeypot)
publicRouter.post('/contact-api', rateLimiter(5, 10), async (c) => {
  try {
    const body = await c.req.json();
    if (body?.website_url && String(body.website_url).trim().length > 0) {
      return c.json({ success: false, error: 'Automated submission rejected.' }, 403);
    }
    const name = String(body?.name || '').trim().slice(0, 120);
    const email = String(body?.email || '').trim().slice(0, 160);
    const subject = String(body?.subject || '').trim().slice(0, 200);
    const message = String(body?.message || '').trim().slice(0, 3000);

    if (name.length < 2 || !email.includes('@') || subject.length < 2 || message.length < 5) {
      return c.json({ success: false, error: 'Please complete all required fields.' }, 400);
    }

    const db = (c.env as any)?.DB;
    const nowMs = Date.now();
    const msgId = `contact-${nowMs}-${Math.random().toString(36).substring(2, 7)}`;
    if (db) {
      await db.prepare(
        `INSERT INTO documents (id, root_id, type_id, status, is_published, is_current_draft, slug, title, data, created_at, updated_at)
         VALUES (?, ?, 'contact_messages', 'draft', 0, 1, ?, ?, ?, ?, ?)`
      ).bind(
        msgId,
        msgId,
        msgId,
        `Contact: ${subject}`,
        JSON.stringify({ name, email, subject, message, locale: body?.locale || 'ar', createdAt: nowMs }),
        nowMs,
        nowMs
      ).run().catch(() => {});
    }
    return c.json({ success: true, id: msgId });
  } catch (err: any) {
    return c.json({ success: false, error: 'Invalid request payload.' }, 400);
  }
});

// Privacy Policy direct redirects for mobile apps & Google Play Console
publicRouter.get('/privacy', (c) => c.redirect('/ar/privacy'));
publicRouter.get('/app-privacy', (c) => c.redirect('/ar/privacy'));
publicRouter.get('/privacy-policy', (c) => c.redirect('/ar/privacy'));

// Privacy Policy Page
publicRouter.get('/:locale/privacy', (c) => {
  const locale = c.req.param('locale') as 'ar' | 'en' | 'tr' | 'ru' | 'fa' | 'ur';
  if (locale !== 'ar' && locale !== 'en' && locale !== 'tr' && locale !== 'ru' && locale !== 'fa' && locale !== 'ur') return c.redirect('/ar/privacy');

  const pageTitle = locale === 'ar' 
    ? 'سياسة الخصوصية لـ وظائف في إسطنبول (Jobs in Istanbul)'
    : locale === 'tr'
    ? 'Gizlilik Politikası - Jobs in Istanbul'
    : 'Privacy Policy - Jobs in Istanbul (com.jobsistanbul.app)';

  const html = `
    <div class="container" style="max-width: 920px; padding: 40px 20px 80px;">
      
      <!-- Top Badge / Header Card -->
      <div class="glass-card" style="padding: 35px 30px; border-radius: var(--radius-lg); text-align: center; margin-bottom: 30px; border-top: 4px solid var(--primary); background: linear-gradient(180deg, rgba(255,255,255,0.95) 0%, rgba(245,247,250,0.95) 100%); shadow: 0 10px 30px rgba(0,0,0,0.05);">
        <div style="display: inline-flex; align-items: center; gap: 8px; background: rgba(37, 99, 235, 0.08); color: var(--primary); font-size: 0.85rem; font-weight: 700; padding: 6px 16px; border-radius: 50px; margin-bottom: 16px;">
          <svg width="16" height="16" fill="currentColor" viewBox="0 0 24 24"><path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-5.45 9-12V5l-9-4zm0 10.99h7c-.53 4.12-3.28 7.79-7 8.94V12H5V6.3l7-3.11v8.8subscriptionz"/></svg>
          Ezoic, Google Play, GDPR & KVKK Compliant
        </div>
        
        <h1 class="hero-title-gradient" style="font-size: 2.1rem; font-weight: 800; margin-bottom: 12px; line-height: 1.3;">
          ${locale === 'ar' ? 'سياسة الخصوصية وملفات تعريف الارتباط لـ وظائف في إسطنبول' : 'Privacy & Cookie Policy for Jobs in Istanbul'}
        </h1>
        <p style="color: var(--text-muted); font-size: 0.95rem; margin-bottom: 20px;">
          Jobs in Istanbul (وظائف في إسطنبول) &bull; <strong>jobs-in-istanbul.com</strong> &bull; <code>com.jobsistanbul.app</code>
        </p>

        <!-- Key Meta Info Tags -->
        <div style="display: flex; flex-wrap: wrap; justify-content: center; gap: 12px; font-size: 0.85rem; color: var(--text-dark);">
          <span style="background: var(--bg-surface); padding: 6px 14px; border-radius: 8px; border: 1px solid var(--border-color); font-weight: 600;">
            📅 ${locale === 'ar' ? 'تاريخ التحديث:' : 'Last Updated:'} July 2026
          </span>
          <span style="background: var(--bg-surface); padding: 6px 14px; border-radius: 8px; border: 1px solid var(--border-color); font-weight: 600;">
            🌐 ${locale === 'ar' ? 'الموقع الإلكتروني:' : 'Website:'} <code>jobs-in-istanbul.com</code>
          </span>
          <span style="background: var(--bg-surface); padding: 6px 14px; border-radius: 8px; border: 1px solid var(--border-color); font-weight: 600;">
            📱 ${locale === 'ar' ? 'التطبيق:' : 'Mobile App:'} <code>com.jobsistanbul.app</code>
          </span>
          <span style="background: var(--bg-surface); padding: 6px 14px; border-radius: 8px; border: 1px solid var(--border-color); font-weight: 600;">
            ✉️ ${locale === 'ar' ? 'الدعم:' : 'Support:'} support@jobs-in-istanbul.com
          </span>
        </div>
      </div>

      <!-- Quick Language Navigation Tabs -->
      <div style="display: flex; justify-content: center; gap: 10px; margin-bottom: 30px; flex-wrap: wrap;">
        <button onclick="switchTab('ar-tab')" id="btn-ar-tab" class="privacy-tab-btn active" style="padding: 10px 22px; border-radius: 30px; border: 1px solid var(--primary); background: var(--primary); color: #fff; font-weight: 700; cursor: pointer; transition: all 0.2s ease;">
          🇸🇦 العربية (Arabic Version)
        </button>
        <button onclick="switchTab('en-tab')" id="btn-en-tab" class="privacy-tab-btn" style="padding: 10px 22px; border-radius: 30px; border: 1px solid var(--border-color); background: var(--bg-surface); color: var(--text-dark); font-weight: 600; cursor: pointer; transition: all 0.2s ease;">
          🇬🇧 English Version
        </button>
        <button onclick="switchTab('tr-tab')" id="btn-tr-tab" class="privacy-tab-btn" style="padding: 10px 22px; border-radius: 30px; border: 1px solid var(--border-color); background: var(--bg-surface); color: var(--text-dark); font-weight: 600; cursor: pointer; transition: all 0.2s ease;">
          🇹🇷 Türkçe (Turkish)
        </button>
      </div>

      <!-- ARABIC CONTENT SECTION -->
      <div id="ar-tab" class="privacy-content-section" style="display: ${locale === 'ar' || locale === 'fa' || locale === 'ur' ? 'block' : 'none'}; text-align: right; direction: rtl;">
        <div class="glass-card" style="padding: 40px; border-radius: var(--radius-lg); margin-bottom: 25px;">
          <h2 style="font-size: 1.6rem; font-weight: 800; color: var(--primary); margin-bottom: 16px; border-bottom: 2px solid rgba(0,0,0,0.06); padding-bottom: 10px;">
            1. العربية (Arabic Version) - سياسة الخصوصية وملفات تعريف الارتباط
          </h2>
          
          <h3 style="font-size: 1.25rem; font-weight: 700; color: var(--text-dark); margin-top: 24px; margin-bottom: 12px;">المقدمة ونطاق التطبيق</h3>
          <p style="font-size: 1.02rem; line-height: 1.8; color: var(--text-body); margin-bottom: 24px;">
            نحن في <strong>فرص عمل في إسطنبول (Jobs in Istanbul)</strong> نلتزم باحترام وحماية خصوصية جميع زوارنا ومستخدمينا. تنطبق سياسة الخصوصية هذه على موقعنا الإلكتروني الرسمي <strong>jobs-in-istanbul.com</strong> وتطبيقنا الرسمي على الهواتف الذكية (<code>com.jobsistanbul.app</code>)، وتشرح كيفية جمع البيانات واستخدامها وحمايتها، بما في ذلك سياسات ملفات تعريف الارتباط والإعلانات.
          </p>

          <hr style="border: none; border-top: 1px solid var(--border-color); margin: 25px 0;" />

          <h3 style="font-size: 1.25rem; font-weight: 700; color: var(--text-dark); margin-bottom: 14px;">1.1 الإعلانات وملفات تعريف الارتباط (Ezoic & Advertising Cookies)</h3>
          <div style="background: rgba(37, 99, 235, 0.04); padding: 20px; border-radius: 12px; border-right: 4px solid var(--primary); margin-bottom: 20px;">
            <p style="font-size: 0.98rem; line-height: 1.8; color: var(--text-body); margin-bottom: 12px;">
              يستخدم موقعنا منصة <strong>Ezoic</strong> وشركاء الإعلان المعتمدين لعرض الإعلانات عند زيارتكم لموقعنا الإلكتروني. يُرجى ملاحظة البنود الأساسية التالية وفقاً لسياسات الخصوصية وبرامج الإعلانات:
            </p>
            <ul style="line-height: 1.8; color: var(--text-body); padding-right: 20px; font-size: 0.96rem; margin-bottom: 0;">
              <li style="margin-bottom: 10px;">
                <strong>استخدام ملفات تعريف الارتباط من جهات خارجية:</strong> تستخدم جهات خارجية، بما في ذلك Google، ملفات تعريف الارتباط (Cookies) لخدمة الإعلانات استنادًا إلى زيارات المستخدم السابقة لموقعنا الإلكتروني أو لمواقع أخرى على الويب.
              </li>
              <li style="margin-bottom: 10px;">
                <strong>ملف تعريف الارتباط للإعلانات (DoubleClick Cookie):</strong> يتيح استخدام Google لملفات تعريف ارتباط الإعلانات لها ولشركائها عرض إعلانات لمستخدمينا استنادًا إلى زيارتهم لموقعنا و/أو مواقع أخرى على شبكة الإنترنت.
              </li>
              <li style="margin-bottom: 10px;">
                <strong>إلغاء الاشتراك في الإعلانات المخصصة:</strong> يمكن للمستخدمين إلغاء الاشتراك في الإعلانات المخصصة من خلال زيارة <a href="https://www.google.com/settings/ads" target="_blank" rel="noopener noreferrer" style="color: var(--primary); font-weight: 700; text-decoration: underline;">إعدادات إعلانات Google (Ads Settings)</a>.
              </li>
              <li style="margin-bottom: 0;">
                <strong>خيارات الإلغاء الإضافية:</strong> يمكن للمستخدمين أيضاً إلغاء الاشتراك في استخدام جهات خارجية لملفات تعريف الارتباط للإعلانات المخصصة عن طريق زيارة <a href="https://www.aboutads.info/choices/" target="_blank" rel="noopener noreferrer" style="color: var(--primary); font-weight: 700; text-decoration: underline;">www.aboutads.info</a> أو <a href="https://www.youronlinechoices.com/" target="_blank" rel="noopener noreferrer" style="color: var(--primary); font-weight: 700; text-decoration: underline;">www.youronlinechoices.com</a>.
              </li>
            </ul>
          </div>

          <hr style="border: none; border-top: 1px solid var(--border-color); margin: 25px 0;" />

          <h3 style="font-size: 1.25rem; font-weight: 700; color: var(--text-dark); margin-bottom: 14px;">1.2 تحليلات الموقع والتطبيق (Google Analytics & Firebase)</h3>
          <ul style="line-height: 1.8; color: var(--text-body); padding-right: 20px; margin-bottom: 20px; font-size: 0.98rem;">
            <li style="margin-bottom: 10px;">
              <strong>Google Analytics 4 (GA4):</strong> نستخدم تحليلات Google على الموقع الإلكتروني لجمع مقاييس استخدام مجهولة الهوية مثل عدد الزيارات والصفحات الأكثر تفاعلاً والبلد/المدينة، بهدف تحسين الخدمات والبحث عن الوظائف وتجربة التصفح.
            </li>
            <li style="margin-bottom: 10px;">
              <strong>تحليلات وتنبيهات التطبيق (Firebase & AdMob):</strong> يستخدم تطبيق الهاتف Google Firebase Analytics وGoogle AdMob لجمع مقاييس الأداء الفني وتتبع الأخطاء البرمجية وتقديم إعلانات متوافقة مع سياسات Google Play.
            </li>
          </ul>

          <hr style="border: none; border-top: 1px solid var(--border-color); margin: 25px 0;" />

          <h3 style="font-size: 1.25rem; font-weight: 700; color: var(--text-dark); margin-bottom: 14px;">1.3 أذونات تطبيق الهاتف المحمول (Android App Permissions)</h3>
          <ul style="line-height: 1.8; color: var(--text-body); padding-right: 20px; margin-bottom: 24px; font-size: 0.98rem;">
            <li style="margin-bottom: 10px;">
              <strong>الكاميرا (Camera Permission):</strong> تُستخدم الكاميرا حصراً عند تشغيل "ماسح الباركود والـ QR Code" في التطبيق. لا نقوم بتسجيل أو حفظ أو إرسال أي صور من كاميرا جهازك إلى خوادمنا.
            </li>
            <li style="margin-bottom: 10px;">
              <strong>التخزين والملفات (Storage & Files Permission):</strong> يُستخدم إذن التخزين فقط لحفظ المستندات والخطابات القانونية بصيغة PDF التي تنشئها، أو لحفظ بطاقات الأعمال الرقمية على جهازك الشخصي.
            </li>
            <li style="margin-bottom: 10px;">
              <strong>الاتصال بالإنترنت (Internet Access):</strong> يُستخدم لجلب أحدث فرص العمل، وأسعار الصرف والذهب المباشرة، وبيانات الخرائط الإقليمية.
            </li>
          </ul>

          <hr style="border: none; border-top: 1px solid var(--border-color); margin: 25px 0;" />

          <h3 style="font-size: 1.25rem; font-weight: 700; color: var(--text-dark); margin-bottom: 14px;">1.4 حماية البيانات والامتثال للأنظمة (GDPR & KVKK)</h3>
          <p style="font-size: 1rem; line-height: 1.8; color: var(--text-body); margin-bottom: 16px;">
            نلتزم باللائحة العامة لحماية البيانات في الاتحاد الأوروبي (GDPR) وقانون حماية البيانات الشخصية في الجمهورية التركية رقم 6698 (KVKK). يحق لك في أي وقت:
          </p>
          <ul style="line-height: 1.8; color: var(--text-body); padding-right: 20px; margin-bottom: 20px; font-size: 0.98rem;">
            <li style="margin-bottom: 8px;">معرفة ما إذا كانت بياناتك الشخصية قد تمت معالجتها أم لا.</li>
            <li style="margin-bottom: 8px;">طلب تصحيح أو تحديث أي بيانات غير دقيقة.</li>
            <li style="margin-bottom: 8px;">طلب حذف أو إتلاف بياناتك الشخصية من خوادمنا.</li>
            <li style="margin-bottom: 8px;">سحب الموافقة على ملفات تعريف الارتباط في أي وقت عبر إعدادات المتصفح أو بنر الكوكيز.</li>
          </ul>

          <hr style="border: none; border-top: 1px solid var(--border-color); margin: 25px 0;" />

          <h3 style="font-size: 1.25rem; font-weight: 700; color: var(--text-dark); margin-bottom: 14px;">1.5 حماية خصوصية الأطفال</h3>
          <p style="font-size: 1rem; line-height: 1.8; color: var(--text-body); margin-bottom: 24px;">
            موقعنا وتطبيقنا موجهان للجمهور العام والباحثين عن العمل في تركيا وإسطنبول، ولا نقوم عن قصد بجمع أي معلومات شخصية من الأطفال دون سن 13 عاماً.
          </p>

          <hr style="border: none; border-top: 1px solid var(--border-color); margin: 25px 0;" />

          <h3 style="font-size: 1.25rem; font-weight: 700; color: var(--text-dark); margin-bottom: 14px;">1.6 التواصل والاستفسارات</h3>
          <p style="font-size: 1rem; line-height: 1.8; color: var(--text-body); margin-bottom: 16px;">
            لأي استفسارات أو أسئلة تتعلق بسياسة الخصوصية وملفات تعريف الارتباط أو لممارسة حقوقك القانونية، يُرجى التواصل معنا عبر:
          </p>
          <div style="background: rgba(37, 99, 235, 0.05); padding: 18px 24px; border-radius: 12px; border-right: 4px solid var(--primary); font-size: 0.98rem; color: var(--text-dark);">
            البريد الإلكتروني الرسمي للدعم: <br />
            <a href="mailto:support@jobs-in-istanbul.com" style="color: var(--primary); font-weight: 700; font-family: monospace; font-size: 1.05rem;">support@jobs-in-istanbul.com</a>
          </div>
        </div>
      </div>

      <!-- ENGLISH CONTENT SECTION -->
      <div id="en-tab" class="privacy-content-section" style="display: ${locale === 'en' || locale === 'ru' ? 'block' : 'none'}; text-align: left; direction: ltr;">
        <div class="glass-card" style="padding: 40px; border-radius: var(--radius-lg); margin-bottom: 25px;">
          <h2 style="font-size: 1.6rem; font-weight: 800; color: var(--primary); margin-bottom: 16px; border-bottom: 2px solid rgba(0,0,0,0.06); padding-bottom: 10px;">
            2. English Version - Privacy & Cookie Policy
          </h2>

          <h3 style="font-size: 1.25rem; font-weight: 700; color: var(--text-dark); margin-top: 24px; margin-bottom: 12px;">Introduction & Scope</h3>
          <p style="font-size: 1.02rem; line-height: 1.8; color: var(--text-body); margin-bottom: 24px;">
            At <strong>Jobs in Istanbul</strong>, accessible from <strong>jobs-in-istanbul.com</strong> and our official Android application (<code>com.jobsistanbul.app</code>), we are dedicated to protecting your personal data and respecting your privacy rights. This Privacy & Cookie Policy details how we collect, use, and safeguard your data when using our website and mobile platform.
          </p>

          <hr style="border: none; border-top: 1px solid var(--border-color); margin: 25px 0;" />

          <h3 style="font-size: 1.25rem; font-weight: 700; color: var(--text-dark); margin-bottom: 14px;">2.1 Ezoic & Advertising Cookies</h3>
          <div style="background: rgba(37, 99, 235, 0.04); padding: 20px; border-radius: 12px; border-left: 4px solid var(--primary); margin-bottom: 20px;">
            <p style="font-size: 0.98rem; line-height: 1.8; color: var(--text-body); margin-bottom: 12px;">
              Our website uses <strong>Ezoic</strong> and authorized advertising partners to display advertisements. Please review the following mandatory privacy disclosures:
            </p>
            <ul style="line-height: 1.8; color: var(--text-body); padding-left: 20px; font-size: 0.96rem; margin-bottom: 0;">
              <li style="margin-bottom: 10px;">
                <strong>Third-Party Cookie Usage:</strong> Third-party vendors, including Google, use cookies to serve ads based on a user's prior visits to our website or other websites across the Internet.
              </li>
              <li style="margin-bottom: 10px;">
                <strong>DoubleClick & Advertising Cookies:</strong> Google's use of advertising cookies enables it and its partners to serve ads to our visitors based on their visit to our site and/or other sites on the Internet.
              </li>
              <li style="margin-bottom: 10px;">
                <strong>Opting Out of Personalized Ads:</strong> Users may opt out of personalized advertising by visiting <a href="https://www.google.com/settings/ads" target="_blank" rel="noopener noreferrer" style="color: var(--primary); font-weight: 700; text-decoration: underline;">Google Ads Settings</a>.
              </li>
              <li style="margin-bottom: 0;">
                <strong>Alternative Opt-Out Mechanisms:</strong> Alternatively, users can opt out of a third-party vendor's use of cookies for personalized advertising by visiting <a href="https://www.aboutads.info/choices/" target="_blank" rel="noopener noreferrer" style="color: var(--primary); font-weight: 700; text-decoration: underline;">www.aboutads.info</a> or <a href="https://www.youronlinechoices.com/" target="_blank" rel="noopener noreferrer" style="color: var(--primary); font-weight: 700; text-decoration: underline;">www.youronlinechoices.com</a>.
              </li>
            </ul>
          </div>

          <hr style="border: none; border-top: 1px solid var(--border-color); margin: 25px 0;" />

          <h3 style="font-size: 1.25rem; font-weight: 700; color: var(--text-dark); margin-bottom: 14px;">2.2 Web Analytics (Google Analytics 4)</h3>
          <ul style="line-height: 1.8; color: var(--text-body); padding-left: 20px; margin-bottom: 20px; font-size: 0.98rem;">
            <li style="margin-bottom: 10px;">
              <strong>Google Analytics 4 (GA4):</strong> We use Google Analytics on our website to collect aggregated, non-personally identifiable traffic metrics (such as page views, visitor regions, and job search interactions) to improve usability and content quality.
            </li>
            <li style="margin-bottom: 10px;">
              <strong>Firebase Analytics & AdMob:</strong> The mobile app uses Google Firebase to track technical stability, crash reports, and Google AdMob to deliver banner and interstitial ads compliant with Google Play Store policies.
            </li>
          </ul>

          <hr style="border: none; border-top: 1px solid var(--border-color); margin: 25px 0;" />

          <h3 style="font-size: 1.25rem; font-weight: 700; color: var(--text-dark); margin-bottom: 14px;">2.3 Mobile Application Permissions</h3>
          <ul style="line-height: 1.8; color: var(--text-body); padding-left: 20px; margin-bottom: 24px; font-size: 0.98rem;">
            <li style="margin-bottom: 10px;">
              <strong>Camera Access:</strong> Used solely for scanning barcodes and QR codes using the in-app tool. No camera feeds or photos are stored or transmitted to external servers.
            </li>
            <li style="margin-bottom: 10px;">
              <strong>Storage / Files:</strong> Used strictly to export generated legal PDFs (Dilekçe) and digital business cards to your device storage.
            </li>
            <li style="margin-bottom: 10px;">
              <strong>Internet Connection:</strong> Required to query live vacancies, currency exchange rates, regional maps, and ad units.
            </li>
          </ul>

          <hr style="border: none; border-top: 1px solid var(--border-color); margin: 25px 0;" />

          <h3 style="font-size: 1.25rem; font-weight: 700; color: var(--text-dark); margin-bottom: 14px;">2.4 Data Protection & User Rights (GDPR & Turkish KVKK)</h3>
          <p style="font-size: 1rem; line-height: 1.8; color: var(--text-body); margin-bottom: 16px;">
            In accordance with the EU General Data Protection Regulation (GDPR) and Turkish Personal Data Protection Law No. 6698 (KVKK), you have the right to:
          </p>
          <ul style="line-height: 1.8; color: var(--text-body); padding-left: 20px; margin-bottom: 20px; font-size: 0.98rem;">
            <li style="margin-bottom: 8px;">Request access to any personal data we hold about you.</li>
            <li style="margin-bottom: 8px;">Request correction of inaccurate or incomplete personal records.</li>
            <li style="margin-bottom: 8px;">Request erasure of your data ("right to be forgotten").</li>
            <li style="margin-bottom: 8px;">Withdraw cookie consent at any time via your browser settings or our cookie consent banner.</li>
          </ul>

          <hr style="border: none; border-top: 1px solid var(--border-color); margin: 25px 0;" />

          <h3 style="font-size: 1.25rem; font-weight: 700; color: var(--text-dark); margin-bottom: 14px;">2.5 Children's Privacy</h3>
          <p style="font-size: 1rem; line-height: 1.8; color: var(--text-body); margin-bottom: 24px;">
            Our website and application are directed to job seekers and general audiences in Istanbul and Turkey. We do not knowingly collect personal information from children under the age of 13.
          </p>

          <hr style="border: none; border-top: 1px solid var(--border-color); margin: 25px 0;" />

          <h3 style="font-size: 1.25rem; font-weight: 700; color: var(--text-dark); margin-bottom: 14px;">2.6 Contact & Inquiries</h3>
          <p style="font-size: 1rem; line-height: 1.8; color: var(--text-body); margin-bottom: 16px;">
            If you have any questions about this Privacy Policy or wish to exercise your data rights, please contact our support team at:
          </p>
          <div style="background: rgba(37, 99, 235, 0.05); padding: 18px 24px; border-radius: 12px; border-left: 4px solid var(--primary); font-size: 0.98rem; color: var(--text-dark);">
            Support Email: <br />
            <a href="mailto:support@jobs-in-istanbul.com" style="color: var(--primary); font-weight: 700; font-family: monospace; font-size: 1.05rem;">support@jobs-in-istanbul.com</a>
          </div>
        </div>
      </div>

      <!-- TURKISH CONTENT SECTION -->
      <div id="tr-tab" class="privacy-content-section" style="display: ${locale === 'tr' ? 'block' : 'none'}; text-align: left; direction: ltr;">
        <div class="glass-card" style="padding: 40px; border-radius: var(--radius-lg); margin-bottom: 25px;">
          <h2 style="font-size: 1.6rem; font-weight: 800; color: var(--primary); margin-bottom: 16px; border-bottom: 2px solid rgba(0,0,0,0.06); padding-bottom: 10px;">
            3. Türkçe (Turkish Version) - Gizlilik ve Çerez Politikası
          </h2>

          <h3 style="font-size: 1.25rem; font-weight: 700; color: var(--text-dark); margin-top: 24px; margin-bottom: 12px;">Giriş ve Kapsam</h3>
          <p style="font-size: 1.02rem; line-height: 1.8; color: var(--text-body); margin-bottom: 24px;">
            <strong>Jobs in Istanbul</strong> olarak (<strong>jobs-in-istanbul.com</strong> web sitemiz ve <code>com.jobsistanbul.app</code> Android uygulamamız), kişisel verilerinizin korunmasına ve gizliliğinize en üst düzeyde önem veriyoruz. Bu Gizlilik ve Çerez Politikası, web sitemizi ve mobil uygulamamızı kullandığınızda verilerinizin nasıl toplandığını, işlendiğini ve çerezlerin nasıl kullanıldığını açıklamaktadır.
          </p>

          <hr style="border: none; border-top: 1px solid var(--border-color); margin: 25px 0;" />

          <h3 style="font-size: 1.25rem; font-weight: 700; color: var(--text-dark); margin-bottom: 14px;">3.1 Ezoic ve Reklam Çerezleri</h3>
          <div style="background: rgba(37, 99, 235, 0.04); padding: 20px; border-radius: 12px; border-left: 4px solid var(--primary); margin-bottom: 20px;">
            <p style="font-size: 0.98rem; line-height: 1.8; color: var(--text-body); margin-bottom: 12px;">
              Web sitemizde reklam sunumu için <strong>Ezoic</strong> ve yetkili reklam ortakları kullanılmaktadır. Gizlilik politikaları gereğince lütfen aşağıdaki bilgilendirmeleri inceleyiniz:
            </p>
            <ul style="line-height: 1.8; color: var(--text-body); padding-left: 20px; font-size: 0.96rem; margin-bottom: 0;">
              <li style="margin-bottom: 10px;">
                <strong>Üçüncü Taraf Çerez Kullanımı:</strong> Google dahil üçüncü taraf tedarikçiler, kullanıcıların web sitemize veya diğer web sitelerine daha önce yaptığı ziyaretlere dayalı olarak reklam yayınlamak üzere çerezleri (cookies) kullanır.
              </li>
              <li style="margin-bottom: 10px;">
                <strong>DoubleClick ve Reklam Çerezleri:</strong> Google'ın reklam çerezlerini kullanması, kendisinin ve iş ortaklarının kullanıcılarımıza sitemize ve/veya internetteki diğer sitelere yaptıkları ziyaretlere dayalı reklamlar sunmasını sağlar.
              </li>
              <li style="margin-bottom: 10px;">
                <strong>Kişiselleştirilmiş Reklamları Devre Dışı Bırakma:</strong> Kullanıcılar, kişiselleştirilmiş reklamcılığı <a href="https://www.google.com/settings/ads" target="_blank" rel="noopener noreferrer" style="color: var(--primary); font-weight: 700; text-decoration: underline;">Google Reklam Ayarları (Ads Settings)</a> sayfasını ziyaret ederek devre dışı bırakabilirler.
              </li>
              <li style="margin-bottom: 0;">
                <strong>Alternatif Çerez Tercihleri:</strong> Kullanıcılar alternatif olarak, kişiselleştirilmiş reklamcılık amaçlı üçüncü taraf çerez kullanımını <a href="https://www.aboutads.info/choices/" target="_blank" rel="noopener noreferrer" style="color: var(--primary); font-weight: 700; text-decoration: underline;">www.aboutads.info</a> veya <a href="https://www.youronlinechoices.com/" target="_blank" rel="noopener noreferrer" style="color: var(--primary); font-weight: 700; text-decoration: underline;">www.youronlinechoices.com</a> adreslerini ziyaret ederek kapatabilirler.
              </li>
            </ul>
          </div>

          <hr style="border: none; border-top: 1px solid var(--border-color); margin: 25px 0;" />

          <h3 style="font-size: 1.25rem; font-weight: 700; color: var(--text-dark); margin-bottom: 14px;">3.2 Web ve Mobil Analitik (Google Analytics 4 & Firebase)</h3>
          <ul style="line-height: 1.8; color: var(--text-body); padding-left: 20px; margin-bottom: 20px; font-size: 0.98rem;">
            <li style="margin-bottom: 10px;">
              <strong>Google Analytics 4 (GA4):</strong> Web sitemizde sayfa görüntüleme, popüler iş kategorileri ve genel kullanım istatistiklerini anonim ve toplu olarak ölçmek amacıyla GA4 kullanıyoruz.
            </li>
            <li style="margin-bottom: 10px;">
              <strong>Firebase ve Mobil Reklamlar (AdMob):</strong> Mobil uygulamamız, teknik kararlılık günlükleri için Firebase Analytics ve Google Play uyumlu reklamlar sunmak amacıyla Google AdMob kullanır.
            </li>
          </ul>

          <hr style="border: none; border-top: 1px solid var(--border-color); margin: 25px 0;" />

          <h3 style="font-size: 1.25rem; font-weight: 700; color: var(--text-dark); margin-bottom: 14px;">3.3 Gerekli Cihaz İzinleri (Mobil Uygulama)</h3>
          <ul style="line-height: 1.8; color: var(--text-body); padding-left: 20px; margin-bottom: 24px; font-size: 0.98rem;">
            <li style="margin-bottom: 10px;">
              <strong>Kamera Erişimi:</strong> Yalnızca yerleşik QR ve barkod tarayıcı aracını çalıştırmak için kullanılır. Kamera görüntüleri sunucularımıza kaydedilmez veya aktarılmaz.
            </li>
            <li style="margin-bottom: 10px;">
              <strong>Depolama / Medya Erişimi:</strong> Yalnızca oluşturulan hukuki dilekçeleri (PDF) veya dijital kartvizit görsellerini cihazınızın yerel depolama alanına kaydetmek için kullanılır.
            </li>
            <li style="margin-bottom: 10px;">
              <strong>İnternet Bağlantısı:</strong> Güncel iş fırsatlarını, canlı döviz ve altın fiyatlarını ve bölgesel harita verilerini sunmak için gereklidir.
            </li>
          </ul>

          <hr style="border: none; border-top: 1px solid var(--border-color); margin: 25px 0;" />

          <h3 style="font-size: 1.25rem; font-weight: 700; color: var(--text-dark); margin-bottom: 14px;">3.4 KVKK (6698 Sayılı Kanun) ve GDPR Kapsamındaki Haklarınız</h3>
          <p style="font-size: 1rem; line-height: 1.8; color: var(--text-body); margin-bottom: 16px;">
            6698 sayılı Kişisel Verilerin Korunması Kanunu (KVKK) ve Avrupa Genel Veri Koruma Tüzüğü (GDPR) kapsamında veri sahibi olarak aşağıdaki haklara sahipsiniz:
          </p>
          <ul style="line-height: 1.8; color: var(--text-body); padding-left: 20px; margin-bottom: 20px; font-size: 0.98rem;">
            <li style="margin-bottom: 8px;">Kişisel verilerinizin işlenip işlenmediğini öğrenme,</li>
            <li style="margin-bottom: 8px;">Kişisel verileriniz işlenmişse buna ilişkin bilgi talep etme,</li>
            <li style="margin-bottom: 8px;">Eksik veya yanlış işlenmiş verilerin düzeltilmesini isteme,</li>
            <li style="margin-bottom: 8px;">KVKK madde 7 uyarınca kişisel verilerin silinmesini veya yok edilmesini talep etme,</li>
            <li style="margin-bottom: 8px;">Çerez onayınızı tarayıcı ayarlarınız veya çerez bildirim panelimiz üzerinden dilediğiniz an geri çekme.</li>
          </ul>

          <hr style="border: none; border-top: 1px solid var(--border-color); margin: 25px 0;" />

          <h3 style="font-size: 1.25rem; font-weight: 700; color: var(--text-dark); margin-bottom: 14px;">3.5 Çocukların Gizliliği</h3>
          <p style="font-size: 1rem; line-height: 1.8; color: var(--text-body); margin-bottom: 24px;">
            Web sitemiz ve mobil uygulamamız genel iş arayan kitlesine yöneliktir. 13 yaşın altındaki çocuklara yönelik değildir ve bilerek çocuklardan kişisel veri toplamıyoruz.
          </p>

          <hr style="border: none; border-top: 1px solid var(--border-color); margin: 25px 0;" />

          <h3 style="font-size: 1.25rem; font-weight: 700; color: var(--text-dark); margin-bottom: 14px;">3.6 İletişim ve Veri Sorumlusu</h3>
          <p style="font-size: 1rem; line-height: 1.8; color: var(--text-body); margin-bottom: 16px;">
            Gizlilik politikamız ve çerez uygulamalarımız hakkındaki tüm soru, talep ve başvurularınız için bizimle iletişime geçebilirsiniz:
          </p>
          <div style="background: rgba(37, 99, 235, 0.05); padding: 18px 24px; border-radius: 12px; border-left: 4px solid var(--primary); font-size: 0.98rem; color: var(--text-dark);">
            Destek ve KVKK İletişim E-postası: <br />
            <a href="mailto:support@jobs-in-istanbul.com" style="color: var(--primary); font-weight: 700; font-family: monospace; font-size: 1.05rem;">support@jobs-in-istanbul.com</a>
          </div>
        </div>
      </div>

    </div>

    <!-- Interactive Script for Tab Switching -->
    <script>
      function switchTab(tabId) {
        document.querySelectorAll('.privacy-content-section').forEach(function(sec) {
          sec.style.display = 'none';
        });
        document.querySelectorAll('.privacy-tab-btn').forEach(function(btn) {
          btn.style.background = 'var(--bg-surface)';
          btn.style.color = 'var(--text-dark)';
          btn.style.borderColor = 'var(--border-color)';
          btn.style.fontWeight = '600';
        });
        var activeTab = document.getElementById(tabId);
        if (activeTab) {
          activeTab.style.display = 'block';
        }
        var activeBtn = document.getElementById('btn-' + tabId);
        if (activeBtn) {
          activeBtn.style.background = 'var(--primary)';
          activeBtn.style.color = '#fff';
          activeBtn.style.borderColor = 'var(--primary)';
          activeBtn.style.fontWeight = '700';
        }
      }
    </script>
  `;

  return c.html(renderLayout(c, pageTitle, html, locale));
});

// Terms & Conditions Page
publicRouter.get('/:locale/terms', (c) => {
  const locale = c.req.param('locale') as 'ar' | 'en' | 'tr' | 'ru' | 'fa' | 'ur';
  if (locale !== 'ar' && locale !== 'en' && locale !== 'tr' && locale !== 'ru' && locale !== 'fa' && locale !== 'ur') return c.redirect('/ar/terms');

  const t = {
    ar: {
      title: 'الشروط والأحكام - إسطنبول للوظائف',
      heading: 'الشروط والأحكام',
      lastUpdated: 'آخر تحديث: يونيو ٢٠٢٦',
      intro: 'يرجى قراءة شروط الخدمة هذه بعناية قبل استخدام منصتنا. استخدامك للموقع يعني موافقتك الكاملة على هذه الشروط والأحكام.',
      sec1Title: '١. شروط الاستخدام وقبول الخدمة',
      sec1Text: 'تُقدم المنصة خدمات إعلانات التوظيف وتسهيل التواصل بين الباحثين عن عمل والشركات. يجب أن يكون استخدامك متوافقاً مع الآداب العامة والقوانين التركية المعمول بها.',
      sec2Title: '٢. سياسة نشر إعلانات الوظائف',
      sec2Text: 'يتحمل معلنو الوظائف المسؤولية الكاملة عن صحة ودقة البيانات وتفاصيل الوظيفة المنشورة. يُمنع منعاً باتاً نشر إعلانات وظيفية وهمية، احتيالية، مضللة، أو تطلب مبالغ مالية مقابل التقديم.',
      sec3Title: '٣. إخلاء المسؤولية',
      sec3Text: 'منصتنا هي وسيط توظيف وإعلانات فقط. لا نتدخل في اتفاقيات العمل ولا نضمن الحصول على وظائف أو مرشحين، ولا نتحمل أي مسؤولية عن أي نزاعات تنشأ بين أصحاب الأعمال والموظفين.',
      sec4Title: '٤. تعديل الشروط',
      sec4Text: 'نحتفظ بالحق في تحديث أو تعديل هذه الشروط في أي وقت لتناسب التغيرات القانونية أو الفنية. تُصبح التعديلات سارية بمجرد نشرها على هذه الصفحة.'
    },
    en: {
      title: 'Terms & Conditions - Istanbul Jobs',
      heading: 'Terms & Conditions',
      lastUpdated: 'Last Updated: June 2026',
      intro: 'Please read these Terms of Service carefully before using our platform. By accessing or using the site, you agree to be bound by these terms.',
      sec1Title: '1. Acceptance of Terms',
      sec1Text: 'Our platform provides recruitment advertising and career tools. Your usage must comply with moral guidelines, international standards, and applicable Turkish laws.',
      sec2Title: '2. Job Posting Policy',
      sec2Text: 'Employers and individuals posting jobs assume full responsibility for the accuracy and legality of the listing details. Spam, fraud, illegal vacancies, or listings asking candidates for payment are strictly prohibited.',
      sec3Title: '3. Disclaimer of Liability',
      sec3Text: 'We act as an advertising venue only. We do not participate in employment agreements or guarantee hiring outcomes, and we are not liable for any disputes arising between employers and candidates.',
      sec4Title: '4. Modifications of Terms',
      sec4Text: 'We reserve the right to modify these terms and conditions at any time. Updates become effective immediately upon posting on this page.'
    },
    tr: {
      title: 'Kullanım Şartları - İstanbul İş İlanları',
      heading: 'Kullanım Şartları',
      lastUpdated: 'Son Güncelleme: Haziran 2026',
      intro: 'Lütfen platformumuzu kullanmadan önce bu kullanım şartlarını dikkatlice okuyunuz. Siteye erişerek veya siteyi kullanarak bu şartlara bağlı kalmayı kabul etmiş olursunuz.',
      sec1Title: '1. Şartların Kabulü',
      sec1Text: 'Platformumuz iş ilanları yayınlama ve kariyer araçları sunar. Kullanımınız genel ahlak kurallarına, uluslararası standartlara ve yürürlükteki Türk kanunlarına uygun olmalıdır.',
      sec2Title: '2. İş İlanı Yayınlama Politikası',
      sec2Text: 'İş ilanı yayınlayan işverenler ve bireyler, ilan detaylarının doğruluğu ve yasallığı konusunda tüm sorumluluğu üstlenirler. Spam, dolandırıcılık, yasa dışı açık pozisyonlar veya adaylardan ödeme talep eden ilanlar kesinlikle yasaktır.',
      sec3Title: '3. Sorumluluk Reddi Beyanı',
      sec3Text: 'Yalnızca bir ilan mecrası olarak faaliyet gösteriyoruz. İş sözleşmelerine dahil olmuyoruz, işe alım sonuçlarını garanti etmiyoruz ve işverenler ile adaylar arasında ortaya çıkabilecek anlaşmazlıklardan sorumlu tutulamayız.',
      sec4Title: '4. Şartların Değiştirilmesi',
      sec4Text: 'Bu şart ve koşulları dilediğimiz zaman değiştirme hakkını saklı tutarız. Güncellemeler bu sayfada yayınlandığı andan itibaren geçerli olur.'
    },
    ru: {
      title: 'Условия использования - Работа в Стамбуле',
      heading: 'Условия использования',
      lastUpdated: 'Последнее обновление: июнь 2026',
      intro: 'Пожалуйста, внимательно ознакомьтесь с настоящими Условиями использования перед использованием нашей платформы. Использование сайта означает согласие с этими условиями.',
      sec1Title: '1. Принятие Условий',
      sec1Text: 'Наша платформа предоставляет рекламные услуги по трудоустройству и инструменты карьеры. Использование должно соответствовать моральным принципам и законодательству Турции.',
      sec2Title: '2. Правила публикации вакансий',
      sec2Text: 'Работодатели несут полную ответственность за точность вакансий. Спам, мошенничество, нелегальные объявления или требование платы с кандидатов строго запрещены.',
      sec3Title: '3. Отказ от ответственности',
      sec3Text: 'Мы выступаем только как площадка объявлений. Мы не участвуем в трудовых договорах и не гарантируем результаты найма, а также не несем ответственности за споры.',
      sec4Title: '4. Изменение Условий',
      sec4Text: 'Мы сохраняем право обновлять эти условия в любое время. Изменения вступают в силу с момента публикации на этой странице.'
    },
    fa: {
      title: 'شرایط استفاده - کاریابی در استانبول',
      heading: 'شرایط استفاده از خدمات',
      lastUpdated: 'آخرین به‌روزرسانی: ژوئن ۲۰۲۶',
      intro: 'لطفاً شرایط استفاده از خدمات را قبل از استفاده از پلتفرم ما به دقت مطالعه کنید. استفاده از سایت به معنای موافقت و پذیرش کامل این شرایط است.',
      sec1Title: '۱. پذیرش شرایط',
      sec1Text: 'پلتفرم ما خدمات ثبت آگهی‌های شغلی و ابزارهای توسعه شغلی ارائه می‌دهد. استفاده شما باید مطابق با قوانین جمهوری ترکیه و هنجارهای اخلاقی عمومی باشد.',
      sec2Title: '۲. قوانین ثبت آگهی استخدام',
      sec2Text: 'کارفرمایانی که آگهی استخدام ثبت می‌کنند مسئولیت کامل صحت و قانونی بودن اطلاعات آن را بر عهده دارند. ثبت آگهی‌های فریب‌کارانه، نامربوط یا درخواست وجه از کارجویان اکیداً ممنوع است.',
      sec3Title: '۳. سلب مسئولیت',
      sec3Text: 'ما صرفاً به عنوان یک بستر انتشار آگهی فعالیت می‌کنیم. ما در قراردادهای کاری بین کارفرما و کارجو دخالتی نداریم و هیچ نتیجه استخدامی را تضمین نمی‌کنیم.',
      sec4Title: '۴. تغییر شرایط',
      sec4Text: 'ما حق به‌روزرسانی و تغییر این شرایط را در هر زمان برای خود محفوظ می‌داریم. تغییرات بلافاصله پس از انتشار در این صفحه اعمال خواهند شد.'
    },
    ur: {
      title: 'شرائط و ضوابط - استنبول میں ملازمتیں',
      heading: 'شرائط و ضوابط',
      lastUpdated: 'آخری اپ ڈیٹ: جون ۲۰۲۶',
      intro: 'براہ کرم ہمارے پلیٹ فارم کو استعمال کرنے سے پہلے ان شرائط کو دھیان سے پڑھ لیں۔ سائٹ کا استعمال ان شرائط کی مکمل قبولیت کی علامت ہے۔',
      sec1Title: '۱. شرائط کا نفاذ',
      sec1Text: 'ہمارا پلیٹ فارم ملازمت کے اشتہارات اور کیریئر ٹولز فراہم کرتا ہے۔ آپ کا سائٹ کا استعمال ترکی کے قوانین اور اخلاقی حدود کے مطابق ہونا چاہیے۔',
      sec2Title: '۲. ملازمت پوسٹ کرنے کے قوانین',
      sec2Text: 'نوکری کا اشتہار دینے والے مالکان معلومات کی سچائی اور قانونی حیثیت کے ذمہ دار ہیں۔ جعلی اشتہارات یا امیدواروں سے پیسے مانگنا سخت ممنوع ہے۔',
      sec3Title: '۳. ذمہ داری کی حد',
      sec3Text: 'ہم صرف ایک اشتہاری پلیٹ فارم ہیں۔ ہم کمپنی اور ملازم کے درمیان کسی بھی معاہدے یا تنازع کے ذمہ دار نہیں ہیں اور نہ ہی ملازمت کی ضمانت دیتے ہیں۔',
      sec4Title: '۴. شرائط میں تبدیلی',
      sec4Text: 'ہم کسی بھی وقت ان شرائط کو تبدیل یا اپ ڈیٹ کرنے کا حق محفوظ رکھتے ہیں۔ تبدیلیاں اس صفحے پر پوسٹ ہوتے ہی لاگو ہوں گی۔'
    }
  }[locale];

  const html = `
    <div class="container" style="max-width: 800px; padding: 60px 20px;">
      <div class="glass-card" style="padding: 40px; border-radius: var(--radius-lg); text-align: ${locale === 'ar' ? 'right' : 'left'};">
        <h1 class="hero-title-gradient" style="font-size: 2.3rem; font-weight: 800; margin-bottom: 8px; text-align: center;">${t.heading}</h1>
        <div style="font-size: 0.85rem; color: var(--text-muted); text-align: center; margin-bottom: 30px;">${t.lastUpdated}</div>
        
        <p style="font-size: 1.05rem; line-height: 1.7; color: var(--text-dark); margin-bottom: 30px; font-weight: 500;">${t.intro}</p>

        <div style="display: flex; flex-direction: column; gap: 28px;">
          <div>
            <h2 style="font-size: 1.25rem; font-weight: 800; color: var(--primary); margin-bottom: 10px;">${t.sec1Title}</h2>
            <p style="color: var(--text-body); line-height: 1.7; font-size: 0.98rem; margin: 0;">${t.sec1Text}</p>
          </div>
          <div>
            <h2 style="font-size: 1.25rem; font-weight: 800; color: var(--primary); margin-bottom: 10px;">${t.sec2Title}</h2>
            <p style="color: var(--text-body); line-height: 1.7; font-size: 0.98rem; margin: 0;">${t.sec2Text}</p>
          </div>
          <div>
            <h2 style="font-size: 1.25rem; font-weight: 800; color: var(--primary); margin-bottom: 10px;">${t.sec3Title}</h2>
            <p style="color: var(--text-body); line-height: 1.7; font-size: 0.98rem; margin: 0;">${t.sec3Text}</p>
          </div>
          <div>
            <h2 style="font-size: 1.25rem; font-weight: 800; color: var(--primary); margin-bottom: 10px;">${t.sec4Title}</h2>
            <p style="color: var(--text-body); line-height: 1.7; font-size: 0.98rem; margin: 0;">${t.sec4Text}</p>
          </div>
          <div>
            <h2 style="font-size: 1.25rem; font-weight: 800; color: var(--primary); margin-bottom: 10px;">
              ${locale === 'ar'
                ? '٥. حقوق الملكية الفكرية وإزالة المحتوى (DMCA)'
                : locale === 'tr'
                ? '5. Fikri Mülkiyet Hakları ve İlan Kaldırma Politikası'
                : '5. Intellectual Property & Listing Takedown Policy'}
            </h2>
            <p style="color: var(--text-body); line-height: 1.7; font-size: 0.98rem; margin: 0;">
              ${locale === 'ar'
                ? 'جميع المقالات والأدلة المهنية والأدوات التفاعلية وتصميمات المنصة محمية بحقوق النشر لمنصة فرص عمل في إسطنبول. في حال رغب أي صاحب عمل أو جهة مالكة لحقوق في تعديل أو إزالة أي إعلان وظيفي أو اسم علامة تجارية من الموقع، تتم الاستجابة الفورية خلال 24–48 ساعة عبر إرسال رابط الصفحة إلى support@jobs-in-istanbul.com.'
                : locale === 'tr'
                ? 'Platformda yer alan özgün rehberler, hesaplama araçları ve tasarım unsurları İstanbul İş İlanları telif hakkı kapsamındadır. Herhangi bir işveren veya hak sahibi, ilan veya marka bilgisinin güncellenmesi ya da kaldırılması için support@jobs-in-istanbul.com adresine sayfa bağlantısını ileterek 24–48 saat içinde işlem talep edebilir.'
                : 'All original guides, interactive calculators, and interface designs are the intellectual property of Jobs in Istanbul. Employers or rights holders requesting immediate edits or removal of any job posting or trademark may email the page URL to support@jobs-in-istanbul.com for action within 24–48 hours.'}
            </p>
          </div>
          <div>
            <h2 style="font-size: 1.25rem; font-weight: 800; color: var(--primary); margin-bottom: 10px;">
              ${locale === 'ar'
                ? '٦. شفافية الإعلانات والروابط الخارجية'
                : locale === 'tr'
                ? '6. Reklam Şeffaflığı ve Üçüncü Taraf Bağlantıları'
                : '6. Advertising Transparency & Third-Party Links'}
            </h2>
            <p style="color: var(--text-body); line-height: 1.7; font-size: 0.98rem; margin: 0;">
              ${locale === 'ar'
                ? 'للحفاظ على مجانية المنصة بالكامل للباحثين عن عمل، قد نعرض إعلانات عبر شبكات إعلانية معتمدة مثل Ezoic. يتم فصل المحتوى التحريري ونتائج الوظائف بشكل كامل ومستقل عن الإعلانات، ويلتزم المستخدم بمراجعة سياسة الخصوصية وملفات تعريف الارتباط الخاصة بنا.'
                : locale === 'tr'
                ? 'Platformun iş arayanlar için tamamen ücretsiz kalmasını sağlamak amacıyla Ezoic gibi yetkili reklam ağları üzerinden reklam gösterilebilir. Editoryal rehberler ve iş ilanları reklam içeriklerinden tamamen bağımsızdır.'
                : 'To keep our portal 100% free for job seekers, we may display ads served by authorized networks including Ezoic. Editorial career guides and job listings remain independent from third-party advertisements.'}
            </p>
          </div>
        </div>
      </div>
    </div>
  `;

  return c.html(renderLayout(c, t.title, html, locale));
});

// PWA Install Landing Page
publicRouter.get('/:locale/install', (c) => {
  const locale = c.req.param('locale') as 'ar' | 'en' | 'tr' | 'ru' | 'fa' | 'ur';
  if (locale !== 'ar' && locale !== 'en' && locale !== 'tr' && locale !== 'ru' && locale !== 'fa' && locale !== 'ur') return c.redirect('/ar/install');

  const isRtl = locale === 'ar';

  const t = {
    ar: {
      title: 'تحميل وتثبيت تطبيق فرص عمل في إسطنبول على الهاتف',
      description: 'دليل بسيط لتثبيت تطبيق فرص عمل في إسطنبول (PWA) على الأندرويد والآيفون لتصفح الوظائف بلمسة واحدة.',
      keywords: 'تثبيت تطبيق وظائف إسطنبول, تنزيل تطبيق فرص عمل في تركيا, تطبيق PWA إسطنبول, تطبيق التوظيف في تركيا',
      heading: 'تثبيت تطبيق فرص عمل في إسطنبول',
      subheading: 'تصفّح وتقدّم لأفضل الوظائف الشاغرة في إسطنبول مباشرةً من شاشتك الرئيسية!',
      featuresTitle: 'مميزات التطبيق المحمول',
      feature1: 'دخول سريع بلمسة واحدة من شاشتك دون كتابة الرابط',
      feature2: 'خفيف جداً (أقل من 1 ميجابايت) ولا يستهلك مساحة أو بطارية',
      feature3: 'يعمل بسلاسة وسرعة فائقة حتى مع اتصالات الإنترنت الضعيفة',
      feature4: 'تصفح فوري وتحديثات لحظية لكل الوظائف الشاغرة',
      iosTitle: '📱 أجهزة الآيفون (iOS)',
      iosStep1: 'افتح متصفح <strong>Safari</strong> وانتقل إلى الموقع.',
      iosStep2: 'اضغط على زر <strong>مشاركة (Share)</strong> (أيقونة المربع مع السهم للأعلى بالأسفل).',
      iosStep3: 'مرر لأسفل القائمة واضغط على خيار <strong>"إضافة إلى الصفحة الرئيسية"</strong> (Add to Home Screen).',
      androidTitle: '🤖 أجهزة الأندرويد (Android)',
      androidStep1: 'افتح متصفح <strong>Chrome</strong> وانتقل إلى الموقع.',
      androidStep2: 'ستظهر لك نافذة منبثقة تقترح عليك التثبيت، اضغط على <strong>"تثبيت التطبيق"</strong> (Install).',
      androidStep3: 'أو اضغط على النقاط الثلاث في أعلى المتصفح واختر <strong>"تثبيت التطبيق"</strong>.',
      btnText: 'الذهاب للرئيسية وتثبيت التطبيق',
      downloadOnPlayStore: 'تنزيل التطبيق من متجر Google Play',
      getItOn: 'حمله من'
    },
    en: {
      title: 'Install Jobs in Istanbul App on Your Mobile',
      description: 'Easy guide to install Jobs in Istanbul app (PWA) on Android & iOS to browse job vacancies in one tap.',
      keywords: 'install istanbul jobs app, download turkey jobs app, jobs in istanbul pwa, turkey recruitment mobile app',
      heading: 'Install Jobs in Istanbul App',
      subheading: 'Browse and apply for the best jobs in Istanbul directly from your home screen!',
      featuresTitle: 'App Key Features',
      feature1: 'Instant one-tap access from your home screen without typing the URL',
      feature2: 'Extremely lightweight (less than 1MB), no storage or battery drain',
      feature3: 'Works smoothly and loads fast even on slow mobile networks',
      feature4: 'Fast navigation and real-time updates of new jobs',
      iosTitle: '📱 iPhone & iPad (iOS)',
      iosStep1: 'Open <strong>Safari</strong> and navigate to jobs-in-istanbul.com.',
      iosStep2: 'Tap the <strong>Share</strong> button (the square icon with an upward arrow at the bottom).',
      iosStep3: 'Scroll down and tap <strong>"Add to Home Screen"</strong>.',
      androidTitle: '🤖 Android Phones',
      androidStep1: 'Open <strong>Chrome</strong> and navigate to jobs-in-istanbul.com.',
      androidStep2: 'Tap the <strong>"Install App"</strong> prompt that appears at the bottom.',
      androidStep3: 'Or tap the three dots in the top-right and select <strong>"Install App"</strong>.',
      btnText: 'Go to Homepage & Install',
      downloadOnPlayStore: 'Download App on Google Play Store',
      getItOn: 'GET IT ON'
    },
    tr: {
      title: 'İstanbul İş İlanları Mobil Uygulamasını Telefonunuza Yükleyin',
      description: 'İstanbul İş İlanları uygulamasını (PWA) Android ve iOS cihazlarınıza yüklemek için kolay rehber. Tek tıkla iş ilanlarına ulaşın.',
      keywords: 'istanbul iş ilanları uygulaması yükle, türkiye iş ilanları mobil indir, istanbul pwa uygulaması, iş ilanları uygulaması',
      heading: 'İstanbul İş İlanları Uygulamasını Yükleyin',
      subheading: "İstanbul'daki en iyi iş ilanlarına doğrudan ana ekranınızdan ulaşın ve başvurun!",
      featuresTitle: 'Uygulama Özellikleri',
      feature1: 'Adresi yazmadan, ana ekranınızdan tek dokunuşla anında erişim',
      feature2: "Son derece hafif (1MB'tan az), depolama alanı ve pil tüketmez",
      feature3: 'Yavaş mobil bağlantılarda bile son derece hızlı ve sorunsuz çalışır',
      feature4: 'Hızlı gezinti ve yeni iş ilanları için anlık güncellemeler',
      iosTitle: '📱 iPhone ve iPad (iOS)',
      iosStep1: '<strong>Safari</strong> tarayıcısını açın ve jobs-in-istanbul.com adresine gidin.',
      iosStep2: 'Paylaş (Share) butonuna tıklayın (kare ve yukarı ok simgesi).',
      iosStep3: 'Listeyi aşağı kaydırın ve <strong>"Ana Ekrana Ekle"</strong> seçeneğini seçin.',
      androidTitle: '🤖 Android Telefonlar',
      androidStep1: '<strong>Chrome</strong> tarayıcısını açın ve jobs-in-istanbul.com adresine gidin.',
      androidStep2: 'Altta beliren <strong>"Uygulamayı Yükle"</strong> bildirimine dokunun.',
      androidStep3: 'Veya sağ üstteki üç noktaya tıklayıp <strong>"Uygulamayı Yükle"</strong> seçeneğini seçin.',
      btnText: 'Ana Sayfaya Git ve Yükle',
      downloadOnPlayStore: 'Google Play Mağazasından İndir',
      getItOn: 'İNDİRİN'
    },
    ru: {
      title: 'Установить мобильное приложение Работа в Стамбуле',
      description: 'Простое руководство по установке приложения PWA Работа в Стамбуле на Android и iOS для просмотра вакансий в одно нажатие.',
      keywords: 'установить приложение работа в стамбуле, скачать приложение вакансии в турции, pwa стамбул, мобильное приложение для работы в турции',
      heading: 'Установить приложение Работа в Стамбуле',
      subheading: 'Ищите и откликайтесь на лучшие вакансии в Стамбуле прямо с главного экрана мобильного телефона!',
      featuresTitle: 'Преимущества мобильного приложения',
      feature1: 'Быстрый доступ в одно касание к вакансиям без ввода веб-адреса',
      feature2: 'Чрезвычайно легкий вес (менее 1 МБ), не разряжает батарею и не занимает память',
      feature3: 'Работает стабильно и быстро загружается даже при слабом интернет-соединении',
      feature4: 'Удобная навигация и обновление вакансий в реальном времени',
      iosTitle: '📱 Устройства Apple (iOS)',
      iosStep1: 'Откройте браузер <strong>Safari</strong> и перейдите на сайт.',
      iosStep2: 'Нажмите кнопку <strong>Поделиться (Share)</strong> (иконка квадрата со стрелкой вверх внизу экрана).',
      iosStep3: 'Прокрутите меню вниз и выберите пункт <strong>"На экран Домой"</strong> (Add to Home Screen).',
      androidTitle: '🤖 Устройства Android',
      androidStep1: 'Откройте браузер <strong>Chrome</strong> и перейдите на сайт.',
      androidStep2: 'Нажмите на всплывающее уведомление <strong>"Установить приложение"</strong>.',
      androidStep3: 'Или нажмите три точки в углу экрана и выберите <strong>"Установить приложение"</strong>.',
      btnText: 'На главную и установить',
      downloadOnPlayStore: 'Скачать приложение в Google Play',
      getItOn: 'СКАЧАТЬ В'
    },
    fa: {
      title: 'نصب اپلیکیشن موبایل کاریابی در استانبول',
      description: 'راهنمای گام به گام نصب اپلیکیشن PWA کاریابی در استانبول بر روی گوشی‌های اندروید و آیفون برای دسترسی آسان به مشاغل با یک کلیک.',
      keywords: 'نصب اپلیکیشن کار در استانبول, دانلود اپلیکیشن کاریابی ترکیه, pwa استانبول, کار در ترکیه برای ایرانیان',
      heading: 'نصب اپلیکیشن کاریابی در استانبول',
      subheading: 'بهترین فرصت‌های شغلی استانبول را مستقیماً از صفحه اصلی گوشی خود جستجو و ثبت‌نام کنید!',
      featuresTitle: 'مزایای نصب اپلیکیشن موبایل',
      feature1: 'دسترسی سریع و مستقیم به لیست مشاغل بدون نیاز به تایپ آدرس سایت',
      feature2: 'بسیار سبک (کمتر از ۱ مگابایت)، بدون مصرف باتری و اشغال فضای ذخیره‌سازی گوشی',
      feature3: 'بارگذاری سریع و عملکرد پایدار حتی در صورت ضعیف بودن اتصال اینترنت',
      feature4: 'ناوبری آسان و به‌روزرسانی آنی آگهی‌های استخدام جدید',
      iosTitle: '📱 دستگاه‌های اپل (iOS)',
      iosStep1: 'مرورگر <strong>Safari</strong> را باز کرده و به وب‌سایت وارد شوید.',
      iosStep2: 'بر روی دکمه <strong>اشتراک‌گذاری (Share)</strong> (آیکون مربع با فلش رو به بالا) کلیک کنید.',
      iosStep3: 'لیست را به پایین بکشید و گزینه <strong>"افزودن به صفحه اصلی" (Add to Home Screen)</strong> را انتخاب کنید.',
      androidTitle: '🤖 گوشی‌های اندرویدی (Android)',
      androidStep1: 'مرورگر <strong>Chrome</strong> را باز کرده و به وب‌سایت وارد شوید.',
      androidStep2: 'بر روی اعلان پاپ‌آپ <strong>"نصب اپلیکیشن"</strong> کلیک کنید.',
      androidStep3: 'یا دکمه سه نقطه بالا را لمس کرده و گزینه <strong>"نصب اپلیکیشن" (Install App)</strong> را انتخاب کنید.',
      btnText: 'انتقال به صفحه اصلی و نصب',
      downloadOnPlayStore: 'دانلود اپلیکیشن از گوگل پلی',
      getItOn: 'دریافت از'
    },
    ur: {
      title: 'ملازمت ایپ انسٹال کریں - استنبول میں ملازمتیں',
      description: 'اینڈرائیڈ اور آئی فون پر استنبول جابز کی PWA موبائل ایپ انسٹال کرنے کا طریقہ تاکہ آپ ایک کلک میں ملازمتیں تلاش کر سکیں۔',
      keywords: 'استنبول جابز ایپ, ترکی نوکری ایپ, PWA استنبول, ترکی میں روزگار',
      heading: 'موبائل ایپ انسٹال کریں',
      subheading: 'استنبول میں ملازمت کے تازہ ترین مواقع براہِ راست اپنے موبائل کی ہوم اسکرین پر حاصل کریں!',
      featuresTitle: 'ایپ انسٹال کرنے کے فائدے',
      feature1: 'بغیر ویب سائٹ کا پتہ ٹائپ کیے فوری اور براہِ راست رسائی',
      feature2: 'بہت ہلکی ایپ (۱ ایم بی سے کم)، جو فون کی میموری اور بیٹری استعمال نہیں کرتی',
      feature3: 'انٹرنیٹ سست ہونے کی صورت میں بھی تیز رفتار لوڈنگ اور کارکردگی',
      feature4: 'نئی ملازمتوں کے بارے میں فوری اپ ڈیٹس اور آسان نیویگیشن',
      iosTitle: '📱 ایپل ڈیوائسز (iOS)',
      iosStep1: 'اپنے آئی فون پر <strong>Safari</strong> براؤزر کھولیں اور ہماری سائٹ پر جائیں۔',
      iosStep2: 'نیچے موجود <strong>شیئر (Share)</strong> بٹن (تیر کا نشان والا مربع) پر کلک کریں۔',
      iosStep3: 'فہرست میں نیچے جا کر <strong>"Add to Home Screen" (ہوم اسکرین پر شامل کریں)</strong> کا انتخاب کریں۔',
      androidTitle: '🤖 اینڈرائیڈ ڈیوائسز (Android)',
      androidStep1: 'اپنے فون پر <strong>Chrome</strong> براؤزر کھولیں اور ہماری سائٹ پر جائیں۔',
      androidStep2: 'اسکرین پر ظاہر ہونے والے <strong>"ایپ انسٹال کریں"</strong> پاپ اپ پر کلک کریں۔',
      androidStep3: 'یا اوپر دائیں کونے میں تین نقطوں پر کلک کر کے <strong>"Install App"</strong> منتخب کریں۔',
      btnText: 'ہوم اسکرین پر جائیں اور انسٹال کریں',
      downloadOnPlayStore: 'گوگل پلے اسٹور سے ایپ ڈاؤن لوڈ کریں',
      getItOn: 'حاصل کریں'
    }
  }[locale];

  const html = `
    <div class="container" style="max-width: 1100px; padding: 60px 20px;">
      <!-- Hero Section -->
      <div style="text-align: center; margin-bottom: 40px;">
        <div style="width: 80px; height: 80px; background: linear-gradient(135deg, #01875f 0%, #004d34 100%); color: white; border-radius: var(--r-xl); display: inline-flex; align-items: center; justify-content: center; font-size: 2.5rem; margin-bottom: 20px; box-shadow: 0 10px 25px rgba(1,135,95,0.3);">
          <i class="fa-brands fa-google-play"></i>
        </div>
        <h1 class="hero-title-gradient" style="font-size: 2.5rem; font-weight: 900; margin-bottom: 12px;">${t.heading}</h1>
        <p style="font-size: 1.15rem; color: var(--text-body); max-width: 650px; margin: 0 auto; line-height: 1.6;">${t.subheading}</p>
      </div>

      <!-- Featured Google Play Hero Banner -->
      <div style="padding: 40px; border-radius: var(--r-xl); background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%); color: white; margin-bottom: 40px; box-shadow: var(--shadow-xl); border: 1px solid rgba(255,255,255,0.1); position: relative; overflow: hidden;">
        <div style="position: absolute; right: -30px; bottom: -30px; font-size: 250px; opacity: 0.05; color: white; pointer-events: none;">
          <i class="fa-brands fa-google-play"></i>
        </div>
        <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 30px; position: relative; z-index: 2;">
          <div style="max-width: 620px;">
            <div style="display: inline-flex; align-items: center; gap: 8px; background: rgba(34,197,94,0.2); border: 1px solid rgba(34,197,94,0.35); padding: 5px 14px; border-radius: 30px; font-size: 0.82rem; font-weight: 700; color: #4ade80; margin-bottom: 14px;">
              <i class="fa-solid fa-circle-check"></i> ${locale === 'ar' ? 'المسار المباشر الموصى به' : 'Official Recommended Path'}
            </div>
            <h2 style="font-size: 2rem; font-weight: 900; color: white; margin-bottom: 12px; line-height: 1.3;">
              ${t.androidTitle} - Google Play
            </h2>
            <p style="font-size: 1.05rem; color: #cbd5e1; line-height: 1.6; margin-bottom: 24px;">
              ${locale === 'ar' 
                ? 'حمّل التطبيق الرسمي المباشر من متجر غوغل بلاي بضغطة زر واحدة واستمتع بكافة الميزات والتنبيهات السريعة على هاتفك.' 
                : 'Download our official app directly from Google Play Store with one tap and get all real-time alerts on your phone.'}
            </p>
            <div style="display: flex; flex-wrap: wrap; gap: 16px; align-items: center;">
              ${renderGooglePlayBadge(t, 'lg')}
              <a href="${PLAY_STORE_URL}" target="_blank" rel="noopener" class="btn" style="background: #01875f; color: white; padding: 12px 24px; border-radius: 10px; font-weight: 800; font-size: 1rem; text-decoration: none; display: inline-flex; align-items: center; gap: 8px; box-shadow: 0 4px 14px rgba(1,135,95,0.4);">
                <i class="fa-brands fa-google-play" style="font-size: 1.2rem;"></i>
                <span>${locale === 'ar' ? 'تحميل من Google Play' : 'Open Google Play Store'}</span>
              </a>
            </div>
          </div>
          <div style="display: flex; align-items: center; justify-content: center; margin: 0 auto;">
            <a href="${PLAY_STORE_URL}" target="_blank" rel="noopener" style="text-decoration: none;">
              <div style="background: white; padding: 16px; border-radius: 20px; text-align: center; box-shadow: 0 12px 30px rgba(0,0,0,0.4);">
                <img width="130" height="130" src="https://api.qrserver.com/v1/create-qr-code/?size=140x140&data=${encodeURIComponent(PLAY_STORE_URL)}" alt="Google Play QR Code" style="width: 130px; height: 130px; display: block; border-radius: 10px;">
                <span style="font-size: 0.75rem; font-weight: 800; color: #0f172a; display: block; margin-top: 8px;">
                  <i class="fa-solid fa-camera"></i> ${locale === 'ar' ? 'افتح الكاميرا وامسح للتحميل' : 'Scan with Camera'}
                </span>
              </div>
            </a>
          </div>
        </div>
      </div>

      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 30px; margin-bottom: 50px;">
        <!-- iOS Card -->
        <div class="glass-card" style="padding: 35px; border-radius: var(--r-lg); display: flex; flex-direction: column; text-align: ${isRtl ? 'right' : 'left'};">
          <h2 style="font-size: 1.4rem; font-weight: 800; color: var(--text-heading); margin-bottom: 24px; display: flex; align-items: center; gap: 12px; border-bottom: 1px solid var(--border); padding-bottom: 12px;">
            ${t.iosTitle}
          </h2>
          <ol style="margin: 0; padding-inline-start: 20px; display: flex; flex-direction: column; gap: 16px; font-size: 1rem; color: var(--text-body); line-height: 1.6;">
            <li>${t.iosStep1}</li>
            <li>${t.iosStep2}</li>
            <li>${t.iosStep3}</li>
          </ol>
        </div>

        <!-- Android PWA Alternative Card -->
        <div class="glass-card" style="padding: 35px; border-radius: var(--r-lg); display: flex; flex-direction: column; text-align: ${isRtl ? 'right' : 'left'};">
          <h2 style="font-size: 1.4rem; font-weight: 800; color: var(--text-heading); margin-bottom: 24px; display: flex; align-items: center; gap: 12px; border-bottom: 1px solid var(--border); padding-bottom: 12px;">
            🌐 ${locale === 'ar' ? 'تثبيت من المتصفح (PWA البديل)' : 'Browser Install (PWA Alternative)'}
          </h2>
          <ol style="margin: 0; padding-inline-start: 20px; display: flex; flex-direction: column; gap: 16px; font-size: 1rem; color: var(--text-body); line-height: 1.6;">
            <li>${t.androidStep1}</li>
            <li>${t.androidStep2}</li>
            <li>${t.androidStep3}</li>
          </ol>
        </div>
      </div>

      <!-- Features Section -->
      <div class="glass-card" style="padding: 40px; border-radius: var(--r-lg); text-align: center; margin-bottom: 50px;">
        <h3 style="font-size: 1.6rem; font-weight: 800; color: var(--text-heading); margin-bottom: 30px;">⚡ ${t.featuresTitle}</h3>
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 24px;">
          <div style="padding: 10px;">
            <div style="font-size: 1.5rem; color: var(--primary); margin-bottom: 12px;"><i class="fa-solid fa-bolt"></i></div>
            <p style="font-size: 0.95rem; color: var(--text-body); font-weight: 600; line-height: 1.5; margin: 0;">${t.feature1}</p>
          </div>
          <div style="padding: 10px;">
            <div style="font-size: 1.5rem; color: #10b981; margin-bottom: 12px;"><i class="fa-solid fa-hard-drive"></i></div>
            <p style="font-size: 0.95rem; color: var(--text-body); font-weight: 600; line-height: 1.5; margin: 0;">${t.feature2}</p>
          </div>
          <div style="padding: 10px;">
            <div style="font-size: 1.5rem; color: #6366f1; margin-bottom: 12px;"><i class="fa-solid fa-wifi"></i></div>
            <p style="font-size: 0.95rem; color: var(--text-body); font-weight: 600; line-height: 1.5; margin: 0;">${t.feature3}</p>
          </div>
          <div style="padding: 10px;">
            <div style="font-size: 1.5rem; color: #f59e0b; margin-bottom: 12px;"><i class="fa-solid fa-arrows-rotate"></i></div>
            <p style="font-size: 0.95rem; color: var(--text-body); font-weight: 600; line-height: 1.5; margin: 0;">${t.feature4}</p>
          </div>
        </div>
      </div>

      <!-- Action Button -->
      <div style="text-align: center; display: flex; gap: 16px; justify-content: center; flex-wrap: wrap;">
        <a href="${PLAY_STORE_URL}" target="_blank" rel="noopener" class="btn" style="padding: 16px 36px; background: #01875f; color: white; font-size: 1.1rem; font-weight: 800; border-radius: var(--r-full); box-shadow: var(--shadow-lg); text-decoration: none; display: inline-flex; align-items: center; gap: 10px; transition: var(--t-base);">
          <i class="fa-brands fa-google-play" style="font-size: 1.3rem;"></i>
          <span>${t.downloadOnPlayStore}</span>
        </a>
        <a href="/${locale}" class="btn btn-primary" style="padding: 16px 36px; font-size: 1.1rem; font-weight: 700; border-radius: var(--r-full); box-shadow: var(--shadow-lg); text-decoration: none; display: inline-flex; align-items: center; gap: 10px; transition: var(--t-base);">
          <i class="fa-solid fa-house"></i>
          <span>${t.btnText}</span>
        </a>
      </div>
    </div>
  `;

  const seoHtml = generateMetaTags(locale, 'submit', {
    title: t.title,
    seoDescription: t.description,
    seoKeywords: t.keywords,
    slug: 'install'
  });

  return c.html(renderLayout(c, t.title, html, locale, seoHtml));
});

// Programmatic District SEO Route handler
publicRouter.get('/:locale/district/:slug', async (c) => {
  const locale = (c.req.param('locale') || 'ar') as 'ar' | 'en' | 'tr' | 'ru' | 'fa' | 'ur';
  const slug = c.req.param('slug')?.toLowerCase() || '';

  const districtObj = ISTANBUL_DISTRICTS.find(d => 
    d.en.toLowerCase().replace(/[^a-z0-9]+/g, '-') === slug || 
    d.en.toLowerCase() === slug
  );

  if (!districtObj) {
    return c.redirect(`/${locale}`);
  }

  const districtNameEn = districtObj.en;
  const districtNameAr = districtObj.ar;
  const districtDisplayName = locale === 'ar' ? districtNameAr : districtNameEn;

  const db = (c.env as any).DB;
  
  let jobs: any[] = [];
  try {
    const jobRows = await db.prepare(
      `SELECT j.id, j.slug, j.data, j.published_at
       FROM documents j
       WHERE j.type_id = 'jobs' AND j.status = 'published' AND j.is_published = 1
         AND (LOWER(j.data) LIKE ? OR LOWER(j.data) LIKE ?)
       ORDER BY j.published_at DESC LIMIT 50`
    ).bind(`%${districtNameEn.toLowerCase()}%`, `%${districtNameAr.toLowerCase()}%`).all();
    
    jobs = (jobRows.results || []).map((row: any) => {
      const parsed = JSON.parse(row.data);
      return { ...parsed, slug: row.slug, publishedAt: row.published_at };
    });
  } catch (err) {
    console.error('District route DB query error:', err);
  }

  const titles: Record<string, string> = {
    ar: `فرص عمل ووظائف في ${districtNameAr} إسطنبول | التقديم المباشر 2026`,
    en: `Jobs in ${districtNameEn}, Istanbul | Apply Directly 2026`,
    tr: `${districtNameEn} İstanbul İş İlanları 2026 | Hemen Başvur`,
    ru: `Работа в Стамбуле, район ${districtNameEn} | Вакансии 2026`,
    fa: `فرصت‌های شغلی و کار در ${districtNameAr} استانبول`,
    ur: `استنبول کے علاقے ${districtNameAr} میں جدید ترین ملازمتیں`
  };

  const descriptions: Record<string, string> = {
    ar: `استكشف أحدث فرص العمل المتاحة في منطقة ${districtNameAr} بإسطنبول. وظائف في شركات ومؤسسات مرموقة مع روابط التقديم المباشرة ورواتب ممتازة.`,
    en: `Browse top vacancies and employment opportunities in ${districtNameEn}, Istanbul. Discover active job listings with direct application links.`,
    tr: `İstanbul ${districtNameEn} bölgesindeki güncel iş ilanlarını inceleyin. Şirketlerin açık pozisyonlarına doğrudan başvurun.`,
    ru: `Найдите свежие вакансии в районе ${districtNameEn} в Стамбуле. Подавайте заявки прямо сейчас в проверенные компании.`,
    fa: `جدیدترین آگهی‌های استخدام و فرصت‌های شغلی در منطقه ${districtNameAr} استانبول. ارسال مستقیم رزومه به کارفرمایان.`,
    ur: `استنبول کے علاقے ${districtNameAr} میں تمام شعبوں کی تازہ ترین نوکریاں دیکھیں۔ فوری درخواست دیں۔`
  };

  const pageTitle = titles[locale] || titles.en;
  const pageDesc = descriptions[locale] || descriptions.en;

  const itemListElement = jobs.slice(0, 10).map((job, idx) => ({
    "@type": "ListItem",
    "position": idx + 1,
    "url": `https://jobs-in-istanbul.com/${locale}/jobs/${job.slug}`,
    "name": job[`title_${locale}`] || job.title_en || job.title_ar
  }));

  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "mainEntity": [
      {
        "@type": "Question",
        "name": locale === 'ar' ? `كيف أجد وظيفة في منطقة ${districtNameAr} بإسطنبول؟` : `How to find a job in ${districtNameEn}, Istanbul?`,
        "acceptedAnswer": {
          "@type": "Answer",
          "text": locale === 'ar' 
            ? `يمكنك تصفح الوظائف المنشورة يومياً في منطقة ${districtNameAr} على منصتنا والتقديم عليها مباشرة بنقرة واحدة.`
            : `You can browse daily updated job postings in ${districtNameEn} on our portal and apply directly with one click.`
        }
      }
    ]
  };

  const canonicalDistLocale = ['ar', 'en', 'tr'].includes(locale) ? locale : 'en';
  const seoHtml = `
    <!-- Primary Meta Tags -->
    <title>${pageTitle}</title>
    <meta name="title" content="${pageTitle}">
    <meta name="description" content="${pageDesc}">
    <meta name="keywords" content="وظائف في ${districtNameAr}, jobs in ${districtNameEn}, ${districtNameEn} iş ilanları, istanbul jobs">
    <meta name="robots" content="${jobs.length > 0 ? 'index, follow' : 'noindex, follow'}">
    ${jobs.length > 0 ? `<meta name="googlebot" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">\n    <meta name="bingbot" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">` : ''}
    <link rel="canonical" href="https://jobs-in-istanbul.com/${canonicalDistLocale}/district/${slug}">
    
    <!-- Hreflang Tags (Primary Genuinely Localized Variants) -->
    <link rel="alternate" hreflang="ar" href="https://jobs-in-istanbul.com/ar/district/${slug}">
    <link rel="alternate" hreflang="en" href="https://jobs-in-istanbul.com/en/district/${slug}">
    <link rel="alternate" hreflang="tr" href="https://jobs-in-istanbul.com/tr/district/${slug}">
    <link rel="alternate" hreflang="x-default" href="https://jobs-in-istanbul.com/en/district/${slug}">

    <!-- Open Graph -->
    <meta property="og:site_name" content="Jobs in Istanbul">
    <meta property="og:type" content="website">
    <meta property="og:title" content="${pageTitle}">
    <meta property="og:description" content="${pageDesc}">
    <meta property="og:url" content="https://jobs-in-istanbul.com/${canonicalDistLocale}/district/${slug}">
    <meta property="og:image" content="https://jobs-in-istanbul.com/public/images/og-share.png">

    <!-- JSON-LD Structured Data -->
    ${itemListElement.length > 0 ? `<script type="application/ld+json">
    ${JSON.stringify({
      "@context": "https://schema.org",
      "@type": "ItemList",
      "name": pageTitle,
      "description": pageDesc,
      "itemListElement": itemListElement
    })}
    </script>` : ''}
    <script type="application/ld+json">
    ${JSON.stringify(faqSchema)}
    </script>
  `;

  let jobCardsHtml = '';
  if (jobs.length === 0) {
    jobCardsHtml = `
      <div class="glass-card" style="padding: 40px; text-align: center; border-radius: var(--r-md); margin-top: 20px;">
        <i class="fa-solid fa-briefcase" style="font-size: 3rem; color: var(--primary); margin-bottom: 16px;"></i>
        <h3 style="font-size: 1.3rem; font-weight: 700; color: var(--text-heading); margin-bottom: 8px;">
          ${locale === 'ar' ? `لا توجد وظائف معلنة حالياً بشكل مباشر في ${districtNameAr}` : `No open jobs directly listed in ${districtNameEn} right now`}
        </h3>
        <p style="color: var(--text-muted); font-size: 0.95rem; max-width: 500px; margin: 0 auto 20px;">
          ${locale === 'ar' ? 'تصفح باقي الوظائف المتاحة في إسطنبول أو اشترك بالقناة لتصلك التحديثات.' : 'Browse all Istanbul jobs or join our Telegram channel for instant alerts.'}
        </p>
        <a href="/${locale}" class="btn btn-primary" style="padding: 10px 24px; border-radius: var(--r-full); font-weight: 700; text-decoration: none;">
          ${locale === 'ar' ? 'تصفح جميع الوظائف' : 'View All Jobs'}
        </a>
      </div>
    `;
  } else {
    jobCardsHtml = jobs.map(job => {
      const title = job[`title_${locale}`] || job.title_en || job.title_ar;
      const company = job.company_name || 'Istanbul Employer';
      const loc = job[`location_${locale}`] || job.location_en || job.location_ar || districtDisplayName;
      const dateStr = new Date(job.publishedAt).toLocaleDateString(locale === 'ar' ? 'ar-EG' : 'en-US', { month: 'short', day: 'numeric' });

      return `
        <div class="job-card glass-card" style="padding: 20px; border-radius: var(--r-md); margin-bottom: 16px; display: flex; flex-direction: column; gap: 12px;">
          <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 16px;">
            <div>
              <h3 style="font-size: 1.15rem; font-weight: 800; color: var(--text-heading); margin-bottom: 6px;">
                <a href="/${locale}/jobs/${job.slug}" style="color: inherit; text-decoration: none;">${title}</a>
              </h3>
              <div style="display: flex; align-items: center; gap: 12px; font-size: 0.88rem; color: var(--text-muted); flex-wrap: wrap;">
                <span><i class="fa-solid fa-building" style="color: var(--primary);"></i> ${company}</span>
                <span><i class="fa-solid fa-location-dot" style="color: var(--accent);"></i> ${loc}</span>
                <span><i class="fa-regular fa-clock"></i> ${dateStr}</span>
              </div>
            </div>
            <a href="/${locale}/jobs/${job.slug}" class="btn btn-primary" style="padding: 8px 18px; font-size: 0.85rem; font-weight: 700; border-radius: var(--r-full); text-decoration: none; white-space: nowrap;">
              ${locale === 'ar' ? 'تفاصيل الوظيفة' : 'View Job'}
            </a>
          </div>
        </div>
      `;
    }).join('');
  }

  const html = `
    <div class="container" style="padding-top: 30px; padding-bottom: 60px;">
      <nav style="font-size: 0.9rem; color: var(--text-muted); margin-bottom: 20px; display: flex; align-items: center; gap: 8px;">
        <a href="/${locale}" style="color: var(--primary); text-decoration: none; font-weight: 600;">
          ${locale === 'ar' ? 'الرئيسية' : 'Home'}
        </a>
        <span>/</span>
        <span style="color: var(--text-heading); font-weight: 700;">${districtDisplayName}</span>
      </nav>

      <div style="background: linear-gradient(135deg, rgba(0,123,255,0.08) 0%, rgba(13,110,253,0.02) 100%); padding: 30px; border-radius: var(--r-lg); border: 1px solid var(--border); margin-bottom: 30px;">
        <h1 style="font-size: 1.8rem; font-weight: 900; color: var(--text-heading); margin-bottom: 10px; display: flex; align-items: center; gap: 12px;">
          <i class="fa-solid fa-location-dot" style="color: var(--primary);"></i>
          <span>${pageTitle}</span>
        </h1>
        <p style="font-size: 1.05rem; color: var(--text-body); max-width: 800px; line-height: 1.6; margin: 0;">
          ${pageDesc}
        </p>
      </div>

      <div style="margin-bottom: 20px; display: flex; justify-content: space-between; align-items: center;">
        <h2 style="font-size: 1.2rem; font-weight: 800; color: var(--text-heading); margin: 0;">
          ${locale === 'ar' ? `الوظائف المتاحة في ${districtNameAr} (${jobs.length})` : `Active Job Vacancies in ${districtNameEn} (${jobs.length})`}
        </h2>
      </div>

      <div class="district-jobs-list">
        ${jobCardsHtml}
      </div>
    </div>
  `;

  return c.html(renderLayout(c, pageTitle, html, locale, seoHtml));
});

// Report Job API Endpoint
publicRouter.post('/:locale/api/report-job', rateLimiter(5, 10), async (c) => {
  try {
    const body = await c.req.json();
    const db = (c.env as any).DB;
    const timestamp = Date.now();
    const reportId = `report-${timestamp}-${Math.random().toString(36).substring(2, 7)}`;

    console.log('[SECURITY ALERT] Job scam/suspicious report received:', body);

    // Save report to documents table or log
    try {
      if (db) {
        await db.prepare(
          `INSERT INTO documents (id, root_id, type_id, status, is_published, is_current_draft, slug, title, data, created_at, updated_at)
           VALUES (?, ?, 'reports', 'published', 1, 1, ?, ?, ?, ?, ?)`
        ).bind(reportId, reportId, reportId, `Report: ${body.jobTitle || body.jobId}`, JSON.stringify({ ...body, createdAt: timestamp }), timestamp, timestamp).run();
      }
    } catch (dbErr) {
      console.error('Failed to write report to DB:', dbErr);
    }

    return c.json({ success: true, message: 'Report submitted successfully' });
  } catch (err: any) {
    return c.json({ error: 'Failed to process report: ' + err.message }, 500);
  }
});

publicRouter.post('/api/report-job', async (c) => {
  return publicRouter.fetch(new Request(`${new URL(c.req.url).origin}/ar/api/report-job`, c.req.raw), c.env, c.executionCtx);
});

// Multilingual HTML Sitemap Hub Page (Crawl-Depth Accelerator for All Search Engines)
publicRouter.get('/:locale/sitemap', (c) => {
  const locale = (c.req.param('locale') || 'ar') as 'ar' | 'en' | 'tr' | 'ru' | 'fa' | 'ur';
  if (!['ar', 'en', 'tr', 'ru', 'fa', 'ur'].includes(locale)) {
    return c.redirect('/ar/sitemap', 301);
  }
  const canonicalLoc = ['ar', 'en', 'tr'].includes(locale) ? locale : 'en';
  const langKey = (['ar', 'en', 'tr'].includes(locale) ? locale : 'en') as 'ar' | 'en' | 'tr';

  const copy = {
    ar: {
      title: 'خريطة الموقع الشاملة | جميع أقسام وأدوات فرص عمل في إسطنبول',
      desc: 'الدليل الكامل لجميع صفحات وأقسام منصة فرص عمل في إسطنبول: بوابات الوظائف التخصصية، دليل الشركات، أحياء إسطنبول الـ 39، الأسعار الحية، وحاسبات العمل والإقامة 2026.',
      h1: 'خريطة الموقع الشاملة',
      sub: 'وصول سريع ومباشر لكافة بوابات التوظيف، الحاسبات القانونية، الأسعار اليومية، وأدلة العمل في إسطنبول وتركيا.',
      secMain: 'الأقسام والمنصات الرئيسية',
      secHubs: 'بوابات الوظائف التخصصية في إسطنبول',
      secTools: 'الأسعار اليومية والحاسبات القانونية والذكية 2026',
      secDistricts: 'وظائف أحياء ومناطق إسطنبول (39 منطقة)',
      secGuides: 'أهم أدلة العمل والإقامة والمعيشة في تركيا',
      secFeeds: 'خرائط XML وخلاصات محركات البحث'
    },
    tr: {
      title: 'Site Haritası | İstanbul İş İlanları Tüm Bölümler ve Araçlar',
      desc: 'İstanbul İş İlanları platformunun tüm sayfaları: sektörel iş portalları, işveren şirketler rehberi, 39 ilçe iş ilanları, canlı piyasa verileri ve 2026 maaş/tazminat hesaplama araçları.',
      h1: 'Kapsamlı Site Haritası',
      sub: 'İstanbul genelindeki tüm iş kategorilerine, resmi hesaplama araçlarına, ilçe ilanlarına ve kariyer rehberlerine tek sayfadan ulaşın.',
      secMain: 'Ana Bölümler ve Rehberler',
      secHubs: 'Özel Sektör ve Kategori İş Portalları',
      secTools: 'Canlı Piyasalar ve 2026 Yasal Hesaplama Araçları',
      secDistricts: 'İstanbul İlçelerine Göre İş İlanları (39 İlçe)',
      secGuides: 'Çalışma İzni ve Kariyer Rehberleri',
      secFeeds: 'XML Site Haritaları ve Arama Motoru Akışları'
    },
    en: {
      title: 'HTML Sitemap | All Istanbul Job Hubs, Calculators & Directories',
      desc: 'Complete directory of Jobs in Istanbul: specialized job boards, hiring companies directory, all 39 Istanbul districts, live TRY/gold/fuel trackers, and 2026 Turkish labor calculators.',
      h1: 'Complete Site Directory & HTML Sitemap',
      sub: 'Direct access to every specialized job portal, employer directory, Istanbul district, daily market tracker, and 2026 legal calculator.',
      secMain: 'Core Portals & Directories',
      secHubs: 'Specialized Istanbul Job Portals',
      secTools: 'Live Turkey Trackers & 2026 Career Calculators',
      secDistricts: 'Jobs by Istanbul District (All 39 Districts)',
      secGuides: 'Featured Turkey Work Permit & Career Guides',
      secFeeds: 'XML Sitemaps & Search Engine Feeds'
    }
  }[langKey];

  const mainLinks = [
    { href: `/${langKey}`, label: langKey === 'ar' ? 'الصفحة الرئيسية — أحدث الوظائف اليوم' : (langKey === 'tr' ? 'Ana Sayfa — Güncel İş İlanları' : 'Home — Latest Istanbul Job Vacancies') },
    { href: `/${langKey}/companies`, label: langKey === 'ar' ? 'دليل الشركات الموظِّفة في إسطنبول' : (langKey === 'tr' ? 'İşveren Şirketler Rehberi' : 'Hiring Companies Directory') },
    { href: `/${langKey}/blog`, label: langKey === 'ar' ? 'مدونة المهنة وأدلة الإقامة والعمل' : (langKey === 'tr' ? 'Kariyer ve Çalışma İzni Blogu' : 'Career & Work Permit Blog') },
    { href: `/${langKey}/insights`, label: langKey === 'ar' ? 'إحصائيات ومؤشرات سوق العمل في إسطنبول' : (langKey === 'tr' ? 'İstanbul İş Piyasası Analizleri' : 'Istanbul Job Market Insights') },
    { href: `/${langKey}/apps`, label: langKey === 'ar' ? 'باقة تطبيقاتنا الرسمية على Google Play' : (langKey === 'tr' ? 'Resmi Google Play Uygulamalarımız' : 'Our Official Google Play Apps') },
    { href: `/${langKey}/submit-job`, label: langKey === 'ar' ? 'أعلن عن وظيفة شاغرة مجاناً' : (langKey === 'tr' ? 'Ücretsiz İş İlanı Yayınla' : 'Post a Job Vacancy') },
    { href: `/${langKey}/about`, label: langKey === 'ar' ? 'من نحن' : (langKey === 'tr' ? 'Hakkımızda' : 'About Us') },
    { href: `/${langKey}/contact`, label: langKey === 'ar' ? 'اتصل بنا' : (langKey === 'tr' ? 'İletişim' : 'Contact Us') }
  ];

  const toolLinks = [
    { href: `/${langKey}/tools`, label: langKey === 'ar' ? 'مركز جميع الأدوات والحاسبات المجانية في إسطنبول وتركيا (22 أداة)' : (langKey === 'tr' ? 'İstanbul ve Türkiye Tüm Ücretsiz Araçlar Merkezi (22 Araç)' : 'Istanbul & Turkey Complete 22 Free Tools Hub') },
    { href: `/${langKey}/currency-prices`, label: langKey === 'ar' ? 'أسعار العملات والليرة التركية اليوم' : (langKey === 'tr' ? 'Canlı Döviz Kurları' : 'Live TRY Currency Exchange Rates') },
    { href: `/${langKey}/gold-prices`, label: langKey === 'ar' ? 'أسعار الذهب في تركيا لحظة بلحظة' : (langKey === 'tr' ? 'Canlı Altın Fiyatları' : 'Live Turkey Gold Prices') },
    { href: `/${langKey}/akaryakit-fiyatlari`, label: langKey === 'ar' ? 'أسعار الوقود والبنزين والمازوت في إسطنبول' : (langKey === 'tr' ? 'Güncel Akaryakıt Fiyatları' : 'Istanbul Fuel & Gasoline Prices') },
    { href: `/${langKey}/nobetci-eczane`, label: langKey === 'ar' ? 'الصيدليات المناوبة اليوم في إسطنبول (24 ساعة)' : (langKey === 'tr' ? 'İstanbul Nöbetçi Eczaneler' : 'Istanbul 24/7 On-Duty Pharmacies') },
    { href: `/${langKey}/salary-calculator-2026`, label: langKey === 'ar' ? 'حاسبة صافي الأجور وضرائب SGK لعام 2026' : (langKey === 'tr' ? '2026 Netten Brüte Maaş Hesaplama' : '2026 Net-to-Gross Salary & SGK Calculator') },
    { href: `/${langKey}/kidem-tazminati-hesaplama`, label: langKey === 'ar' ? 'حاسبة تعويض نهاية الخدمة في تركيا (Kıdem)' : (langKey === 'tr' ? 'Kıdem Tazminatı Hesaplama 2026' : 'Turkish Severance Pay Calculator') },
    { href: `/${langKey}/dilekce-generator`, label: langKey === 'ar' ? 'مولّد الخطابات والطلبات التركية الرسمية (Dilekçe PDF)' : (langKey === 'tr' ? 'Resmi İstifa, İzin ve Kira Dilekçesi Oluşturucu (PDF)' : 'Official Turkish Work & Lease Letter Studio (Dilekçe PDF)') },
    { href: `/${langKey}/istanbulkart-calculator`, label: langKey === 'ar' ? 'حاسبة أسعار كرت إسطنبول واشتراك Mavi Kart لعام 2026' : (langKey === 'tr' ? '2026 İstanbulkart ve Aylık Mavi Kart Hesaplama' : '2026 Istanbulkart & Monthly Mavi Kart Commute Calculator') },
    { href: `/${langKey}/ikamet-calculator`, label: langKey === 'ar' ? 'حاسبة تكاليف الإقامة والتأمين الصحي في تركيا 2026' : (langKey === 'tr' ? '2026 İkamet İzni Harç ve Sağlık Sigortası Hesaplama' : '2026 Turkey Residence Permit (İkamet) & Insurance Estimator') },
    { href: `/${langKey}/imei-calculator`, label: langKey === 'ar' ? 'حاسبة مهلة الـ 120+120 يوم وتتريك الهواتف IMEI في تركيا' : (langKey === 'tr' ? '2026 IMEI Kayıt Ücreti ve 120+120 Gün Takip Hesaplayıcı' : '2026 Foreign Phone 120+120 Days & IMEI Tax Calculator') },
    { href: `/${langKey}/prayer-times`, label: langKey === 'ar' ? 'مواقيت الصلاة في إسطنبول وتركيا اليوم (بتوقيت الديانة)' : (langKey === 'tr' ? 'İstanbul ve 12 İl Diyanet Namaz Vakitleri Bugün' : 'Official Diyanet Prayer Times for 12 Turkish Cities') },
    { href: `/${langKey}/turkey-holidays`, label: langKey === 'ar' ? 'تقويم العطل الرسمية في تركيا 2026–2027 وحاسبة أجر العمل في العطلة' : (langKey === 'tr' ? '2026–2027 Resmi Tatiller, MEB Takvimi ve Bayram Mesaisi' : '2026–2027 Turkey Public Holidays & Holiday Overtime Calculator') },
    { href: `/${langKey}/istanbul-guide-directory`, label: langKey === 'ar' ? 'دليل الرموز البريدية لأحياء إسطنبول الـ 39 وأرقام الطوارئ' : (langKey === 'tr' ? 'İstanbul 39 İlçe Posta Kodları ve Acil Telefonlar' : 'Istanbul All 39 Districts Postal Codes & Emergency Hotlines') },
    { href: `/${langKey}/kira-artis-orani`, label: langKey === 'ar' ? 'حاسبة نسبة الزيادة القانونية للإيجار (TÜFE)' : (langKey === 'tr' ? 'TÜFE Yasal Kira Artış Oranı Hesaplama' : 'Legal Rent Increase Calculator (TÜFE)') },
    { href: `/${langKey}/work-permit-eligibility`, label: langKey === 'ar' ? 'فاحص وحاسبة أهلية إذن العمل التركي 2026' : (langKey === 'tr' ? 'Çalışma İzni Uygunluk Sihirbazı' : 'Turkish Work Permit Eligibility Wizard') },
    { href: `/${langKey}/investor-calculator`, label: langKey === 'ar' ? 'حاسبة تأسيس الشركات وتوظيف الأجانب للمستثمرين' : (langKey === 'tr' ? 'Yatırımcı Şirket Kuruluş Maliyet Hesaplama' : 'Investor Company Setup Calculator') },
    { href: `/${langKey}/workplace-quiz`, label: langKey === 'ar' ? 'اختبار مصطلحات ولغة العمل التركية' : (langKey === 'tr' ? 'İş Yeri Türkçesi Testi' : 'Workplace Turkish Vocabulary Quiz') },
    { href: `/${langKey}/cv-optimizer`, label: langKey === 'ar' ? 'تحسين السيرة الذاتية بالذكاء الاصطناعي' : (langKey === 'tr' ? 'Yapay Zeka CV Geliştirici' : 'AI CV & Resume Optimizer') },
    { href: `/${langKey}/ats-scanner`, label: langKey === 'ar' ? 'فاحص توافق السيرة الذاتية مع أنظمة ATS' : (langKey === 'tr' ? 'ATS Özgeçmiş Uyumluluk Tarayıcı' : 'AI ATS Resume Scanner') },
    { href: `/${langKey}/resume-builder`, label: langKey === 'ar' ? 'منشئ السيرة الذاتية الاحترافية PDF' : (langKey === 'tr' ? 'Profesyonel PDF CV Oluşturucu' : 'Interactive PDF Resume Builder') },
    { href: `/${langKey}/ai-job-matcher`, label: langKey === 'ar' ? 'مطابق الوظائف الذكي بالذكاء الاصطناعي' : (langKey === 'tr' ? 'Yapay Zeka İş Eşleştirici' : 'AI Smart Job Matcher') }
  ];

  const articlesList = ((seededArticles as any)?.[langKey] || (seededArticles as any)?.en || [])
    .filter((a: any) => a?.slug && !EXCLUDED_SITEMAP_BLOG_SLUGS.has(a.slug))
    .slice(0, 24);

  const seoHtml = `
    <title>${copy.title}</title>
    <meta name="title" content="${copy.title}">
    <meta name="description" content="${copy.desc}">
    <meta name="robots" content="index, follow">
    <meta name="googlebot" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">
    <meta name="bingbot" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">
    <link rel="canonical" href="https://jobs-in-istanbul.com/${canonicalLoc}/sitemap">
    <link rel="alternate" hreflang="ar" href="https://jobs-in-istanbul.com/ar/sitemap">
    <link rel="alternate" hreflang="en" href="https://jobs-in-istanbul.com/en/sitemap">
    <link rel="alternate" hreflang="tr" href="https://jobs-in-istanbul.com/tr/sitemap">
    <link rel="alternate" hreflang="x-default" href="https://jobs-in-istanbul.com/en/sitemap">
    <meta property="og:site_name" content="Jobs in Istanbul">
    <meta property="og:type" content="website">
    <meta property="og:title" content="${copy.title}">
    <meta property="og:description" content="${copy.desc}">
    <meta property="og:url" content="https://jobs-in-istanbul.com/${canonicalLoc}/sitemap">
    <meta property="og:image" content="https://jobs-in-istanbul.com/public/images/og-share.png">
    <script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      "itemListElement": [
        { "@type": "ListItem", "position": 1, "name": "Jobs in Istanbul", "item": `https://jobs-in-istanbul.com/${canonicalLoc}` },
        { "@type": "ListItem", "position": 2, "name": copy.h1, "item": `https://jobs-in-istanbul.com/${canonicalLoc}/sitemap` }
      ]
    })}</script>
  `;

  const cardStyle = 'background:var(--bg-card);border:1px solid var(--border);border-radius:18px;padding:24px;margin-bottom:24px;box-shadow:var(--shadow-sm);';
  const gridStyle = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:10px;list-style:none;padding:0;margin:0;';
  const linkStyle = 'display:block;padding:10px 14px;border-radius:10px;background:var(--bg-subtle);color:var(--text-heading);font-weight:600;font-size:0.9rem;text-decoration:none;border:1px solid transparent;transition:all 0.15s;';

  const bodyHtml = `
    <div class="container" style="max-width:1240px;padding:36px 20px 72px;">
      <div style="background:linear-gradient(135deg,#0f172a 0%,#1e3a8a 100%);color:#fff;padding:34px 28px;border-radius:22px;margin-bottom:28px;">
        <h1 style="margin:0 0 10px 0;font-size:clamp(1.5rem,3vw,2.1rem);font-weight:900;color:#fff;">${copy.h1}</h1>
        <p style="margin:0;color:#cbd5e1;font-size:0.98rem;max-width:820px;line-height:1.7;">${copy.sub}</p>
      </div>

      <section style="${cardStyle}">
        <h2 style="font-size:1.2rem;font-weight:800;margin:0 0 16px 0;color:var(--text-heading);">${copy.secMain}</h2>
        <ul style="${gridStyle}">
          ${mainLinks.map(l => `<li><a href="${l.href}" style="${linkStyle}">${l.label}</a></li>`).join('')}
        </ul>
      </section>

      <section style="${cardStyle}">
        <h2 style="font-size:1.2rem;font-weight:800;margin:0 0 16px 0;color:var(--text-heading);">${copy.secHubs}</h2>
        <ul style="${gridStyle}">
          ${SPECIALIZED_PAGES.map(sp => `<li><a href="/${langKey}/${sp.type}" style="${linkStyle}">${(sp.titles as any)[langKey] || sp.titles.en}</a></li>`).join('')}
        </ul>
      </section>

      <section style="${cardStyle}">
        <h2 style="font-size:1.2rem;font-weight:800;margin:0 0 16px 0;color:var(--text-heading);">${copy.secTools}</h2>
        <ul style="${gridStyle}">
          ${toolLinks.map(l => `<li><a href="${l.href}" style="${linkStyle}">${l.label}</a></li>`).join('')}
        </ul>
      </section>

      <section style="${cardStyle}">
        <h2 style="font-size:1.2rem;font-weight:800;margin:0 0 16px 0;color:var(--text-heading);">${copy.secDistricts}</h2>
        <ul style="display:grid;grid-template-columns:repeat(auto-fill,minmax(185px,1fr));gap:8px;list-style:none;padding:0;margin:0;">
          ${ISTANBUL_DISTRICTS.map(d => {
            const dSlug = d.en.toLowerCase().replace(/[^a-z0-9]+/g, '-');
            const dLabel = langKey === 'ar' ? `وظائف ${d.ar}` : (langKey === 'tr' ? `${d.en} İş İlanları` : `Jobs in ${d.en}`);
            return `<li><a href="/${langKey}/district/${dSlug}" style="${linkStyle}">${dLabel}</a></li>`;
          }).join('')}
        </ul>
      </section>

      <section style="${cardStyle}">
        <h2 style="font-size:1.2rem;font-weight:800;margin:0 0 16px 0;color:var(--text-heading);">${copy.secGuides}</h2>
        <ul style="${gridStyle}">
          ${articlesList.map((a: any) => `<li><a href="/${langKey}/blog/${a.slug}" style="${linkStyle}">${a.title}</a></li>`).join('')}
        </ul>
      </section>

      <section style="${cardStyle}">
        <h2 style="font-size:1.1rem;font-weight:800;margin:0 0 14px 0;color:var(--text-heading);">${copy.secFeeds}</h2>
        <div style="display:flex;flex-wrap:wrap;gap:10px;">
          <a href="/sitemap.xml" style="${linkStyle}">XML Sitemap Index</a>
          <a href="/sitemap-jobs.xml" style="${linkStyle}">Jobs XML Sitemap</a>
          <a href="/sitemap-companies.xml" style="${linkStyle}">Companies XML Sitemap</a>
          <a href="/sitemap-blog.xml" style="${linkStyle}">Blog XML Sitemap</a>
          <a href="/sitemap-districts.xml" style="${linkStyle}">Districts XML Sitemap</a>
          <a href="/${langKey}/rss.xml" style="${linkStyle}">RSS 2.0 Feed (${langKey.toUpperCase()})</a>
          <a href="/llms.txt" style="${linkStyle}">AI Search Directory (llms.txt)</a>
        </div>
      </section>
    </div>
  `;

  return c.html(renderLayout(c, copy.title, bodyHtml, locale, seoHtml));
});

// Hiring Companies Directory Page Handler
publicRouter.get('/:locale/companies', async (c) => {
  const locale = (c.req.param('locale') || 'ar') as 'ar' | 'en' | 'tr' | 'ru' | 'fa' | 'ur';
  if (locale !== 'ar' && locale !== 'en' && locale !== 'tr' && locale !== 'ru' && locale !== 'fa' && locale !== 'ur') {
    return c.redirect('/ar/companies');
  }

  const db = (c.env as any).DB;
  const searchQ = (c.req.query('q') || '').trim().toLowerCase();

  let companiesList: any[] = [];
  const jobCountsByCompany = new Map<string, number>();

  try {
    if (db) {
      const compRows = await safeQuery(() => db.prepare(
        `SELECT id, slug, data FROM documents WHERE type_id = 'companies' AND status = 'published' AND is_published = 1 ORDER BY updated_at DESC LIMIT 120`
      ).all(), 1, 50);

      companiesList = (compRows?.results || []).map((row: any) => {
        const parsed = JSON.parse(row.data || '{}');
        return {
          id: row.id,
          slug: row.slug || row.id,
          name: parsed.name || row.slug,
          logo: parsed.logo || '',
          website: parsed.website || '',
          verified: parsed.verified === true,
          description: isPlaceholderCompanyDesc(parsed.description) ? '' : (parsed.description || '')
        };
      }).filter((comp: any) =>
        comp.name &&
        comp.slug &&
        !/^(?:acme(?:\s+\w+)*|adwhit|company|unknown|unspecified.*|shop\s*owner|istanbul\s+employer)$/i.test(String(comp.name).trim())
      );

      const cutoff = Date.now() - JOB_VALIDITY_DAYS * 86400000;
      const activeJobRows = await safeQuery(() => db.prepare(
        `SELECT json_extract(data, '$.company') AS comp_id, COUNT(*) AS cnt
         FROM documents
         WHERE type_id = 'jobs' AND status = 'published' AND is_published = 1 AND deleted_at IS NULL AND published_at >= ?
         GROUP BY comp_id`
      ).bind(cutoff).all(), 1, 50);

      for (const r of (activeJobRows?.results || [])) {
        if (r.comp_id) {
          jobCountsByCompany.set(String(r.comp_id), Number(r.cnt) || 0);
        }
      }
    }
  } catch (e) {}

  if (companiesList.length === 0) {
    companiesList = getFallbackCompanies().map((fc: any) => ({
      id: fc.id,
      slug: fc.slug || fc.id,
      name: fc.name,
      logo: fc.logo || '',
      website: fc.website || '',
      verified: fc.verified === true,
      description: isPlaceholderCompanyDesc(fc.description) ? '' : (fc.description || '')
    }));
  }

  // Sort companies: active jobs desc, verified first, custom description first
  companiesList.sort((a, b) => {
    const ca = jobCountsByCompany.get(a.id) || jobCountsByCompany.get(a.slug) || 0;
    const cb = jobCountsByCompany.get(b.id) || jobCountsByCompany.get(b.slug) || 0;
    if (cb !== ca) return cb - ca;
    if (a.verified !== b.verified) return a.verified ? -1 : 1;
    if (Boolean(a.description) !== Boolean(b.description)) return a.description ? -1 : 1;
    return String(a.name).localeCompare(String(b.name));
  });

  if (searchQ) {
    companiesList = companiesList.filter(comp =>
      String(comp.name).toLowerCase().includes(searchQ) ||
      String(comp.description).toLowerCase().includes(searchQ)
    );
  }

  const displayedCompanies = companiesList.slice(0, 60);

  const labels: Record<string, any> = {
    ar: {
      title: 'دليل الشركات الموظِّفة في إسطنبول 2026 | جهات العمل والوظائف الشاغرة',
      desc: 'استعرض أبرز الشركات والمؤسسات التي توظف في إسطنبول لعام 2026 في مجالات السياحة، العقارات، البرمجة، التجارة، والمصانع مع الوظائف المتاحة حالياً.',
      heading: 'دليل الشركات وجهات العمل في إسطنبول',
      sub: 'تصفح ملفات الشركات المعلنة عن شواغر وظيفية في إسطنبول وتعرّف على الفرص المفتوحة لدى كل شركة.',
      searchPlh: 'ابحث عن اسم شركة في إسطنبول...',
      searchBtn: 'بحث',
      openJobs: (n: number) => n > 0 ? `${n} وظيفة متاحة` : 'ملف الشركة',
      viewProfile: 'عرض الوظائف والملف ←',
      postCta: 'أضف شركتك وانشر وظيفة مجاناً'
    },
    tr: {
      title: 'İstanbul İşveren Şirketler Rehberi 2026 | Açık İş İlanları',
      desc: 'İstanbul genelinde personel alımı yapan şirketlerin profillerini ve güncel açık iş pozisyonlarını inceleyin.',
      heading: 'İstanbul İşveren Şirketler Rehberi',
      sub: 'İstanbul\'da aktif iş ilanı yayınlayan firmaları keşfedin ve açık pozisyonlara doğrudan başvurun.',
      searchPlh: 'Şirket adına göre ara...',
      searchBtn: 'Ara',
      openJobs: (n: number) => n > 0 ? `${n} Açık İlan` : 'Şirket Profili',
      viewProfile: 'Profili ve İlanları Gör ←',
      postCta: 'Ücretsiz İş İlanı Yayınla'
    },
    en: {
      title: 'Top Hiring Companies in Istanbul 2026 | Employer Directory & Open Jobs',
      desc: 'Explore companies and employers actively hiring in Istanbul across tech, medical tourism, real estate, logistics, and hospitality.',
      heading: 'Istanbul Hiring Companies Directory',
      sub: 'Browse employer profiles in Istanbul and apply directly to their open vacancies.',
      searchPlh: 'Search company name...',
      searchBtn: 'Search',
      openJobs: (n: number) => n > 0 ? `${n} Open Jobs` : 'Employer Profile',
      viewProfile: 'View Profile & Jobs →',
      postCta: 'Post a Job Free'
    }
  };
  const tc = labels[locale] || labels.en;

  const seoHtml = generateMetaTags(locale, 'home', {
    title: tc.title,
    description: tc.desc,
    slug: 'companies',
    robots: searchQ ? 'noindex, follow' : undefined
  }) + `\n<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: locale === 'ar' ? 'الرئيسية' : (locale === 'tr' ? 'Anasayfa' : 'Home'), item: `https://jobs-in-istanbul.com/${locale}` },
      { '@type': 'ListItem', position: 2, name: tc.heading, item: `https://jobs-in-istanbul.com/${locale}/companies` }
    ]
  })}</script>`;

  const cardsHtml = displayedCompanies.map((comp: any) => {
    const initial = String(comp.name || 'C').charAt(0).toUpperCase();
    const openCount = jobCountsByCompany.get(comp.id) || jobCountsByCompany.get(comp.slug) || 0;
    const summary = comp.description
      ? comp.description.slice(0, 110) + (comp.description.length > 110 ? '…' : '')
      : (locale === 'ar' ? 'جهة عمل تنشر شواغر وظيفية في إسطنبول.' : (locale === 'tr' ? 'İstanbul\'da iş fırsatları sunan işveren.' : 'Employer recruiting talent in Istanbul.'));
    return `
      <a href="/${locale}/companies/${comp.slug}" class="glass-card" style="display: flex; flex-direction: column; justify-content: space-between; padding: 22px; border-radius: 16px; border: 1px solid var(--border); background: var(--bg-card); text-decoration: none; transition: transform 0.2s, border-color 0.2s;" onmouseover="this.style.transform='translateY(-3px)'; this.style.borderColor='var(--primary)'" onmouseout="this.style.transform='none'; this.style.borderColor='var(--border)'">
        <div>
          <div style="display: flex; align-items: center; gap: 14px; margin-bottom: 12px;">
            <div style="width: 50px; height: 50px; border-radius: 12px; background: var(--primary-light); color: var(--primary); display: flex; align-items: center; justify-content: center; font-weight: 900; font-size: 1.2rem; flex-shrink: 0; overflow: hidden;">
              ${comp.logo ? `<img src="${comp.logo}" alt="${comp.name}" width="50" height="50" loading="lazy" style="width:100%;height:100%;object-fit:cover;" onerror="this.style.display='none';this.parentElement.textContent='${initial}';">` : initial}
            </div>
            <div style="min-width: 0;">
              <h2 style="font-size: 1.05rem; font-weight: 800; color: var(--text-heading); margin: 0 0 4px 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                ${comp.name}
                ${comp.verified ? `<i class="fa-solid fa-circle-check" style="color: #10b981; font-size: 0.85rem; margin-inline-start: 4px;" title="Verified"></i>` : ''}
              </h2>
              <span style="display: inline-block; font-size: 0.76rem; font-weight: 700; padding: 2px 9px; border-radius: 999px; background: ${openCount > 0 ? 'rgba(16, 185, 129, 0.12)' : 'var(--bg-subtle)'}; color: ${openCount > 0 ? '#059669' : 'var(--text-muted)'};">
                ${tc.openJobs(openCount)}
              </span>
            </div>
          </div>
          <p style="font-size: 0.86rem; color: var(--text-muted); line-height: 1.55; margin: 0 0 16px 0;">${summary}</p>
        </div>
        <div style="font-size: 0.84rem; font-weight: 800; color: var(--primary);">${tc.viewProfile}</div>
      </a>
    `;
  }).join('');

  const html = `
    <div class="container" style="max-width: 1240px; padding: 36px 20px 72px;">
      <div style="background: var(--bg-card); border: 1px solid var(--border); border-radius: 22px; padding: 32px 28px; margin-bottom: 28px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 20px;">
        <div style="max-width: 680px;">
          <h1 style="font-size: clamp(1.5rem, 3.5vw, 2.1rem); font-weight: 900; color: var(--text-heading); margin: 0 0 8px 0;">${tc.heading}</h1>
          <p style="font-size: 0.96rem; color: var(--text-muted); margin: 0; line-height: 1.6;">${tc.sub}</p>
        </div>
        <a href="/${locale}/submit-job" class="btn-primary" style="padding: 12px 22px; border-radius: 12px; font-weight: 800; text-decoration: none;">
          <i class="fa-solid fa-plus"></i> ${tc.postCta}
        </a>
      </div>

      <form method="GET" action="/${locale}/companies" style="display: flex; gap: 10px; margin-bottom: 28px; max-width: 560px;">
        <input type="text" name="q" value="${searchQ.replace(/"/g, '&quot;')}" placeholder="${tc.searchPlh}" style="flex: 1; padding: 12px 16px; border-radius: 12px; border: 1.5px solid var(--border); background: var(--bg-card); color: var(--text-heading); font-size: 0.95rem;">
        <button type="submit" class="btn-primary" style="padding: 12px 22px; border-radius: 12px; border: none; cursor: pointer; font-weight: 800;">${tc.searchBtn}</button>
      </form>

      <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)); gap: 20px;">
        ${cardsHtml}
      </div>
    </div>
  `;

  return c.html(renderLayout(c, tc.title, html, locale, seoHtml));
});

// Company Profile Page Handler
publicRouter.get('/:locale/companies/:slug', async (c) => {
  const locale = (c.req.param('locale') || 'ar') as 'ar' | 'en' | 'tr' | 'ru' | 'fa' | 'ur';
  const slug = c.req.param('slug')?.toLowerCase() || '';
  const db = (c.env as any).DB;

  if (locale !== 'ar' && locale !== 'en' && locale !== 'tr' && locale !== 'ru' && locale !== 'fa' && locale !== 'ur') {
    return c.redirect('/ar');
  }

  // Fetch company
  let companyData: any = null;
  let companyId = '';
  try {
    const compRow = await db.prepare(
      `SELECT id, data FROM documents WHERE type_id = 'companies' AND (slug = ? OR id = ? OR LOWER(title) = ?) LIMIT 1`
    ).bind(slug, slug, slug.replace(/-/g, ' ')).first();

    if (compRow) {
      companyId = compRow.id;
      companyData = JSON.parse(compRow.data);
    }
  } catch (e) {
    console.error('Error fetching company:', e);
  }

  const companyName = companyData?.name || slug.split('-').map((s: string) => s.charAt(0).toUpperCase() + s.slice(1)).join(' ');
  const companyLogo = companyData?.logo || '';
  // Scraper-generated companies carry an internal placeholder description — never show it publicly
  const rawCompanyDesc = isPlaceholderCompanyDesc(companyData?.description) ? '' : (companyData?.description || '');
  const companyDesc = rawCompanyDesc || (locale === 'ar' ? `جهة توظيف تنشر وظائف في إسطنبول.` : (locale === 'tr' ? `İstanbul'da iş ilanı yayınlayan işveren.` : `Employer posting jobs in Istanbul, Turkey.`));
  const companyVerified = companyData?.verified === true;
  const companyWebsite = companyData?.website || '';

  // Fetch Active Jobs & Past Jobs
  let activeJobs: any[] = [];
  try {
    const jobRows = await db.prepare(
      `SELECT id, slug, data, published_at FROM documents WHERE type_id = 'jobs' AND is_published = 1 AND (JSON_EXTRACT(data, '$.company') = ? OR LOWER(data) LIKE ?) ORDER BY published_at DESC LIMIT 30`
    ).bind(companyId || slug, `%${companyName.toLowerCase()}%`).all();

    activeJobs = (jobRows.results || []).map((row: any) => ({
      id: row.id,
      slug: row.slug,
      publishedAt: row.published_at,
      ...JSON.parse(row.data)
    }));
  } catch (err) {
    console.error('Error fetching company jobs:', err);
  }

  const pageTitle = locale === 'ar' 
    ? `وظائف شركة ${companyName} في إسطنبول | فرص العمل المتاحة 2026` 
    : (locale === 'tr' ? `${companyName} İstanbul İş İlanları 2026` : `${companyName} Jobs in Istanbul 2026`);

  const pageDesc = locale === 'ar'
    ? `تعرف على شركة ${companyName}، نبذة عن الشركة، وأحدث الوظائف الشاغرة وفرص العمل المعلنة حالياً في إسطنبول.`
    : `Explore ${companyName} company profile and browse active job openings in Istanbul, Turkey.`;

  const html = `
    <div class="container" style="padding-top: 30px; padding-bottom: 60px;">
      <nav style="font-size: 0.9rem; color: var(--text-muted); margin-bottom: 20px; display: flex; align-items: center; gap: 8px;">
        <a href="/${locale}" style="color: var(--primary); text-decoration: none; font-weight: 600;">${locale === 'ar' ? 'الرئيسية' : 'Home'}</a>
        <span>/</span>
        <span style="color: var(--text-heading); font-weight: 700;">${companyName}</span>
      </nav>

      <!-- Company Profile Banner -->
      <div class="glass-card" style="padding: 36px; border-radius: var(--radius-lg); margin-bottom: 36px; display: flex; align-items: center; gap: 24px; flex-wrap: wrap;">
        <div style="width: 90px; height: 90px; border-radius: var(--radius-md); background: var(--bg-site); border: 2px solid var(--border); display: flex; align-items: center; justify-content: center; font-size: 2.2rem; font-weight: 900; color: var(--primary); overflow: hidden; flex-shrink: 0; box-shadow: var(--shadow-sm);">
          ${companyLogo ? `<img src="${companyLogo}" alt="${companyName}" style="width:100%; height:100%; object-fit:contain;">` : companyName.charAt(0)}
        </div>
        <div style="flex: 1; min-width: 250px;">
          <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 6px;">
            <h1 style="font-size: 1.8rem; font-weight: 900; color: var(--text-dark); margin: 0;">${companyName}</h1>
            ${companyVerified ? `<span class="tag" style="background: rgba(16,185,129,0.12); color: #059669; border: 1px solid rgba(16,185,129,0.25); font-weight: 700; font-size: 0.8rem;">
              <i class="fa-solid fa-circle-check"></i> ${locale === 'ar' ? 'جهة عمل موثقة' : (locale === 'tr' ? 'Doğrulanmış İşveren' : 'Verified Employer')}
            </span>` : ''}
          </div>
          <p style="color: var(--text-muted); font-size: 0.95rem; line-height: 1.6; margin: 0 0 12px 0;">${companyDesc}</p>
          ${companyWebsite ? `<a href="${companyWebsite}" target="_blank" rel="noopener" style="color: var(--primary); font-weight: 700; font-size: 0.9rem; text-decoration: none; display: inline-flex; align-items: center; gap: 6px;"><i class="fa-solid fa-globe"></i> ${locale === 'ar' ? 'الموقع الرسمي للشركة' : 'Official Website'} <i class="fa-solid fa-external-link" style="font-size: 0.75rem;"></i></a>` : ''}
        </div>
      </div>

      <!-- Active Job Postings Section -->
      <h2 style="font-size: 1.4rem; font-weight: 800; color: var(--text-dark); margin-bottom: 20px;">
        ${locale === 'ar'
          ? `الوظائف المتاحة حالياً لدى ${companyName} (${activeJobs.length})`
          : locale === 'tr'
          ? `${companyName} Güncel Açık İş İlanları (${activeJobs.length})`
          : `Active Job Openings at ${companyName} (${activeJobs.length})`}
      </h2>

      ${activeJobs.length === 0 ? `
        <div class="glass-card" style="padding: 40px; text-align: center; border-radius: var(--radius-md);">
          <i class="fa-solid fa-briefcase" style="font-size: 2.5rem; color: var(--text-muted); margin-bottom: 12px;"></i>
          <p style="color: var(--text-muted); font-size: 1rem; margin: 0 0 16px 0;">
            ${locale === 'ar'
              ? 'لا توجد شواغر نشطة معلنة في هذا الوقت. تصفح باقي الوظائف المتاحة على المنصة.'
              : locale === 'tr'
              ? 'Şu anda aktif açık pozisyon bulunmuyor. Platformdaki diğer güncel ilanları inceleyebilirsiniz.'
              : 'No active job openings right now. Explore other available vacancies.'}
          </p>
          <a href="/${locale}" class="btn-sidebar-apply" style="display: inline-block; padding: 10px 24px; text-decoration: none;">${locale === 'ar' ? 'تصفح جميع الوظائف' : (locale === 'tr' ? 'Tüm İlanları İncele' : 'Explore All Jobs')}</a>
        </div>
      ` : `
        <div style="display: flex; flex-direction: column; gap: 14px;">
          ${activeJobs.map(job => {
            const title = job[`title_${locale}`] || job.title_en || job.title_ar || 'Job Title';
            const loc = job[`location_${locale}`] || job.location_en || job.location_ar || 'Istanbul';
            const dateStr = new Date(job.publishedAt).toLocaleDateString(locale === 'ar' ? 'ar-EG' : (locale === 'tr' ? 'tr-TR' : 'en-US'), { month: 'short', day: 'numeric' });
            return `
              <div class="glass-card" style="padding: 20px; border-radius: var(--radius-md); display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap;">
                <div>
                  <h3 style="font-size: 1.15rem; font-weight: 800; color: var(--text-dark); margin: 0 0 6px 0;">
                    <a href="/${locale}/jobs/${job.slug}" style="color: inherit; text-decoration: none;">${title}</a>
                  </h3>
                  <div style="display: flex; align-items: center; gap: 14px; font-size: 0.88rem; color: var(--text-muted); flex-wrap: wrap;">
                    <span><i class="fa-solid fa-location-dot" style="color: var(--accent);"></i> ${loc}</span>
                    <span><i class="fa-regular fa-clock"></i> ${dateStr}</span>
                    ${job.salary ? `<span style="color: var(--primary); font-weight: 700;"><i class="fa-solid fa-money-bill-wave"></i> ${job.salary}</span>` : ''}
                  </div>
                </div>
                <a href="/${locale}/jobs/${job.slug}" class="btn-sidebar-apply" style="padding: 8px 20px; font-size: 0.88rem; text-decoration: none; margin-top: 0; white-space: nowrap;">
                  ${locale === 'ar' ? 'عرض التفاصيل' : (locale === 'tr' ? 'İlanı İncele' : 'View Job')}
                </a>
              </div>
            `;
          }).join('')}
        </div>
      `}
    </div>
  `;

  // Thin auto-generated scraper company shells (<30 chars real bio and <2 jobs) must stay out of index & AdSense review sampling
  const isRichCompanyProfile = Boolean(
    companyData &&
    (rawCompanyDesc.trim().length >= 30 || activeJobs.length >= 2)
  );

  const seoHtml = generateMetaTags(locale, 'home', {
    title: pageTitle,
    description: pageDesc,
    slug: `companies/${encodeURIComponent(slug)}`,
    availableLocales: ['ar', 'en', 'tr'],
    robots: isRichCompanyProfile ? 'index, follow' : 'noindex, follow'
  });
  return c.html(renderLayout(c, pageTitle, html, locale, seoHtml));
});

// Specialized High-Intent SEO Landing Pages Config & Handler
interface SpecializedFaq {
  q: string;
  a: string;
}

interface SpecializedSeoConfig {
  type: string;
  icon: string;
  titles: Record<string, string>;
  descriptions: Record<string, string>;
  searchKeywords: string[];
  faqs?: Record<string, SpecializedFaq[]>;
}

const SPECIALIZED_PAGES = [
  {
    type: 'jobs-for-arabs',
    icon: 'fa-solid fa-earth-americas',
    titles: {
      ar: 'فرص عمل ووظائف للعرب في إسطنبول وتركيا 2026 | التقديم المباشر',
      en: 'Jobs for Arabs & Expats in Istanbul 2026 | Direct Hiring',
      tr: 'İstanbul Arapça Bilenler İçin İş İlanları 2026'
    },
    descriptions: {
      ar: 'أكبر منصة متخصصة لفرص عمل العرب والوافدين في إسطنبول. وظائف في شركات دولية، كول سنتر، سياحة، مبيعات، ومدارس مع إمكانية إذن العمل والـ SGK.',
      en: 'Top job vacancies for Arabic speakers and international expats in Istanbul. Direct hiring in sales, medical tourism, tech, and call centers.',
      tr: 'İstanbul genelinde Arapça ve yabancı dil bilen adaylar için en güncel iş ilanları.'
    },
    searchKeywords: ['عرب', 'سوري', 'ناطقين', 'خليج', 'عربية', 'arabic', 'expat'],
    faqs: {
      ar: [
        {
          q: 'ما هي أكثر الوظائف طلباً للناطقين بالعربية في إسطنبول لعام 2026؟',
          a: 'تتصدر وظائف المبيعات الدولية في السياحة العلاجية (زراعة الشعر والتجميل)، والتسويق العقاري، وخدمة العملاء ومراكز الاتصال (Call Center)، والترجمة الفورية، وتدريس اللغات أكثر المهن طلباً برواتب مجزية وعمولات بالعملات الأجنبية.'
        },
        {
          q: 'هل توفر الشركات في إسطنبول إذن عمل (Çalışma İzni) للموظفين العرب؟',
          a: 'نعم، تشترط القوانين التركية الرسمية استخراج إذن عمل رسمي للموظف الأجنبي. توفر معظم الشركات المعتمدة تصريح العمل والتأمين الصحي والاجتماعي (SGK) بمجرد اجتياز فترة التجربة وتوافق شروط الشركة مع وزارة العمل.'
        },
        {
          q: 'كم يبلغ متوسط رواتب العرب العاملين في إسطنبول لعام 2026؟',
          a: 'يتراوح الراتب الأساسي بين الحد الأدنى للأجور (نحو 28,000 - 32,000 ليرة) في الوظائف الإدارية والخدمية، ويصل إلى 45,000 - 85,000 ليرة شهرياً في وظائف المبيعات والعقارات والسياحة الطبية مع العمولات الشهرية.'
        }
      ],
      en: [
        {
          q: 'What are the top job opportunities for Arabic speakers in Istanbul in 2026?',
          a: 'The highest demand is in medical tourism consulting, international real estate sales, multilingual customer service centers, and professional translation.'
        },
        {
          q: 'Can expats obtain a formal work permit (Çalışma İzni) in Istanbul?',
          a: 'Yes, licensed companies in Turkey sponsor work permits and social security (SGK) for qualified foreign employees complying with Turkish Ministry of Labor regulations.'
        }
      ],
      tr: [
        {
          q: 'İstanbul\'da Arapça bilen personel arayan sektörler hangileridir?',
          a: 'Sağlık turizmi klinikleri, gayrimenkul yatırım şirketleri, uluslararası çağrı merkezleri ve dış ticaret firmaları Arapça bilen nitelikli çalışanları yoğun olarak istihdam etmektedir.'
        }
      ]
    }
  },
  {
    type: 'jobs-without-turkish',
    icon: 'fa-solid fa-language',
    titles: {
      ar: 'وظائف في إسطنبول بدون لغة تركية 2026 | عمل في تركيا بدون لغة',
      en: 'Jobs in Istanbul Without Turkish Language 2026',
      tr: 'Türkçe Şartı Olmayan İstanbul İş İlanları 2026'
    },
    descriptions: {
      ar: 'شواغر وفرص عمل حقيقية في إسطنبول لا تشترط إتقان اللغة التركية. وظائف في الكول سنتر، المبيعات العقارية، السياحة العلاجية، والبرمجة باللغة العربية والإنجليزية.',
      en: 'Find open jobs in Istanbul that do not require Turkish language skills. English and Arabic speaking roles in tech, call center, and tourism.',
      tr: 'İstanbul\'da yabancı dil ile çalışabileceğiniz, Türkçe bilme şartı aramayan şirket ilanları.'
    },
    searchKeywords: ['بدون تركي', 'بدون لغة', 'no turkish', 'english only', 'arabic only', 'yabancı', 'english', 'عربي'],
    faqs: {
      ar: [
        {
          q: 'هل يمكن بالفعل العمل في إسطنبول دون معرفة اللغة التركية؟',
          a: 'نعم بالتأكيد، هناك آلاف الشركات الدولية وشركات الاستثمار العربي ومراكز الاتصال التي توجه خدماتها بالكامل لعملاء في الشرق الأوسط وأوروبا وأمريكا، وتعتمد في بيئة عملها اليومية على اللغتين العربية أو الإنجليزية فقط.'
        },
        {
          q: 'ما هي أهم المهن التي لا تطلب إتقان اللغة التركية؟',
          a: 'البرمجة وهندسة البرمجيات، كتابة المحتوى والترجمة، موظفو المبيعات الدولية في العيادات التجميلية والعقارات، والتعليم في المدارس والمعاهد الدولية.'
        }
      ],
      en: [
        {
          q: 'Can I find a job in Istanbul without speaking Turkish?',
          a: 'Yes, thousands of international companies, software startups, multinational call centers, and foreign-facing clinics operate purely in English or Arabic.'
        }
      ],
      tr: [
        {
          q: 'Türkçe bilmeyen yabancılar İstanbul\'da hangi işlerde çalışabilir?',
          a: 'Yazılım geliştirme, uluslararası çağrı merkezleri, yabancı dilde eğitim veren okullar ve yurtdışı odaklı sağlık turizmi acenteleri Türkçe şartı aramamaktadır.'
        }
      ]
    }
  },
  {
    type: 'entry-level-jobs',
    icon: 'fa-solid fa-seedling',
    titles: {
      ar: 'وظائف في إسطنبول بدون خبرة وللمبتدئين 2026 | تدريب وتوظيف فوري',
      en: 'Entry-Level & No Experience Jobs in Istanbul 2026',
      tr: 'İstanbul Deneyimsiz ve Yetiştirilmek Üzere İş İlanları 2026'
    },
    descriptions: {
      ar: 'أحدث الوظائف للمبتدئين وحديثي التخرج في إسطنبول بدون اشتراط خبرة مسبقة. فرص تدريب مدفوع الأجر، مساعدين، ومبيعات مع تأمين SGK.',
      en: 'Explore entry-level jobs and internships in Istanbul with on-the-job training and competitive starter salaries.',
      tr: 'İstanbul\'da deneyim gerektirmeyen, yetiştirilmek üzere eleman arayan firmaların güncel ilanları.'
    },
    searchKeywords: ['بدون خبرة', 'مبتدئ', 'تدريب', 'no experience', 'entry level', 'yetiştirilmek', 'staj'],
    faqs: {
      ar: [
        {
          q: 'كيف أجد عملاً في إسطنبول إذا كنت لا أمتلك أي خبرة عملية سابقة؟',
          a: 'ابدأ بالبحث عن إعلانات الوظائف التي تتضمن عبارات (مبتدئ، تدريب منتهي بالتوظيف، أو Yetiştirilmek üzere). تركز هذه الشركات على التزامك، مهارات التواصل، وإتقان اللغات الأجنبية واستعدادك للتعلم.'
        },
        {
          q: 'هل فترات التدريب في الشركات التركية تكون مدفوعة الأجر؟',
          a: 'وفقاً لنظام العمل التركي، فإن التدريب العملي الرسمي (Staj) والتأهيل للوظائف يتضمن تعويضاً مالياً وتغطية للتأمين الصحي وبدلات المواصلات والطعام.'
        }
      ],
      en: [
        {
          q: 'How to land an entry-level job in Istanbul with no prior experience?',
          a: 'Target customer care, sales traineeships, and junior content roles that offer comprehensive on-the-job onboarding and evaluate language proficiency over tenure.'
        }
      ],
      tr: [
        {
          q: 'Deneyimsiz adaylar için İstanbul\'da en uygun iş alanları nelerdir?',
          a: 'Müşteri temsilciliği, saha satış asistanlığı, mağaza personeli ve ofis destek rolleri deneyimsiz adaylar için geniş istihdam sunmaktadır.'
        }
      ]
    }
  },
  {
    type: 'driver-jobs',
    icon: 'fa-solid fa-van-shuttle',
    titles: {
      ar: 'وظائف سائقين وسياحة وتوصيل في إسطنبول 2026 | سائق خاص وفان',
      en: 'Driver, Chauffeur & Courier Jobs in Istanbul 2026',
      tr: 'İstanbul Şoför ve Kurye İş İlanları 2026'
    },
    descriptions: {
      ar: 'فرص عمل سائقين في إسطنبول: سائق سياحي VIP، سائق شركات، وتوصيل طلبات وشحنات برواتب تبدأ من 30,000 إلى 65,000 ليرة تركية.',
      en: 'Discover high-paying driver and courier positions in Istanbul. VIP tourism drivers, private chauffeurs, and logistics couriers.',
      tr: 'İstanbul\'da VIP şoför, şirket şoförü ve kurye arayan firmaların en yeni iş ilanları.'
    },
    searchKeywords: ['سائق', 'شفر', 'توصيل', 'شحن', 'driver', 'şoför', 'kurye', 'courier', 'vito', 'transfer'],
    faqs: {
      ar: [
        {
          q: 'ما هي الرخص والشهادات المطلوبة للعمل كسائق سياحي في إسطنبول؟',
          a: 'تشترط الشركات رخصة قيادة تركية سارية، شهادة الفحص النفسي الحركي (Psikoteknik)، وشهادة الكفاءة المهنية (SRC 2 أو SRC 4) مع شهادة TÜRSAB لنقل السياح.'
        },
        {
          q: 'كم يبلغ دخل سائق السياحة الخاص (VIP Vito) في موسم الصيف؟',
          a: 'يتجاوز دخل السائق السياحي المتقن للعربية والإنجليزية مع الإكراميات وساعات العمل الإضافية 50,000 إلى 75,000 ليرة شهرياً في مواسم الذروة.'
        }
      ],
      en: [
        {
          q: 'What licenses are mandatory for tourism chauffeurs in Istanbul?',
          a: 'Valid Turkish driving license, SRC 2/4 certification, Psychotechnic test clearance, and tourism agency authorization (TÜRSAB).'
        }
      ],
      tr: [
        {
          q: 'İstanbul\'da turizm şoförü olmak için hangi belgeler gereklidir?',
          a: 'En az B sınıfı ehliyet, SRC-2 belgesi, Psikoteknik raporu ve İstanbul Büyükşehir Belediyesi Şoför Kartı zorunludur.'
        }
      ]
    }
  },
  {
    type: 'restaurant-jobs',
    icon: 'fa-solid fa-utensils',
    titles: {
      ar: 'وظائف مطاعم وكافيهات في إسطنبول 2026 | شيف، ويتر، باريستا',
      en: 'Restaurant, Cafe & Hospitality Jobs in Istanbul 2026',
      tr: 'İstanbul Restoran, Kafe ve Aşçı İş İlanları 2026'
    },
    descriptions: {
      ar: 'فرص عمل فورية في مطاعم وكافيهات إسطنبول للشيفات، مساعدي الطبخ، الويترز، والباريستا مع تأمين السكن (Lojman) ووجبات الطعام.',
      en: 'Immediate restaurant and cafe vacancies in Istanbul. Chefs, baristas, servers, and kitchen staff with provided meals and housing.',
      tr: 'İstanbul restoran ve kafelerinde garson, aşçı, barista ve mutfak personeli iş ilanları.'
    },
    searchKeywords: ['مطعم', 'كافيه', 'شيف', 'طاهي', 'ويتر', 'باريستا', 'مطبخ', 'restaurant', 'mutfak', 'aşçı', 'garson', 'cafe', 'barista'],
    faqs: {
      ar: [
        {
          q: 'هل توفر مطاعم إسطنبول السكن والوجبات اليومية للعاملين؟',
          a: 'نعم، توفر أغلب المطاعم الكبرى والفنادق السياحية وجبات طعام مجانية أثناء نوبات العمل، وتوفر العديد من المطاعم سكناً مشتركاً (Lojman) للموظفين القادمين من خارج إسطنبول.'
        }
      ],
      en: [
        {
          q: 'Do Istanbul restaurants provide staff housing and meals?',
          a: 'Most hospitality employers provide duty meals, and several offer shared accommodation (Lojman) alongside monthly service tips (Bahşiş).'
        }
      ],
      tr: [
        {
          q: 'Restoran ve kafe çalışanlarının yan hakları nelerdir?',
          a: 'Genellikle yemek, servis/yol ücreti, SGK ve düzenli bahşiş (tip) dağıtımı standart yan haklar arasındadır.'
        }
      ]
    }
  },
  {
    type: 'factory-jobs',
    icon: 'fa-solid fa-industry',
    titles: {
      ar: 'وظائف مصانع وإنتاج ومستودعات في إسطنبول 2026 | عمال وتشغيل',
      en: 'Factory, Production & Warehouse Jobs in Istanbul 2026',
      tr: 'İstanbul Fabrika ve Üretim Elemanı İş İlanları 2026'
    },
    descriptions: {
      ar: 'وظائف عمال مصانع وخطوط إنتاج وتغليف في المناطق الصناعية الكبرى بإسطنبول (إيكيتلي، توزلا، بيليك دوزو) مع تأمين السيرفيس والطعام والـ SGK.',
      en: 'Factory and production line jobs in Istanbul industrial zones (İkitelli, Tuzla). Full benefits, transport shuttle, and meal cards.',
      tr: 'İstanbul organize sanayi bölgelerinde fabrika üretim, paketleme ve depo personeli ilanları.'
    },
    searchKeywords: ['مصنع', 'إنتاج', 'عمال', 'مستودع', 'تغليف', 'factory', 'fabrika', 'üretim', 'depo', 'paketleme', 'işçi'],
    faqs: {
      ar: [
        {
          q: 'أين تتواجد أكبر المناطق الصناعية المشغلة للمصانع في إسطنبول؟',
          a: 'تتركز في المنطقة الصناعية بإيكيتلي (İkitelli OSB)، بيليك دوزو (Beylikdüzü OSB)، هاديمكوي (Hadımköy)، وإسن يورت في الجانب الأوروبي، ودودولو وتوزلا في الجانب الآسيوي.'
        }
      ],
      en: [
        {
          q: 'Where are the largest industrial employment zones in Istanbul?',
          a: 'Key manufacturing clusters include İkitelli OSB, Beylikdüzü OSB, Hadımköy, and Tuzla Free Trade Zone.'
        }
      ],
      tr: [
        {
          q: 'Fabrika işlerinde servis ve yemek imkanı sağlanıyor mu?',
          a: 'Organize sanayi bölgelerindeki fabrikalar genellikle İstanbul\'un pek çok semtine ücretsiz servis ve vardiya yemekleri sunar.'
        }
      ]
    }
  },
  {
    type: 'call-center-jobs',
    icon: 'fa-solid fa-headset',
    titles: {
      ar: 'وظائف كول سنتر وخدمة عملاء في إسطنبول 2026 | عربي وإنجليزي',
      en: 'Call Center & Customer Support Jobs in Istanbul 2026',
      tr: 'İstanbul Çağrı Merkezi ve Telesatış İş İlanları 2026'
    },
    descriptions: {
      ar: 'أعلى رواتب الكول سنتر والمبيعات الهاتفية في إسطنبول لمتحدثي العربية والإنجليزية مع عمولات شهرية مجزية وبيئة عمل حديثة.',
      en: 'High-paying call center and customer support positions in Istanbul for multilingual Arabic and English speakers with solid commissions.',
      tr: 'İstanbul\'da yabancı dil bilen çağrı merkezi ve müşteri temsilcisi iş ilanları.'
    },
    searchKeywords: ['كول سنتر', 'خدمة عملاء', 'مبيعات هاتفية', 'call center', 'customer service', 'çağrı merkezi', 'telesales', 'telemarketing'],
    faqs: {
      ar: [
        {
          q: 'كم تبلغ رواتب وعمولات موظف الكول سنتر في إسطنبول لعام 2026؟',
          a: 'يبدأ الراتب الثابت من 30,000 إلى 42,000 ليرة تركية، وتصل العمولات الإضافية في أقسام المبيعات وحجوزات التجميل والعقارات إلى مبالغ تتراوح بين 15,000 و 40,000 ليرة شهرياً.'
        }
      ],
      en: [
        {
          q: 'What is the compensation structure for call center agents in Istanbul?',
          a: 'Base salary averages 30,000 - 42,000 TRY plus monthly performance bonuses and sales commissions reaching up to 40,000 TRY.'
        }
      ],
      tr: [
        {
          q: 'Çağrı merkezi pozisyonlarında uzaktan çalışma (home-office) mümkün mü?',
          a: 'Evet, birçok uluslararası müşteri hizmetleri şirketi belirli deneme süresi sonrasında hibrit veya tam uzaktan çalışma modeli sunmaktadır.'
        }
      ]
    }
  },
  {
    type: 'jobs-for-women',
    icon: 'fa-solid fa-person-dress',
    titles: {
      ar: 'وظائف نسائية وعمل عن بعد في إسطنبول 2026 | فرص عمل للسيدات',
      en: 'Jobs for Women & Remote Roles in Istanbul 2026',
      tr: 'İstanbul Kadınlar İçin İş ve Evden Çalışma İlanları 2026'
    },
    descriptions: {
      ar: 'وظائف مخصصة ومناسبة للسيدات في إسطنبول: عمل من المنزل، معلمات حضانة، مبيعات، تسويق رقمي، وخياطة وتصميم مع بيئة عمل مريحة.',
      en: 'Verified job openings for women in Istanbul including remote positions, education, sales, customer care, and fashion design.',
      tr: 'İstanbul\'da kadın adaylar için çalışma ortamı uygun, uzaktan veya yarı zamanlı iş ilanları.'
    },
    searchKeywords: ['نسائية', 'سيدات', 'عمل عن بعد', 'حضانة', 'خياطة', 'معلمة', 'kadın', 'women', 'bayan', 'home office', 'uzaktan'],
    faqs: {
      ar: [
        {
          q: 'ما هي أكثر مجالات العمل طلباً وملاءمة للسيدات في إسطنبول؟',
          a: 'إدارة وسائل التواصل الاجتماعي، العمل عن بعد في خدمة العملاء، التعليم في المدارس ورياض الأطفال الدولية، الترجمة والتدقيق اللغوي، وتصميم الأزياء والموضة.'
        }
      ],
      en: [
        {
          q: 'What are popular flexible roles for women in Istanbul?',
          a: 'Digital marketing, remote customer assistance, early childhood education, and language instruction with family-friendly working hours.'
        }
      ],
      tr: [
        {
          q: 'Kadın istihdamında öne çıkan sektörler hangileridir?',
          a: 'E-ticaret, eğitim kurumları, dijital pazarlama, müşteri ilişkileri ve moda tasarım sektörleri öne çıkmaktadır.'
        }
      ]
    }
  },
  {
    type: 'student-jobs',
    icon: 'fa-solid fa-graduation-cap',
    titles: {
      ar: 'وظائف للطلاب والجامعيين في إسطنبول 2026 | دوام جزئي بارت تايم',
      en: 'Student & Part-Time Jobs in Istanbul 2026 | Flexible Hours',
      tr: 'İstanbul Öğrenciler İçin Yarı Zamanlı İş İlanları 2026'
    },
    descriptions: {
      ar: 'وظائف دوام جزئي وساعات مرنة للطلاب والجامعيين العرب والأجانب في إسطنبول لتغطية تكاليف الدراسة والمعيشة.',
      en: 'Flexible part-time student jobs in Istanbul. Evening and weekend shifts in cafes, translation, tutoring, and customer care.',
      tr: 'Üniversite öğrencileri için ders saatlerine uygun part-time ve esnek saatli iş fırsatları.'
    },
    searchKeywords: ['للطلاب', 'طالب', 'جامعي', 'دوام جزئي', 'part time', 'student', 'öğrenci', 'yarı zamanlı', 'part-time'],
    faqs: {
      ar: [
        {
          q: 'هل يحق للطلاب الأجانب العمل قانونياً في تركيا أثناء الدراسة؟',
          a: 'نعم، يسمح القانون التركي لطلاب الدراسات العليا وطلاب البكالوريوس (بعد إتمام السنة الأولى) بالعمل دواماً جزئياً بعد استخراج تصريح العمل القانوني بالتنسيق مع الجامعة.'
        }
      ],
      en: [
        {
          q: 'Are international students legally allowed to work in Turkey?',
          a: 'Yes, university students who have completed their first year of undergraduate studies or are in graduate programs can legally work part-time with authorized permits.'
        }
      ],
      tr: [
        {
          q: 'Üniversite öğrencileri için haftalık çalışma saatleri nasıldır?',
          a: 'Part-time işlerde genellikle haftada 20 ila 30 saat arası esnek vardiyalar uygulanmaktadır.'
        }
      ]
    }
  },
  {
    type: 'medical-tourism-jobs',
    icon: 'fa-solid fa-notes-medical',
    titles: {
      ar: 'وظائف السياحة العلاجية في إسطنبول 2026 | زراعة الشعر، التجميل، والأسنان',
      en: 'Medical Tourism & Aesthetic Clinic Jobs in Istanbul 2026',
      tr: 'İstanbul Medikal Turizm ve Sağlık Turizmi İş İlanları 2026'
    },
    descriptions: {
      ar: 'أفضل فرص عمل بمجال السياحة الطبية والتجميلية في إسطنبول: مستشارو مبيعات دولية، مترجمون فوريون، ومنسقو مرضى بعمولات مجزية بالدولار واليورو.',
      en: 'High-paying medical tourism jobs in Istanbul clinics. International sales reps, patient coordinators, and interpreters with foreign currency commissions.',
      tr: 'İstanbul saç ekimi, diş ve estetik kliniklerinde sağlık turizmi satış danışmanı ve tercüman iş ilanları.'
    },
    searchKeywords: ['سياحة علاجية', 'زراعة شعر', 'تجميل', 'أسنان', 'طبي', 'عيادة', 'medical', 'clinic', 'sağlık turizmi', 'saç ekim', 'estetik', 'dental'],
    faqs: {
      ar: [
        {
          q: 'ما هي متطلبات التوظيف كمستشار مبيعات في عيادات السياحة العلاجية؟',
          a: 'إتقان اللغات الأجنبية (عربي، إنجليزي، فرنسي، أو روسي)، مهارات إقناع وتفاوض قوية، والقدرة على شرح الخطط العلاجية لزراعة الشعر وتجميل الأسنان.'
        },
        {
          q: 'كم تبلغ العمولات في قطاع السياحة الطبية بإسطنبول لعام 2026؟',
          a: 'تتراوح العمولات التقديرية بين 50 إلى 200 دولار لكل عملية مؤكدة، مما يجعل الدخل الشهري الإجمالي يتجاوز 60,000 إلى 120,000 ليرة للمستشارين المتميزين.'
        }
      ],
      en: [
        {
          q: 'What is the commission rate for medical tourism coordinators in Istanbul?',
          a: 'Sales reps often earn between $50 to $200 per closed patient procedure in hair transplantation, cosmetic surgery, and dentistry.'
        }
      ],
      tr: [
        {
          q: 'Sağlık turizmi satış danışmanlarında aranan başlıca özellikler nelerdir?',
          a: 'Hedef ülke dillerine (Arapça, İngilizce, Fransızca, Rusça) ileri düzeyde hakimiyet ve yüksek ikna kabiliyeti temel kriterlerdir.'
        }
      ]
    }
  },
  {
    type: 'real-estate-jobs',
    icon: 'fa-solid fa-city',
    titles: {
      ar: 'وظائف تسويق ومبيعات عقارية في إسطنبول 2026 | عمولات دولارية ورواتب مجزية',
      en: 'Real Estate Sales & Property Consultant Jobs in Istanbul 2026',
      tr: 'İstanbul Gayrimenkul Satış Danışmanı İş İlanları 2026'
    },
    descriptions: {
      ar: 'شواغر وفرص عمل بشركات الاستثمار والتطوير العقاري في إسطنبول. استشارات عقارية، تسويق رقمي ومبيعات موجهة للمستثمرين الأجانب مع تأمين SGK.',
      en: 'Premier real estate sales vacancies in Istanbul. Property consultants, digital marketers, and portfolio specialists targeting global investors.',
      tr: 'İstanbul gayrimenkul ve konut projelerinde yabancı yatırımcılara yönelik satış temsilcisi ilanları.'
    },
    searchKeywords: ['عقارات', 'عقاري', 'مبيعات عقارية', 'استثمار', 'real estate', 'property', 'gayrimenkul', 'emlak', 'satış'],
    faqs: {
      ar: [
        {
          q: 'كيف يعمل نظام العمولات في شركات العقارات بإسطنبول؟',
          a: 'يحصل المستشار العقاري على نسبة تتراوح بين 15% إلى 35% من عمولة الشركة الإجمالية المحصلة من المطور العقاري لكل صفقة بيع ناجحة.'
        }
      ],
      en: [
        {
          q: 'How are real estate commissions structured in Istanbul agencies?',
          a: 'Agents typically receive a base wage plus 15% to 35% of the total brokerage commission on successful property sales to foreign buyers.'
        }
      ],
      tr: [
        {
          q: 'Gayrimenkul sektöründe yabancı yatırımcı satışları için hangi diller gereklidir?',
          a: 'Körfez ve Ortadoğu pazarı için Arapça, Avrupa ve genel yatırımcılar için ileri düzey İngilizce ve Rusça büyük avantaj sağlar.'
        }
      ]
    }
  },
  {
    type: 'tech-developer-jobs',
    icon: 'fa-solid fa-code',
    titles: {
      ar: 'وظائف برمجة وتقنية معلومات في إسطنبول 2026 | مطورون ومهندسو برمجيات',
      en: 'Software Developer & Tech Jobs in Istanbul 2026 | Remote & Onsite',
      tr: 'İstanbul Yazılım ve Bilişim İş İlanları 2026'
    },
    descriptions: {
      ar: 'أحدث الوظائف التقنية للمبرمجين ومطوري الويب وتطبيقات الموبايل ومسؤولي الشبكات في كبرى شركات التقنية وحاضنات الأعمال في إسطنبول.',
      en: 'Top tech and engineering roles in Istanbul: Frontend, Backend, Fullstack, Mobile developers, DevOps, and UI/UX designers.',
      tr: 'İstanbul teknoparkları ve yazılım firmalarında yazılım uzmanı, frontend, backend ve mobil geliştirici ilanları.'
    },
    searchKeywords: ['برمجة', 'مطور', 'مطور برمجيات', 'تقنية', 'software', 'developer', 'frontend', 'backend', 'yazılım', 'bilişim', 'kodlama'],
    faqs: {
      ar: [
        {
          q: 'ما هي التقنيات الأكثر طلباً في سوق العمل التقني في إسطنبول؟',
          a: 'React, Next.js, Node.js, Python, Flutter, Go, و Docker. وتوفر شركات التكنوبارك في إسطنبول مزايا ضريبية وإعفاءات للمطورين والشركات التقنية.'
        }
      ],
      en: [
        {
          q: 'What tech stack is most in demand in Istanbul tech hubs?',
          a: 'Fullstack JavaScript (React, Node.js), Python, Cloud DevOps (AWS, Docker, Kubernetes), and Mobile (Flutter, React Native) are in top demand.'
        }
      ],
      tr: [
        {
          q: 'İstanbul teknoparklarında yazılımcılar için sağlanan avantajlar nelerdir?',
          a: 'Teknoloji Geliştirme Bölgelerinde çalışan AR-GE ve yazılım personeli için gelir vergisi muafiyetleri ve cazip çalışma koşulları sağlanmaktadır.'
        }
      ]
    }
  },
  {
    type: 'translation-jobs',
    icon: 'fa-solid fa-language',
    titles: {
      ar: 'وظائف مترجمين في إسطنبول 2026 | تركي، عربي، وإنجليزي فوري ومكتوب',
      en: 'Translator & Interpreter Jobs in Istanbul 2026 | Turkish, Arabic & English',
      tr: 'İstanbul Mütercim Tercüman İş İlanları 2026'
    },
    descriptions: {
      ar: 'وظائف ترجمة فورية وكتابية في إسطنبول: مرافقو وفود، ترجمة قانونية، ترجمة طبية، وتدقيق لغوي برواتب تبدأ من 35,000 ليرة.',
      en: 'Translator and interpreter openings in Istanbul. Sworn translators, conference interpreters, and bilingual content specialists.',
      tr: 'İstanbul genelinde Arapça, İngilizce ve Türkçe yeminli tercüman ve mihmandar iş ilanları.'
    },
    searchKeywords: ['مترجم', 'ترجمة', 'فوري', 'تنسيق لغوي', 'translator', 'interpreter', 'tercüman', 'çevirmen', 'çeviri'],
    faqs: {
      ar: [
        {
          q: 'كيف أعمل كمترجم محلف (Yeminli Tercüman) في النوتر التركي؟',
          a: 'يتطلب ذلك معادلة الشهادة الجامعية في الترجمة أو اللغات، وإثبات إتقان اللغتين، ثم أداء القسم القانوني في أحد مكاتب كاتب العدل (النوتر) في إسطنبول.'
        }
      ],
      en: [
        {
          q: 'How to become a sworn notary translator in Istanbul?',
          a: 'You need an attested university degree in translation or linguistics, official background clearance, and legal swearing-in before a Turkish Notary Public.'
        }
      ],
      tr: [
        {
          q: 'İstanbul\'da yeminli tercüman olarak noter kaydı nasıl yapılır?',
          a: 'İlgili dil bölümü lisans diploması ve noter huzurunda yemin zaptı çıkarılarak noter yeminli tercümanı unvanı alınır.'
        }
      ]
    }
  },
  {
    type: 'accounting-jobs',
    icon: 'fa-solid fa-calculator',
    titles: {
      ar: 'وظائف محاسبين ومالية في إسطنبول 2026 | محاسب عام ومسؤول ضرائب',
      en: 'Accounting & Finance Jobs in Istanbul 2026 | Certified Accountants',
      tr: 'İstanbul Muhasebe ve Finans Elemanı İş İlanları 2026'
    },
    descriptions: {
      ar: 'شواغر محاسبة ومراجعة مالية في شركات الاستيراد والتصدير والمكاتب التجارية بإسطنبول. خبرة في البرامج المحاسبية التركية (Logo, Mikro) وتأمين SGK.',
      en: 'Accounting and financial analyst opportunities in Istanbul. General accountants, tax specialists, and financial controllers.',
      tr: 'İstanbul dış ticaret ve mali müşavirlik ofislerinde ön muhasebe ve genel muhasebe ilanları.'
    },
    searchKeywords: ['محاسب', 'محاسبة', 'مالية', 'ضرائب', 'accountant', 'accounting', 'finance', 'muhasebe', 'finans', 'mali'],
    faqs: {
      ar: [
        {
          q: 'ما هي أهم البرامج المحاسبية المستخدمة في الشركات بإسطنبول؟',
          a: 'تعتبر برامج Logo Tiger, Logo Go3, Mikro, و Luca الأكثر شيوعاً في إدارة الفواتير الإلكترونية (E-Fatura) والقيود المالية في تركيا.'
        }
      ],
      en: [
        {
          q: 'Which ERP and accounting systems are prevalent in Turkish corporations?',
          a: 'Logo Tiger/Go3, Mikro Yazılım, and Luca are the industry benchmarks for statutory accounting and E-Invoice integration in Turkey.'
        }
      ],
      tr: [
        {
          q: 'Ön muhasebe ve genel muhasebe elemanlarında hangi program bilgisi aranır?',
          a: 'Logo, Mikro, Luca ve Netsis programlarına hakimiyet ve e-Fatura/e-Defter süreçleri bilgisi önceliklidir.'
        }
      ]
    }
  },
  {
    type: 'jobs-in-fatih',
    icon: 'fa-solid fa-mosque',
    titles: {
      ar: 'وظائف في منطقة الفاتح إسطنبول 2026 | أكسراي، فندكزاده، وياوز سليم',
      en: 'Jobs in Fatih District Istanbul 2026 | Aksaray, Fındıkzade & Laleli',
      tr: 'İstanbul Fatih İş İlanları 2026 | Aksaray ve Laleli'
    },
    descriptions: {
      ar: 'أكبر دليل لوظائف بلدية الفاتح وقلب إسطنبول التجاري: شركات شحن، مكاتب ترجمة، مطاعم سياحية، محلات ملابس وتجارة جملة في لالالي وأكسراي.',
      en: 'Active vacancies in Fatih district, Istanbul. Logistics, wholesale fashion in Laleli, travel agencies, and tourism management.',
      tr: 'İstanbul Fatih, Aksaray ve Laleli bölgesinde mağaza, lojistik ve ticaret sektörü iş ilanları.'
    },
    searchKeywords: ['الفاتح', 'أكسراي', 'فندكزاده', 'لالالي', 'fatih', 'aksaray', 'fındıkzade', 'laleli'],
    faqs: {
      ar: [
        {
          q: 'ما هي الأنشطة التجارية الأكثر توظيفاً في منطقة الفاتح وأكسراي ولالالي؟',
          a: 'تجارة الملابس الجملة في لالالي، مكاتب الشحن الدولي، وكالات السياحة والسفر، المطاعم الشرقية، ومكاتب الخدمات والاستشارات القانونية والمالية.'
        }
      ],
      en: [
        {
          q: 'What businesses hire most actively in Istanbul Fatih and Aksaray?',
          a: 'Wholesale textile traders in Laleli, freight forwarders, tourism agencies, and multicultural dining establishments.'
        }
      ],
      tr: [
        {
          q: 'Fatih ve Laleli bölgesinde en yoğun istihdam hangi sektörlerdedir?',
          a: 'Tekstil toptan ticareti, kargo lojistik şirketleri, turizm acenteleri ve otelcilik sektörü başı çekmektedir.'
        }
      ]
    }
  },
  {
    type: 'jobs-in-basaksehir',
    icon: 'fa-solid fa-tree-city',
    titles: {
      ar: 'وظائف في باشاك شهير وكايا شهير إسطنبول 2026 | شركات ومدارس وعيادات',
      en: 'Jobs in Başakşehir & Kayaşehir Istanbul 2026',
      tr: 'İstanbul Başakşehir İş İlanları 2026 | İkitelli ve Kayaşehir'
    },
    descriptions: {
      ar: 'شواغر وفرص عمل ببلدية باشاك شهير: وظائف بالمنطقة الصناعية بإيكيتلي، مدارس دولية، عيادات تخصصية، ومكاتب تجارية قريبة من المترو.',
      en: 'Job openings in Başakşehir and İkitelli Industrial Zone. Private schools, clinics, corporate offices, and commerce hubs.',
      tr: 'Başakşehir, Kayaşehir ve İkitelli Organize Sanayi Bölgesi güncel iş fırsatları.'
    },
    searchKeywords: ['باشاك شهير', 'كايا شهير', 'إيكيتلي', 'basaksehir', 'başakşehir', 'kayaşehir', 'ikitelli'],
    faqs: {
      ar: [
        {
          q: 'ما هي مميزات العمل في منطقة باشاك شهير للمقيمين العرب؟',
          a: 'تضم باشاك شهير عشرات المدارس الدولية والمراكز الطبية التخصصية، بالإضافة لقربها من مجمع إيكيتلي الصناعي وسهولة الوصول عبر خط المترو M3 و M9.'
        }
      ],
      en: [
        {
          q: 'Why is Başakşehir a prime employment hub in Istanbul?',
          a: 'It combines the giant İkitelli OSB industrial district with international schools, medical complexes, and rapid metro connectivity.'
        }
      ],
      tr: [
        {
          q: 'Başakşehir iş fırsatları hangi alanlarda yoğunlaşmaktadır?',
          a: 'İkitelli OSB imalat ve sanayi firmaları, özel eğitim kurumları ve sağlık merkezleri en çok istihdam yaratan alanlardır.'
        }
      ]
    }
  },
  {
    type: 'jobs-in-esenyurt',
    icon: 'fa-solid fa-building-user',
    titles: {
      ar: 'وظائف في إسن يورت إسطنبول 2026 | مصانع، شركات، ومعامل كبرى',
      en: 'Jobs in Esenyurt Istanbul 2026 | Industrial & Commercial Vacancies',
      tr: 'İstanbul Esenyurt İş İlanları 2026'
    },
    descriptions: {
      ar: 'فرص عمل يومية في إسن يورت: عمال إنتاج وتعبئة، كول سنتر، مبيعات ميدانية، وخدمات لوجستية مع تأمين السكن والسيرفيس ووجبات الطعام.',
      en: 'Daily vacancies in Esenyurt district: production facilities, international call centers, logistics hubs, and sales positions.',
      tr: 'Esenyurt sanayi tesisleri, depolar ve kurumsal firmalarda en son iş fırsatları.'
    },
    searchKeywords: ['إسن يورت', 'اسنيورت', 'ميدان اسنيورت', 'esenyurt'],
    faqs: {
      ar: [
        {
          q: 'لماذا تعد إسن يورت من أكثر مناطق إسطنبول وفرة لفرص العمل؟',
          a: 'تحتوي إسن يورت على آلاف المصانع وشركات الخدمات والمخازن اللوجستية، وتتميز بانخفاض تكاليف الإيجار وقرب مقرات العمل من الأحياء السكنية.'
        }
      ],
      en: [
        {
          q: 'What job types are prevalent in Istanbul Esenyurt district?',
          a: 'Industrial production, assembly lines, warehouse logistics, and field retail operations with widespread transport shuttle coverage.'
        }
      ],
      tr: [
        {
          q: 'Esenyurt iş ilanlarında aranan genel koşullar nelerdir?',
          a: 'Vardiyalı çalışmaya uygunluk, üretim ve depo deneyimi ile bölgede ikamet eden adaylar tercih edilmektedir.'
        }
      ]
    }
  },
  {
    type: 'jobs-in-sisli',
    icon: 'fa-solid fa-landmark-dome',
    titles: {
      ar: 'وظائف في شيشلي ومجيدية كوي إسطنبول 2026 | شركات دولية ومراكز أعمال',
      en: 'Jobs in Şişli & Mecidiyeköy Istanbul 2026 | Corporate Headquarters',
      tr: 'İstanbul Şişli ve Mecidiyeköy İş İlanları 2026'
    },
    descriptions: {
      ar: 'أرقى وظائف الشركات ومقرات الأعمال في شيشلي، مجيدية كوي، وبومونتي: تسويق، إدارة، كول سنتر دولي، وخدمات طبية برواتب مرتفعة.',
      en: 'Executive and multilingual vacancies in Şişli and Mecidiyeköy business towers. Finance, international marketing, and legal firms.',
      tr: 'Şişli, Mecidiyeköy ve Bomonti merkezli şirketlerde ofis ve kurumsal iş ilanları.'
    },
    searchKeywords: ['شيشلي', 'مجيدية كوي', 'بومونتي', 'sisli', 'şişli', 'mecidiyeköy', 'bomonti'],
    faqs: {
      ar: [
        {
          q: 'ما هي الشركات التي تتخذ من شيشلي ومجيدية كوي مقراً لها؟',
          a: 'أبراج الأعمال في مجيدية كوي وشيشلي تضم مقرات البنوك، شركات التسويق الرقمي، الوكالات الإعلانية، مراكز الاتصال متعددة اللغات، والمستشفيات التخصصية الكبرى.'
        }
      ],
      en: [
        {
          q: 'What types of companies operate in Şişli and Mecidiyeköy?',
          a: 'Corporate headquarters, finance houses, multinational ad agencies, and elite private medical institutions situated along the M2 metro line.'
        }
      ],
      tr: [
        {
          q: 'Şişli ve Mecidiyeköy bölgesinde ofis işleri için ulaşım nasıldır?',
          a: 'M2 Yenikapı-Hacıosman metrosu, M7 Yıldız-Mahmutbey metrosu ve Metrobüs kesişim noktası olması sebebiyle ulaşım son derece elverişlidir.'
        }
      ]
    }
  },
  {
    type: 'jobs-in-beylikduzu',
    icon: 'fa-solid fa-industry',
    titles: {
      ar: 'وظائف في بيليك دوزو إسطنبول 2026 | الميناء، المنطقة الصناعية، والشركات',
      en: 'Jobs in Beylikdüzü Istanbul 2026 | Port, OSB & Corporate Roles',
      tr: 'İstanbul Beylikdüzü İş İlanları 2026 | Beylikdüzü OSB'
    },
    descriptions: {
      ar: 'وظائف شاغرة في بيليك دوزو: المنطقة الصناعية (OSB)، ميناء أمبارلي، شركات التجارة الدولية والمطاعم مع توفير السيرفيس والتأمين.',
      en: 'Job openings in Beylikdüzü: Ambarlı Port logistics, Beylikdüzü Industrial Zone, international trade offices, and commercial malls.',
      tr: 'Beylikdüzü Organize Sanayi Bölgesi ve Ambarlı limanı çevresinde iş ilanları.'
    },
    searchKeywords: ['بيليك دوزو', 'بيليكدوزو', 'أمبارلي', 'beylikdüzü', 'beylikduzu', 'ambarli'],
    faqs: {
      ar: [
        {
          q: 'ما هي أهم ميزات العمل في بيليك دوزو؟',
          a: 'تضم ميناء أمبارلي (أكبر موانئ الحاويات في تركيا)، المنطقة الصناعية المنظمة (BOSB)، وشبكة مواصلات المتروبوس على مدار 24 ساعة.'
        }
      ],
      en: [
        {
          q: 'What are the main economic drivers in Beylikdüzü?',
          a: 'Ambarlı Container Port maritime logistics, Beylikdüzü OSB manufacturing, and extensive retail commercial centers.'
        }
      ],
      tr: [
        {
          q: 'Beylikdüzü Organize Sanayi Bölgesinde hangi sektörler aktiftir?',
          a: 'Plastik, mermer, bakır, makine imalatı ve dış ticaret lojistiği en aktif istihdam sağlayan branşlardır.'
        }
      ]
    }
  },
  {
    type: 'jobs-in-taksim',
    icon: 'fa-solid fa-hotel',
    titles: {
      ar: 'وظائف في تقسيم وبي أوغلو إسطنبول 2026 | فنادق، سياحة، ومطاعم',
      en: 'Jobs in Taksim & Beyoğlu Istanbul 2026 | Hotels, Tourism & Retail',
      tr: 'İstanbul Taksim ve Beyoğlu İş İlanları 2026 | Turizm ve Otelcilik'
    },
    descriptions: {
      ar: 'شواغر القطاع السياحي والخدمي في ميدان تقسيم وشارع الاستقلال: موظفو استقبال فنادق، مرشدون، ويترز، ومبيعات تجزئة باللغات الأجنبية.',
      en: 'Hospitality and tourism positions in Taksim Square and İstiklal Avenue. Hotel front desk, concierges, fine dining servers, and store managers.',
      tr: 'Taksim, İstiklal Caddesi ve Beyoğlu otel, restoran ve mağazacılık iş ilanları.'
    },
    searchKeywords: ['تقسيم', 'بي أوغلو', 'شارع الاستقلال', 'taksim', 'beyoğlu', 'istiklal'],
    faqs: {
      ar: [
        {
          q: 'ما هي أكثر الوظائف طلباً في منطقة تقسيم وبي أوغلو؟',
          a: 'موظفو الاستقبال (Front Desk) في الفنادق، النوادل والباريستا، مسؤولو المبيعات في متاجر شارع الاستقلال، ومرشدو السياحة باللغات العربية والإنجليزية.'
        }
      ],
      en: [
        {
          q: 'What roles dominate hiring around Taksim Square and Beyoğlu?',
          a: 'Hotel front office staff, multilingual guest relations, barista/waitstaff, and retail store management along İstiklal Street.'
        }
      ],
      tr: [
        {
          q: 'Taksim ve Beyoğlu\'nda turizm işlerinde yabancı dil ne kadar önemlidir?',
          a: 'Yabancı turist yoğunluğu nedeniyle en az bir veya iki yabancı dil (özellikle İngilizce ve Arapça) bilmek neredeyse tüm otel ve restoranlarda zorunludur.'
        }
      ]
    }
  },
  {
    type: 'jobs-in-kadikoy',
    icon: 'fa-solid fa-ship',
    titles: {
      ar: 'وظائف في كاديكوي والجانب الآسيوي إسطنبول 2026 | كافيهات، تعليم، وتقنية',
      en: 'Jobs in Kadıköy & Asian Side Istanbul 2026 | Creative & Tech',
      tr: 'İstanbul Kadıköy İş İlanları 2026 | Anadolu Yakası'
    },
    descriptions: {
      ar: 'أحدث الوظائف بالجانب الآسيوي (كاديكوي، مودا، أوسكودار): معاهد لغات، شركات ناشئة، كافيهات راقية، وتصميم برمجيات برواتب منافسة.',
      en: 'Employment opportunities in Kadıköy, Moda, and Üsküdar. Language academies, boutique cafes, tech startups, and creative media agencies.',
      tr: 'Kadıköy, Moda ve Üsküdar genelinde eğitim, yazılım ve hizmet sektörü ilanları.'
    },
    searchKeywords: ['كاديكوي', 'الجانب الآسيوي', 'أوسكودار', 'kadıköy', 'kadikoy', 'anadolu yakası', 'üsküdar'],
    faqs: {
      ar: [
        {
          q: 'ما هي بيئة العمل في كاديكوي والجانب الآسيوي لإسطنبول؟',
          a: 'تتميز كاديكوي بأجواء حيوية وثقافية عالية، وتضم مئات الكافيهات العصرية ومراكز الفنون والشركات الناشئة ومعاهد اللغات والترجمة، ويسهل الوصول إليها بالعبارات البحرية ومترو مرمراي و M4.'
        }
      ],
      en: [
        {
          q: 'What industries flourish in Kadıköy and the Asian side of Istanbul?',
          a: 'Specialty coffee houses, foreign language academies, creative digital agencies, and software startups, easily accessible via Marmaray and ferries.'
        }
      ],
      tr: [
        {
          q: 'Kadıköy\'de hizmet ve eğitim sektöründe çalışma koşulları nasıldır?',
          a: 'Kültürel ve sosyal dinamizmin yüksek olduğu Kadıköy\'de kafeler, dil kursları ve yazılım ajansları genç ve dinamik çalışma ortamları sunmaktadır.'
        }
      ]
    }
  }
];

const renderSpecializedLandingHandler = async (c: any, pageConfig: SpecializedSeoConfig, locale: 'ar' | 'en' | 'tr' | 'ru' | 'fa' | 'ur') => {
  const db = (c.env as any).DB;
  const pageTitle = (pageConfig.titles as any)[locale] || pageConfig.titles.en || pageConfig.titles.ar;
  const pageDesc = (pageConfig.descriptions as any)[locale] || pageConfig.descriptions.en || pageConfig.descriptions.ar;
  const faqs = (pageConfig.faqs && ((pageConfig.faqs as any)[locale] || pageConfig.faqs['ar'] || [])) || [];

  let jobs: any[] = [];
  try {
    const placeholders = pageConfig.searchKeywords.map(() => 'LOWER(data) LIKE ?').join(' OR ');
    const params = pageConfig.searchKeywords.map(k => `%${k.toLowerCase()}%`);

    const jobRows = await db.prepare(
      `SELECT id, slug, data, published_at FROM documents WHERE type_id = 'jobs' AND is_published = 1 AND (${placeholders}) ORDER BY published_at DESC LIMIT 40`
    ).bind(...params).all();

    jobs = (jobRows.results || []).map((row: any) => ({
      id: row.id,
      slug: row.slug,
      publishedAt: row.published_at,
      ...JSON.parse(row.data)
    }));

    // If query returned few matches, backfill with recent active jobs
    if (jobs.length < 5) {
      const fallbackRows = await db.prepare(
        `SELECT id, slug, data, published_at FROM documents WHERE type_id = 'jobs' AND is_published = 1 ORDER BY published_at DESC LIMIT 15`
      ).all();
      const existingIds = new Set(jobs.map(j => j.id));
      for (const row of fallbackRows.results || []) {
        if (!existingIds.has(row.id)) {
          jobs.push({ id: row.id, slug: row.slug, publishedAt: row.published_at, ...JSON.parse(row.data) });
        }
      }
    }
  } catch (err) {
    console.error('Error fetching specialized landing page jobs:', err);
  }

  const siteUrl = 'https://jobs-in-istanbul.com';
  const pageUrl = `${siteUrl}/${locale}/${pageConfig.type}`;

  const html = `
    <div class="container" style="padding-top: 30px; padding-bottom: 60px;">
      <nav style="font-size: 0.9rem; color: var(--text-muted); margin-bottom: 20px; display: flex; align-items: center; gap: 8px;">
        <a href="/${locale}" style="color: var(--primary); text-decoration: none; font-weight: 600;">${locale === 'ar' ? 'الرئيسية' : 'Home'}</a>
        <span>/</span>
        <span style="color: var(--text-heading); font-weight: 700;">${pageTitle.split('|')[0]}</span>
      </nav>

      <!-- Hero Header -->
      <div style="background: linear-gradient(135deg, rgba(0,123,255,0.08) 0%, rgba(16,185,129,0.04) 100%); padding: 36px; border-radius: var(--radius-lg); border: 1px solid var(--border); margin-bottom: 30px;">
        <div style="display: flex; align-items: center; gap: 14px; margin-bottom: 12px;">
          <div style="width: 50px; height: 50px; border-radius: 12px; background: var(--primary); color: white; display: flex; align-items: center; justify-content: center; font-size: 1.5rem; box-shadow: 0 4px 12px rgba(0,123,255,0.3);">
            <i class="${pageConfig.icon}"></i>
          </div>
          <h1 style="font-size: 1.8rem; font-weight: 900; color: var(--text-dark); margin: 0;">${pageTitle}</h1>
        </div>
        <p style="font-size: 1.05rem; color: var(--text-body); max-width: 850px; line-height: 1.6; margin: 0 0 20px 0;">${pageDesc}</p>
        
        <div style="display: flex; gap: 10px; flex-wrap: wrap;">
          <a href="/${locale}/ai-job-matcher" style="display: inline-flex; align-items: center; gap: 8px; background: var(--primary); color: white !important; padding: 10px 20px; border-radius: 30px; font-weight: 800; font-size: 0.9rem; text-decoration: none; box-shadow: var(--shadow-sm);">
            <i class="fa-solid fa-robot"></i> ${locale === 'ar' ? 'مطابقة السيرة الذاتية بالذكاء الاصطناعي' : 'Match My CV with AI'}
          </a>
          <a href="https://t.me/jobsistanbul" target="_blank" rel="noopener" style="display: inline-flex; align-items: center; gap: 8px; background: #0088cc; color: white !important; padding: 10px 20px; border-radius: 30px; font-weight: 800; font-size: 0.9rem; text-decoration: none;">
            <i class="fa-brands fa-telegram"></i> ${locale === 'ar' ? 'تنبيهات الوظائف عبر تلغرام' : 'Telegram Job Alerts'}
          </a>
        </div>
      </div>

      <!-- Quick Category Links Bar -->
      <div style="display: flex; gap: 8px; overflow-x: auto; padding-bottom: 12px; margin-bottom: 24px;">
        ${SPECIALIZED_PAGES.map(p => `
          <a href="/${locale}/${p.type}" style="padding: 6px 14px; border-radius: 20px; font-size: 0.85rem; font-weight: 700; text-decoration: none; white-space: nowrap; border: 1px solid var(--border); background: ${p.type === pageConfig.type ? 'var(--primary)' : 'var(--bg-card)'}; color: ${p.type === pageConfig.type ? '#fff !important' : 'var(--text-dark)'};">
            <i class="${p.icon}"></i> ${(p.titles as any)[locale]?.split('|')[0] || p.titles.ar.split('|')[0]}
          </a>
        `).join('')}
      </div>

      <!-- Job Listings -->
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 18px;">
        <h2 style="font-size: 1.25rem; font-weight: 800; color: var(--text-dark); margin: 0;">
          ${locale === 'ar' ? `أحدث الشواغر المتاحة (${jobs.length})` : `Available Vacancies (${jobs.length})`}
        </h2>
      </div>

      <div style="display: flex; flex-direction: column; gap: 16px;">
        ${jobs.map(job => {
          const title = job[`title_${locale}`] || job.title_en || job.title_ar || 'Job Opening';
          const company = job.company_name || (locale === 'ar' ? 'جهة توظيف في إسطنبول' : 'Istanbul Employer');
          const loc = job[`location_${locale}`] || job.location_en || job.location_ar || 'Istanbul';
          const dateStr = new Date(job.publishedAt).toLocaleDateString(locale === 'ar' ? 'ar-EG' : 'en-US', { month: 'short', day: 'numeric' });

          return `
            <div class="glass-card" style="padding: 22px; border-radius: var(--radius-md); display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; transition: transform 0.2s ease;">
              <div style="flex: 1; min-width: 250px;">
                <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px; flex-wrap: wrap;">
                  <h3 style="font-size: 1.2rem; font-weight: 800; color: var(--text-dark); margin: 0;">
                    <a href="/${locale}/jobs/${job.slug}" style="color: inherit; text-decoration: none;">${title}</a>
                  </h3>
                </div>
                <div style="display: flex; align-items: center; gap: 14px; font-size: 0.88rem; color: var(--text-muted); flex-wrap: wrap;">
                  <span><i class="fa-solid fa-building" style="color: var(--primary);"></i> ${company}</span>
                  <span><i class="fa-solid fa-location-dot" style="color: var(--accent);"></i> ${loc}</span>
                  <span><i class="fa-regular fa-clock"></i> ${dateStr}</span>
                  ${job.salary ? `<span style="color: var(--primary); font-weight: 700;"><i class="fa-solid fa-money-bill-wave"></i> ${job.salary}</span>` : ''}
                </div>
              </div>
              <a href="/${locale}/jobs/${job.slug}" class="btn-sidebar-apply" style="padding: 10px 22px; font-size: 0.9rem; font-weight: 800; text-decoration: none; margin-top: 0; white-space: nowrap;">
                ${locale === 'ar' ? 'تفاصيل الوظيفة والتقديم ←' : 'View & Apply ←'}
              </a>
            </div>
          `;
        }).join('')}
      </div>

      <!-- Interactive Rich FAQ Accordion Section (Boosts Google Rich Snippets & UX) -->
      ${faqs.length > 0 ? `
        <div style="margin-top: 48px; background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius-lg); padding: 32px; box-shadow: var(--shadow-sm);">
          <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 20px;">
            <div style="width: 40px; height: 40px; border-radius: 10px; background: rgba(0, 123, 255, 0.1); color: var(--primary); display: flex; align-items: center; justify-content: center; font-size: 1.25rem;">
              <i class="fa-solid fa-circle-question"></i>
            </div>
            <div>
              <h2 style="font-size: 1.35rem; font-weight: 800; color: var(--text-dark); margin: 0;">
                ${locale === 'ar' ? 'الأسئلة الشائعة وإرشادات العمل' : (locale === 'tr' ? 'Sıkça Sorulan Sorular ve Rehber' : 'Frequently Asked Questions & Guide')}
              </h2>
              <p style="font-size: 0.9rem; color: var(--text-muted); margin: 4px 0 0 0;">
                ${locale === 'ar' ? 'كل ما تحتاج لمعرفته حول الشروط، الرواتب، وتصاريح العمل' : (locale === 'tr' ? 'Şartlar, maaşlar ve çalışma izinleri hakkında tüm detaylar' : 'Everything you need to know about salaries, work permits, and hiring requirements')}
              </p>
            </div>
          </div>

          <div style="display: flex; flex-direction: column; gap: 12px;">
            ${faqs.map((faq: SpecializedFaq, idx: number) => `
              <details style="background: var(--bg-subtle); border: 1px solid var(--border); border-radius: 12px; padding: 16px 20px; transition: all 0.2s ease;" ${idx === 0 ? 'open' : ''}>
                <summary style="font-weight: 700; font-size: 1.02rem; color: var(--text-dark); cursor: pointer; display: flex; justify-content: space-between; align-items: center; list-style: none;">
                  <span>${faq.q}</span>
                  <i class="fa-solid fa-chevron-down" style="font-size: 0.85rem; color: var(--primary); transition: transform 0.2s ease;"></i>
                </summary>
                <div style="margin-top: 12px; font-size: 0.95rem; line-height: 1.7; color: var(--text-body); border-top: 1px dashed var(--border); padding-top: 12px;">
                  ${faq.a}
                </div>
              </details>
            `).join('')}
          </div>
        </div>
      ` : ''}
    </div>
  `;

  // Build JSON-LD Breadcrumbs and FAQPage Structured Data for Google Rich Snippets
  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: locale === 'ar' ? 'الرئيسية' : (locale === 'tr' ? 'Anasayfa' : 'Home'),
        item: `${siteUrl}/${locale}`
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: pageTitle.split('|')[0].trim(),
        item: pageUrl
      }
    ]
  };

  let jsonLdHtml = `\n<script type="application/ld+json">${JSON.stringify(breadcrumbSchema)}</script>`;

  if (faqs.length > 0) {
    const faqSchema = {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: faqs.map((f: SpecializedFaq) => ({
        '@type': 'Question',
        name: f.q,
        acceptedAnswer: {
          '@type': 'Answer',
          text: f.a.replace(/<[^>]+>/g, '')
        }
      }))
    };
    jsonLdHtml += `\n<script type="application/ld+json">${JSON.stringify(faqSchema)}</script>`;
  }

  const seoHtml = generateMetaTags(locale, 'home', {
    title: pageTitle,
    seoDescription: pageDesc,
    seoKeywords: pageConfig.searchKeywords.join(', '),
    // Self-referencing canonical + hreflang cluster for this landing page (not the homepage)
    slug: pageConfig.type
  }) + jsonLdHtml;

  return c.html(renderLayout(c, pageTitle, html, locale, seoHtml));
};

// Register all 21 Specialized Landing Page Routes
SPECIALIZED_PAGES.forEach(pageConfig => {
  publicRouter.get(`/:locale/${pageConfig.type}`, (c) => {
    const locale = (c.req.param('locale') || 'ar') as 'ar' | 'en' | 'tr' | 'ru' | 'fa' | 'ur';
    if (locale !== 'ar' && locale !== 'en' && locale !== 'tr' && locale !== 'ru' && locale !== 'fa' && locale !== 'ur') {
      return c.redirect(`/ar/${pageConfig.type}`);
    }
    return renderSpecializedLandingHandler(c, pageConfig, locale);
  });
});
