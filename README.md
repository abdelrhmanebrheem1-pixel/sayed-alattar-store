# متجر سيد العطار

متجر إلكتروني عربي RTL مبني على Cloudflare Workers + D1 + KV فقط. لا يستخدم Supabase أو Firebase أو R2.

## مكونات المشروع
- واجهة المتجر: `public/index.html`
- لوحة الإدارة: `public/admin.html`
- حساب العميل: `public/account.html`
- تفاصيل المنتج: `public/product.html`
- ملفات الواجهة وPWA: داخل `public/`
- API: `src/worker.js`
- ترحيلات قاعدة البيانات: `migrations/`
- الاختبارات: `tests/`

## متطلبات Cloudflare
Bindings المطلوبة:
- D1 باسم binding هو `DB`.
- KV باسم binding هو `IMAGES`.
- Assets باسم binding هو `ASSETS` (مُعرّف في wrangler.toml).

Secret مطلوب:
- `ADMIN_PASSWORD`: كلمة مرور قوية للوحة الإدارة.

## إعداد النشر
1. أنشئ D1 جديدة مخصصة لهذا المتجر في حساب Cloudflare الذي سيستضيفه.
2. أنشئ KV namespace جديدة مخصصة للصور ومحددات المحاولات.
3. ضع معرف D1 وKV الفعليين في `wrangler.toml` بدل قيم `REPLACE_WITH_...`.
4. تأكد أن أسماء الـbindings مطابقة تمامًا: DB وIMAGES وASSETS.
5. أضف Secret باسم `ADMIN_PASSWORD` من إعدادات Worker.
6. طبّق ملفات migrations بالترتيب ثم انشر Worker.
7. اختبر تسجيل الدخول والطلب والمخزون ورفع الصور قبل استقبال طلبات العملاء.

## أوامر التطوير والاختبار
```bash
npm install
npm run check
npm test
npm run dev
```

## عناوين الموقع بعد النشر
- المتجر: `/`
- لوحة الإدارة: `/admin.html`
- حساب العميل: `/account.html`
- صفحة المنتج: `/product.html?id=PRODUCT_ID`

## ملاحظات مهمة
- لا توجد منتجات تجريبية مضافة تلقائيًا.
- الصور محفوظة في KV، وليس R2.
- لا توجد بوابة دفع إلكتروني مدمجة؛ طرق الدفع التي تظهر للعميل تُدار من لوحة الإدارة.
- لا تعِد إنشاء قاعدة البيانات أو KV عند تحديث الكود.
- لا تنشر قبل استبدال المعرفات البديلة وإضافة Secret الإدارة.
