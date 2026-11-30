import { Hono } from 'hono'
import { generateMetaTags, generateJsonLd, extractSalaryFromText } from '../utils/seo-helper'
import { isJobExpired, getExplicitJobDeadline, getJobNativeLocales, JOB_VALIDITY_DAYS } from '../utils/job-validity'
import { safeQuery } from '../utils/db-helper'
import {
  validateJobSubmission,
  validateTurnstile,
  rateLimiter,
  logSecurityEvent,
  escapeHtml,
  sanitizeRichTextHtml,
  sanitizeExternalUrl,
  verifyAdminBearerOrSecret
} from '../middleware/security'
import { themeCss } from '../public/css/theme'
import { layoutCss } from '../public/css/layout'
import { sendTelegramAlert } from '../services/telegram'
import { assignJobImage } from '../services/scraper'
import { optimizeSeoWithGemini } from '../services/gemini-seo'
import { autoIndexAndNotifyJob } from '../services/auto-indexing'
import { serveStaticOrR2Asset, VALID_3D_ICONS } from '../utils/static-assets'
import { 
  getFallbackJobs, 
  getFallbackCategories, 
  getFallbackCompanies, 
  getFallbackJobBySlug 
} from '../data/fallback-dataset'

export const publicRouter = new Hono()

export { PLAY_STORE_URL, TURKEY_TRAVEL_GUIDE_PLAY_STORE_URL, TURKEY_TRAVEL_GUIDE_BANNER_IMG, renderGooglePlayBadge, renderTravelGuideInFeedAd, renderPermanentJobPromoAd } from '../views/promo-banners';
export { ISTANBUL_DISTRICTS, isPlaceholderCompanyDesc, formatPublicEmployerName } from '../data/istanbul-districts';
import { PLAY_STORE_URL, TURKEY_TRAVEL_GUIDE_PLAY_STORE_URL, renderGooglePlayBadge, renderTravelGuideInFeedAd, renderPermanentJobPromoAd } from '../views/promo-banners';
import { ISTANBUL_DISTRICTS, isPlaceholderCompanyDesc, formatPublicEmployerName } from '../data/istanbul-districts';
import { SPECIALIZED_PAGES, specializedHubsRouter } from './specialized-hubs';
import { staticPagesRouter } from './static-pages';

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

  const navL6 = ({
    ar: {
      hubFull: 'مركز جميع الأدوات والحاسبات المجانية (22 أداة)',
      hubShort: 'مركز جميع الأدوات (22)',
      colWork: 'العمل والرواتب والقانون',
      colLife: 'المعيشة والإقامة في إسطنبول',
      colDaily: 'الأسعار والخدمات اليومية',
      dilekce: 'مولّد خطابات تركية (Dilekçe PDF)',
      holidays: 'العطل الرسمية وحاسبة أجر العطلة',
      ikamet: 'حاسبة تكاليف الإقامة والتأمين',
      kart: 'حاسبة كرت إسطنبول و Mavi Kart',
      imei: 'حاسبة 120+120 يوم وتتريك IMEI',
      zip: 'الرموز البريدية الـ 39 والطوارئ',
      prayer: 'مواقيت الصلاة في تركيا (الديانة)',
      ourApps: 'تطبيقاتنا',
      mobileApps: 'تطبيقاتنا على Google Play',
      newBadge: 'جديد',
      postFree: 'أضف إعلانك مجاناً',
      menuBtn: 'القائمة'
    },
    en: {
      hubFull: 'All 22 Free Istanbul & Turkey Tools Hub',
      hubShort: 'All 22 Tools Hub',
      colWork: 'Work, Salary & Legal',
      colLife: 'Living & Residence',
      colDaily: 'Live Daily Trackers',
      dilekce: 'Turkish Dilekçe Studio (PDF)',
      holidays: 'Turkey Holidays & Pay Calc',
      ikamet: 'İkamet Cost Calculator',
      kart: 'Istanbulkart & Mavi Kart',
      imei: '120-Day & IMEI Tracker',
      zip: 'Istanbul 39 Zip Codes & 112',
      prayer: 'Turkey Diyanet Prayer Times',
      ourApps: 'Our Apps',
      mobileApps: 'Our Mobile Apps',
      newBadge: 'NEW',
      postFree: 'Post a Job Free',
      menuBtn: 'Menu'
    },
    tr: {
      hubFull: 'Tüm Ücretsiz Araçlar Merkezi (22 Araç)',
      hubShort: 'Tüm Araçlar Merkezi (22)',
      colWork: 'İş, Maaş & Hukuk',
      colLife: 'Yaşam & İkamet',
      colDaily: 'Canlı Fiyatlar & Günlük',
      dilekce: 'Resmi Dilekçe Oluşturucu (PDF)',
      holidays: '2026 Resmi Tatiller & Mesai',
      ikamet: 'İkamet İzni & Sigorta',
      kart: 'İstanbulkart & Mavi Kart',
      imei: 'IMEI Kayıt & 120+120 Gün',
      zip: 'İstanbul 39 İlçe Posta Kodu',
      prayer: 'Diyanet Namaz Vakitleri',
      ourApps: 'Uygulamalarımız',
      mobileApps: 'Mobil Uygulamalarımız',
      newBadge: 'YENİ',
      postFree: 'Ücretsiz İlan Ekle',
      menuBtn: 'Menü'
    },
    ru: {
      hubFull: 'Центр всех 22 бесплатных инструментов Турции',
      hubShort: 'Все 22 инструмента',
      colWork: 'Работа, зарплата и право',
      colLife: 'Жизнь и ВНЖ в Стамбуле',
      colDaily: 'Курсы и сервисы на сегодня',
      dilekce: 'Генератор турецких заявлений (Dilekçe PDF)',
      holidays: 'Праздники Турции и оплата',
      ikamet: 'Калькулятор ВНЖ (İkamet) и страховки',
      kart: 'Калькулятор İstanbulkart и Mavi Kart',
      imei: 'Трекер 120+120 дней и IMEI',
      zip: 'Почтовые индексы 39 районов и 112',
      prayer: 'Время намаза в Турции (Diyanet)',
      ourApps: 'Приложения',
      mobileApps: 'Наши приложения в Google Play',
      newBadge: 'НОВОЕ',
      postFree: 'Разместить бесплатно',
      menuBtn: 'Меню'
    },
    fa: {
      hubFull: 'مرکز ۲۲ ابزار و ماشین‌حساب رایگان استانبول و ترکیه',
      hubShort: 'مرکز همه ابزارها (۲۲)',
      colWork: 'کار، حقوق و قوانین',
      colLife: 'زندگی و اقامت در استانبول',
      colDaily: 'قیمت‌های لحظه‌ای و خدمات روزانه',
      dilekce: 'فرم‌ساز نامه‌های رسمی ترکی (Dilekçe PDF)',
      holidays: 'تعطیلات رسمی و محاسبه اضافه‌کاری',
      ikamet: 'محاسبه‌گر هزینه اقامت و بیمه',
      kart: 'محاسبه‌گر استانبول‌کارت و Mavi Kart',
      imei: 'محاسبه‌گر رجیستری IMEI و ۱۲۰+۱۲۰ روز',
      zip: 'کدهای پستی ۳۹ منطقه و شماره‌های ضروری',
      prayer: 'اوقات شرعی ترکیه (دیانت)',
      ourApps: 'اپلیکیشن‌ها',
      mobileApps: 'اپلیکیشن‌های ما در گوگل پلی',
      newBadge: 'جدید',
      postFree: 'ثبت آگهی رایگان',
      menuBtn: 'منو'
    },
    ur: {
      hubFull: 'استنبول اور ترکی کے تمام 22 مفت اسمارٹ ٹولز',
      hubShort: 'تمام 22 ٹولز مرکز',
      colWork: 'ملازمت، تنخواہ اور قانون',
      colLife: 'رہائش اور اقامہ',
      colDaily: 'لائیو ریٹس اور روزمرہ خدمات',
      dilekce: 'ترکی درخواست جنریٹر (Dilekçe PDF)',
      holidays: 'سرکاری تعطیلات اور اوور ٹائم کیلکولیٹر',
      ikamet: 'اقامہ اور انشورنس کیلکولیٹر',
      kart: 'استنبول کارٹ اور Mavi Kart کیلکولیٹر',
      imei: '120+120 دن اور IMEI ٹریکر',
      zip: 'استنبول کے 39 زپ کوڈز اور ایمرجنسی نمبرز',
      prayer: 'ترکی اوقاتِ نماز (دیانت)',
      ourApps: 'ہماری ایپس',
      mobileApps: 'گوگل پلے پر ہماری ایپس',
      newBadge: 'نیا',
      postFree: 'مفت اشتہار دیں',
      menuBtn: 'مینو'
    }
  } as Record<string, any>)[locale] || {
    hubFull: 'All 22 Free Istanbul & Turkey Tools Hub',
    hubShort: 'All 22 Tools Hub',
    colWork: 'Work, Salary & Legal',
    colLife: 'Living & Residence',
    colDaily: 'Live Daily Trackers',
    dilekce: 'Turkish Dilekçe Studio (PDF)',
    holidays: 'Turkey Holidays & Pay Calc',
    ikamet: 'İkamet Cost Calculator',
    kart: 'Istanbulkart & Mavi Kart',
    imei: '120-Day & IMEI Tracker',
    zip: 'Istanbul 39 Zip Codes & 112',
    prayer: 'Turkey Diyanet Prayer Times',
    ourApps: 'Our Apps',
    mobileApps: 'Our Mobile Apps',
    newBadge: 'NEW',
    postFree: 'Post a Job Free',
    menuBtn: 'Menu'
  };

  return optimizeLayoutImages(`<!DOCTYPE html>
<html lang="${locale}" dir="${isRtl ? 'rtl' : 'ltr'}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  ${allowMonetizationAds ? `<!-- Ezoic Privacy / GateKeeper CMP (Deferred non-blocking head integration) -->
  <link rel="preconnect" href="https://cmp.gatekeeperconsent.com" crossorigin>
  <link rel="preconnect" href="https://www.ezojs.com" crossorigin>
  <link rel="dns-prefetch" href="https://ezoicanalytics.com">
  <script defer data-cfasync="false" src="https://cmp.gatekeeperconsent.com/min.js"></script>
  <script defer data-cfasync="false" src="https://the.gatekeeperconsent.com/cmp.min.js"></script>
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
          <img src="/public/images/logo-96.png" alt="${t.siteName}" class="logo-img" width="44" height="44" fetchpriority="high" decoding="async">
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
                <span><i class="fa-solid fa-grid-2" style="margin-inline-end:8px;"></i>${navL6.hubFull}</span>
                <i class="fa-solid ${isRtl ? 'fa-arrow-left' : 'fa-arrow-right'}"></i>
              </a>
              <div class="mega-tools-grid">
                <div>
                  <div class="mega-col-title"><i class="fa-solid fa-briefcase" style="color:#2563eb;"></i><span>${navL6.colWork}</span></div>
                  <a href="/${locale}/dilekce-generator" class="dropdown-item">
                    <i class="fa-solid fa-file-signature" style="color: #2563eb;"></i>
                    <span style="font-weight: 700;">${navL6.dilekce}</span>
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
                    <span style="font-weight: 700;">${navL6.holidays}</span>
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
                  <div class="mega-col-title"><i class="fa-solid fa-city" style="color:#7c3aed;"></i><span>${navL6.colLife}</span></div>
                  <a href="/${locale}/ikamet-calculator" class="dropdown-item">
                    <i class="fa-solid fa-passport" style="color: #7c3aed;"></i>
                    <span style="font-weight: 700;">${navL6.ikamet}</span>
                  </a>
                  <a href="/${locale}/istanbulkart-calculator" class="dropdown-item">
                    <i class="fa-solid fa-train-subway" style="color: #0284c7;"></i>
                    <span style="font-weight: 700;">${navL6.kart}</span>
                  </a>
                  <a href="/${locale}/imei-calculator" class="dropdown-item">
                    <i class="fa-solid fa-mobile-retro" style="color: #d97706;"></i>
                    <span style="font-weight: 700;">${navL6.imei}</span>
                  </a>
                  <a href="/${locale}/kira-artis-orani" class="dropdown-item">
                    <img width="20" height="20" src="/public/images/3d-icons/calculator.png" alt="Rent" class="icon-3d-img" style="width:20px; height:20px;">
                    <span>${t.kiraArtis}</span>
                  </a>
                  <a href="/${locale}/istanbul-guide-directory" class="dropdown-item">
                    <i class="fa-solid fa-envelopes-bulk" style="color: #4f46e5;"></i>
                    <span style="font-weight: 700;">${navL6.zip}</span>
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
                  <div class="mega-col-title"><i class="fa-solid fa-bolt" style="color:#059669;"></i><span>${navL6.colDaily}</span></div>
                  <a href="/${locale}/prayer-times" class="dropdown-item">
                    <i class="fa-solid fa-mosque" style="color: #059669;"></i>
                    <span style="font-weight: 700; color: #059669;">${navL6.prayer}</span>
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
              <span>${navL6.ourApps}</span>
              <span style="font-size: 0.65rem; background: linear-gradient(135deg, #6366f1, #a855f7); color: white; padding: 2px 7px; border-radius: 999px; margin-inline-start: 4px; font-weight: 800; box-shadow: 0 2px 6px rgba(99, 102, 241, 0.35);">${navL6.newBadge}</span>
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
              <span>${navL6.postFree}</span>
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
        <button class="icon-btn" id="mobile-menu-btn" onclick="document.getElementById('mobile-nav').style.display='block'" title="${navL6.menuBtn}" aria-label="Menu">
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
        <a href="/${locale}/apps" style="padding:12px 16px; border-radius:var(--r-md); color:#6366f1; font-weight:700; display:flex; align-items:center; gap:10px; transition:var(--t-base);" onmouseover="this.style.background='var(--bg-subtle)'" onmouseout="this.style.background='transparent'"><i class="fa-solid fa-shapes" style="color: #6366f1; width: 20px; text-align: center;"></i><span>${navL6.mobileApps}</span><span style="font-size: 0.65rem; background: #6366f1; color: white; padding: 2px 7px; border-radius: 999px; margin-inline-start: auto; font-weight: 800;">${navL6.newBadge}</span></a>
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

  // Get query parameters (with pre-escaped & URL-encoded variants to prevent Reflected XSS)
  const querySearch = (c.req.query('search') || '').slice(0, 150);
  const queryCategory = (c.req.query('category') || '').slice(0, 80);
  const queryJobType = (c.req.query('type') || '').slice(0, 40);
  const queryDistrict = (c.req.query('district') || '').slice(0, 80);
  const queryTransit = (c.req.query('transit') || '').slice(0, 40);
  const escSearch = escapeHtml(querySearch);
  const escCategory = escapeHtml(queryCategory);
  const escDistrict = escapeHtml(queryDistrict);
  const escTransit = escapeHtml(queryTransit);
  const encSearch = encodeURIComponent(querySearch);
  const encCategory = encodeURIComponent(queryCategory);
  const encJobType = encodeURIComponent(queryJobType);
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
    const rawTitle = locale === 'ar' ? (job.title_ar || job.title_en) : (locale === 'tr' ? (job.title_tr || job.title_en) : (locale === 'fa' ? (job.title_fa || job.title_en) : (locale === 'ur' ? (job.title_ur || job.title_en) : (locale === 'ru' ? (job.title_ru || job.title_en) : job.title_en))));
    const rawLocation = locale === 'ar' ? (job.location_ar || job.location_en) : (locale === 'tr' ? (job.location_tr || job.location_en) : (locale === 'fa' ? (job.location_fa || job.location_en) : (locale === 'ur' ? (job.location_ur || job.location_en) : (locale === 'ru' ? (job.location_ru || job.location_en) : job.location_en))));
    const title = escapeHtml(rawTitle);
    const location = escapeHtml(rawLocation);
    const safeCompName = escapeHtml(formatPublicEmployerName(job.companyObj?.name, locale));
    const safeCompLogo = sanitizeExternalUrl(job.companyObj?.logo);
    const safeJobId = escapeHtml(String(job.id || '').replace(/[^a-zA-Z0-9._-]/g, ''));
    const safeSlug = encodeURIComponent(String(job.slug || ''));
    const typeKey = job.jobType === 'full-time' ? 'fullTime' : job.jobType === 'part-time' ? 'partTime' : job.jobType === 'remote' ? 'remote' : 'internship';
    const typeLabel = t[typeKey];
    const isRemote = job.jobType === 'remote';
    const timeAgo = new Date(job.publishedAt).toLocaleDateString(locale === 'ar' ? 'ar-EG' : 'en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const logoPlaceholder = escapeHtml((job.companyObj?.name || 'C').charAt(0).toUpperCase());
    const isNew = (Date.now() - new Date(job.publishedAt).getTime()) < 3 * 24 * 60 * 60 * 1000;
    const extractedSal = escapeHtml(extractSalaryFromText(job.salary, rawTitle, job.description_ar || job.description_en || job.description_tr) || (locale === 'ar' ? 'تنافسي' : 'Competitive'));

    let card = `
    <div class="job-card ${job.featured ? 'featured' : ''}" data-job-id="${safeJobId}">
      <div class="co-logo">
        ${safeCompLogo
        ? `<img src="${escapeHtml(safeCompLogo)}" alt="${safeCompName}" loading="lazy" onerror="this.style.display='none'; this.parentElement.innerHTML='<span>${logoPlaceholder}</span>';">`
        : `<span>${logoPlaceholder}</span>`}
      </div>
      <div class="job-body">
        <div class="job-top">
          <div class="job-title-wrap">
            <a href="/${locale}/jobs/${safeSlug}" class="job-card-title">${title}</a>
            ${job.featured ? `<span class="job-badge badge-featured">⭐ ${t.featuredBadge}</span>` : ''}
            ${isNew && !job.featured ? `<span class="job-badge badge-new">${locale === 'ar' ? 'جديد' : 'New'}</span>` : ''}
          </div>
          <button class="btn-fav" data-job-id="${safeJobId}" onclick="toggleFavorite('${safeJobId}', event)" title="${locale === 'ar' ? 'حفظ في المفضلة' : 'Save to Favorites'}">
            <i class="fa-regular fa-heart"></i>
          </button>
        </div>
        <div class="job-company"><i class="fa-regular fa-building" style="margin-inline-end: 6px; opacity: 0.65; font-size: 0.82rem;"></i>${safeCompName}</div>
        <div class="job-tags">
          <span class="jtag jtag-type">${typeLabel}</span>
          <span class="jtag jtag-loc"><i class="fa-solid fa-location-dot"></i> ${location}</span>
          ${isRemote ? `<span class="jtag jtag-remote"><i class="fa-solid fa-wifi"></i> ${locale === 'ar' ? 'عن بُعد' : 'Remote'}</span>` : ''}
          ${['ar', 'en', 'tr'].includes(job.language) ? `<span class="jtag jtag-lang"><i class="fa-solid fa-language"></i> ${String(job.language).toUpperCase()}</span>` : ''}
        </div>
        <div class="job-footer">
          <div class="job-meta">
            <span class="job-meta-item"><i class="fa-regular fa-clock"></i> ${timeAgo}</span>
            <span class="job-salary"><i class="fa-solid fa-turkish-lira-sign"></i> ${extractedSal}</span>
          </div>
          <a href="/${locale}/jobs/${safeSlug}" class="btn-apply">${t.applyBtn} <i class="fa-solid fa-arrow-${locale === 'ar' ? 'left' : 'right'}"></i></a>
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
            <input type="text" name="search" placeholder="${t.searchPlh}" value="${escSearch}" autocomplete="off">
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
          <a href="/${locale}?search=${encSearch}&category=${encCategory}&type=${encJobType}" class="chip ${!queryTransit || queryTransit === 'all' ? 'active' : ''}">
            <span class="chip-icon">🚇</span> ${locale === 'ar' ? 'جميع الخطوط' : 'All Lines'}
          </a>
          <a href="/${locale}?search=${encSearch}&category=${encCategory}&type=${encJobType}&transit=metrobus" class="chip ${queryTransit === 'metrobus' ? 'active' : ''}">
            <span class="chip-icon">🚌</span> ${locale === 'ar' ? 'متروبوس (E-5)' : 'Metrobus (E-5)'}
          </a>
          <a href="/${locale}?search=${encSearch}&category=${encCategory}&type=${encJobType}&transit=m2" class="chip ${queryTransit === 'm2' ? 'active' : ''}">
            <span class="chip-icon">🚇</span> M2 ${locale === 'ar' ? '(تقسيم/شيشلي)' : '(Taksim/Sisli)'}
          </a>
          <a href="/${locale}?search=${encSearch}&category=${encCategory}&type=${encJobType}&transit=m4" class="chip ${queryTransit === 'm4' ? 'active' : ''}">
            <span class="chip-icon">🚇</span> M4 ${locale === 'ar' ? '(الجانب الآسيوي)' : '(Asian Side)'}
          </a>
          <a href="/${locale}?search=${encSearch}&category=${encCategory}&type=${encJobType}&transit=m11" class="chip ${queryTransit === 'm11' ? 'active' : ''}">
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
            ${queryDistrict ? `<span style="background: var(--accent-light); color: var(--accent-hover); font-size: 0.8rem; font-weight: 700; padding: 2px 10px; border-radius: var(--r-full); display: inline-flex; align-items: center; gap: 6px; margin-inline-start: 10px;"><i class="fa-solid fa-check"></i> ${escapeHtml(locale === 'ar' ? (ISTANBUL_DISTRICTS.find(d => d.en.toLowerCase() === queryDistrict.toLowerCase())?.ar || queryDistrict) : queryDistrict)}</span>` : ''}
          </span>
          <div style="display: flex; align-items: center; gap: 12px;">
            ${queryDistrict ? `<a href="/${locale}?search=${encSearch}&category=${encCategory}&type=${encJobType}" style="font-size: 0.85rem; color: var(--danger); font-weight: 700; text-decoration: none; display: inline-flex; align-items: center; gap: 4px;" onclick="event.stopPropagation()"><i class="fa-solid fa-circle-xmark"></i> ${locale === 'ar' ? 'إلغاء الفلتر' : (locale === 'tr' ? 'Filtreyi Temizle' : 'Clear Filter')}</a>` : ''}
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
            ${queryJobType ? `<a href="/${locale}?search=${encSearch}&category=${encCategory}" class="filter-clear">${locale === 'ar' ? 'مسح' : 'Clear'}</a>` : ''}
          </div>
          <form method="GET" action="/${locale}">
            <input type="hidden" name="search" value="${escSearch}">
            <input type="hidden" name="category" value="${escCategory}">
            <input type="hidden" name="district" value="${escDistrict}">
            <input type="hidden" name="transit" value="${escTransit}">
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
    const companyLogo = sanitizeExternalUrl(company.logo || '');
    const companyDesc = escapeHtml(isPlaceholderCompanyDesc(company.description) ? '' : (company.description || ''));
    const safeCompanyWebsite = sanitizeExternalUrl(company.website || '');
    const companyInitial = escapeHtml((companyName.charAt(0) || 'C').toUpperCase());
    const safeCompanyName = escapeHtml(companyName);
    const safeJobId = escapeHtml(String(job.id || '').replace(/[^a-zA-Z0-9._-]/g, ''));

    const rawTitle = locale === 'ar' ? (job.title_ar || job.title_en) : (locale === 'tr' ? (job.title_tr || job.title_en) : (locale === 'fa' ? (job.title_fa || job.title_en) : (locale === 'ur' ? (job.title_ur || job.title_en) : (locale === 'ru' ? (job.title_ru || job.title_en) : job.title_en))));
    const description = String(locale === 'ar' ? (job.description_ar || job.description_en) : (locale === 'tr' ? (job.description_tr || job.description_en) : (locale === 'fa' ? (job.description_fa || job.description_en) : (locale === 'ur' ? (job.description_ur || job.description_en) : (locale === 'ru' ? (job.description_ru || job.description_en) : job.description_en)))) || '');
    const rawLocation = locale === 'ar' ? (job.location_ar || job.location_en) : (locale === 'tr' ? (job.location_tr || job.location_en) : (locale === 'fa' ? (job.location_fa || job.location_en) : (locale === 'ur' ? (job.location_ur || job.location_en) : (locale === 'ru' ? (job.location_ru || job.location_en) : job.location_en))));
    const title = escapeHtml(rawTitle);
    const location = escapeHtml(rawLocation);

    const shareUrl = `https://jobs-in-istanbul.com/${locale}/jobs/${encodeURIComponent(String(job.slug || ''))}`;
    const shareText = locale === 'ar'
      ? `🔥 فرصة عمل مميزة في إسطنبول!\n\n📌 المسمى الوظيفي: ${rawTitle}\n🏢 الشركة: ${company.name}\n\nالتفاصيل والتقديم عبر الرابط المباشر:\n📍 ${shareUrl}\n\n#وظائف_إسطنبول #عمل_في_تركيا`
      : (locale === 'tr'
        ? `🔥 İstanbul'da Harika İş Fırsatı!\n\n📌 Pozisyon: ${rawTitle}\n🏢 Şirket: ${company.name}\n\nDetaylar ve başvuru için linke tıklayın:\n📍 ${shareUrl}\n\n#IstanbulIsIlanlari #TurkiyedeCalismak`
        : `🔥 Hot Job Opening in Istanbul!\n\n📌 Role: ${rawTitle}\n🏢 Company: ${company.name}\n\nCheck details and apply here:\n📍 ${shareUrl}\n\n#IstanbulJobs #TurkeyJobs`);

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
    // Sanitize description against Stored XSS while preserving safe formatting paragraphs/lists
    const formattedDescription = /<\s*(?:p|ul|ol|h2|h3|h4|blockquote)\b/i.test(description)
      ? sanitizeRichTextHtml(description)
      : description.split('\n').map((p: string) => p.trim() ? `<p style="margin-bottom: 16px;">${sanitizeRichTextHtml(p)}</p>` : '').join('');

    const relatedJobsHtml = relatedJobs.length > 0 ? `
      <!-- RELATED JOBS SECTION -->
      <section class="related-jobs-sec" style="margin-top: 48px; border-top: 1px solid var(--border); padding-top: 40px; margin-bottom: 40px;">
        <h2 style="font-size: 1.45rem; font-weight: 800; color: var(--text-heading); margin-bottom: 24px; display: flex; align-items: center; gap: 8px;">
          <i class="fa-solid fa-briefcase" style="color: var(--primary);"></i>
          ${locale === 'ar' ? 'وظائف مقترحة قد تهمك' : (locale === 'tr' ? 'İlginizi Çekebilecek Benzer İlanlar' : 'Suggested Jobs You May Like')}
        </h2>
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 24px;">
          ${relatedJobs.map((relJob: any) => {
      const relTitle = escapeHtml(locale === 'ar' ? (relJob.title_ar || relJob.title_en) : (locale === 'tr' ? (relJob.title_tr || relJob.title_en) : (locale === 'fa' ? (relJob.title_fa || relJob.title_en) : (locale === 'ur' ? (relJob.title_ur || relJob.title_en) : (locale === 'ru' ? (relJob.title_ru || relJob.title_en) : relJob.title_en)))));
      const relLocation = escapeHtml(locale === 'ar' ? (relJob.location_ar || relJob.location_en) : (locale === 'tr' ? (relJob.location_tr || relJob.location_en) : (locale === 'fa' ? (relJob.location_fa || relJob.location_en) : (locale === 'ur' ? (relJob.location_ur || relJob.location_en) : (locale === 'ru' ? (relJob.location_ru || relJob.location_en) : relJob.location_en)))));
      const relCompany = relatedCompanies[relJob.company] || { name: relJob.company || 'Company' };
      const safeRelCompName = escapeHtml(formatPublicEmployerName(relCompany.name, locale));
      const safeRelLogo = sanitizeExternalUrl(relCompany.logo || '');
      const safeRelSlug = encodeURIComponent(String(relJob.slug || ''));
      const typeKey = relJob.jobType === 'full-time' ? 'fullTime' : relJob.jobType === 'part-time' ? 'partTime' : relJob.jobType === 'remote' ? 'remote' : 'internship';
      const relTypeLabel = translations[typeKey] || escapeHtml(relJob.jobType);
      const viewJobLabel = locale === 'ar' ? 'عرض الوظيفة ←' : (locale === 'tr' ? 'İlanı Görüntüle ←' : 'View Job ←');

      return `
            <a href="/${locale}/jobs/${safeRelSlug}" style="display: flex; flex-direction: column; justify-content: space-between; background: var(--bg-card); border: 1.5px solid var(--border); border-radius: var(--r-md); padding: 24px; transition: var(--t-fast); text-decoration: none; box-shadow: var(--shadow-xs); position: relative; height: 100%;"
               onmouseover="this.style.transform='translateY(-4px)'; this.style.borderColor='var(--primary)'; this.style.boxShadow='var(--shadow-md)';"
               onmouseout="this.style.transform='none'; this.style.borderColor='var(--border)'; this.style.boxShadow='var(--shadow-xs)';">
              <div>
                <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 16px;">
                  <div style="width: 44px; height: 44px; border-radius: var(--r-sm); background: var(--bg-subtle); display: flex; align-items: center; justify-content: center; font-weight: 800; color: var(--primary); font-size: 1.25rem; overflow: hidden; border: 1px solid var(--border);">
                    ${safeRelLogo ? `<img src="${escapeHtml(safeRelLogo)}" alt="${safeRelCompName}" style="width:100%; height:100%; object-fit:cover;">` : escapeHtml((relCompany.name || 'C').charAt(0).toUpperCase())}
                  </div>
                  <span style="font-size: 0.72rem; font-weight: 700; background: var(--primary-light); color: var(--primary); padding: 4px 8px; border-radius: var(--r-full);">
                    ${relTypeLabel}
                  </span>
                </div>
                <h3 style="font-size: 1.05rem; font-weight: 800; color: var(--text-heading); margin-bottom: 6px; line-height: 1.4; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; height: 2.8em;">
                  ${relTitle}
                </h3>
                <div style="font-size: 0.85rem; color: var(--text-muted); margin-bottom: 12px; font-weight: 600;">
                  <i class="fa-solid fa-building" style="font-size: 0.8rem; margin-inline-end: 4px;"></i> ${safeRelCompName}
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
              <button class="btn-fav" data-job-id="${safeJobId}" onclick="toggleFavorite('${safeJobId}', event)" style="font-size: 1.8rem; width: 50px; height: 50px;" title="${locale === 'ar' ? 'حفظ في المفضلة' : 'Save to Favorites'}">
                <i class="fa-regular fa-heart"></i>
              </button>
            </div>
            <div class="detail-meta">
              <span><i class="fa-solid fa-building"></i> ${safeCompanyName}</span>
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
              ${companyLogo ? `<img src="${escapeHtml(companyLogo)}" alt="${safeCompanyName}" onerror="this.onerror=null; this.parentElement.innerHTML='${companyInitial}';">` : companyInitial}
            </div>
            <div class="sidebar-company-name">
              <a href="/${locale}/companies/${encodeURIComponent(company.slug || (companyName.toLowerCase().replace(/[^a-z0-9]+/g, '-')))}" style="color: inherit; text-decoration: none; display: inline-flex; align-items: center; gap: 6px;">
                ${safeCompanyName}${company.verified === true ? ` <i class="fa-solid fa-circle-check" style="color: #10b981; font-size: 0.85rem;" title="${locale === 'ar' ? 'شركة موثقة' : 'Verified Company'}"></i>` : ''}
              </a>
            </div>
            ${companyDesc ? `<div class="sidebar-company-desc">${companyDesc}</div>` : ''}
            
            <div style="display: flex; flex-direction: column; gap: 8px; margin-top: 12px;">
              <a href="/${locale}/companies/${encodeURIComponent(company.slug || (companyName.toLowerCase().replace(/[^a-z0-9]+/g, '-')))}" style="color: var(--primary); font-weight: 700; font-size: 0.88rem; text-decoration: underline;">
                ${locale === 'ar' ? '🏢 عرض صفحة الشركة وجميع وظائفها' : '🏢 View Company Profile & All Jobs'}
              </a>
              ${safeCompanyWebsite ? `<a href="${escapeHtml(safeCompanyWebsite)}" target="_blank" rel="noopener" style="color: var(--text-muted); font-weight: 600; font-size: 0.85rem; display: block;">${locale === 'ar' ? 'زيارة الموقع الرسمي' : 'Visit Website'} <i class="fa-solid fa-external-link" style="font-size: 0.75rem;"></i></a>` : ''}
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
                ${escapeHtml(job.salary || (locale === 'ar' ? 'تنافسي (تقديري ٢٨,٠٠٠ - ٤٥,٠٠٠ ل.ت / شهر)' : 'Competitive (Estimated 28,000 - 45,000 TRY / Month)'))}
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
              <a href="tel:${escapeHtml(String(job.phone).replace(/[^0-9+()\s-]/g, ''))}" style="color: var(--primary); font-weight: 600; font-size: 1.05rem; text-decoration: none; display: flex; align-items: center; gap: 6px;">
                <i class="fa-solid fa-phone"></i> ${escapeHtml(job.phone)}
              </a>
              ${String(job.phone).replace(/[^0-9]/g, '').length >= 10 ? `
              <a href="https://wa.me/${String(job.phone).replace(/[^0-9]/g, '')}" target="_blank" rel="noopener" style="color: #25d366; font-weight: 600; font-size: 0.9rem; text-decoration: none; display: flex; align-items: center; gap: 6px; margin-top: 8px;">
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
                    <div style="font-weight: 700; color: var(--text-dark); margin-bottom: 8px;">Q${qIdx + 1}: ${escapeHtml(q.question)}</div>
                    ${(Array.isArray(q.options) ? q.options : []).map((opt: string) => `
                      <label style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px; cursor: pointer;">
                        <input type="radio" name="quiz_q_${qIdx}" value="${escapeHtml(opt)}" required style="accent-color: var(--primary);">
                        <span>${escapeHtml(opt)}</span>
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
      title: rawTitle,
      description: localizedJobMetaDesc || description,
      slug: job.slug,
      publishedAt: job.publishedAt,
      companyName: company.name,
      location: rawLocation,
      jobType: job.jobType,
      salary: job.salary,
      seoKeywords: job.seoKeywords || [],
      seoDescription: locale === 'en' ? (job.seoDescription || '') : '',
      availableLocales: jobNativeLocales,
      robots: jobExpired ? 'noindex, follow' : undefined
    }) + ((jobExpired || !isNativeJobLocale) ? '' : generateJsonLd(locale, 'job', {
      title: rawTitle,
      description: description,
      slug: job.slug,
      publishedAt: job.publishedAt,
      companyName: company.name,
      companyLogo: company.logo,
      companyWebsite: company.website,
      location: rawLocation,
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
    const rawJobId = String(body.jobId || '').trim();
    const jobId = rawJobId.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 120);
    const candidateName = String(body.candidateName || '').trim().slice(0, 120);
    const candidateEmail = String(body.candidateEmail || '').trim().slice(0, 160);
    const coverLetter = String(body.coverLetter || '').trim().slice(0, 5000);
    const resumeFile = body.resumeFile as File;

    if (!jobId || !candidateName || !candidateEmail || !candidateEmail.includes('@') || !coverLetter || !resumeFile) {
      return c.json({ error: 'All fields are required' }, 400);
    }

    const MAX_RESUME_BYTES = 10 * 1024 * 1024; // 10 MB
    const ALLOWED_RESUME_EXTS = new Set(['pdf', 'doc', 'docx']);
    const fileExtension = String(resumeFile.name || 'resume.pdf').split('.').pop()?.toLowerCase() || 'pdf';
    if (!ALLOWED_RESUME_EXTS.has(fileExtension)) {
      return c.json({ error: 'Only PDF, DOC, or DOCX resume files are allowed.' }, 400);
    }
    if (typeof resumeFile.size === 'number' && resumeFile.size > MAX_RESUME_BYTES) {
      return c.json({ error: 'Resume file exceeds 10 MB limit.' }, 400);
    }

    const timestamp = Date.now();

    // 1. Upload CV PDF to Cloudflare R2
    const r2Key = `resumes/${jobId}/${timestamp}-${Math.random().toString(36).substring(2, 7)}.${fileExtension}`;

    const fileBuffer = await resumeFile.arrayBuffer();
    await bucket.put(r2Key, fileBuffer, {
      httpMetadata: {
        contentType: resumeFile.type || 'application/pdf',
      }
    });

    // 2. Optional: Upload Video Pitch to Cloudflare R2 (validated extension & 35 MB cap)
    const videoFile = body.videoFile as any;
    let videoPitchUrl = '';
    if (videoFile && typeof videoFile === 'object' && 'size' in videoFile && videoFile.size > 0) {
      const vFile = videoFile as File;
      const MAX_VIDEO_BYTES = 35 * 1024 * 1024;
      const ALLOWED_VIDEO_EXTS = new Set(['mp4', 'webm', 'mov']);
      const videoExtension = String(vFile.name || 'pitch.mp4').split('.').pop()?.toLowerCase() || 'mp4';
      if (!ALLOWED_VIDEO_EXTS.has(videoExtension)) {
        return c.json({ error: 'Only MP4, WEBM, or MOV video files are allowed.' }, 400);
      }
      if (vFile.size > MAX_VIDEO_BYTES) {
        return c.json({ error: 'Video pitch exceeds 35 MB limit.' }, 400);
      }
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

// Helper for app gallery images (Cloudflare Static Assets primary + R2 fallback)
const serveAppGalleryImage = (folder: string) => async (c: any) => {
  const rawFilename = c.req.param('filename') || '';
  const filename = decodeURIComponent(rawFilename);
  if (!filename || filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
    return c.text('Invalid image filename.', 400);
  }
  const normalizedFile = (folder === 'istanbul-app' && filename.includes('featured_job_promo'))
    ? 'featured_job_promo_150k.jpg'
    : filename;
  const contentType = normalizedFile.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
  return serveStaticOrR2Asset(c, {
    assetPath: `/images/${folder}/${normalizedFile}`,
    r2Key: `public/images/${folder}/${normalizedFile}`,
    contentType
  });
};

publicRouter.get('/public/images/quran-app/:filename', serveAppGalleryImage('quran-app'));
publicRouter.get('/public/images/aktuel-app/:filename', serveAppGalleryImage('aktuel-app'));
publicRouter.get('/public/images/istanbul-app/:filename', serveAppGalleryImage('istanbul-app'));
publicRouter.get('/public/images/trabzon-app/:filename', serveAppGalleryImage('trabzon-app'));

// Alias route for root images path
publicRouter.get('/images/featured_job_promo_150k.jpg', (c) => {
  return serveStaticOrR2Asset(c, {
    assetPath: '/images/istanbul-app/featured_job_promo_150k.jpg',
    r2Key: 'public/images/istanbul-app/featured_job_promo_150k.jpg',
    contentType: 'image/jpeg'
  });
});

// Serve 3D Glossy Squircle Icons (Cloudflare Static Assets primary + R2 fallback)
publicRouter.get('/public/images/3d-icons/:filename', (c) => {
  const rawFilename = c.req.param('filename') || '';
  const name = decodeURIComponent(rawFilename).replace(/\.png$/i, '');
  if (!VALID_3D_ICONS.has(name)) {
    return c.text('3D Icon not found.', 404);
  }
  return serveStaticOrR2Asset(c, {
    assetPath: `/images/3d-icons/${name}.png`,
    r2Key: `public/images/3d-icons/${name}.png`,
    contentType: 'image/png'
  });
});

// Serve logo.png with Static Assets primary + R2 fallback and immutable cache
publicRouter.get('/public/images/logo.png', (c) => {
  return serveStaticOrR2Asset(c, {
    assetPath: '/images/logo.png',
    r2Key: 'public/images/logo.png',
    contentType: 'image/png'
  });
});

// Serve lightweight 96x96 header logo (~24 KB instead of 480 KB) for fast mobile LCP
publicRouter.get('/public/images/logo-96.png', (c) => {
  return serveStaticOrR2Asset(c, {
    assetPath: '/images/logo-96.png',
    r2Key: 'public/images/favicon.ico',
    contentType: 'image/png'
  });
});

// Serve turkey-guide-app.png with Static Assets primary + R2 fallback and immutable cache
publicRouter.get('/public/images/turkey-guide-app.png', (c) => {
  return serveStaticOrR2Asset(c, {
    assetPath: '/images/turkey-guide-app.png',
    r2Key: 'public/images/turkey-guide-app.png',
    contentType: 'image/png'
  });
});

publicRouter.get('/images/turkey-guide-app.png', (c) => {
  return serveStaticOrR2Asset(c, {
    assetPath: '/images/turkey-guide-app.png',
    r2Key: 'public/images/turkey-guide-app.png',
    contentType: 'image/png'
  });
});

// Serve favicon.ico with Static Assets primary + R2 fallback and immutable cache
publicRouter.get('/favicon.ico', (c) => {
  return serveStaticOrR2Asset(c, {
    assetPath: '/favicon.ico',
    r2Key: 'public/images/favicon.ico',
    contentType: 'image/png'
  });
});

// Serve og-share.png from R2 bucket (with logo fallback if OG asset not yet uploaded)
publicRouter.get('/public/images/og-share.png', (c) => {
  return serveStaticOrR2Asset(c, {
    assetPath: '/images/logo.png',
    r2Key: 'public/images/og-share.png',
    contentType: 'image/png',
    cacheControl: 'public, max-age=86400'
  });
});

// Backfill stock images & Gemini SEO for existing jobs in D1 and R2
publicRouter.get('/admin-api/backfill-images', async (c) => {
  const env: any = c.env;
  if (!verifyAdminBearerOrSecret(c)) {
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

// Mount modularized static, directory, district, and specialized SEO hub routers
publicRouter.route('/', staticPagesRouter);
publicRouter.route('/', specializedHubsRouter);
