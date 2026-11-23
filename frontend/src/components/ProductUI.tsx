import { cloneElement, useId, type ReactElement, type ReactNode } from 'react';
import { ApiError, type Page, type Role } from '../lib/api';
import { Button, Skeleton } from './ui';
import { Icon } from './Icon';
export type Translate = (ar: string, en: string) => string;
export const roleLabel = (role: Role, t: Translate) =>
  ({
    ADMIN: t('مسؤول', 'Administrator'),
    EDITOR: t('محرّر', 'Editor'),
    VERIFIER: t('مراجع', 'Verifier'),
    VIEWER: t('قارئ', 'Viewer'),
  })[role];
export function errorText(error: ApiError, t: Translate) {
  if (error.status === 0 || error.status >= 500)
    return t(
      'تعذّر الاتصال بالخدمة. حاول مجددًا بعد قليل.',
      'The service is unavailable. Please try again shortly.',
    );
  if (error.status === 401)
    return t(
      'انتهت الجلسة أو أن بيانات الدخول غير صحيحة.',
      'Your session ended or your sign-in details are incorrect.',
    );
  if (error.status === 403)
    return t(
      'لا تملك صلاحية تنفيذ هذا الإجراء، أو يلزم تحديث جلسة الأمان.',
      'This action is not permitted, or your security session needs refreshing.',
    );
  if (error.status === 404)
    return t(
      'لم يُعثر على العنصر المطلوب.',
      'The requested item was not found.',
    );
  if (error.status === 409)
    return t(
      'تعذّر حفظ التغيير لتعارضه مع الحالة الحالية. حدّث البيانات وتحقق من التكرار أو حماية آخر مسؤول نشط.',
      'The change conflicts with the current state. Refresh and check for duplicates or last-active-administrator protection.',
    );
  if (error.status === 429)
    return t(
      'محاولات كثيرة. يرجى الانتظار قبل المحاولة مجددًا.',
      'Too many attempts. Please wait before trying again.',
    );
  return t(
    'راجع الحقول المدخلة وحاول مجددًا.',
    'Check the entered fields and try again.',
  );
}
export function ErrorBox({
  error,
  t,
  retry,
}: {
  error: ApiError;
  t: Translate;
  retry?: () => void;
}) {
  return (
    <div className="product-error" role="alert">
      <Icon name="info" />
      <div>
        <p>{errorText(error, t)}</p>
        {error.fields.length > 0 && (
          <ul>
            {error.fields.map((f, i) => (
              <li key={i}>
                {{
                  username: t(
                    'اسم المستخدم: من 3 إلى 50 حرفًا.',
                    'Username: 3–50 characters.',
                  ),
                  email: t(
                    'أدخل بريدًا إلكترونيًا صالحًا.',
                    'Enter a valid email address.',
                  ),
                  password: t(
                    'كلمة المرور: من 12 إلى 128 حرفًا.',
                    'Password: 12–128 characters.',
                  ),
                }[f.field as 'username'] ??
                  t('تحقق من الحقول المحددة.', 'Check the selected fields.')}
              </li>
            ))}
          </ul>
        )}
        {error.requestId && (
          <small>
            {t('رقم المتابعة:', 'Reference:')} <bdi>{error.requestId}</bdi>
          </small>
        )}
        {retry && (
          <Button variant="secondary" onClick={retry}>
            {t('إعادة المحاولة', 'Try again')}
          </Button>
        )}
      </div>
    </div>
  );
}
export function Loading({ t }: { t: Translate }) {
  return (
    <div
      className="product-loading"
      role="status"
      aria-label={t('جارٍ التحميل', 'Loading')}
    >
      <Skeleton className="skeleton-title" />
      <Skeleton />
      <Skeleton />
      <Skeleton className="skeleton-short" />
      <span className="sr-only">
        {t('جارٍ تحميل البيانات', 'Loading data')}
      </span>
    </div>
  );
}
export function Empty({ t, text }: { t: Translate; text?: string }) {
  return (
    <div className="empty-state">
      <Icon name="book" />
      <h3>{text ?? t('لا توجد نتائج', 'No results found')}</h3>
      <p>
        {t(
          'جرّب تغيير معايير البحث أو التصفية.',
          'Try adjusting your search or filters.',
        )}
      </p>
    </div>
  );
}
export function Pager({
  data,
  onPage,
  onSize,
  t,
  busy = false,
}: {
  data: Page<unknown>;
  onPage: (p: number) => void;
  onSize: (s: number) => void;
  t: Translate;
  busy?: boolean;
}) {
  const sizeId = useId();
  return (
    <div className="product-pagination">
      <span>
        {t('النتائج', 'Results')}: <bdi>{data.totalElements}</bdi> ·{' '}
        {t('الصفحة', 'Page')}{' '}
        <bdi>
          {data.page} / {Math.max(1, data.totalPages)}
        </bdi>
      </span>
      <span className="page-size">
        <label htmlFor={sizeId}>{t('عدد النتائج', 'Page size')}</label>
        <select
          id={sizeId}
          value={data.size}
          disabled={busy}
          onChange={(e) => onSize(Number(e.target.value))}
        >
          {[10, 20, 50, 100].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </span>
      <Button
        variant="secondary"
        disabled={busy || data.page <= 1}
        onClick={() => onPage(data.page - 1)}
      >
        {t('السابق', 'Previous')}
      </Button>
      <Button
        variant="secondary"
        disabled={busy || data.page >= data.totalPages}
        onClick={() => onPage(data.page + 1)}
      >
        {t('التالي', 'Next')}
      </Button>
    </div>
  );
}
export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div className="product-field">
      <label htmlFor={id}>{label}</label>
      {cloneElement(children as ReactElement<{ id: string }>, { id })}
    </div>
  );
}
export function PageHeading({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <h1 tabIndex={-1}>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </div>
  );
}
