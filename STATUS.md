# حالة مشروع سيد العطار

## ترتيب الملفات
- [x] نقل Worker إلى src/worker.js.
- [x] نقل صفحات المتجر ولوحة الإدارة وحساب العميل إلى public/.
- [x] نقل SQL إلى migrations/.
- [x] وضع الاختبارات في tests/.
- [x] ضبط package scripts لتطابق المسارات الجديدة.
- [x] إضافة فحص تلقائي عبر GitHub Actions.

## ما لم يتم بعد
- [ ] وضع معرف D1 الفعلي في wrangler.toml.
- [ ] وضع معرف KV الفعلي في wrangler.toml.
- [ ] إضافة Secret باسم ADMIN_PASSWORD على Cloudflare.
- [ ] تطبيق migrations على D1 الحقيقية.
- [ ] نشر Worker واختبار الموقع الحي.

## تنبيه
وجود الملفات في GitHub لا يعني أن الموقع منشور. لا توجد في هذا المستودع بيانات دخول أو معرفات موارد Cloudflare فعلية؛ لا تضع الأسرار داخل GitHub.
