import { type Translate } from '../components/ProductUI';
export function CreditsPage({ t }: { t: Translate }) {
  return (
    <>
      <section className="credits-content">
        <h2>{t('زيتون نابلس', 'Olives in Nablus')}</h2>
        <p>
          Oday yaish ·{' '}
          <a
            href="https://commons.wikimedia.org/wiki/File:Olives_Land_nablus_14.jpg"
            target="_blank"
            rel="noreferrer"
          >
            {t('المصدر', 'Source')}
          </a>
        </p>
        <h2>{t('حقول الزيتون في السموع', 'Olive fields in as-Samu')}</h2>
        <p>
          بدارين (Mohammad Hani Badareen) ·{' '}
          <a
            href="https://commons.wikimedia.org/wiki/File:Olive_fields_in_as-Samu_IMG_3361.jpg"
            target="_blank"
            rel="noreferrer"
          >
            {t('المصدر', 'Source')}
          </a>
        </p>
        <p>
          {t(
            'الصورتان مرخّصتان بموجب المشاع الإبداعي: النَّسب والمشاركة بالمثل 4.0. عُدّل الحجم والقصّ والتلوين لملاءمة العرض. تبقى النسخ المعدّلة خاضعة للترخيص ذاته.',
            'Both images are licensed under Creative Commons Attribution-ShareAlike 4.0. Resizing, cropping and color treatment were applied for presentation; photographic adaptations retain the same license.',
          )}
        </p>
        <a
          href="https://creativecommons.org/licenses/by-sa/4.0/"
          target="_blank"
          rel="noreferrer"
        >
          CC BY-SA 4.0
        </a>
        <h2>{t('الخطوط', 'Typefaces')}</h2>
        <p>Amiri · Noto Sans Arabic · SIL Open Font License 1.1</p>
        <a href="/assets/licenses/Amiri-OFL.txt">
          {t('ترخيص Amiri', 'Amiri license')}
        </a>
        <a href="/assets/licenses/Noto-Sans-Arabic-OFL.txt">
          {t('ترخيص Noto Sans Arabic', 'Noto Sans Arabic license')}
        </a>
        <p>
          {t(
            'الزخارف مستلهمة من الكوفية وأغصان الزيتون، ورُسمت خصيصًا لقريتي.',
            'The original visual motifs draw on keffiyeh geometry and olive branches, created for Qaryati.',
          )}
        </p>
      </section>
    </>
  );
}
