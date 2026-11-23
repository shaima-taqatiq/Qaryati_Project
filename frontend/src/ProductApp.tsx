import { useEffect, useRef, useState, type FormEvent } from 'react';
import { SessionProvider, useSession } from './auth/SessionProvider';
import { ApiError } from './lib/api';
import { copy, type Language } from './product-copy';
import { Icon, OliveMark, type IconName } from './components/Icon';
import { Button, Modal } from './components/ui';
import {
  ErrorBox,
  Loading,
  PageHeading,
  roleLabel,
  type Translate,
} from './components/ProductUI';
import { UsersPage } from './pages/UsersPage';
import { VerificationPage } from './pages/VerificationPage';
import { AuditPage } from './pages/AuditPage';
import { SecurityPage } from './pages/SecurityPage';
import { CreditsPage } from './pages/CreditsPage';
import { DashboardPage } from './pages/DashboardPage';

export function ProductApp() {
  return (
    <SessionProvider>
      <Platform />
    </SessionProvider>
  );
}
function Platform() {
  const auth = useSession();
  const [language, setLanguage] = useState<Language>(
      document.documentElement.lang === 'en' ? 'en' : 'ar',
    ),
    [theme, setTheme] = useState(
      document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
    ),
    [route, setRoute] = useState(() => location.hash.slice(2) || 'workspace'),
    [menu, setMenu] = useState(false),
    [logout, setLogout] = useState(false),
    [credits, setCredits] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<ApiError | null>(null);
  const t: Translate = (ar, en) => (language === 'ar' ? ar : en);
  const c = copy[language];
  const sidebar = useRef<HTMLElement>(null);
  const navigate = (value: string) => {
    setMenu(false);
    location.hash = '/' + value;
  };
  useEffect(() => {
    const onHash = () => {
      setRoute(location.hash.slice(2) || 'workspace');
      setMenu(false);
      window.scrollTo({ top: 0, behavior: 'instant' });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.dataset.theme = theme;
    document.title = t('قريتي — المعرفة والثقة', 'Qaryati — Knowledge & Trust');
    try {
      localStorage.setItem('qaryati-language', language);
      localStorage.setItem('qaryati-theme', theme);
    } catch {}
  }, [language, theme]);
  useEffect(() => {
    if (
      !auth.loading &&
      !auth.session &&
      route !== 'credits' &&
      route !== 'login'
    )
      navigate('login');
    if (auth.session && route === 'login') navigate('workspace');
  }, [auth.loading, auth.session, route]);
  useEffect(() => {
    if (route === 'credits' && !auth.loading) {
      setCredits(true);
      navigate(auth.session ? 'workspace' : 'login');
    }
  }, [route, auth.loading, auth.session]);
  useEffect(() => {
    document
      .querySelector<HTMLElement>('main h1')
      ?.focus({ preventScroll: true });
  }, [route, auth.session?.user.id]);
  useEffect(() => {
    if (!menu) return;
    const old = document.activeElement as HTMLElement | null,
      overflow = document.body.style.overflow;
    const body = document.querySelector<HTMLElement>('.workspace-body');
    if (body) body.inert = true;
    document.body.style.overflow = 'hidden';
    let cancelled = false;
    const focusable = () =>
      Array.from(
        sidebar.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]),a[href]',
        ) ?? [],
      ).filter((x) => x.getClientRects().length);
    const frame = requestAnimationFrame(() => {
      void Promise.allSettled(
        (sidebar.current?.getAnimations() ?? []).map((a) => a.finished),
      ).then(() => {
        if (!cancelled) focusable()[0]?.focus();
      });
    });
    const keys = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(false);
      if (e.key === 'Tab') {
        const items = focusable(),
          first = items[0],
          last = items.at(-1);
        if (!sidebar.current?.contains(document.activeElement)) {
          e.preventDefault();
          (e.shiftKey ? last : first)?.focus();
        } else if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    const media = matchMedia('(min-width:701px)'),
      resize = () => {
        if (media.matches) setMenu(false);
      };
    document.addEventListener('keydown', keys);
    media.addEventListener('change', resize);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      if (body) body.inert = false;
      document.body.style.overflow = overflow;
      document.removeEventListener('keydown', keys);
      media.removeEventListener('change', resize);
      old?.focus();
    };
  }, [menu]);
  const preferences = (
    <div className="preferences">
      <button
        className="language-button"
        aria-label={t('Switch to English', 'التبديل إلى العربية')}
        onClick={() => setLanguage(language === 'ar' ? 'en' : 'ar')}
      >
        <Icon name="globe" />
        {c.language}
      </button>
      <span className="control-divider" />
      <button
        className="icon-button theme-button"
        aria-label={theme === 'light' ? c.themeDark : c.themeLight}
        onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
      >
        <Icon name={theme === 'light' ? 'moon' : 'sun'} />
      </button>
    </div>
  );
  const brand = (inverse = false) => (
    <div className={`brand ${inverse ? 'brand-inverse' : ''}`}>
      <OliveMark />
      <div>
        <span className="brand-name">{c.name}</span>
        <span className="brand-tagline">{c.tagline}</span>
      </div>
    </div>
  );
  const footer = (
    <footer className="workspace-footer">
      <span>{c.footer}</span>
      <button className="text-button" onClick={() => setCredits(true)}>
        {t('الصور والاعتمادات', 'Photography & credits')}
      </button>
    </footer>
  );
  const creditsDialog = credits && (
    <Modal
      title={t('اعتمادات الصور', 'Image credits')}
      closeLabel={c.close}
      onClose={() => setCredits(false)}
    >
      <CreditsPage t={t} />
    </Modal>
  );
  if (auth.loading)
    return (
      <main className="session-boot">
        <OliveMark />
        <h1>{c.name}</h1>
        <Loading t={t} />
      </main>
    );
  if (!auth.session)
    return (
      <>
        <a
          className="skip-link"
          href="#main"
          onClick={(e) => {
            e.preventDefault();
            document.getElementById('main')?.focus();
          }}
        >
          {c.skip}
        </a>
        <div className="login-page">
          <header className="login-header">
            <button
              className="brand-link"
              onClick={() => navigate('login')}
              aria-label={c.home}
            >
              {brand()}
            </button>
            {preferences}
          </header>
          <LoginScreen
            t={t}
            language={language}
            onCredits={() => setCredits(true)}
          />
          <div className="login-footer">{footer}</div>
          {creditsDialog}
        </div>
      </>
    );
  const role = auth.session.user.role,
    admin = role === 'ADMIN',
    review = admin || role === 'VERIFIER';
  const nav = [
    { path: 'workspace', icon: 'grid', title: c.workspace },
    ...(admin ? [{ path: 'users', icon: 'users', title: c.users }] : []),
    {
      path: review ? 'verification' : 'knowledge',
      icon: 'verify',
      title: review ? c.verification : t('الأسماء والأصول', 'Names & origins'),
    },
    ...(admin ? [{ path: 'audit', icon: 'audit', title: c.audit }] : []),
    {
      path: 'security',
      icon: 'shield',
      title: t('أمان الحساب', 'Account security'),
    },
  ];
  const denied =
    ((route === 'users' || route === 'audit') && !admin) ||
    (route === 'verification' && !review);
  const title =
    nav.find((n) => n.path === route)?.title ??
    (route === 'credits'
      ? t('الصور والاعتمادات', 'Photography & credits')
      : t('الصفحة', 'Page'));
  const signOut = async () => {
    setBusy(true);
    setError(null);
    try {
      await auth.logout();
      setLogout(false);
      navigate('login');
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(503));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
      >
        {c.skip}
      </a>
      <div className="workspace-layout">
        <aside
          ref={sidebar}
          className={`sidebar ${menu ? 'sidebar-open' : ''}`}
          role={menu ? 'dialog' : undefined}
          aria-modal={menu || undefined}
          aria-label={c.navLabel}
        >
          <div className="sidebar-pattern" aria-hidden="true" />
          <div className="sidebar-brand">
            {brand(true)}
            <button
              className="icon-button mobile-close"
              aria-label={c.menuClose}
              onClick={() => setMenu(false)}
            >
              <Icon name="close" />
            </button>
          </div>
          <p className="sidebar-caption">
            {t('مساحة المعرفة والثقة', 'KNOWLEDGE & TRUST')}
          </p>
          <nav aria-label={c.navLabel} className="sidebar-nav">
            {nav.map((n) => (
              <button
                key={n.path}
                className={`nav-item ${route === n.path ? 'nav-active' : ''}`}
                aria-current={route === n.path ? 'page' : undefined}
                onClick={() => navigate(n.path)}
              >
                <Icon name={n.icon as IconName} />
                {n.title}
                {route === n.path && <span className="nav-active-dot" />}
              </button>
            ))}
          </nav>
          <div className="sidebar-bottom">
            <div className="sidebar-philosophy">
              <OliveMark />
              <p>
                {t(
                  'نحفظ الحكاية.\nونصون الثقة.',
                  'Preserving stories.\nProtecting trust.',
                )}
              </p>
            </div>
            <div className="preview-identity">
              <span className="visitor-avatar">
                <Icon name="leaf" />
              </span>
              <div>
                <strong>{auth.session.user.username}</strong>
                <span>{roleLabel(role, t)}</span>
              </div>
            </div>
            <button
              className="sidebar-back"
              onClick={() => {
                setMenu(false);
                setLogout(true);
                setError(null);
              }}
            >
              <Icon name="arrow" className="directional" />
              {t('تسجيل الخروج', 'Sign out')}
            </button>
          </div>
        </aside>
        {menu && (
          <button
            className="sidebar-scrim"
            aria-label={c.menuClose}
            onClick={() => setMenu(false)}
          />
        )}
        <div className="workspace-body">
          <header className="workspace-header">
            <div className="workspace-breadcrumb">
              <button
                className="icon-button mobile-menu"
                aria-label={c.menuOpen}
                aria-expanded={menu}
                onClick={() => setMenu(true)}
              >
                <Icon name="menu" />
              </button>
              <span>{c.name}</span>
              <span className="breadcrumb-slash">/</span>
              <strong>{title}</strong>
            </div>
            {preferences}
          </header>
          <main
            id="main"
            tabIndex={-1}
            className="workspace-main"
            key={`${auth.session.user.id}:${role}:${route}`}
          >
            {denied ? (
              <>
                <PageHeading
                  title={t('الوصول غير مسموح', 'Access not permitted')}
                  description={t(
                    'هذه الصفحة غير متاحة لدورك الحالي.',
                    'This page is unavailable for your current role.',
                  )}
                />
                <Button onClick={() => navigate('workspace')}>
                  {t('العودة لمساحة العمل', 'Back to workspace')}
                </Button>
              </>
            ) : route === 'workspace' ? (
              <DashboardPage t={t} navigate={navigate} />
            ) : route === 'users' ? (
              <UsersPage t={t} />
            ) : route === 'verification' || route === 'knowledge' ? (
              <VerificationPage t={t} canReview={review} />
            ) : route === 'audit' ? (
              <AuditPage t={t} />
            ) : route === 'security' ? (
              <SecurityPage t={t} />
            ) : (
              <>
                <PageHeading
                  title={t('الصفحة غير موجودة', 'Page not found')}
                  description={t(
                    'تحقق من الرابط أو عُد لمساحة العمل.',
                    'Check the link or return to your workspace.',
                  )}
                />
                <Button onClick={() => navigate('workspace')}>
                  {c.workspace}
                </Button>
              </>
            )}
            {footer}
          </main>
        </div>
      </div>
      {creditsDialog}
      {logout && (
        <Modal
          title={t('تسجيل الخروج؟', 'Sign out?')}
          closeLabel={c.close}
          onClose={() => {
            if (!busy) setLogout(false);
          }}
        >
          <p>
            {t(
              'ستنتهي جلستك الحالية على هذا المتصفح.',
              'Your current session in this browser will end.',
            )}
          </p>
          {error && <ErrorBox error={error} t={t} />}
          <div className="product-actions">
            <Button disabled={busy} onClick={() => void signOut()}>
              {busy
                ? t('جارٍ الخروج…', 'Signing out…')
                : t('تأكيد تسجيل الخروج', 'Confirm sign-out')}
            </Button>
            <Button
              disabled={busy}
              variant="secondary"
              onClick={() => setLogout(false)}
            >
              {t('إلغاء', 'Cancel')}
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
function LoginScreen({
  t,
  language,
}: {
  t: Translate;
  language: Language;
  onCredits: () => void;
}) {
  const auth = useSession(),
    c = copy[language];
  const [visible, setVisible] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<ApiError | null>(null),
    [until, setUntil] = useState(0),
    [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (until <= Date.now()) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [until]);
  const remaining = Math.max(0, Math.ceil((until - now) / 1000));
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy || remaining) return;
    const form = e.currentTarget,
      values = new FormData(form);
    setBusy(true);
    setError(null);
    try {
      await auth.login(
        String(values.get('email')),
        String(values.get('password')),
      );
      form.reset();
    } catch (err) {
      const value = err instanceof ApiError ? err : new ApiError(503);
      setError(value);
      if (value.status === 429) {
        const current = Date.now();
        setNow(current);
        setUntil(current + Math.max(1, value.retryAfter || 60) * 1000);
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <main id="main" tabIndex={-1} className="login-layout">
      <section className="heritage-panel" aria-label={c.eyebrow}>
        <img
          className="heritage-image"
          src="/assets/nablus-olives.webp"
          width="1280"
          height="853"
          alt=""
          fetchPriority="high"
        />
        <div className="photo-veil" />
        <div className="heritage-top">
          <span className="small-label">
            <span className="gold-dot" />
            {c.land}
          </span>
          <span className="edition">QARYATI</span>
        </div>
        <div className="heritage-editorial">
          <span className="hero-rule" />
          <p className="hero-eyebrow">{c.eyebrow}</p>
          <h2 className="heritage-title">{c.heroTitle}</h2>
          <p className="heritage-copy">{c.heroText}</p>
        </div>
        <div className="heritage-bottom">
          <span>{c.place}</span>
        </div>
        <div className="keffiyeh-strip" aria-hidden="true" />
      </section>
      <section className="login-content">
        <div className="login-form-wrap">
          <div className="login-intro">
            <p className="eyebrow">{c.welcome}</p>
            <h1 tabIndex={-1}>{c.loginTitle}</h1>
            <p className="supporting-copy">{c.loginText}</p>
          </div>
          {auth.expired && (
            <p className="session-message" role="status">
              {t(
                'انتهت جلستك. سجّل الدخول للمتابعة.',
                'Your session has ended. Sign in to continue.',
              )}
            </p>
          )}
          {auth.unavailable && (
            <div className="product-error" role="alert">
              <p>
                {t(
                  'خدمة الدخول غير متاحة حاليًا.',
                  'Sign-in is currently unavailable.',
                )}
              </p>
              <Button variant="secondary" onClick={() => void auth.refresh()}>
                {t('إعادة المحاولة', 'Try again')}
              </Button>
            </div>
          )}
          {error && <ErrorBox error={error} t={t} />}
          <form
            className="login-form"
            onSubmit={submit}
            aria-label={t('تسجيل الدخول', 'Sign in')}
          >
            <div className="field-group">
              <label htmlFor="login-email">{c.email}</label>
              <div className="input-wrap">
                <Icon name="mail" />
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  required
                  maxLength={150}
                  dir="ltr"
                  autoComplete="username"
                  placeholder={c.emailPlaceholder}
                />
              </div>
            </div>
            <div className="field-group">
              <label htmlFor="login-password">{c.password}</label>
              <div className="input-wrap">
                <Icon name="lock" />
                <input
                  id="login-password"
                  name="password"
                  type={visible ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  placeholder={c.passwordPlaceholder}
                />
                <button
                  type="button"
                  className="password-toggle"
                  aria-label={visible ? c.hidePassword : c.showPassword}
                  aria-pressed={visible}
                  onClick={() => setVisible(!visible)}
                >
                  <Icon name={visible ? 'eyeOff' : 'eye'} />
                </button>
              </div>
            </div>
            <Button
              className="login-submit"
              type="submit"
              disabled={busy || remaining > 0 || auth.unavailable}
            >
              {busy ? t('جارٍ الدخول…', 'Signing in…') : c.signIn}
              <Icon name="arrow" className="directional" />
            </Button>
            {remaining > 0 && (
              <p role="status" className="field-hint">
                {t('يمكن المحاولة بعد ', 'Try again in ')}
                {remaining}
                {t(' ثانية', ' seconds')}
              </p>
            )}
          </form>
          <div className="secure-note">
            <Icon name="shield" />
            {t(
              'مساحتك الآمنة للمساهمة في المعرفة.',
              'Your secure space to contribute to knowledge.',
            )}
          </div>
          <p className="account-note">
            {t(
              'للحصول على حساب، تواصل مع مسؤول المنصّة.',
              'To request an account, contact your platform administrator.',
            )}
          </p>
        </div>
      </section>
    </main>
  );
}
