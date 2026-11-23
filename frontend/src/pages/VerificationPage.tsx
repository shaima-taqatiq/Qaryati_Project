import { statusLabel } from '../lib/labels';
import { useState } from 'react';
import {
  ApiError,
  mutate,
  query,
  type Page,
  type ReviewRecord,
  type Village,
} from '../lib/api';
import { useResource } from '../lib/resource';
import { Button, Badge, Modal } from '../components/ui';
import {
  Empty,
  ErrorBox,
  Field,
  Loading,
  Pager,
  PageHeading,
  type Translate,
} from '../components/ProductUI';
export function VerificationPage({
  t,
  canReview,
}: {
  t: Translate;
  canReview: boolean;
}) {
  const [search, setSearch] = useState(''),
    [submitted, setSubmitted] = useState(''),
    [villagePage, setVillagePage] = useState(1),
    [villageSize, setVillageSize] = useState(20),
    [villageId, setVillageId] = useState(''),
    [kind, setKind] = useState<'names' | 'name-origins'>('names'),
    [status, setStatus] = useState(canReview ? 'PENDING' : ''),
    [page, setPage] = useState(1),
    [size, setSize] = useState(20),
    [revision, setRevision] = useState(0),
    [decision, setDecision] = useState<{
      record: ReviewRecord;
      status: string;
    } | null>(null),
    [error, setError] = useState<ApiError | null>(null),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState('');
  const villages = useResource<Page<Village>>(
    '/api/v1/villages' +
      query({ page: villagePage, size: villageSize, search: submitted }),
  );
  const safeId = (id: string | number) =>
    /^[1-9][0-9]*$/.test(String(id)) &&
    BigInt(String(id)) <= BigInt(Number.MAX_SAFE_INTEGER);
  const records = useResource<Page<ReviewRecord>>(
    villageId
      ? `/api/v1/villages/${encodeURIComponent(villageId)}/${kind}` +
          query({ page, size })
      : null,
    revision,
  );
  const save = async () => {
    if (!decision) return;
    setBusy(true);
    setError(null);
    try {
      await mutate(
        `/api/v1/verification/${kind === 'names' ? 'village-names' : 'name-origins'}/${encodeURIComponent(decision.record.id)}/status`,
        'PATCH',
        { status: decision.status },
      );
      setDecision(null);
      setRevision((v) => v + 1);
      setNotice(t('حُفظ قرار المراجعة.', 'The review decision was saved.'));
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(503));
      if (e instanceof ApiError && e.status === 409) setRevision((v) => v + 1);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageHeading
        title={
          canReview
            ? t('مراجعة المعلومات', 'Knowledge review')
            : t('أسماء القرى وأصولها', 'Village names & origins')
        }
        description={t(
          'اختر قرية لقراءة أسمائها وأصولها ومصادرها.',
          'Choose a village to read its names, origins and sources.',
        )}
      />
      <form
        className="product-filters"
        onSubmit={(e) => {
          e.preventDefault();
          setSubmitted(search.trim());
          setVillagePage(1);
          setVillageId('');
        }}
      >
        <Field label={t('البحث عن قرية', 'Find a village')}>
          <input
            type="search"
            value={search}
            maxLength={100}
            onChange={(e) => setSearch(e.target.value)}
          />
        </Field>
        <Button variant="secondary" type="submit">
          {t('بحث', 'Search')}
        </Button>
      </form>
      {villages.loading ? (
        <Loading t={t} />
      ) : villages.error ? (
        <ErrorBox error={villages.error} t={t} />
      ) : (
        villages.data && (
          <div className="product-panel village-picker">
            <Field label={t('القرية', 'Village')}>
              <select
                value={villageId}
                onChange={(e) => {
                  setVillageId(e.target.value);
                  setPage(1);
                  setNotice('');
                }}
              >
                <option value="">{t('اختر قرية', 'Select a village')}</option>
                {villages.data.content.map((v) => (
                  <option
                    key={String(v.id)}
                    value={String(v.id)}
                    disabled={!safeId(v.id)}
                  >
                    {document.documentElement.lang === 'ar'
                      ? v.nameAr
                      : v.nameEn || v.nameAr}
                  </option>
                ))}
              </select>
            </Field>
            <Pager
              data={villages.data}
              t={t}
              onPage={(p) => {
                setVillagePage(p);
                setVillageId('');
              }}
              onSize={(s) => {
                setVillageSize(s);
                setVillagePage(1);
                setVillageId('');
              }}
            />
          </div>
        )
      )}
      {villageId && (
        <>
          <div className="product-filters">
            <Field label={t('نوع المعلومات', 'Information')}>
              <select
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value as typeof kind);
                  setPage(1);
                }}
              >
                <option value="names">{t('الأسماء', 'Names')}</option>
                <option value="name-origins">
                  {t('أصول الأسماء', 'Name origins')}
                </option>
              </select>
            </Field>
            <Field
              label={t('الحالة في هذه الصفحة', 'Review status on this page')}
            >
              <select
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                }}
              >
                <option value="">{t('جميع الحالات', 'All statuses')}</option>
                {['PENDING', 'VERIFIED', 'DISPUTED', 'REJECTED'].map((s) => (
                  <option key={s} value={s}>
                    {statusLabel(s, t)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {notice && (
            <p role="status" className="success-note">
              {notice}
            </p>
          )}
          {records.loading ? (
            <Loading t={t} />
          ) : records.error ? (
            <ErrorBox
              error={records.error}
              t={t}
              retry={() => setRevision((v) => v + 1)}
            />
          ) : (
            records.data && (
              <section className="product-panel">
                {!records.data.content.filter(
                  (r) => !status || r.dataStatus === status,
                ).length ? (
                  <Empty t={t} />
                ) : (
                  <div className="review-grid">
                    {records.data.content
                      .filter((r) => !status || r.dataStatus === status)
                      .map((record) => (
                        <article className="review-card" key={record.id}>
                          <Badge
                            tone={
                              record.dataStatus === 'VERIFIED'
                                ? 'olive'
                                : 'neutral'
                            }
                          >
                            {statusLabel(record.dataStatus, t)}
                          </Badge>
                          <h2>{record.name ?? record.meaning}</h2>
                          {record.explanation && <p>{record.explanation}</p>}
                          <dl className="product-details">
                            <dt>{t('معرّف المصدر', 'Source ID')}</dt>
                            <dd>
                              <bdi>{record.sourceId}</bdi>
                            </dd>
                            {record.language && (
                              <>
                                <dt>{t('اللغة', 'Language')}</dt>
                                <dd>{record.language}</dd>
                              </>
                            )}
                            {record.nameType && (
                              <>
                                <dt>{t('نوع الاسم', 'Name type')}</dt>
                                <dd>{record.nameType}</dd>
                              </>
                            )}
                          </dl>
                          {!safeId(record.id) ? (
                            <p role="alert">
                              {t(
                                'يتعذّر اتخاذ قرار لهذا المعرّف من قائمة القراءة الحالية.',
                                'This identifier cannot be safely reviewed from the current read list.',
                              )}
                            </p>
                          ) : (
                            canReview &&
                            record.dataStatus === 'PENDING' && (
                              <div className="review-actions">
                                {['VERIFIED', 'DISPUTED', 'REJECTED'].map(
                                  (s) => (
                                    <Button
                                      key={s}
                                      variant={
                                        s === 'VERIFIED'
                                          ? 'primary'
                                          : 'secondary'
                                      }
                                      onClick={() => {
                                        setDecision({ record, status: s });
                                        setError(null);
                                      }}
                                    >
                                      {
                                        {
                                          VERIFIED: t('اعتماد', 'Verify'),
                                          DISPUTED: t('متنازع عليه', 'Dispute'),
                                          REJECTED: t('رفض', 'Reject'),
                                        }[s]
                                      }
                                    </Button>
                                  ),
                                )}
                              </div>
                            )
                          )}
                        </article>
                      ))}
                  </div>
                )}
                <Pager
                  data={records.data}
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
        </>
      )}
      {decision && (
        <Modal
          title={t('تأكيد قرار المراجعة', 'Confirm review decision')}
          closeLabel={t('إغلاق', 'Close')}
          onClose={() => {
            if (!busy) setDecision(null);
          }}
        >
          <p>{decision.record.name ?? decision.record.meaning}</p>
          <p>
            {t('القرار', 'Decision')}: {statusLabel(decision.status, t)}
          </p>
          {error && <ErrorBox error={error} t={t} />}
          <div className="product-actions">
            <Button disabled={busy} onClick={() => void save()}>
              {busy
                ? t('جارٍ الحفظ…', 'Saving…')
                : t('تأكيد القرار', 'Confirm decision')}
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => setDecision(null)}
            >
              {t('إلغاء', 'Cancel')}
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
