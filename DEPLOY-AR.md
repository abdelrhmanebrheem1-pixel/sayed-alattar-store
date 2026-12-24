# نشر سيد العطار على GitHub ثم Cloudflare

1. ارفع مجلد المشروع كاملًا إلى مستودع GitHub.
2. في Cloudflare أنشئ D1 باسم `sayyid-alattar-store` وKV namespace باسم `IMAGES`.
3. انسخ معرف D1 ومعرف KV إلى `wrangler.toml` بدل `REPLACE_WITH_...`.
4. اربط المستودع بـ Cloudflare Workers أو استخدم Wrangler من بيئة Node.
5. أنشئ Secret باسم `ADMIN_PASSWORD` بكلمة مرور قوية.
6. شغّل ترحيلات D1 مرة واحدة ثم انشر Worker.
7. بعد نجاح النشر اختبر المتجر ولوحة الإدارة قبل استقبال طلبات العملاء.

التفاصيل والأوامر الكاملة في `README.md`.
