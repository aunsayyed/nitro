# Nitro Quote Pro - Clean Separate Repo

This repo is separated from the original AutoBooker/Haul.VIN mixed project.

It contains only the Nitro Quote Pro / broker CRM front-end routes and the backend files needed to run the Node + Express + Vite + Drizzle app.

## Run locally / Replit

1. Install dependencies:
```bash
npm install
```

2. Add environment variables in `.env` or Replit Secrets:
```env
DATABASE_URL=postgresql://...
SESSION_SECRET=change-me
```

3. Start dev server:
```bash
npm run dev
```

## Render

Runtime: Node

Build command:
```bash
npm install && npm run build
```

Start command:
```bash
npm start
```

Root Directory should be blank if this repo is uploaded directly with `package.json` at the top level.

## What was removed from the client router

Haul.VIN landing pages, HLA admin, carrier TMS, dealer portal, public marketing pages, mobile app folders, old exports, PDFs, screenshots, and attached assets were removed from the client entry point.
