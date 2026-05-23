# Nitro Quote Pro / Broker CRM Extract

I separated the Nitro Quote Pro-style CRM/quote components from the larger AutoBooker-Hub export.

## Main entry points

- `public/quote-form.html`
- `public/quote-form-landing.html`
- `client/src/pages/internal/leads-crm.tsx`
- `client/src/pages/internal/crm-dashboard.tsx`
- `client/src/pages/internal/agent-quote.tsx`
- `client/src/pages/internal/orders-page.tsx`
- `server/webhookHandlers.ts`
- `server/crmService.ts`
- `server/crmFieldMapping.ts`
- `server/crmRetry.ts`
- `shared/schema.ts`

## Before running

1. Rename/check `package.json` is present. I copied it from the original `pkg.json`.
2. Install packages:
   `npm install`
3. Add your `.env` values manually. I did not create secrets.
4. Run:
   `npm run dev`

## Important

This is not guaranteed to run instantly because the original project had shared backend routes and schema across multiple products. I preserved the needed supporting files so you can trim safely without losing code.
