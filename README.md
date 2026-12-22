# Express + Prisma + PostgreSQL — Auth Template

A minimal, reusable **authentication/authorization-only** template, based on the
Natours project (`D:\backend express\natours`) with **MongoDB/Mongoose replaced
by PostgreSQL via Prisma**. It contains just the `User` model and the auth flow
— no tours, reviews, or other example features. Add your own models/routes
per project on top of it.

## Quick start

```powershell
cd "D:\backend projects\express-prisma-template"
Copy-Item .env.example .env        # then set a real JWT_SECRET (see .env.example)
npm install                          # also runs `prisma generate` (postinstall)
docker compose up -d db              # local PostgreSQL 16 on :5432 (needs Docker Desktop)
npm run db:migrate                   # creates the users table from prisma/schema.prisma
npm run db:seed                      # admin@example.com / Admin123!
npm run dev                          # http://localhost:3000
```

No Docker? Point `DATABASE_URL` in `.env` at any PostgreSQL (local install,
Neon, Supabase, …) and skip the compose step.

Generate a JWT secret:

```powershell
node --input-type=module -e "import crypto from 'node:crypto'; console.log(crypto.randomBytes(64).toString('hex'))"
```

## Using this as a template for a new project

1. Copy this folder, rename it, delete `node_modules`.
2. `npm install`, create `.env` from `.env.example`.
3. Add your models to `prisma/schema.prisma` (keep the patterns:
   `@id @default(cuid())`, `@unique`, timestamps, `@@map("table_name")`).
4. `npm run db:migrate -- --name init`, then adapt `prisma/seed.js`.
5. Add controllers/routes per model and mount them in `app.js`.
   Protect them with `authController.protect` / `authController.restrictTo(...)`.

## Structure

```
app.js                  Express setup (morgan in dev, JSON, routes, 404 + error handler)
server.js               Env validation, DB connect, listen, shutdown on errors
config/env.js           Loads .env; validateEnv() fails fast on missing DATABASE_URL/JWT_SECRET
config/prisma.js        Singleton PrismaClient
prisma/schema.prisma    User model only (+ Role enum)
prisma/seed.js          Seeds one admin user (idempotent)
controllers/            authController, userController, errorController
routes/                 userRoutes
utils/                  AppError, catchAsync, authUtils (token/hashing/reset-token helpers), email
tests/                  node:test — DB-free HTTP tests
docker-compose.yml      Local PostgreSQL
.env.example            Every env var, documented (copy to .env, never commit .env)
```

## Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `NODE_ENV` | no (`development`) | `development` = verbose errors + morgan; `production` = generic 500s |
| `PORT` | no (`3000`) | HTTP port |
| `DATABASE_URL` | **yes** | `postgresql://user:pass@host:5432/db?schema=public` |
| `DIRECT_URL` | no | Direct (non-pooled) URL for migrations if `DATABASE_URL` is pooled |
| `JWT_SECRET` | **yes** (≥32 chars) | Token signing secret |
| `JWT_EXPIRES_IN` | no (`30d`) | e.g. `7d`, `12h` |
| `EMAIL_HOST/PORT/USERNAME/PASSWORD/FROM` | only for forgot-password | SMTP (Mailtrap sandbox by default) |
| `SEED_ADMIN_PASSWORD` | no | Password for the seeded admin (default `Admin123!` — change it) |

## API (base: `/api/v1/users`)

| Method | Route | Auth | Notes |
|---|---|---|---|
| POST | `/signup` | public | `{name,email,password,confirmPassword}` → `{token,user}`. Role cannot be set here |
| POST | `/login` | public | → `{token,user}` |
| POST | `/forgotPassword` | public | Emails a reset link (token valid 10 min) |
| PATCH | `/resetPassword/:token` | public | `{password,confirmPassword}` |
| PATCH | `/updatePassword` | Bearer | `{currentPassword,password,confirmPassword}` |
| GET / PATCH / DELETE | `/me`, `/updateMe`, `/deleteMe` | Bearer | Self-service; delete is a soft-delete (`active=false`) |
| GET / POST | `/` | Bearer + **admin** | List users / create user (admin may set `role`) |
| GET / PATCH / DELETE | `/:id` | Bearer + **admin** | Demonstrates `restrictTo('admin')` |

Roles: `user`, `guide`, `lead_guide`, `admin` (DB value `lead-guide`).
Errors are always `{ status: 'fail'|'error', message }` (dev also adds `stack`).

## MongoDB → Prisma changes vs. the original Natours

| Natours (Mongoose) | This template (Prisma) |
|---|---|
| `models/userModel.js` schema + pre-save bcrypt hook + instance methods | `prisma/schema.prisma` + hashing/helpers in `utils/authUtils.js` (only `passwordHash` is stored) |
| ObjectIds | String `cuid()` ids |
| `User.create/findOne/findById` | `prisma.user.create/findUnique/findMany/update/delete` |
| CastError / code 11000 / ValidationError handling | Prisma `P2002` (unique) / `P2025` (not found) / validation error mapping in `errorController` |
| `config.env` custom file | Standard `.env` + `.env.example`, validated at startup |

Fixed while migrating (present in the original): empty `resetPassword`
handler, the ~95-year password-reset expiry, login's stray `await` on
`req.body`, signup allowing self-assigned `role`, and logging request headers
(incl. the Authorization token) on every request.

## Scripts

`npm run dev|start|start:prod` · `npm test` · `npm run lint|lint:fix|format`
`npm run db:migrate|db:push|db:seed|db:studio|db:reset|db:validate|db:format`

## Notes

- **Prisma is pinned to 6.x**: Prisma 7 moved `url` out of the schema and
  requires a driver adapter; 6.x keeps `env("DATABASE_URL")`.
- **ES Modules (`import`/`export`, `"type": "module"`)** — the modern Node standard. The original Natours project used CommonJS (`require`/`module.exports`); new projects should use ESM. Relative imports therefore include the `.js` extension, which Node's ESM loader requires.
- `docker-compose.yml` is only for local PostgreSQL; delete it if you host the DB elsewhere.

> Security: never reuse secrets from another project. The original Natours
> `config.env` contained live credentials in plain text — rotate those.
