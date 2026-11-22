# دليل اختبار Qaryati باستخدام Postman

## الهدف ونطاق الحزمة

اختبار مهام Diala Bakeer: المصادقة، الصلاحيات، إدارة المستخدمين، مراجعة أسماء القرى وأصول الأسماء، والتدقيق. أُعدّت الطلبات من Controllers وServices وDTOs وGuards وEntities وMigrations والاختبارات الفعلية، دون تعديل منطق التطبيق.

تحتوي المجموعة على **71 طلبًا و234 تعريف اختبار استجابة `pm.test`**. توجد أيضًا اختبارات متطلبات في Before request لا تُحتسب ضمن 234. قد يحتوي تعريف اختبار واحد على عدة assertions. غياب متغير مطلوب يؤدي إلى فشل اختبار المتطلبات وتجاوز إرسال الطلب؛ لا يعني ذلك نجاح السيناريو.

| المجلد | الطلبات | التغطية |
|---|---:|---|
| Authentication | 15 | دخول ADMIN، كلمة مرور خاطئة، حساب غير موجود، حقول ناقصة، JWT غير صالح ومنتهي، إنشاء حسابات مؤقتة ودخولها، حساب معطّل |
| Authorization / RBAC | 11 | القراءة بالأدوار الأربعة، إدارة المستخدمين ADMIN فقط، منع EDITOR وVIEWER من المراجعة |
| User Management | 21 | إنشاء وتكرار وعرض المستخدمين، الدور والتفعيل والتعطيل، DTO، منع تعديل الحساب الذاتي، 401 و404 |
| Verification | 24 | إنشاء ستة سجلات خاصة بالاختبار، القرارات الثلاثة لكل نوع، تكرار المراجعة، سجل مفقود، ID وقرار غير صالحين، منع المراجعة دون توكن |
| Audit Logging | 0 | تحقق يدوي باستعلامات قراءة فقط؛ لا يوجد Controller لسجل التدقيق |

## تحديث Diala Bakeer بتاريخ 2026-10-30

أُصلحت مقارنة معرّفات المدير لمنع تجاوز الحماية باستخدام صفر بادئ، والتحقق من معرّفات المستخدمين قبل الاستعلام، والتحقق من طول اسم المستخدم بعد إزالة المسافات. أضيفت 20 حالة Jest و7 طلبات Postman للحالات الجديدة.

- Jest: نجحت 17 مجموعة و85 اختبارًا، صفر فشل.
- Build وTypeScript وفحص الملفات المعدّلة والتنسيق: نجحت.
- Newman: نجحت المجموعة الكاملة، 71 طلبًا و234 تحققًا، صفر فشل، بما فيها JWT المنتهي.
- نُفّذ التشغيل الجديد على schema اختبار منفصل؛ بقيت أعداد بيانات المشروع الأصلية دون تغيير.
- Audit: فُحصت 10 سجلات في بيئة الاختبار المنفصلة، ونجحت فحوص القرارات والفاعل والقيم والتوقيت.
- Postman Desktop بتاريخ 30 أكتوبر: نجح تشغيل 70 طلبًا محددًا و230 تحققًا، صفر فشل وصفر أخطاء. استُبعد Expired JWT فقط؛ وقد نجح عبر Newman.

التقرير يحتفظ بنتائج 29 أكتوبر التاريخية، ويضيف النتائج الحالية تحت regressionRun.

## دليل تشغيل Postman Desktop بتاريخ 2026-10-30

شغّلت Diala Bakeer المجموعة المحدّثة في Postman Runner الساعة 13:43:06 بتوقيت Asia/Jerusalem، iteration واحدة. تُظهر الصورة Passed 230، Failed 0، Skipped 0، Errors 0، والمدة 6.562 ثانية. عدد الطلبات المحددة 70 من أصل 71 حسب إعداد التشغيل؛ Skipped 0 يخص التحققات ولا يعني تشغيل الطلب المستبعد. لم تُرفق أجسام الاستجابة أو كلمات المرور أو التوكنات.

![نتائج Postman لمجموعة Diala Bakeer: 230 تحققًا ناجحًا دون فشل أو أخطاء](images/diala-postman-desktop-2026-10-30.png)

الملخص الآلي محفوظ تحت postmanDesktopLatest؛ النتائج أدناه تاريخية.

## ما نُفّذ فعلًا بتاريخ 2026-10-29

| الفحص | النتيجة |
|---|---|
| `npm.cmd run build` | نجح، exit code 0 |
| `npm.cmd test -- --runInBand` | 16 مجموعة و65 اختبارًا نجحت، exit code 0 |
| JSON | قراءة الملفين بنجاح بواسطة JSON.parse، وفحص تركيب جميع كتل JavaScript الـ128 |
| اتصال PostgreSQL | نجح باتصال قراءة فقط؛ هجرتا CreateTables وSeedGovernorates مطبقتان |
| بدء التطبيق | نجح `node dist/main.js` على PORT=3107 مع PGOPTIONS يفرض القراءة فقط |
| Newman 6.2.3 | نُفّذ جزء آمن من المجموعة: 7 طلبات، 28 تحققًا ناجحًا، صفر فشل |
| المجموعة الكاملة عبر Newman | نجحت 64 طلبًا و213 تحققًا، صفر فشل، على قاعدة البيانات الموجودة بعد موافقة صاحبة المشروع |
| Postman Desktop Runner | نجحت 63 طلبًا و209 تحققات، صفر فشل وصفر أخطاء؛ iteration واحدة، 7.704 ثانية |
| سجل التدقيق بعد التشغيلين | فُحص 20 سجلًا جديدًا؛ تطابقت actions والقيم القديمة والجديدة والفاعل وتوقيت المراجعة |

بدأ التحقق بجزء آمن من سبعة طلبات. لاحقًا جرى تشغيل المجموعة كاملة بنجاح عبر Newman، ثم تشغيل 63 طلبًا داخل Postman Desktop؛ استُبعد طلب Expired JWT من الواجهة فقط، وقد نجح عبر Newman بتوكن اختبار منتهي وموقّع بمفتاح خادم الاختبار. نتائج الأعداد والحالات دون كلمات مرور أوتوكنات محفوظة في `docs/postman-execution-results.json`. لم تُشغّل `test:e2e`؛ هذه نتائج المجموعة وJest وليست ادعاءً باجتياز مجموعة e2e المنفصلة.

أظهر فحص محلي دون كشف هويات الحسابات: ADMIN واحد وVIEWER واحد وVERIFIER واحد مفعّلون، ولا يوجد EDITOR. توجد قرية ومصدر واحد لكل منهما، ولا توجد سجلات PENDING في جدولي village_name وname_origin. بموافقة صاحبة المشروع استُخدمت القاعدة الموجودة لاختبارات الكتابة على سجلات جديدة فقط. أضاف التشغيلان الناجحان عشرة مستخدمين و12 سجل مراجعة و20 سجل تدقيق. لم يُعدّل حساب المدير أوكلمة مروره ولم تُحذف بيانات. فُحص التنفيذ أيضًا في `src/common/config/postgres-types.ts`: bigint يُحوّل إلى Number؛ المعرّفات المحلية الصغيرة متوافقة، أما معرّفات أكبر من حد JavaScript الآمن فهي قيد قائم في التطبيق.

## التشغيل الذي أُنجز داخل الواجهة

اختيرت البيئة Qaryati Local في تطبيق Postman Desktop، وضُبط base_url محليًا إلى `http://localhost:3109/api/v1`. أُدخلت بيانات ADMIN كقيم محلية، ولم تُصدّر البيئة بعد تعبئتها. شُغّل Runner بترتيب المجموعة الأصلي وiteration واحدة، مع إلغاء تحديد Expired JWT فقط. تظهر النتيجة: Passed 209، Failed 0، Skipped 0، Errors 0. بقيت شاشة النتائج مفتوحة للعرض. لا يعني Skipped 0 أن الطلب المستبعد شُغّل؛ فهو غير محدد أصلًا.

حساب قاعدة البيانات لا يملك CREATE DATABASE؛ نجح تشغيل سابق على schema منفصل، ثم جرى الانتقال إلى القاعدة الموجودة بناءً على طلب صاحبة المشروع. الخادم الحالي على 3109 جلسة اختبار مؤقتة؛ المنفذ الافتراضي في المصدر ما زال 3000. لا تُصدّر البيئة الحالية ولا تشارك نتائج الطلبات الخام لأنها قد تتضمن كلمات مرور وتوكنات. ملف البيئة في المستودع ما زال فارغًا من الأسرار وallow_test_writes=false.

## المتطلبات وتشغيل الخادم

1. افتح Terminal داخل المستودع. تحتاج Node.js وnpm وPostgreSQL، وحزم المشروع (`npm.cmd ci` إذا لم تكن مثبتة).
2. استخدم **قاعدة اختبار منفصلة قابلة للتخلص منها**. اضبط محليًا `.env`: `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `DB_DATABASE`, `JWT_SECRET`. يجب أن يكون JWT_SECRET عشوائيًا وطوله 32 محرفًا على الأقل. لا ترفعه إلى Git أو Postman.
3. يحتاج التشغيل الكامل حساب ADMIN مفعّلًا وكلمة مروره المعروفة. لا يوجد تسجيل عام أو HTTP لإنشاء أول ADMIN. اطلب من مسؤول قاعدة الاختبار تجهيز حساب بكلمة مرور محلية وArgon2id؛ لا تستخدم كلمات المرور الحقيقية. إعداد `.env.example` وحده لا يثبت توفر جميع إعدادات المصادقة المطلوبة.
4. يلزم وجود قرية ومصدر في قاعدة الاختبار؛ لا توجد واجهة لإنشاء المصادر ضمن الحزمة. اختر المعرّفات بالاستعلامات أدناه. المجموعة تنشئ أسماء وأصول أسماء جديدة فقط مرتبطة بهما.
5. شغّل:

```powershell
Set-Location 'C:\Users\Zain\OneDrive\Dokumente\Advanced-Software\Qaryati_Project'
npm.cmd run build
npm.cmd test -- --runInBand
npm.cmd run start:dev
```

المنفذ هو `process.env.PORT` أو **3000** افتراضيًا. لا يوجد `setGlobalPrefix`؛ المسارات نفسها تحمل `api/v1`. القيمة المعتادة لـbase_url هي `http://localhost:3000/api/v1` دون `/` أخيرة. `JWT_EXPIRES_IN` ليس مصدر المدة الفعلية هنا؛ الوحدة تثبت HS256 ومدة 900 ثانية.

**تنبيه تطبيقي:** AppModule يشغّل migrations تلقائيًا (`migrationsRun: true`) و`synchronize: false`. استخدم قاعدة الاختبار قبل بدء التشغيل. في فحصنا كانت الهجرات مطبقة وشغّلنا الاتصالات بوضع القراءة فقط. أزل PGOPTIONS الخاص بالقراءة فقط عند التشغيل الكامل على قاعدة الاختبار، وإلا ستفشل الكتابة والأقفال.

## الاستيراد إلى Postman Desktop أو Web

1. افتح Workspace الخاص باختبار المشروع واضغط **Import**.
2. اختر الملفين `postman/Qaryati_API_Tests.postman_collection.json` و`postman/Qaryati_Local.postman_environment.json` من المستودع، ثم أكّد الاستيراد.
3. من قائمة البيئة التي تظهر عندك الآن باسم **No Environment** اختر **Qaryati Local (private values only)**.
4. افتح إعدادات البيئة وأدخل القيم المحلية الموضحة أدناه. اترك كلمات المرور والتوكنات خاصة ومحلية؛ لا تشارك البيئة بعد تعبئتها. تعليم المتغير secret ليس ضمانًا لمنع تصديره.
5. في Postman Web يلزم Desktop Agent للوصول إلى localhost؛ أو استخدم تطبيق Desktop. التطبيق الحالي لا يضبط CORS في main.ts، لذلك تجنّب الاعتماد على Browser Agent للاتصال المحلي.
6. افتح المجموعة ثم **Run collection**، واختر كل الطلبات بترتيبها، iteration واحدة. في التشغيل الأول يمكنك إلغاء تحديد Expired JWT حتى تجهّز توكنًا منتهيًا حقيقيًا. لا تشغّل المجلدات بترتيب عشوائي.
7. راجع **Test Results** بعد الطلب أو تقرير Runner. `Scripts > After response` يعرض اختبارات الاستجابة؛ `Before request` يعرض متطلبات التشغيل والحماية.

## متغيرات البيئة

| المتغير | المطلوب |
|---|---|
| base_url | عنوان الخادم، يتضمن `/api/v1` |
| admin_email / admin_password | حساب ADMIN في قاعدة الاختبار، قيم محلية فقط |
| allow_test_writes | `false` افتراضيًا؛ غيّره إلى النص `true` بعد التأكد من قاعدة الاختبار |
| fixture_village_id / fixture_source_id | معرّفا قرية ومصدر موجودين في قاعدة الاختبار |
| nonexistent_record_id | عدد صحيح موجب غير موجود في أي من village_name وname_origin |
| nonexistent_user_id | عدد صحيح موجب غير موجود في app_user |
| expired_token | اختياري: JWT أصلي من الخادم نفسه بعد انقضاء 900 ثانية |
| invalid_token | نص غير صالح متعمد؛ ليس JWT حقيقيًا أو سرًا |
| admin_token / admin_id | يُحفظان تلقائيًا بعد نجاح دخول ADMIN |
| editor_*, verifier_*, viewer_*, disabled_*, managed_* | تُولّد بيانات اختبار عشوائية وتحفظ IDs والتوكنات تلقائيًا |
| run_tag | قيمة عشوائية جديدة عند طلب دخول ADMIN الأول |
| name_*_id / origin_*_id | IDs سجلات الاختبار الستة من استجابات الإنشاء |

طلب ADMIN الأول يمسح IDs وتوكنات حسابات الاختبار السابقة ويولّد كلمات مرور جديدة أثناء التشغيل. شغّل المجموعة من بدايتها لكل دورة. لا تعِد طلب تسجيل الدخول الأول وسط الدورة؛ سينشئ run_tag جديدًا. كل دورة ناجحة تضيف خمسة مستخدمين وستة سجلات مراجعة وسجلات تدقيق؛ المجموعة لا تحذفها ولا تعيد PENDING لسجلات موجودة. تخلّص من قاعدة الاختبار عبر إجراء مستقل يقرره صاحبها.

إعداد متغيرات بنفس الاسم على مستوى Global أوCollection قد يغيّر أولوية القيم؛ استخدم البيئة المرفقة وحدها لهذه الأسماء.

### اختيار بيانات المتطلبات دون تعديلها

نفّذ في psql أو أداة PostgreSQL بصلاحية قراءة فقط:

```sql
BEGIN READ ONLY;
SELECT id, name_ar FROM village ORDER BY id;
SELECT id, title FROM source ORDER BY id;
SELECT greatest(
  coalesce((SELECT max(id) FROM village_name), 0),
  coalesce((SELECT max(id) FROM name_origin), 0)
) + 1 AS nonexistent_record_id;
SELECT coalesce(max(id), 0) + 1 AS nonexistent_user_id FROM app_user;
COMMIT;
```

تحقق من أن هذه المعرّفات لا تزال غير موجودة قبل الاختبار إذا كان مستخدمون آخرون يكتبون إلى القاعدة. لا توجد IDs قاعدة بيانات مثبتة في المجموعة.

## المسارات والنتائج المتوقعة

| الطريقة والمسار بعد base_url | النتيجة |
|---|---|
| POST /auth/login | 200 مع access_token وtoken_type وexpires_in وuser؛ 401 لكلمة مرور خاطئة/حساب مفقود/معطّل؛ 400 للحقول الناقصة |
| GET /users | 200، مصفوفة مستخدمين، ADMIN فقط |
| POST /users | 201، مستخدم enabled=true دون passwordHash؛ 409 لتكرار email أوusername |
| GET /users/:id | 200 أو404 لمعرّف غير موجود |
| PATCH /users/:id/role | 200؛ 403 عند تعديل الدور الذاتي |
| PATCH /users/:id/status | 200 مع enabled؛ 403 عند تغيير حالة الحساب الذاتي، حتى تفعيله |
| GET /villages | 200 مع content وpage وsize وtotalElements وtotalPages |
| POST /villages/:villageId/names | 201، سجل PENDING؛ ADMIN أوEDITOR |
| POST /villages/:villageId/name-origins | 201، سجل PENDING؛ ADMIN أوEDITOR |
| PATCH /verification/village-names/:id/status | 200 لقرار VERIFIED أوDISPUTED أوREJECTED على PENDING |
| PATCH /verification/name-origins/:id/status | السلوك نفسه |

جميع المسارات المحمية: 401 دون JWT صالح أو عند تعطيل صاحبه؛ 403 لدور لا يملك الإذن. DTO غير صالح يعطي 400. إعادة مراجعة سجل غير PENDING تعطي 409؛ سجل مفقود يعطي 404. `status=PENDING` صالح كقيمة enum في DTO لكن الخدمة ترفضه كقرار مراجعة بـ400؛ ID غير موجب أو غير رقمي للمراجعة يعطي 400.

الخطأ يتضمن statusCode وcode وmessage وrequestId وtimestamp وpath؛ أخطاء DTO تتضمن fieldErrors. عند دخول ناجح تتفحص المجموعة بنية JWT وHS256 وsub وrole ومدة 900 ثانية، ولا تدّعي أن فك payload يثبت التوقيع. الخادم هو الذي يتحقق من التوقيع. Guard يعيد تحميل الدور والتفعيل من قاعدة البيانات في كل طلب، فلا يعتمد على role القديم داخل JWT.

## مصفوفة الصلاحيات

| العملية | ADMIN | EDITOR | VERIFIER | VIEWER |
|---|---|---|---|---|
| قراءة القرى والأسماء وأصولها | نعم | نعم | نعم | نعم |
| إنشاء وتعديل القرى والأسماء وأصولها | نعم | نعم | لا | لا |
| حذف قرية أو اسم قرية | نعم | لا | لا | لا |
| إدارة المستخدمين | نعم | لا | لا | لا |
| مراجعة الأسماء والأصول | نعم | لا | نعم | لا |

المصفوفة تصف Controllers الفعلية؛ المجموعة لا تختبر كل عمليات CRUD أوالحذف الخاصة بزملاء الفريق. تثبت القراءة للأدوار الأربعة، وتستخدم EDITOR لإنشاء سجلات الاختبار وVERIFIER وADMIN للمراجعة، وتختبر 403 لإدارة المستخدمين والمراجعة. لا يوجد DELETE لأصل الاسم في Controller الحالي.

## التحقق من Audit Logging

لا يوجد audit HTTP endpoint؛ المجلد خالٍ من الطلبات عمدًا. يُنشأ audit داخل المعاملة نفسها لتغيير الدور والحالة والمراجعة. فشل حفظ التدقيق يُفشل المعاملة. تسجيل الدخول، محاولات الدخول الفاشلة، وإنشاء المستخدم لا تستدعي AuditService حاليًا رغم وجود قيم CREATE وLOGIN_FAILED في enum. `request_id` قد يكون NULL؛ الاستدعاءات الحالية لا تمرره.

قبل التشغيل احتفظ بوقت البداية من `SELECT now();` وعدد سجلات كل كيان مستهدف. بعد التشغيل انسخ IDs من البيئة إلى متغيرات psql التالية. `\prompt` يطلب قيمة دون تضمينها في المستودع:

```sql
\prompt 'managed_id: ' target_user_id
\prompt 'admin_id: ' actor_admin_id
\prompt 'name_verified_id (كرر لكل سجل من الستة): ' reviewed_id
\prompt 'VillageName أو NameOrigin: ' reviewed_type
BEGIN READ ONLY;
SELECT id, user_id, entity_type, entity_id, action,
       old_value, new_value, created_at, request_id
FROM audit_log
WHERE (entity_type = 'AppUser' AND entity_id = :'target_user_id'::bigint)
   OR (entity_type = :'reviewed_type' AND entity_id = :'reviewed_id'::bigint)
ORDER BY id;

SELECT action = 'UPDATE' AS correct_action,
       user_id = :'actor_admin_id'::bigint AS correct_actor,
       old_value, new_value, created_at
FROM audit_log
WHERE entity_type = 'AppUser' AND entity_id = :'target_user_id'::bigint
ORDER BY id;
COMMIT;
```

تحقّق يدويًا من الآتي مع سجل كل طلب ووقته:

| العملية | entity_type | action | old_value | new_value والفاعل |
|---|---|---|---|---|
| تغيير الدور | AppUser | UPDATE | role=VIEWER | role=EDITOR، user_id=admin_id |
| التعطيل | AppUser | UPDATE | enabled=true | enabled=false، ADMIN |
| التفعيل | AppUser | UPDATE | enabled=false | enabled=true، ADMIN |
| المراجعة VERIFIED | VillageName أوNameOrigin | VERIFY | dataStatus=PENDING | dataStatus=VERIFIED، verifiedBy=verifier_id |
| المراجعة DISPUTED | VillageName أوNameOrigin | VERIFY | dataStatus=PENDING | dataStatus=DISPUTED، verifiedBy=admin_id |
| المراجعة REJECTED | VillageName أوNameOrigin | REJECT | dataStatus=PENDING | dataStatus=REJECTED، verifiedBy=verifier_id |

لكل سجل مراجعة يجب أن يطابق user_id قيمة verifiedBy، وأن يطابق new_value.verifiedAt الحقل verified_at في جدول الكيان، وأن يكون created_at ضمن وقت الاختبار. تأكد أن old_value وnew_value لا يحتويان كلمات مرور أوتوكنات. سجل المستخدم managed يتوقع له ثلاثة أحداث UPDATE في دورة ناجحة، وسجل DISABLED حدث تعطيل إضافي. لكل سجل مراجعة جديد حدث واحد. قارن العدد قبل وبعد محاولات 400/401/403/404/409: لا ينبغي أن تنتج أحداث نجاح. نُفّذت هذه الفحوص للعمليات الجديدة: 20 سجل تدقيق من التشغيلين الناجحين؛ تطابقت القيم القديمة والجديدة وقرارات المراجعة والفاعل والتوقيت. الاستعلامات أعلاه تبقى وسيلة لإعادة التحقق.

## إعادة التشغيل وتصدير النتائج

التشغيل الكامل باستخدام Newman، بعد تجهيز القيم محليًا على قاعدة الاختبار:

```powershell
npm.cmd exec --yes --package=newman@6.2.3 -- newman run postman/Qaryati_API_Tests.postman_collection.json -e C:/private/Qaryati_Local.private.json --reporters cli,json,junit --reporter-json-export C:/private/qaryati-results.json --reporter-junit-export C:/private/qaryati-results.xml
```

`C:/private/...` أمثلة لمسارات محلية تختارها وتجهزها بنفسك. لا تضع كلمات مرور في command-line أوترفع البيئة الخاصة. تقارير Newman قد تتضمن Authorization وكلمات المرور في الطلبات؛ راجعها ونقّحها قبل المشاركة. يفضّل مشاركة ملخص الأعداد والنتائج بعد حذف الأسرار. استخدم Runner لمراجعة النتائج، ويمكن تصدير run إذا كان خيار التصدير متاحًا في نسختك.

لإعادة الجزء الآمن الذي نُفّذ، أنشئ نسخة مؤقتة من المجموعة بهذه الطلبات فقط، مع الاحتفاظ بـevents؛ يمكن تشغيل أوامر PowerShell الآتية من جذر المستودع:

```powershell
$source = Get-Content postman/Qaryati_API_Tests.postman_collection.json -Raw | ConvertFrom-Json
$names = @('Nonexistent account', 'Missing credentials DTO', 'Invalid JWT', 'Request without token', 'Unauthorized user creation', 'Unauthenticated review village-names', 'Unauthenticated review name-origins')
foreach ($folder in $source.item) { $folder.item = @($folder.item | Where-Object { $_.name -in $names }) }
$source.item = @($source.item | Where-Object { $_.item.Count -gt 0 })
$smokePath = Join-Path $env:TEMP 'Qaryati-smoke.postman_collection.json'
$source | ConvertTo-Json -Depth 100 | Set-Content $smokePath -Encoding utf8
# أدخل ID غير موجود من استعلام القراءة السابق، ولا تكتب قيمة ثابتة من جهاز آخر.
$absentRecord = Read-Host 'nonexistent_record_id'
npm.cmd exec --yes --package=newman@6.2.3 -- newman run $smokePath -e postman/Qaryati_Local.postman_environment.json --env-var base_url=http://localhost:3000/api/v1 --env-var "nonexistent_record_id=$absentRecord"
```

غيّر عنوان الخادم إلى 3107 فقط إذا شغّلته على ذلك المنفذ. هذا الجزء لا يحتاج كلمات مرور ولا يكتب بيانات. لا تساوي بين اجتيازه واجتياز المجموعة الكاملة.

## Git والمراجعة

توثيق واختبارات Diala Bakeer. إصلاحات الكود محفوظة على feature/diala-auth-users-verification، وتتضمنها أيضًا نسخة feature/diala-postman-api-tests حتى تُشغّل المجموعة ضد الكود المصحح. فرع Postman يحتوي المجموعة وتوثيق النتائج. لا تُرفع البيئة الخاصة أو الأسرار. لم يُنفّذ merge مع main ضمن هذا التحديث.
