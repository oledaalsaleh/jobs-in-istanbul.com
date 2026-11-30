import { Hono } from 'hono';
import { generateMetaTags } from '../utils/seo-helper';
import { JOB_VALIDITY_DAYS } from '../utils/job-validity';
import { safeQuery } from '../utils/db-helper';
import { rateLimiter, escapeHtml, sanitizeExternalUrl, ReportJobSchema } from '../middleware/security';
import { seededArticles, EXCLUDED_SITEMAP_BLOG_SLUGS } from '../data/seeded-blog-articles';
import { getFallbackCompanies } from '../data/fallback-dataset';
import { ISTANBUL_DISTRICTS, isPlaceholderCompanyDesc } from '../data/istanbul-districts';
import { PLAY_STORE_URL, renderGooglePlayBadge } from '../views/promo-banners';
import { SPECIALIZED_PAGES } from './specialized-hubs';
import { renderLayout } from './public';

export const staticPagesRouter = new Hono();

// About Us Page
staticPagesRouter.get('/:locale/about', (c) => {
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
staticPagesRouter.get('/:locale/contact', (c) => {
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
staticPagesRouter.post('/contact-api', rateLimiter(5, 10), async (c) => {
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
staticPagesRouter.get('/privacy', (c) => c.redirect('/ar/privacy'));
staticPagesRouter.get('/app-privacy', (c) => c.redirect('/ar/privacy'));
staticPagesRouter.get('/privacy-policy', (c) => c.redirect('/ar/privacy'));

// Privacy Policy Page
staticPagesRouter.get('/:locale/privacy', (c) => {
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
staticPagesRouter.get('/:locale/terms', (c) => {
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
staticPagesRouter.get('/:locale/install', (c) => {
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
staticPagesRouter.get('/:locale/district/:slug', async (c) => {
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

// Report Job API Endpoint (Zod-validated + Honeypot protected)
staticPagesRouter.post('/:locale/api/report-job', rateLimiter(5, 10), async (c) => {
  try {
    const rawBody = await c.req.json();
    if (rawBody?.website_url && String(rawBody.website_url).trim().length > 0) {
      return c.json({ error: 'Automated bot submission rejected.' }, 403);
    }
    const parsed = ReportJobSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: 'Invalid report payload', details: parsed.error.format() }, 400);
    }
    const cleanReport = parsed.data;
    const db = (c.env as any).DB;
    const timestamp = Date.now();
    const reportId = `report-${timestamp}-${Math.random().toString(36).substring(2, 7)}`;

    console.log('[SECURITY ALERT] Job scam/suspicious report received:', cleanReport.jobId, cleanReport.reason);

    // Save validated report to documents table
    try {
      if (db) {
        await db.prepare(
          `INSERT INTO documents (id, root_id, type_id, status, is_published, is_current_draft, slug, title, data, created_at, updated_at)
           VALUES (?, ?, 'reports', 'draft', 0, 1, ?, ?, ?, ?, ?)`
        ).bind(
          reportId,
          reportId,
          reportId,
          `Report: ${cleanReport.jobTitle || cleanReport.jobId}`.slice(0, 180),
          JSON.stringify({
            jobId: cleanReport.jobId,
            jobTitle: cleanReport.jobTitle,
            reason: cleanReport.reason,
            details: cleanReport.details,
            reporterEmail: cleanReport.reporterEmail,
            createdAt: timestamp
          }),
          timestamp,
          timestamp
        ).run();
      }
    } catch (dbErr) {
      console.error('Failed to write report to DB:', dbErr);
    }

    return c.json({ success: true, message: 'Report submitted successfully' });
  } catch (err: any) {
    return c.json({ error: 'Failed to process report: ' + err.message }, 400);
  }
});

staticPagesRouter.post('/api/report-job', async (c) => {
  return staticPagesRouter.fetch(new Request(`${new URL(c.req.url).origin}/ar/api/report-job`, c.req.raw), c.env, c.executionCtx);
});

// Multilingual HTML Sitemap Hub Page (Crawl-Depth Accelerator for All Search Engines)
staticPagesRouter.get('/:locale/sitemap', (c) => {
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
staticPagesRouter.get('/:locale/companies', async (c) => {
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
staticPagesRouter.get('/:locale/companies/:slug', async (c) => {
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

  const rawCompanyName = companyData?.name || slug.split('-').map((s: string) => s.charAt(0).toUpperCase() + s.slice(1)).join(' ');
  const companyName = escapeHtml(rawCompanyName);
  const companyLogo = sanitizeExternalUrl(companyData?.logo || '');
  // Scraper-generated companies carry an internal placeholder description — never show it publicly
  const rawCompanyDesc = isPlaceholderCompanyDesc(companyData?.description) ? '' : (companyData?.description || '');
  const companyDesc = escapeHtml(rawCompanyDesc || (locale === 'ar' ? `جهة توظيف تنشر وظائف في إسطنبول.` : (locale === 'tr' ? `İstanbul'da iş ilanı yayınlayan işveren.` : `Employer posting jobs in Istanbul, Turkey.`)));
  const companyVerified = companyData?.verified === true;
  const companyWebsite = sanitizeExternalUrl(companyData?.website || '');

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
            const title = escapeHtml(job[`title_${locale}`] || job.title_en || job.title_ar || 'Job Title');
            const loc = escapeHtml(job[`location_${locale}`] || job.location_en || job.location_ar || 'Istanbul');
            const safeSlug = encodeURIComponent(String(job.slug || ''));
            const dateStr = new Date(job.publishedAt).toLocaleDateString(locale === 'ar' ? 'ar-EG' : (locale === 'tr' ? 'tr-TR' : 'en-US'), { month: 'short', day: 'numeric' });
            return `
              <div class="glass-card" style="padding: 20px; border-radius: var(--radius-md); display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap;">
                <div>
                  <h3 style="font-size: 1.15rem; font-weight: 800; color: var(--text-dark); margin: 0 0 6px 0;">
                    <a href="/${locale}/jobs/${safeSlug}" style="color: inherit; text-decoration: none;">${title}</a>
                  </h3>
                  <div style="display: flex; align-items: center; gap: 14px; font-size: 0.88rem; color: var(--text-muted); flex-wrap: wrap;">
                    <span><i class="fa-solid fa-location-dot" style="color: var(--accent);"></i> ${loc}</span>
                    <span><i class="fa-regular fa-clock"></i> ${dateStr}</span>
                    ${job.salary ? `<span style="color: var(--primary); font-weight: 700;"><i class="fa-solid fa-money-bill-wave"></i> ${escapeHtml(job.salary)}</span>` : ''}
                  </div>
                </div>
                <a href="/${locale}/jobs/${safeSlug}" class="btn-sidebar-apply" style="padding: 8px 20px; font-size: 0.88rem; text-decoration: none; margin-top: 0; white-space: nowrap;">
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
