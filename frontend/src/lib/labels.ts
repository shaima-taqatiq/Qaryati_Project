import type { Translate } from '../components/ProductUI';
export function statusLabel(value: string, t: Translate): string {
  return (
    {
      PENDING: t('بانتظار المراجعة', 'Pending review'),
      VERIFIED: t('معتمد', 'Verified'),
      DISPUTED: t('متنازع عليه', 'Disputed'),
      REJECTED: t('مرفوض', 'Rejected'),
    }[value] ?? value
  );
}
export function entityLabel(value: string, t: Translate): string {
  return (
    {
      AppUser: t('حساب مستخدم', 'User account'),
      VillageName: t('اسم قرية', 'Village name'),
      NameOrigin: t('أصل اسم', 'Name origin'),
    }[value] ?? t('سجلّ', 'Record')
  );
}
export function actionLabel(value: string, t: Translate): string {
  return (
    {
      CREATE: t('إنشاء', 'Created'),
      UPDATE: t('تعديل', 'Updated'),
      VERIFY: t('قرار مراجعة', 'Review decision'),
      REJECT: t('رفض', 'Rejected'),
      DELETE: t('حذف', 'Deleted'),
      LOGIN_FAILED: t('دخول غير ناجح', 'Unsuccessful sign-in'),
    }[value] ?? t('عملية', 'Operation')
  );
}
