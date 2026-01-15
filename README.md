# treat_logs — Odoo test log error extractor (React + Vite)

This is a small React app that takes an Odoo test run log (paste or upload `.txt`) and extracts only the **error blocks**, similar to `/home/tva/Projects/Tools/personal/lib/odoo_test_errors.sh`.

## Run locally

```bash
npm install
npm run dev
```

## What counts as an “error block” (same spirit as the script)

- A block **starts** on a timestamped Odoo log line with level **`ERROR`**
- A block **ends** on the next timestamped Odoo log line with level **`INFO`**
- Loggers **excluded** (like the script): `odoo.modules.loading`, `odoo.tests.result`

