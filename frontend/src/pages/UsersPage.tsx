import { useState, type FormEvent } from 'react';
import {
  ApiError,
  mutate,
  query,
  type Page,
  type User,
  type Role,
} from '../lib/api';
import { useResource } from '../lib/resource';
import { useSession } from '../auth/SessionProvider';
import { Button, Badge, Modal } from '../components/ui';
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
const roles: Role[] = ['ADMIN', 'EDITOR', 'VERIFIER', 'VIEWER'];
export function UsersPage({ t }: { t: Translate }) {
  const { session } = useSession();
  const [filters, setFilters] = useState({
      q: '',
      role: '',
      enabled: '',
      sort: 'createdAt,desc',
    }),
    [draft, setDraft] = useState(''),
    [page, setPage] = useState(1),
    [size, setSize] = useState(20),
    [revision, setRevision] = useState(0),
    [edit, setEdit] = useState<User | 'new' | null>(null),
    [notice, setNotice] = useState('');
  const resource = useResource<Page<User>>(
    '/api/v1/users/paginated' + query({ ...filters, page, size }),
    revision,
  );
  const filter = (key: keyof typeof filters, value: string) => {
    setFilters((v) => ({ ...v, [key]: value }));
    setPage(1);
  };
  return (
    <>
      <PageHeading
        title={t('إدارة المستخدمين', 'User management')}
        description={t(
          'أدر الحسابات والصلاحيات وحالة الوصول.',
          'Manage accounts, permissions and access status.',
        )}
        action={
          <Button onClick={() => setEdit('new')}>
            {t('إضافة مستخدم', 'Add user')}
          </Button>
        }
      />
      {notice && (
        <p role="status" className="success-note">
          {notice}
        </p>
      )}
      <form
        className="product-filters"
        onSubmit={(e) => {
          e.preventDefault();
          filter('q', draft.trim());
        }}
      >
        <Field label={t('البحث', 'Search')}>
          <input
            type="search"
            maxLength={150}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={t('اسم المستخدم أو البريد', 'Username or email')}
          />
        </Field>
        <Field label={t('الدور', 'Role')}>
          <select
            value={filters.role}
            onChange={(e) => filter('role', e.target.value)}
          >
            <option value="">{t('جميع الأدوار', 'All roles')}</option>
            {roles.map((r) => (
              <option key={r} value={r}>
                {roleLabel(r, t)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('الحالة', 'Status')}>
          <select
            value={filters.enabled}
            onChange={(e) => filter('enabled', e.target.value)}
          >
            <option value="">{t('جميع الحسابات', 'All accounts')}</option>
            <option value="true">{t('نشط', 'Active')}</option>
            <option value="false">{t('غير نشط', 'Inactive')}</option>
          </select>
        </Field>
        <Field label={t('الترتيب', 'Sort')}>
          <select
            value={filters.sort}
            onChange={(e) => filter('sort', e.target.value)}
          >
            {['createdAt', 'username', 'email', 'id'].flatMap((f) =>
              ['asc', 'desc'].map((d) => (
                <option key={f + d} value={`${f},${d}`}>
                  {
                    {
                      createdAt: t('تاريخ الإنشاء', 'Created'),
                      username: t('الاسم', 'Name'),
                      email: t('البريد', 'Email'),
                      id: t('المعرّف', 'ID'),
                    }[f]
                  }{' '}
                  ·{' '}
                  {d === 'asc'
                    ? t('تصاعدي', 'Ascending')
                    : t('تنازلي', 'Descending')}
                </option>
              )),
            )}
          </select>
        </Field>
        <Button variant="secondary" type="submit">
          {t('بحث', 'Search')}
        </Button>
      </form>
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
                    {t('حسابات المستخدمين', 'User accounts')}
                  </caption>
                  <thead>
                    <tr>
                      {[
                        t('المستخدم', 'User'),
                        t('البريد', 'Email'),
                        t('الدور', 'Role'),
                        t('الحالة', 'Status'),
                        t('الإجراءات', 'Actions'),
                      ].map((x) => (
                        <th key={x} scope="col">
                          {x}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {resource.data.content.map((user) => (
                      <tr key={user.id}>
                        <td>
                          <strong>{user.username}</strong>
                          <small className="cell-id">
                            <bdi>#{user.id}</bdi>
                          </small>
                        </td>
                        <td>
                          <bdi>{user.email}</bdi>
                        </td>
                        <td>{roleLabel(user.role, t)}</td>
                        <td>
                          <Badge tone={user.enabled ? 'olive' : 'neutral'}>
                            {user.enabled
                              ? t('نشط', 'Active')
                              : t('غير نشط', 'Inactive')}
                          </Badge>
                        </td>
                        <td>
                          <Button
                            variant="secondary"
                            disabled={user.id === session?.user.id}
                            onClick={() => setEdit(user)}
                          >
                            {user.id === session?.user.id
                              ? t('حسابك الحالي', 'Your account')
                              : t('إدارة الحساب', 'Manage account')}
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
      {edit && (
        <UserReadEditor
          user={edit}
          t={t}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            setRevision((v) => v + 1);
            setNotice(t('تم حفظ التغيير بنجاح.', 'The change was saved.'));
          }}
        />
      )}
    </>
  );
}
function UserEditor({
  user,
  t,
  onClose,
  onSaved,
}: {
  user: User | 'new';
  t: Translate;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isNew = user === 'new';
  const [role, setRole] = useState<Role>(isNew ? 'VIEWER' : user.role),
    [error, setError] = useState<ApiError | null>(null),
    [busy, setBusy] = useState(false),
    [confirm, setConfirm] = useState<'role' | 'status' | null>(null);
  const perform = async (kind: 'create' | 'role' | 'status', body: unknown) => {
    setBusy(true);
    setError(null);
    try {
      await mutate(
        kind === 'create'
          ? '/api/v1/users'
          : `/api/v1/users/${encodeURIComponent((user as User).id)}/${kind}`,
        kind === 'create' ? 'POST' : 'PATCH',
        body,
      );
      onSaved();
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(503));
      setConfirm(null);
    } finally {
      setBusy(false);
    }
  };
  const create = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const values = new FormData(e.currentTarget);
    void perform('create', {
      username: String(values.get('username')).trim(),
      email: String(values.get('email')).trim(),
      password: String(values.get('password')),
      role,
    });
  };
  return (
    <Modal
      title={isNew ? t('إضافة مستخدم', 'Add user') : (user as User).username}
      closeLabel={t('إغلاق', 'Close')}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      {error && <ErrorBox error={error} t={t} />}
      <form
        className="product-form"
        onSubmit={isNew ? create : (e) => e.preventDefault()}
      >
        {isNew ? (
          <>
            <Field label={t('اسم المستخدم', 'Username')}>
              <input
                name="username"
                required
                minLength={3}
                maxLength={50}
                autoComplete="off"
              />
            </Field>
            <Field label={t('البريد الإلكتروني', 'Email address')}>
              <input
                name="email"
                required
                type="email"
                maxLength={150}
                dir="ltr"
                autoComplete="off"
              />
            </Field>
            <Field label={t('كلمة المرور', 'Password')}>
              <input
                name="password"
                required
                type="password"
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
              />
            </Field>
            <p className="field-hint">
              {t('من 12 إلى 128 حرفًا.', '12–128 characters.')}
            </p>
          </>
        ) : (
          <p>
            <bdi>{(user as User).email}</bdi>
          </p>
        )}
        <Field label={t('الدور', 'Role')}>
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as Role)}
          >
            {roles.map((r) => (
              <option key={r} value={r}>
                {roleLabel(r, t)}
              </option>
            ))}
          </select>
        </Field>
        {isNew ? (
          <Button disabled={busy} type="submit">
            {busy
              ? t('جارٍ الحفظ…', 'Saving…')
              : t('إنشاء الحساب', 'Create account')}
          </Button>
        ) : (
          <>
            <Button
              disabled={busy || role === (user as User).role}
              onClick={() => setConfirm('role')}
              type="button"
            >
              {t('حفظ الدور', 'Save role')}
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => setConfirm('status')}
              type="button"
            >
              {(user as User).enabled
                ? t('تعطيل الحساب', 'Deactivate account')
                : t('تفعيل الحساب', 'Activate account')}
            </Button>
          </>
        )}
        {confirm && (
          <div className="confirmation" role="alert">
            <p>
              {confirm === 'role'
                ? t(
                    'هل تريد تغيير صلاحيات هذا المستخدم؟',
                    'Change this user’s permissions?',
                  )
                : (user as User).enabled
                  ? t(
                      'سيؤدي تعطيل الحساب إلى إنهاء جميع جلساته. هل تريد المتابعة؟',
                      'Deactivation ends all this account’s sessions. Continue?',
                    )
                  : t(
                      'هل تريد إعادة تفعيل هذا الحساب؟',
                      'Reactivate this account?',
                    )}
            </p>
            <Button
              disabled={busy}
              type="button"
              onClick={() =>
                void perform(
                  confirm,
                  confirm === 'role'
                    ? { role }
                    : { enabled: !(user as User).enabled },
                )
              }
            >
              {t('تأكيد', 'Confirm')}
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              type="button"
              onClick={() => setConfirm(null)}
            >
              {t('إلغاء', 'Cancel')}
            </Button>
          </div>
        )}
      </form>
    </Modal>
  );
}

function UserReadEditor(props: {
  user: User | 'new';
  t: Translate;
  onClose: () => void;
  onSaved: () => void;
}) {
  const resource = useResource<User>(
    props.user === 'new'
      ? null
      : '/api/v1/users/' + encodeURIComponent(props.user.id),
  );
  if (props.user === 'new') return <UserEditor {...props} />;
  if (resource.loading)
    return (
      <Modal
        title={props.t('تفاصيل الحساب', 'Account details')}
        closeLabel={props.t('إغلاق', 'Close')}
        onClose={props.onClose}
      >
        <Loading t={props.t} />
      </Modal>
    );
  if (resource.error)
    return (
      <Modal
        title={props.t('تفاصيل الحساب', 'Account details')}
        closeLabel={props.t('إغلاق', 'Close')}
        onClose={props.onClose}
      >
        <ErrorBox error={resource.error} t={props.t} />
      </Modal>
    );
  return resource.data ? <UserEditor {...props} user={resource.data} /> : null;
}
