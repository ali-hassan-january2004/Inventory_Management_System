# Inventory Management System

Web application for one software-house office. Requirements live in [docs/SRS.md](docs/SRS.md).

## Local app

```bash
npm install
npm run dev
```

- Web app: http://localhost:5173
- API health: http://localhost:4000/api/v1/health

`npm run build` then `npm start` serves the API and the built web app on port 4000.

Copy `.env.example` to `.env` for local configuration. The example credentials are for
local development only. Do not commit `.env` or put real secrets in it.

Start local PostgreSQL with `docker compose up -d db`. Stop it with
`docker compose down`; add `-v` only when you intend to remove the local database data.

After configuring `DATABASE_URL` and `DIRECT_URL` in `.env`, apply development
migrations with `npm run db:migrate`. Use `npm run db:deploy` for an existing
migration set and `npm run db:seed` to seed the built-in roles. To bootstrap the
first Super Admin, set `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` before seeding;
that account must change its password on first sign in. Configure a random
`SESSION_SECRET` of at least 32 characters for authenticated sessions.
Database integration tests use `IMS_TEST_DATABASE_URL` and should point to a
disposable test database. Authentication and master-data tests create fixtures
that are retained because audit history is immutable.

Item photos are uploaded to Cloudinary as authenticated assets. Set
`CLOUDINARY_URL` in `.env` to enable uploads; the application stores the asset
identifier and returns short lived signed photo URLs to authorized users.

## Project checks

```bash
npm run lint
npm run format:check
npm run typecheck
npm test
npm run build
```
