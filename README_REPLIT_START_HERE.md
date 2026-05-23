# Nitro Quote Pro — Replit Ready

## How to run on Replit

1. Create a new Replit project.
2. Import/upload this ZIP.
3. Open **Secrets / Environment Variables** and add at minimum:
   - `DATABASE_URL`
   - `SESSION_SECRET`
4. Run:
   ```bash
   npm install
   npm run db:push
   npm run dev
   ```

The app runs on port `5000`.

## Important

This app requires Postgres. Without `DATABASE_URL`, the backend will fail at startup.

If you use Replit's built-in database/Postgres, copy the connection string into `DATABASE_URL`.

## Main commands

```bash
npm run dev       # development
npm run build     # production build
npm run start     # run production build
npm run check     # TypeScript check
npm run db:push   # push Drizzle schema to database
```

## Files added for Replit

- `.replit`
- `replit.nix`
- `.env.example`
- `script/build.ts`
- `README_REPLIT_START_HERE.md`
- empty `uploads/` and `migrations/` folders
