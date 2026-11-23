import { useState } from 'react';
import { useSession } from '../auth/SessionProvider';
import { ApiError } from '../lib/api';
import { Button, Modal } from '../components/ui';
import {
  ErrorBox,
  PageHeading,
  roleLabel,
  type Translate,
} from '../components/ProductUI';
export function SecurityPage({ t }: { t: Translate }) {
  const auth = useSession();
  const [confirm, setConfirm] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<ApiError | null>(null);
  const logout = async () => {
    setBusy(true);
    try {
      await auth.logout(true);
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(503));
    } finally {
      setBusy(false);
    }
  };
  if (!auth.session) return null;
  return (
    <>
      <PageHeading
        title={t('أمان الحساب', 'Account security')}
        description={t(
          'راجع حسابك وتحكّم بوصولك إلى المنصّة.',
          'Review your account and control access to the platform.',
        )}
      />
      <section className="product-panel product-padding">
        <dl className="product-details">
          <dt>{t('اسم المستخدم', 'Username')}</dt>
          <dd>{auth.session.user.username}</dd>
          <dt>{t('البريد الإلكتروني', 'Email')}</dt>
          <dd>
            <bdi>{auth.session.user.email}</bdi>
          </dd>
          <dt>{t('الدور الحالي', 'Current role')}</dt>
          <dd>{roleLabel(auth.session.user.role, t)}</dd>
          <dt>{t('تنتهي الجلسة في', 'Session ends at')}</dt>
          <dd>
            {new Intl.DateTimeFormat(document.documentElement.lang, {
              dateStyle: 'medium',
              timeStyle: 'short',
            }).format(new Date(auth.session.expiresAt * 1000))}
          </dd>
        </dl>
        <p>
          {t(
            'يمكنك إنهاء جميع جلسات حسابك. ستحتاج إلى تسجيل الدخول مجددًا على الأجهزة التي تستخدمها.',
            'You can end all sessions for your account. You will need to sign in again on your devices.',
          )}
        </p>
        <Button onClick={() => setConfirm(true)} variant="secondary">
          {t('تسجيل الخروج من جميع الجلسات', 'Sign out of all sessions')}
        </Button>
      </section>
      {confirm && (
        <Modal
          title={t('إنهاء جميع الجلسات؟', 'End all sessions?')}
          closeLabel={t('إغلاق', 'Close')}
          onClose={() => {
            if (!busy) setConfirm(false);
          }}
        >
          <p>
            {t(
              'سيُنهى وصول جميع الجلسات الحالية لهذا الحساب، بما فيها هذه الجلسة.',
              'All current sessions for this account will lose access, including this session.',
            )}
          </p>
          {error && <ErrorBox error={error} t={t} />}
          <div className="product-actions">
            <Button disabled={busy} onClick={() => void logout()}>
              {busy
                ? t('جارٍ التنفيذ…', 'Working…')
                : t('تأكيد تسجيل الخروج', 'Confirm sign-out')}
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => setConfirm(false)}
            >
              {t('إلغاء', 'Cancel')}
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
