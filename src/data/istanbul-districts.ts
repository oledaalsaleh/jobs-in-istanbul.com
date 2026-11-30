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
    if (locale === 'ru') return 'Работодатель в Стамбуле';
    if (locale === 'fa') return 'کارفرما در استانبول';
    if (locale === 'ur') return 'استنبول میں آجر';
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
