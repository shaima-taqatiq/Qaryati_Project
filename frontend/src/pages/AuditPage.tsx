import { actionLabel, entityLabel, statusLabel } from '../lib/labels';
import { useState, type FormEvent } from 'react';
import { query, type AuditEntry, type Page, type Role } from '../lib/api';
import { useResource } from '../lib/resource';
import { Button, Modal } from '../components/ui';
import {
  Empty,
  ErrorBox,
  Field,
  Loading,
  Pager,
  PageHeading,
  roleLabel,
  type Translate,
} from '../components/ProductUI';
export function AuditPage({ t }: { t: Translate }) {
  const [filters, setFilters] = useState<Record<string, string>>({}),
    [page, setPage] = useState(1),
    [size, setSize] = useState(20),
    [revision, setRevision] = useState(0),
    [selected, setSelected] = useState<AuditEntry | null>(null),
    [invalid, setInvalid] = useState(false);
  const resource = useResource<Page<AuditEntry>>(
    '/api/v1/audit-logs' + query({ ...filters, page, size }),
    revision,
  );
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const values = new FormData(e.currentTarget);
    const f: Record<string, string> = {};
    for (const [k, v] of values) if (String(v).trim()) f[k] = String(v).trim();
    for (const key of ['from', 'to'])
      if (f[key]) f[key] = new Date(f[key]).toISOString();
    if (f.from && f.to && f.from > f.to) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setFilters(f);
    setPage(1);
  };
  const stamp = (v: string) =>
    new Intl.DateTimeFormat(document.documentElement.lang, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(v));
  return (
    <>
      <PageHeading
        title={t('سجلّ العمليات', 'Audit trail')}
        description={t(
          'تتبّع التغييرات الموثّقة وقرارات المراجعة.',
          'Review recorded changes and verification decisions.',
        )}
      />
      <form className="product-filters audit-filters" onSubmit={submit}>
        <Field label={t('معرّف المستخدم المنفّذ', 'Actor user ID')}>
          <input
            name="actorUserId"
            inputMode="numeric"
            pattern="[1-9][0-9]{0,18}"
          />
        </Field>
        <Field label={t('نوع السجل', 'Entity type')}>
          <select name="entityType">
            <option value="">{t('الكل', 'All')}</option>
            {['AppUser', 'VillageName', 'NameOrigin'].map((x) => (
              <option key={x} value={x}>
                {entityLabel(x, t)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('معرّف السجل', 'Entity ID')}>
          <input
            name="entityId"
            inputMode="numeric"
            pattern="[1-9][0-9]{0,18}"
          />
        </Field>
        <Field label={t('العملية', 'Action')}>
          <select name="action">
            <option value="">{t('الكل', 'All')}</option>
            {[
              'CREATE',
              'UPDATE',
              'VERIFY',
              'REJECT',
              'DELETE',
              'LOGIN_FAILED',
            ].map((x) => (
              <option key={x} value={x}>
                {actionLabel(x, t)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('رقم المتابعة', 'Request ID')}>
          <input
            name="requestId"
            maxLength={64}
            pattern="[A-Za-z0-9][A-Za-z0-9_-]{0,63}"
          />
        </Field>
        <Field label={t('من — بتوقيت جهازك', 'From — local time')}>
          <input name="from" type="datetime-local" step="0.001" />
        </Field>
        <Field label={t('إلى — بتوقيت جهازك', 'To — local time')}>
          <input name="to" type="datetime-local" step="0.001" />
        </Field>
        <Button type="submit" variant="secondary">
          {t('تطبيق التصفية', 'Apply filters')}
        </Button>
      </form>
      {invalid && (
        <p className="product-error" role="alert">
          {t(
            'يجب أن يسبق وقت البداية وقت النهاية.',
            'The start must not follow the end.',
          )}
        </p>
      )}
      {resource.loading ? (
        <Loading t={t} />
      ) : resource.error ? (
        <ErrorBox
          error={resource.error}
          t={t}
          retry={() => setRevision((v) => v + 1)}
        />
      ) : (
        resource.data && (
          <section className="product-panel">
            {!resource.data.content.length ? (
              <Empty t={t} />
            ) : (
              <div className="table-scroll">
                <table>
                  <caption className="sr-only">
                    {t('سجلّ العمليات', 'Audit trail')}
                  </caption>
                  <thead>
                    <tr>
                      {[
                        t('التاريخ', 'Date'),
                        t('المنفّذ', 'Actor'),
                        t('السجل', 'Record'),
                        t('العملية', 'Action'),
                        t('التفاصيل', 'Details'),
                      ].map((x) => (
                        <th key={x} scope="col">
                          {x}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {resource.data.content.map((row) => (
                      <tr key={row.id}>
                        <td>{stamp(row.createdAt)}</td>
                        <td>
                          <bdi>{row.userId ?? '—'}</bdi>
                        </td>
                        <td>
                          {entityLabel(row.entityType, t)}
                          <small className="cell-id">
                            <bdi>{row.entityId ?? '—'}</bdi>
                          </small>
                        </td>
                        <td>{actionLabel(row.action, t)}</td>
                        <td>
                          <Button
                            variant="secondary"
                            onClick={() => setSelected(row)}
                          >
                            {t('عرض التفاصيل', 'View details')}
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pager
              data={resource.data}
              onPage={setPage}
              onSize={(s) => {
                setSize(s);
                setPage(1);
              }}
              t={t}
            />
          </section>
        )
      )}
      {selected && (
        <Modal
          title={t('تفاصيل العملية', 'Operation details')}
          closeLabel={t('إغلاق', 'Close')}
          onClose={() => setSelected(null)}
        >
          <dl className="product-details">
            <dt>{t('رقم العملية', 'Operation ID')}</dt>
            <dd>
              <bdi>{selected.id}</bdi>
            </dd>
            <dt>{t('وقت العملية', 'Time')}</dt>
            <dd>{stamp(selected.createdAt)}</dd>
            <dt>{t('رقم المتابعة', 'Reference')}</dt>
            <dd>
              <bdi>{selected.requestId ?? '—'}</bdi>
            </dd>
          </dl>
          <div className="audit-diff">
            {(['oldValue', 'newValue'] as const).map((key) => (
              <section key={key}>
                <h3>
                  {key === 'oldValue'
                    ? t('قبل التغيير', 'Before')
                    : t('بعد التغيير', 'After')}
                </h3>
                <dl>
                  {Object.entries(selected[key] ?? {})
                    .filter(
                      ([k, v]) =>
                        [
                          'role',
                          'enabled',
                          'dataStatus',
                          'verifiedBy',
                          'verifiedAt',
                        ].includes(k) &&
                        (typeof v === 'string' || typeof v === 'boolean'),
                    )
                    .map(([k, v]) => (
                      <div key={k}>
                        <dt>
                          {
                            {
                              role: t('الدور', 'Role'),
                              enabled: t('الحالة النشطة', 'Enabled'),
                              dataStatus: t('حالة المراجعة', 'Review status'),
                              verifiedBy: t('المراجع', 'Reviewer'),
                              verifiedAt: t('وقت المراجعة', 'Reviewed at'),
                            }[k]
                          }
                        </dt>
                        <dd>
                          <bdi>
                            {k === 'role'
                              ? roleLabel(v as Role, t)
                              : k === 'dataStatus'
                                ? statusLabel(String(v), t)
                                : typeof v === 'boolean'
                                  ? v
                                    ? t('نعم', 'Yes')
                                    : t('لا', 'No')
                                  : String(v)}
                          </bdi>
                        </dd>
                      </div>
                    ))}
                </dl>
                {!Object.keys(selected[key] ?? {}).length && <p>—</p>}
              </section>
            ))}
          </div>
        </Modal>
      )}
    </>
  );
}
