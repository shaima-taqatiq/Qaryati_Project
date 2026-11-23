import { actionLabel, entityLabel } from '../lib/labels';
import { useSession } from '../auth/SessionProvider';
import { useResource } from '../lib/resource';
import type { AuditEntry, Page, User } from '../lib/api';
import { Badge } from '../components/ui';
import { Icon, OliveMark, type IconName } from '../components/Icon';
import {
  ErrorBox,
  Loading,
  PageHeading,
  roleLabel,
  type Translate,
} from '../components/ProductUI';
export function DashboardPage({
  t,
  navigate,
}: {
  t: Translate;
  navigate: (path: string) => void;
}) {
  const { session } = useSession();
  const admin = session?.user.role === 'ADMIN',
    review = admin || session?.user.role === 'VERIFIER';
  const users = useResource<Page<User>>(
      admin ? '/api/v1/users/paginated?page=1&size=10' : null,
    ),
    audit = useResource<Page<AuditEntry>>(
      admin ? '/api/v1/audit-logs?page=1&size=10' : null,
    );
  const cards = [
    ...(admin
      ? [
          {
            path: 'users',
            icon: 'users',
            title: t('إدارة المستخدمين', 'User management'),
            description: t(
              'حسابات الفريق وأدواره وصلاحياته.',
              'Team accounts, roles and permissions.',
            ),
          },
        ]
      : []),
    {
      path: review ? 'verification' : 'knowledge',
      icon: 'verify',
      title: review
        ? t('مراجعة المعلومات', 'Knowledge review')
        : t('أسماء القرى وأصولها', 'Village names & origins'),
      description: review
        ? t(
            'راجع الأسماء والأصول واتخذ القرار المناسب.',
            'Review village names and origins and record decisions.',
          )
        : t(
            'تصفّح الأسماء والأصول والمصادر المتاحة.',
            'Explore available names, origins and sources.',
          ),
    },
    ...(admin
      ? [
          {
            path: 'audit',
            icon: 'audit',
            title: t('سجلّ العمليات', 'Audit trail'),
            description: t(
              'راجع التغييرات الموثّقة ومَن قام بها.',
              'Review recorded changes and their actors.',
            ),
          },
        ]
      : []),
    {
      path: 'security',
      icon: 'shield',
      title: t('أمان الحساب', 'Account security'),
      description: t(
        'راجع جلستك وتحكّم بتسجيل الخروج.',
        'Review your session and manage sign-out.',
      ),
    },
  ];
  return (
    <>
      <PageHeading
        title={t('أهلًا، ', 'Welcome, ') + (session?.user.username ?? '')}
        description={t(
          'مساحتك للمساهمة في معرفةٍ تستحقّ الثقة.',
          'Your space to contribute to knowledge worthy of trust.',
        )}
      />
      <div className="workspace-columns">
        <div className="work-column">
          <section className="module-section">
            <div className="section-heading">
              <h2>{t('مساحات العمل', 'Your workspace')}</h2>
              <Badge tone="olive">
                {session && roleLabel(session.user.role, t)}
              </Badge>
            </div>
            <div className="module-grid">
              {cards.map((c, i) => (
                <article className="module-card" key={c.path}>
                  <div className="module-top">
                    <span className="module-icon">
                      <Icon name={c.icon as IconName} />
                    </span>
                  </div>
                  <h3>{c.title}</h3>
                  <p>{c.description}</p>
                  <div className="module-bottom">
                    <span className="field-hint">
                      {i === 0 && admin && users.data
                        ? t('عدد الحسابات: ', 'Accounts: ') +
                          users.data.totalElements
                        : ''}
                    </span>
                    <button
                      className="module-open"
                      onClick={() => navigate(c.path)}
                      aria-label={c.title}
                    >
                      {t('فتح', 'Open')}
                      <Icon name="arrow" className="directional" />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
          {admin && (
            <section className="activity-panel workspace-lower">
              <div className="panel-heading">
                <h2>{t('أحدث العمليات', 'Recent activity')}</h2>
                <button
                  className="inline-link"
                  onClick={() => navigate('audit')}
                >
                  {t('عرض السجلّ', 'View audit trail')}
                </button>
              </div>
              {audit.loading ? (
                <Loading t={t} />
              ) : audit.error ? (
                <ErrorBox error={audit.error} t={t} />
              ) : !audit.data?.content.length ? (
                <div className="empty-state">
                  <p>
                    {t(
                      'لم تُسجّل عمليات بعد.',
                      'No operations have been recorded yet.',
                    )}
                  </p>
                </div>
              ) : (
                <ul className="activity-list">
                  {audit.data.content.slice(0, 5).map((a) => (
                    <li key={a.id}>
                      <Icon name="audit" />
                      <div>
                        <strong>
                          {entityLabel(a.entityType, t)} ·{' '}
                          {actionLabel(a.action, t)}
                        </strong>
                        <span>
                          <bdi>#{a.entityId ?? '—'}</bdi> ·{' '}
                          {new Date(a.createdAt).toLocaleString(
                            document.documentElement.lang,
                          )}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {users.error && <ErrorBox error={users.error} t={t} />}
            </section>
          )}
        </div>
        <aside
          className="context-column context-open"
          aria-label={t('حسابك', 'Your account')}
        >
          <section className="session-context">
            <div className="panel-title">
              <Icon name="shield" />
              <h2>{t('حسابك', 'Your account')}</h2>
            </div>
            <div className="session-visitor">
              <span className="visitor-avatar">
                <OliveMark />
              </span>
              <div>
                <strong>{session?.user.username}</strong>
                <span>{session && roleLabel(session.user.role, t)}</span>
              </div>
            </div>
            <p className="field-hint">
              {t('تنتهي الجلسة في ', 'Session ends at ')}
              {session &&
                new Date(session.expiresAt * 1000).toLocaleTimeString(
                  document.documentElement.lang,
                  { hour: '2-digit', minute: '2-digit' },
                )}
            </p>
            <button
              className="context-security-link"
              onClick={() => navigate('security')}
            >
              {t('إدارة أمان الحساب', 'Manage account security')}
              <Icon name="chevron" className="directional" />
            </button>
          </section>
          <section className="heritage-context">
            <div className="context-photo">
              <img
                src="/assets/as-samu-olive-fields.webp"
                alt={t(
                  'حقول الزيتون في السموع، تصوير بدارين',
                  'Olive fields in as-Samu, photographed by بدارين',
                )}
                width="1280"
                height="562"
              />
            </div>
            <div className="heritage-context-copy">
              <Icon name="leaf" />
              <h2>
                {t(
                  'للأرض ذاكرة،\nوللمعرفة أمانة.',
                  'Rooted in memory.\nEntrusted with knowledge.',
                )}
              </h2>
            </div>
            <div className="context-pattern" aria-hidden="true" />
          </section>
        </aside>
      </div>
    </>
  );
}
