import { useEffect, useRef, useState } from 'react';
import { copy, type Language } from './copy';
import { WorkspaceOverview } from './components/WorkspaceOverview';
import { Icon, OliveMark, type IconName } from './components/Icon';
import { Badge, Button, Modal, Skeleton } from './components/ui';

type View = 'login' | 'workspace' | 'design';
type Dialog =
  | 'about'
  | 'support'
  | 'credits'
  | 'users'
  | 'verification'
  | 'audit'
  | 'security'
  | null;
const readView = (): View =>
  location.hash === '#/workspace'
    ? 'workspace'
    : location.hash === '#/design'
      ? 'design'
      : 'login';
const modules = [
  {
    key: 'users',
    icon: 'users',
    description: 'usersDescription',
    permission: 'admin',
    number: '01',
  },
  {
    key: 'verification',
    icon: 'verify',
    description: 'verificationDescription',
    permission: 'verifier',
    number: '02',
  },
  {
    key: 'audit',
    icon: 'audit',
    description: 'auditDescription',
    permission: 'admin',
    number: '03',
  },
  {
    key: 'security',
    icon: 'shield',
    description: 'securityDescription',
    permission: 'member',
    number: '04',
  },
] as const;

export function App() {
  const [language, setLanguage] = useState<Language>(
    document.documentElement.lang === 'en' ? 'en' : 'ar',
  );
  const [theme, setTheme] = useState(
    document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
  );
  const [view, setView] = useState<View>(readView);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [menu, setMenu] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const navigated = useRef(false);
  const t = copy[language];

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.dataset.theme = theme;
    document.title = `${t.name} — ${view === 'login' ? t.welcome : view === 'design' ? t.guide : t.workspace}`;
    try {
      localStorage.setItem('qaryati-language', language);
      localStorage.setItem('qaryati-theme', theme);
    } catch {
      /* Preferences are optional when storage is unavailable. */
    }
  }, [language, theme, view, t.name, t.welcome, t.guide, t.workspace]);

  useEffect(() => {
    const onHash = () => {
      setView(readView());
      setMenu(false);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (!menu) return;
    const previous = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const body = document.querySelector<HTMLElement>('.workspace-body');
    if (body) body.inert = true;
    const elements = () =>
      Array.from(
        sidebarRef.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href]',
        ) ?? [],
      ).filter((el) => el.getClientRects().length);
    let cancelled = false;
    const frame = requestAnimationFrame(() => {
      const animations = sidebarRef.current?.getAnimations() ?? [];
      void Promise.allSettled(
        animations.map((animation) => animation.finished),
      ).then(() => {
        if (!cancelled) elements()[0]?.focus();
      });
    });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMenu(false);
      }
      if (event.key !== 'Tab') return;
      const list = elements(),
        first = list[0],
        last = list.at(-1);
      if (!sidebarRef.current?.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    const desktop = matchMedia('(min-width: 701px)');
    const onResize = () => {
      if (desktop.matches) setMenu(false);
    };
    desktop.addEventListener('change', onResize);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
      if (body) body.inert = false;
      document.removeEventListener('keydown', onKey);
      desktop.removeEventListener('change', onResize);
      previous?.focus();
    };
  }, [menu]);

  useEffect(() => {
    if (navigated.current) headingRef.current?.focus({ preventScroll: true });
    navigated.current = true;
    if (
      matchMedia('(prefers-reduced-motion: reduce)').matches ||
      !('IntersectionObserver' in window)
    )
      return;
    const observer = new IntersectionObserver(
      (entries) =>
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        }),
      { threshold: 0.08 },
    );
    document.querySelectorAll('[data-reveal]').forEach((el) => {
      el.classList.add('will-reveal');
      observer.observe(el);
    });
    return () => observer.disconnect();
  }, [view]);

  const navigate = (next: View) => {
    setMenu(false);
    location.hash = `/${next}`;
    window.scrollTo({ top: 0, behavior: 'instant' });
  };
  const controls = (
    <div className="preferences">
      <button
        className="language-button"
        aria-label={
          language === 'ar' ? 'Switch to English' : 'التبديل إلى العربية'
        }
        onClick={() => setLanguage(language === 'ar' ? 'en' : 'ar')}
      >
        <Icon name="globe" />
        <span>{t.language}</span>
      </button>
      <span className="control-divider" />
      <button
        className="icon-button theme-button"
        aria-label={theme === 'light' ? t.themeDark : t.themeLight}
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
        <span className="brand-name">{t.name}</span>
        <span className="brand-tagline">{t.tagline}</span>
      </div>
    </div>
  );
  const dialogModule = modules.find((m) => m.key === dialog);

  return (
    <>
      <a
        className="skip-link"
        href="#main"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById('main')?.focus();
        }}
      >
        {t.skip}
      </a>
      {view === 'login' ? (
        <div className="login-page">
          <header className="login-header">
            <button
              className="brand-link"
              aria-label={t.home}
              onClick={() => navigate('login')}
            >
              {brand()}
            </button>
            <div className="header-links">
              <button
                className="text-button"
                onClick={() => setDialog('about')}
              >
                {t.about}
              </button>
              <span className="header-dot" /> {controls}
            </div>
          </header>
          <main id="main" tabIndex={-1} className="login-layout">
            <section className="heritage-panel" aria-label={t.eyebrow}>
              <img
                className="heritage-image"
                src="/assets/nablus-olives.webp"
                alt=""
                width="1440"
                height="960"
                fetchPriority="high"
              />
              <div className="photo-veil" />
              <div className="heritage-top">
                <span className="small-label">
                  <span className="gold-dot" />
                  {t.land}
                </span>
                <span className="edition" dir="ltr">
                  QARYATI / 01
                </span>
              </div>
              <div className="heritage-editorial">
                <span className="hero-rule" />
                <p className="hero-eyebrow">{t.eyebrow}</p>
                <h2 className="heritage-title">{t.heroTitle}</h2>
                <p className="heritage-copy">{t.heroText}</p>
              </div>
              <div className="heritage-bottom">
                <div>
                  <Icon name="leaf" />
                  <span>{t.place}</span>
                </div>
                <button
                  onClick={() => setDialog('credits')}
                  aria-label={t.imageCredit}
                >
                  <Icon name="info" />
                </button>
              </div>
              <div className="keffiyeh-strip" aria-hidden="true" />
            </section>
            <section className="login-content">
              <div className="login-form-wrap">
                <Badge tone="gold">
                  <span className="tiny-diamond" />
                  {t.phase}
                </Badge>
                <div className="login-intro">
                  <p className="eyebrow">{t.welcome}</p>
                  <h1 ref={headingRef} tabIndex={-1}>
                    {t.loginTitle}
                  </h1>
                  <p className="supporting-copy">{t.loginText}</p>
                </div>
                <LoginPreview language={language} />
                <div className="or-rule">
                  <span />
                  {language === 'ar'
                    ? 'اكتشف التجربة'
                    : 'DISCOVER THE EXPERIENCE'}
                  <span />
                </div>
                <Button
                  variant="secondary"
                  className="preview-button"
                  onClick={() => navigate('workspace')}
                >
                  {t.previewAction}
                  <Icon name="arrow" className="directional" />
                </Button>
                <p className="preview-caption">{t.previewActionNote}</p>
                <div className="secure-note">
                  <Icon name="shield" />
                  <span>{t.safe}</span>
                </div>
                <p className="account-note">
                  {t.account}{' '}
                  <button
                    className="inline-link"
                    onClick={() => setDialog('support')}
                  >
                    {t.accountHelp}
                  </button>
                </p>
              </div>
            </section>
          </main>
          <footer className="login-footer">
            <span>{t.footer}</span>
            <span className="footer-preview">
              <span className="status-dot" />
              {t.previewNote}
            </span>
          </footer>
        </div>
      ) : (
        <div className="workspace-layout">
          <aside
            ref={sidebarRef}
            role={menu ? 'dialog' : undefined}
            aria-modal={menu ? true : undefined}
            aria-label={t.navLabel}
            className={`sidebar ${menu ? 'sidebar-open' : ''}`}
          >
            <div className="sidebar-pattern" aria-hidden="true" />
            <div className="sidebar-brand">
              {brand(true)}
              <button
                className="icon-button mobile-close"
                aria-label={t.menuClose}
                onClick={() => setMenu(false)}
              >
                <Icon name="close" />
              </button>
            </div>
            <p className="sidebar-caption">
              {language === 'ar' ? 'مساحة المعرفة والثقة' : 'KNOWLEDGE & TRUST'}
            </p>
            <nav aria-label={t.navLabel} className="sidebar-nav">
              <button
                className={`nav-item ${view === 'workspace' ? 'nav-active' : ''}`}
                aria-current={view === 'workspace' ? 'page' : undefined}
                onClick={() => navigate('workspace')}
              >
                <Icon name="grid" />
                {t.workspace}
                <span className="nav-active-dot" />
              </button>
              <span className="nav-group-label">
                {language === 'ar' ? 'إدارة المنصّة' : 'PLATFORM SPACES'}
              </span>
              {modules.map((m) => (
                <button
                  className="nav-item"
                  key={m.key}
                  onClick={() => {
                    setDialog(m.key);
                    setMenu(false);
                  }}
                >
                  <Icon name={m.icon} />
                  {t[m.key]}
                  <Icon name="chevron" className="nav-chevron directional" />
                </button>
              ))}
              <span className="nav-group-label">
                {language === 'ar' ? 'التجربة البصرية' : 'VISUAL LANGUAGE'}
              </span>
              <button
                className={`nav-item ${view === 'design' ? 'nav-active' : ''}`}
                aria-current={view === 'design' ? 'page' : undefined}
                onClick={() => navigate('design')}
              >
                <Icon name="book" />
                {t.guide}
              </button>
            </nav>
            <div className="sidebar-bottom">
              <div className="sidebar-philosophy">
                <OliveMark />
                <p>
                  {language === 'ar'
                    ? 'نحفظ الحكاية.\nونصون الثقة.'
                    : 'Preserving stories.\nProtecting trust.'}
                </p>
              </div>
              <div className="preview-identity">
                <span className="visitor-avatar">
                  <Icon name="leaf" />
                </span>
                <div>
                  <strong>{t.previewUser}</strong>
                  <span>{t.previewRole}</span>
                </div>
              </div>
              <button
                className="sidebar-back"
                onClick={() => navigate('login')}
              >
                <Icon name="arrow" className="directional" />
                {t.backLogin}
              </button>
            </div>
          </aside>
          {menu && (
            <button
              className="sidebar-scrim"
              aria-label={t.menuClose}
              onClick={() => setMenu(false)}
            />
          )}
          <div className="workspace-body">
            <header className="workspace-header">
              <div className="workspace-breadcrumb">
                <button
                  className="icon-button mobile-menu"
                  aria-label={t.menuOpen}
                  aria-expanded={menu}
                  onClick={() => setMenu(true)}
                >
                  <Icon name="menu" />
                </button>
                <span>{t.name}</span>
                <span className="breadcrumb-slash">/</span>
                <strong>{view === 'design' ? t.guide : t.workspace}</strong>
              </div>
              <div className="workspace-header-end">
                <Badge tone="gold">{t.phase}</Badge>
                {controls}
              </div>
            </header>
            <div className="preview-banner" role="note">
              <Icon name="info" />
              <span>{t.previewNote}</span>
              <span className="connection-label">
                <span className="status-dot" />
                {t.status}
              </span>
            </div>
            <main id="main" tabIndex={-1} className="workspace-main" key={view}>
              {view === 'workspace' ? (
                <WorkspaceOverview
                  language={language}
                  headingRef={headingRef}
                  onOpen={setDialog}
                  onDesign={() => navigate('design')}
                />
              ) : (
                <>
                  <div className="page-heading">
                    <div>
                      <p className="eyebrow">QARYATI / DESIGN LANGUAGE</p>
                      <h1 ref={headingRef} tabIndex={-1}>
                        {t.designTitle}
                      </h1>
                      <p>{t.designText}</p>
                    </div>
                    <OliveMark />
                  </div>
                  <section className="design-section">
                    <h2>{t.colors}</h2>
                    <div className="palette-grid">
                      {(['olive', 'ivory', 'stone', 'gold'] as const).map(
                        (c) => (
                          <div className="color-card" key={c}>
                            <div className={`color-swatch swatch-${c}`} />
                            <strong>{t[c]}</strong>
                            <span dir="ltr">
                              {
                                {
                                  olive: '#344534',
                                  ivory: '#F7F3E8',
                                  stone: '#D8D0C2',
                                  gold: '#A48748',
                                }[c]
                              }
                            </span>
                          </div>
                        ),
                      )}
                    </div>
                  </section>
                  <section className="design-section">
                    <h2>{t.typography}</h2>
                    <div className="type-specimen">
                      <span className="eyebrow">AMIRI / NOTO SANS ARABIC</span>
                      <h3>{t.headingSample}</h3>
                      <p>{t.bodySample}</p>
                    </div>
                  </section>
                  <section className="design-section">
                    <h2>{t.components}</h2>
                    <div className="component-specimen">
                      <Badge tone="olive">{t.phase}</Badge>
                      <Badge tone="gold">{t.noLive}</Badge>
                      <Button
                        variant="secondary"
                        onClick={() => setDialog('about')}
                      >
                        {t.about}
                        <Icon name="arrow" className="directional" />
                      </Button>
                      <button
                        className="icon-button"
                        aria-label={
                          theme === 'light' ? t.themeDark : t.themeLight
                        }
                        onClick={() =>
                          setTheme(theme === 'light' ? 'dark' : 'light')
                        }
                      >
                        <Icon name="contrast" />
                      </button>
                    </div>
                    <div className="skeleton-specimen">
                      <p>{t.loading}</p>
                      <Skeleton className="skeleton-title" />
                      <Skeleton />
                      <Skeleton className="skeleton-short" />
                    </div>
                  </section>
                </>
              )}
              <footer className="workspace-footer">
                <span>{t.footer}</span>
                <button
                  className="text-button"
                  onClick={() => setDialog('credits')}
                >
                  {language === 'ar' ? 'الهوية والصور' : 'Imagery & credits'}
                </button>
                <span>{t.developer}</span>
              </footer>
            </main>
          </div>
        </div>
      )}
      {dialog && (
        <Modal
          title={
            dialogModule
              ? t[dialogModule.key]
              : dialog === 'credits'
                ? t.assetsTitle
                : dialog === 'support'
                  ? t.supportTitle
                  : t.aboutTitle
          }
          closeLabel={t.close}
          onClose={() => setDialog(null)}
        >
          {dialogModule ? (
            <>
              <div className="dialog-feature-icon">
                <Icon name={dialogModule.icon as IconName} />
              </div>
              <p>{t[dialogModule.description]}</p>
              <Badge tone="gold">{t[dialogModule.permission]}</Badge>
              <div className="dialog-note">
                <Icon name="info" />
                <p>{t.detailPreview}</p>
              </div>
            </>
          ) : dialog === 'credits' ? (
            <div className="credits-content">
              <p>{t.photoLicense}</p>
              <a
                href="https://commons.wikimedia.org/wiki/File:Olives_Land_nablus_14.jpg"
                target="_blank"
                rel="noreferrer"
              >
                {t.photoOne}
                <Icon name="external" />
              </a>
              <a
                href="https://commons.wikimedia.org/wiki/File:Olive_fields_in_as-Samu_IMG_3361.jpg"
                target="_blank"
                rel="noreferrer"
              >
                {t.photoTwo}
                <Icon name="external" />
              </a>
              <a
                href="https://creativecommons.org/licenses/by-sa/4.0/"
                target="_blank"
                rel="noreferrer"
              >
                CC BY-SA 4.0
                <Icon name="external" />
              </a>
              <p>{t.patternNote}</p>
            </div>
          ) : (
            <p>{dialog === 'support' ? t.supportText : t.aboutText}</p>
          )}
        </Modal>
      )}
    </>
  );
}

function LoginPreview({ language }: { language: Language }) {
  const [visible, setVisible] = useState(false);
  const t = copy[language];
  return (
    <form
      className="login-form"
      autoComplete="off"
      onSubmit={(e) => e.preventDefault()}
      aria-label={t.phase}
    >
      <p className="credentials-warning">
        <Icon name="info" />
        {t.credentialsNote}
      </p>
      <div className="field-group">
        <label htmlFor="preview-email">{t.email}</label>
        <div className="input-wrap">
          <Icon name="mail" />
          <input
            id="preview-email"
            type="email"
            dir="ltr"
            placeholder={t.emailPlaceholder}
            autoComplete="off"
            spellCheck={false}
            aria-describedby="credentials-help"
          />
        </div>
      </div>
      <div className="field-group">
        <label htmlFor="preview-password">{t.password}</label>
        <div className="input-wrap">
          <Icon name="lock" />
          <input
            id="preview-password"
            type={visible ? 'text' : 'password'}
            placeholder={t.passwordPlaceholder}
            autoComplete="off"
            aria-describedby="credentials-help"
          />
          <button
            type="button"
            className="password-toggle"
            aria-label={visible ? t.hidePassword : t.showPassword}
            aria-pressed={visible}
            onClick={() => setVisible(!visible)}
          >
            <Icon name={visible ? 'eyeOff' : 'eye'} />
          </button>
        </div>
      </div>
      <Button
        type="submit"
        className="login-submit"
        disabled
        aria-describedby="login-unavailable"
      >
        {t.signIn}
        <Icon name="arrow" className="directional" />
      </Button>
      <p id="login-unavailable" className="login-unavailable">
        <Icon name="clock" />
        {t.loginDisabled}
      </p>
      <span id="credentials-help" className="sr-only">
        {t.passwordHelp}
      </span>
    </form>
  );
}
