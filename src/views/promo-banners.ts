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
 * In-Feed Google Play Native Sponsored Ad Banner for Turkey Travel Guide Offline App (6 Locales)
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
    },
    ru: {
      sponsorText: 'Рекомендуемое приложение для жителей и гостей Турции',
      adTag: 'Реклама',
      appTitle: 'Путеводитель по Турции без интернета',
      freeBadge: '100% Бесплатно',
      appDescription: 'Полный офлайн-гид по Стамбулу, Трабзону и главным достопримечательностям Турции. Интерактивные карты, GPS-координаты и готовые маршруты без интернета.',
      chip1: 'Работает офлайн 📴',
      chip2: 'Стамбул и Трабзон 🌲',
      chip3: 'Офлайн GPS-карты 🗺️',
      chip4: 'Готовые маршруты 📅',
      compatibility: 'Совместимо со всеми Android • Проверено',
      ctaSub: 'СКАЧАТЬ В',
      ctaMain: 'Установить из Google Play'
    },
    fa: {
      sponsorText: 'اپلیکیشن پیشنهادی برای مقیمان و گردشگران ترکیه',
      adTag: 'پیشنهاد ویژه',
      appTitle: 'راهنمای سفر ترکیه بدون اینترنت',
      freeBadge: '۱۰۰٪ رایگان',
      appDescription: 'راهنمای جامع گردشگری استانبول، ترابزون و سراسر ترکیه. نقشه‌های تعاملی آفلاین، موقعیت‌های GPS و برنامه‌های سفر روزانه بدون نیاز به اینترنت.',
      chip1: 'کارکرد بدون اینترنت 📴',
      chip2: 'استانبول و ترابزون 🌲',
      chip3: 'نقشه و مختصات GPS 🗺️',
      chip4: 'برنامه سفر روزانه 📅',
      compatibility: 'سازگار با تمامی گوشی‌های اندروید • امن و مطمئن',
      ctaSub: 'دریافت رایگان از',
      ctaMain: 'نصب از Google Play'
    },
    ur: {
      sponsorText: 'ترکی میں مقیم افراد اور سیاحوں کے لیے تجویز کردہ ایپ',
      adTag: 'اشتہار',
      appTitle: 'ترکی ٹریول گائیڈ آف لائن',
      freeBadge: '100% مفت',
      appDescription: 'استنبول، طرابزون اور ترکی کے سیاحتی مقامات کے لیے مکمل آف لائن گائیڈ۔ بغیر انٹرنیٹ کے نقشے، GPS لوکیشنز اور روزانہ کے سفری پلان۔',
      chip1: 'بغیر انٹرنیٹ چلے 📴',
      chip2: 'استنبول و طرابزون 🌲',
      chip3: 'آف لائن GPS نقشے 🗺️',
      chip4: 'روزانہ سفری شیڈول 📅',
      compatibility: 'تمام اینڈرائیڈ فونز کے لیے موزوں • محفوظ',
      ctaSub: 'مفت حاصل کریں',
      ctaMain: 'Google Play سے انسٹال کریں'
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
 * Official Mobile App Companion Card (6 Locales)
 */
export function renderPermanentJobPromoAd(locale: string, variant: 'drawer' | 'sidebar' | 'infeed' | 'top' = 'drawer'): string {
  const isRtl = locale === 'ar' || locale === 'fa' || locale === 'ur';

  const dict: Record<string, { adTag: string; tagline: string; title: string; cta: string; action: string }> = {
    ar: {
      adTag: 'تطبيقنا الرسمي',
      tagline: 'تطبيق وظائف تركيا وإسطنبول على Google Play',
      title: 'تطبيق وظائف تركيا وإسطنبول الرسمي',
      cta: 'تثبيت من Google Play',
      action: 'حمل التطبيق مجاناً'
    },
    en: {
      adTag: 'Official App',
      tagline: 'Turkey & Istanbul Jobs on Google Play',
      title: 'Official Turkey & Istanbul Jobs App',
      cta: 'Install on Google Play',
      action: 'Get Free App'
    },
    tr: {
      adTag: 'Resmi Uygulama',
      tagline: 'Google Play’de İstanbul İş İlanları Uygulaması',
      title: 'Resmi İstanbul İş İlanları Uygulaması',
      cta: 'Google Play’den Yükle',
      action: 'Ücretsiz İndir'
    },
    ru: {
      adTag: 'Официально',
      tagline: 'Вакансии Стамбула и Турции в Google Play',
      title: 'Официальное приложение Работа в Стамбуле',
      cta: 'Установить из Google Play',
      action: 'Скачать бесплатно'
    },
    fa: {
      adTag: 'اپلیکیشن رسمی',
      tagline: 'کاریابی استانبول و ترکیه در گوگل پلی',
      title: 'اپلیکیشن رسمی کاریابی استانبول و ترکیه',
      cta: 'نصب از Google Play',
      action: 'دانلود رایگان'
    },
    ur: {
      adTag: 'آفیشل ایپ',
      tagline: 'گوگل پلے پر ترکی اور استنبول جابز ایپ',
      title: 'ترکی و استنبول ملازمتوں کی آفیشل ایپ',
      cta: 'Google Play سے انسٹال کریں',
      action: 'مفت ایپ حاصل کریں'
    }
  };

  const t = dict[locale] || dict.en;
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
