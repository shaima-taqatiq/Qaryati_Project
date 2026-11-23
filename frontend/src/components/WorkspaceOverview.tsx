import { useState, type Ref } from 'react';
import { copy, type Language } from '../copy';
import { Icon, OliveMark } from './Icon';
import { Badge, Button } from './ui';

type Space = 'users' | 'verification' | 'audit' | 'security';
const spaces = [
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

export function WorkspaceOverview({
  language,
  headingRef,
  onOpen,
  onDesign,
}: {
  language: Language;
  headingRef: Ref<HTMLHeadingElement>;
  onOpen: (space: Space | 'credits') => void;
  onDesign: () => void;
}) {
  const t = copy[language];
  const ar = language === 'ar';
  const [contextOpen, setContextOpen] = useState(false);
  return (
    <>
      <div className="page-heading workspace-heading">
        <div>
          <p className="eyebrow">
            {ar ? 'مساحة العمل / نظرة عامة' : 'WORKSPACE / OVERVIEW'}
          </p>
          <h1 ref={headingRef} tabIndex={-1}>
            {t.dashboardTitle}
          </h1>
          <p>
            {ar
              ? 'إدارة واضحة، ومراجعة مسؤولة، وأثرٌ يمكن تتبّعه.'
              : 'Clear administration. Considered review. A traceable contribution.'}
          </p>
        </div>
        <Button
          variant="secondary"
          className="design-shortcut"
          onClick={onDesign}
        >
          <Icon name="book" />
          {t.guide}
          <Icon name="arrow" className="directional" />
        </Button>
      </div>
      <div className="workspace-context">
        <span className="context-label">
          <span className="status-dot" />
          {ar ? 'وضع الاستعراض' : 'PREVIEW ENVIRONMENT'}
        </span>
        <span>
          {ar
            ? 'واجهة فقط — لم تُمنح أي صلاحيات وصول'
            : 'Interface only — no access permissions have been granted'}
        </span>
        <span className="context-end">
          <Icon name="lock" />
          {ar ? 'لا توجد جلسة نشطة' : 'No active session'}
        </span>
      </div>
      <div className="workspace-columns">
        <div className="work-column">
          <section className="module-section" data-reveal>
            <div className="section-heading">
              <div>
                <h2>{t.modulesTitle}</h2>
                <p>{t.modulesText}</p>
              </div>
              <span className="section-kicker">
                {ar
                  ? 'الهوية · المعرفة · الثقة'
                  : 'IDENTITY · KNOWLEDGE · TRUST'}
              </span>
            </div>
            <div className="module-grid">
              {spaces.map((m) => (
                <article className="module-card" key={m.key}>
                  <div className="module-top">
                    <span className="module-icon">
                      <Icon name={m.icon} />
                    </span>
                    <span className="module-number" aria-hidden="true">
                      {m.number}
                    </span>
                  </div>
                  <h3>{t[m.key]}</h3>
                  <p>{t[m.description]}</p>
                  <div className="module-bottom">
                    <Badge>{t[m.permission]}</Badge>
                    <button
                      className="module-open"
                      onClick={() => onOpen(m.key)}
                      aria-label={`${t.explore}: ${t[m.key]}`}
                    >
                      <span>{ar ? 'استكشاف' : 'Explore'}</span>
                      <Icon name="arrow" className="directional" />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
          <section className="activity-panel workspace-lower" data-reveal>
            <div className="panel-heading">
              <div className="panel-title">
                <Icon name="audit" />
                <h2>{t.activityTitle}</h2>
              </div>
              <Badge>{t.noLive}</Badge>
            </div>
            <div className="empty-state">
              <div className="empty-record-icon">
                <Icon name="audit" />
                <span aria-hidden="true" />
              </div>
              <h3>{t.activityEmpty}</h3>
              <p>{t.activityText}</p>
              <button className="empty-action" onClick={() => onOpen('audit')}>
                {ar ? 'تعرّف على سجلّ العمليات' : 'About the audit trail'}
                <Icon name="arrow" className="directional" />
              </button>
            </div>
          </section>
        </div>
        <button
          className="context-toggle"
          aria-expanded={contextOpen}
          aria-controls="workspace-context-details"
          onClick={() => setContextOpen(!contextOpen)}
        >
          <span>
            <Icon name="shield" />
            {ar ? 'سياق مساحة العمل والهوية' : 'Workspace context & identity'}
          </span>
          <Icon
            name="chevron"
            className={`directional ${contextOpen ? 'context-expanded' : ''}`}
          />
        </button>
        <aside
          id="workspace-context-details"
          className={`context-column ${contextOpen ? 'context-open' : ''}`}
          aria-label={ar ? 'سياق مساحة العمل' : 'Workspace context'}
        >
          <section className="session-context">
            <div className="panel-title">
              <Icon name="shield" />
              <h2>{ar ? 'حالة مساحة العمل' : 'Workspace state'}</h2>
            </div>
            <div className="session-visitor">
              <span className="visitor-avatar">
                <OliveMark />
              </span>
              <div>
                <strong>{t.previewUser}</strong>
                <span>{t.previewRole}</span>
              </div>
              <Badge tone="gold">{ar ? 'معاينة' : 'Preview'}</Badge>
            </div>
            <dl className="context-facts">
              <div>
                <dt>{ar ? 'الاتصال بالخادم' : 'Backend connection'}</dt>
                <dd>
                  <span className="status-dot" />
                  {ar ? 'غير متصل' : 'Disconnected'}
                </dd>
              </div>
              <div>
                <dt>{ar ? 'البيانات' : 'Data'}</dt>
                <dd>{ar ? 'غير محمّلة' : 'Not loaded'}</dd>
              </div>
              <div>
                <dt>{ar ? 'المصادقة' : 'Authentication'}</dt>
                <dd>{ar ? 'المرحلة الثانية' : 'Phase 2'}</dd>
              </div>
            </dl>
            <button
              className="context-security-link"
              onClick={() => onOpen('security')}
            >
              {ar ? 'عن أمان الجلسة' : 'About session security'}
              <Icon name="chevron" className="directional" />
            </button>
          </section>
          <section className="heritage-context">
            <div className="context-photo">
              <img
                src="/assets/as-samu-olive-fields.webp"
                alt={
                  ar
                    ? 'حقول الزيتون في السموع، تصوير بدارين'
                    : 'Olive fields in as-Samu, photograph by بدارين'
                }
                width="1280"
                height="562"
              />
              <button
                className="photo-credit-button"
                onClick={() => onOpen('credits')}
                aria-label={t.imageCredit}
              >
                <Icon name="info" />
              </button>
              <span>{ar ? 'السموع، فلسطين' : 'AS-SAMU, PALESTINE'}</span>
            </div>
            <div className="heritage-context-copy">
              <Icon name="leaf" />
              <h2>
                {ar
                  ? 'للأرض ذاكرة،\nوللمعرفة أمانة.'
                  : 'Rooted in memory.\nEntrusted with knowledge.'}
              </h2>
              <p>
                {ar
                  ? 'كلّ اسمٍ نراجعه، وكلّ حكايةٍ نوثّقها، جزءٌ من ذاكرة تستحقّ أن تبقى.'
                  : 'Every name we review and every story we preserve belongs to a memory worth protecting.'}
              </p>
            </div>
            <div className="context-pattern" aria-hidden="true" />
          </section>
          <div className="workspace-principle">
            <Icon name="lock" />
            <p>
              {ar
                ? 'الخصوصية جزءٌ من التصميم. لا تُحفظ بيانات اعتماد أو توكنات في هذه المعاينة.'
                : 'Privacy is part of the design. No credentials or tokens are stored in this preview.'}
            </p>
          </div>
        </aside>
      </div>
    </>
  );
}
