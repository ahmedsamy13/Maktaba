# Express + Prisma + PostgreSQL — Auth Template

A minimal, reusable **authentication/authorization-only** template, based on the
Natours project (`D:\backend express\natours`) with **MongoDB/Mongoose replaced
by PostgreSQL via Prisma**. It contains just the `User` model and the auth flow
— no tours, reviews, or other example features. Add your own models/routes
per project on top of it.

## Quick start

Prerequisites: Node >=18, npm, and a PostgreSQL database (a local install or
a hosted one such as Neon/Supabase — this template does not include Docker).

```powershell
cd "D:\backend projects\express-prisma-template"
# create .env manually with the variables from "Environment variables" below,
# then set a real JWT_SECRET (see below)
npm install                          # also runs `prisma generate` (postinstall)
npm run db:migrate -- --name init    # creates the users table (the database itself must already exist)
npm run db:seed                      # admin@example.com / Admin123!
npm run dev                          # http://localhost:3000
```

Generate a JWT secret:

```powershell
node --input-type=module -e "import crypto from 'node:crypto'; console.log(crypto.randomBytes(64).toString('hex'))"
```

## Using this as a template for a new project

1. Copy this folder, rename it, delete `node_modules`.
2. `npm install`, then create `.env` manually (see "Environment variables").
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
.env                    Local secrets only (create manually, gitignored — never commit)
```

## Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `NODE_ENV` | no (`development`) | `development` = verbose errors + morgan; `production` = generic 500s |
| `PORT` | no (`3000`) | HTTP port |
| `DATABASE_URL` | **yes** | `postgresql://user:pass@host:5432/db?schema=public` — the database must already exist (Prisma migrations create tables, not the database) |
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
| `config.env` custom file | Standard `.env` (create manually from the env table), validated at startup |

Fixed while migrating (present in the original): empty `resetPassword`
handler, the ~95-year password-reset expiry, login's stray `await` on
`req.body`, signup allowing self-assigned `role`, and logging request headers
(incl. the Authorization token) on every request.

## Launching, and adding a feature — ordered steps

Do these in order. Do not skip ahead: env vars and the database come before
code, and the schema/migration come before controllers.

### A. Launch the project as-is

1. **Prerequisites:** Node >=18 (`node -v`), npm, PostgreSQL (local install or
   hosted — no Docker).
2. **Clone/copy** the project to a new folder name, delete its `node_modules/`.
3. **Create `.env`** in the project root (real values only in this file):
   ```ini
   NODE_ENV=development
   PORT=3000
   DATABASE_URL="postgresql://postgres:postgres@localhost:5432/express_template?schema=public"
   JWT_SECRET=<generate below, min 32 chars>
   JWT_EXPIRES_IN=30d
   EMAIL_HOST=sandbox.smtp.mailtrap.io
   EMAIL_PORT=587
   EMAIL_USERNAME=
   EMAIL_PASSWORD=
   EMAIL_FROM="Template <no-reply@example.com>"
   ```
   Generate `JWT_SECRET` with:
   `node --input-type=module -e "import crypto from 'node:crypto'; console.log(crypto.randomBytes(64).toString('hex'))"`
   Never commit `.env` (already in `.gitignore` — verify with `git status`).
4. **Create the database** named in `DATABASE_URL` if it doesn't exist yet
   (local PostgreSQL: `CREATE DATABASE express_template;` in psql; hosted
   providers usually create it for you). Migrations create tables, not the DB.
5. **Install:** `npm install` (postinstall runs `prisma generate`).
6. **Create tables:** `npm run db:migrate -- --name init`
   (first run creates `prisma/migrations/`).
   If `DATABASE_URL` is a pooled connection, first uncomment
   `directUrl = env("DIRECT_URL")` in `prisma/schema.prisma` and add
   `DIRECT_URL` to `.env`.
7. **Seed:** `npm run db:seed` → `admin@example.com` / `Admin123!`
   (or your `SEED_ADMIN_PASSWORD`). Change it before real use.
8. **Quality gate:** `npm run lint` (0 errors), then `npm test`.
9. **Run:** `npm run dev`. Startup must print `DB connection successful` —
   if not, fix `DATABASE_URL`/the database first.
10. **Smoke-test in order:** signup → login (save the `token`) →
    `GET /api/v1/users/me` with `Authorization: Bearer <token>` →
    login as the seeded admin → `GET /api/v1/users`.
11. **Production:** real secrets + `NODE_ENV=production`, run
    `npm run db:deploy` (never `db:migrate`/`db:push` on production), then
    `npm run start:prod`. There is no build step.

### B. Before adding any new feature

1. **Write the contract first:** endpoints (method + path), who may call them
   (public / Bearer / which roles), request body, expected responses/errors.
2. **Env vars first** (only if the feature needs any): add the variable to
   `config/env.js` (`config` object, plus `validateEnv()` if required) →
   add the real value to `.env` → document it in the env table above.
   New features should not read `process.env` directly elsewhere.
3. **Database model second** (only if the feature needs new data):
   edit `prisma/schema.prisma` keeping the house patterns
   (`id String @id @default(cuid())`, `createdAt`/`updatedAt` timestamps,
   `@unique`, `@relation(...)`, `@@map("table_name")`, indexes on filtered
   columns) → `npm run db:format` → `npm run db:validate` →
   `npm run db:migrate -- --name <feature_name>` →
   update `prisma/seed.js` only if seed data is needed (idempotent upserts).
   Never hand-edit an applied migration; never `db:push`/`db:reset` a
   database with real data.
4. **Dependencies third** (only if needed): `npm install <pkg>`, imported as ESM.
5. **Controller fourth:** new file in `controllers/`, house style:
   wrap handlers in `catchAsync`, use `AppError` for expected errors, use the
   singleton `prisma` from `config/prisma.js`, validate all input *before* DB
   calls, never trust role/ownership fields from the request body, strip
   secrets (hashes/tokens) from responses via `select`. Prisma errors
   `P2002/P2025/P2003` are already mapped in `errorController` — reuse them.
6. **Routes fifth:** new file in `routes/` (or extend an existing router):
   literal paths (`/me`) **before** `/:id`; guards in order public →
   `protect` → `restrictTo(...)` → ownership check in the handler; mount new
   top-level routers in `app.js` under `/api/v1/...`, keeping the 404
   catch-all and `errorController` registered **last**.
7. **Tests sixth:** extend `tests/` in the existing `node:test` style.
   The current suite is deliberately DB-free; DB-backed tests need a separate
   test database — decide that explicitly.
8. **Verify, in order:** `npm run lint` → `npm test` → `npm run db:migrate`
   (if the schema changed) → `npm run dev` → smoke-test every new endpoint,
   including 401 (no token) and 403 (wrong role) cases.
9. **Docs and commit last:** update the endpoint/env tables above, check
   `git status` (`.env` must never be staged), commit, push.

### Exact copy-paste walkthrough (Windows / PowerShell, no Docker)

Follow these literally, top to bottom. Commands are PowerShell.

#### A-detail. Launch the project

**A1. Check Node exists and is new enough**

```powershell
node -v   # must print v18 or higher, e.g. v22.x
npm -v
```

If this fails, install the LTS version from https://nodejs.org, close and
reopen PowerShell, then run the two checks again.

**A2. Prepare PostgreSQL — pick ONE option**

- *Local install (no Docker):* download PostgreSQL for Windows from
  https://www.postgresql.org/download/windows/ and install it. During setup:
  port `5432` (default), and **remember the password you set for user
  `postgres`** — you will type it into `DATABASE_URL` in step A4.
  Verify the service is running:

  ```powershell
  Get-Service postgresql*
  ```

- *Hosted (e.g. Neon/Supabase):* create a project there and copy its
  connection string. Skip the local install. (If the URL is a *pooled*
  connection, also add `DIRECT_URL` and uncomment `directUrl` in
  `prisma/schema.prisma`, step A6 note.)

**A3. Get the project and enter it**

```powershell
git clone https://github.com/ahmedsamy13/will-change-later.git my-new-project
cd my-new-project
Remove-Item -Recurse -Force node_modules -ErrorAction SilentlyContinue
```

(Cloning a *copy* you copied by hand also works — just `cd` into that folder
and delete its `node_modules`.)

**A4. Create the database** named in your `DATABASE_URL` (migrations create
tables, never the database itself). Local example — adjust the version
folder (`16`, `17`, …) to what you installed:

```powershell
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -c "CREATE DATABASE express_template;"
```

It asks for the postgres password from A2. `CREATE DATABASE` = success.
Hosted PostgreSQL usually already has the database — skip this.

**A5. Create `.env` and generate the JWT secret**

Generate a secret first and copy the output:

```powershell
node --input-type=module -e "import crypto from 'node:crypto'; console.log(crypto.randomBytes(64).toString('hex'))"
```

Then create the file and paste this in — replace `<the long hex string>`
with the secret you just generated, and `<your-postgres-password>` if your
password is not literally `postgres`:

```powershell
notepad .env
```

```ini
NODE_ENV=development
PORT=3000
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/express_template?schema=public"
JWT_SECRET=<the long hex string from above>
JWT_EXPIRES_IN=30d
EMAIL_HOST=sandbox.smtp.mailtrap.io
EMAIL_PORT=587
EMAIL_USERNAME=
EMAIL_PASSWORD=
EMAIL_FROM="Template <no-reply@example.com>"
```

Save and close Notepad. `.env` is in `.gitignore` — confirm later with
`git status` that it never appears as a file to commit.

**A6. Install dependencies**

```powershell
npm install
```

Expected: packages install and the `postinstall` hook prints
`Generated Prisma Client`. If this step errors, stop and fix it before
continuing.

**A7. Create the tables (first migration)**

```powershell
npm run db:migrate -- --name init
```

Expected: a `prisma/migrations/<timestamp>_init/` folder appears and Prisma
reports the database is in sync. Wrong-password/network errors here mean
A2/A4/A5 values don't match — fix `DATABASE_URL`, don't retry blindly.

**A8. Seed the admin user**

```powershell
npm run db:seed
```

Expected output: `Seeded admin user: admin@example.com ...`
(Password is `Admin123!` unless you set `SEED_ADMIN_PASSWORD` in `.env`.)

**A9. Quality gate (must pass before running)**

```powershell
npm run lint
npm test
```

Expected: lint `0 errors` (console warnings in `server.js`/`seed.js` are
OK); tests show `# pass 6, # fail 0`.

**A10. Start the server**

```powershell
npm run dev
```

Expected lines:

```
DB connection successful (PostgreSQL via Prisma)
Server running in development mode on port 3000
```

If you see `DB connection error`, stop: the server is telling you the
database is unreachable — go back to A2/A4/A5. Leave this terminal running
(the server lives here) and open a **second** PowerShell window for A11.

**A11. Smoke-test the API (in the second PowerShell window)**

Signup, keep the token, then call a protected route:

```powershell
$body = @{ name = "Test User"; email = "test@example.com"; password = "Password123"; confirmPassword = "Password123" } | ConvertTo-Json
$signup = Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/v1/users/signup" -ContentType "application/json" -Body $body
$token = $signup.token
Invoke-RestMethod -Uri "http://localhost:3000/api/v1/users/me" -Headers @{ Authorization = "Bearer $token" }
```

Expected: signup returns `{ status: "success", token: "<long string>", data: { user: ... } }`
and `/me` returns your new user. Then try the admin route — first without a
token (must fail 401), then as the seeded admin (must succeed):

```powershell
try { Invoke-RestMethod -Uri "http://localhost:3000/api/v1/users" } catch { "expected failure, status: $([int]$_.Exception.Response.StatusCode)" }

$adminBody = @{ email = "admin@example.com"; password = "Admin123!" } | ConvertTo-Json
$admin = Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/v1/users/login" -ContentType "application/json" -Body $adminBody
Invoke-RestMethod -Uri "http://localhost:3000/api/v1/users" -Headers @{ Authorization = "Bearer $($admin.token)" }
```

**A12. Stop / production**

Stop dev with `Ctrl+C` in the server terminal. For production later: set
`NODE_ENV=production` and real secrets in `.env`, run
`npm run db:deploy`, then `npm run start:prod`. There is no build step.

*Common failures:* `Missing/invalid environment variables` → `.env` missing
or `JWT_SECRET` too short (A5) · `Authentication failed` / `P1001` →
`DATABASE_URL` password/port wrong or Postgres not running (A2/A4) ·
`EADDRINUSE` → `PORT` already taken, change `PORT` in `.env`.

#### B-detail. Add a new feature — worked example (a `Post` resource)

Do B1–B9 in order. Example contract: `POST /api/v1/posts` (logged-in users
only), `GET /api/v1/posts` (public), `GET /api/v1/posts/:id` (public).

**B1. Write the contract down** (endpoints, auth per endpoint, request body,
responses) — one short table in your notes/PR description. Everything below
implements exactly that table, nothing more.

**B2. Env vars (only if needed).** Example: a `MAX_POSTS_PER_USER` limit →
add `maxPostsPerUser: Number(process.env.MAX_POSTS_PER_USER) || 100` to the
`config` object in `config/env.js`, add it to `validateEnv()` only if it is
*required*, put a real value in `.env`, and add a row to the env table above.

**B3. Schema.** Append to `prisma/schema.prisma` (and add `posts Post[]`
inside `model User` so the relation is complete):

```prisma
model Post {
  id        String   @id @default(cuid())
  title     String
  content   String
  authorId  String
  author    User     @relation(fields: [authorId], references: [id], onDelete: Cascade)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@index([createdAt])
  @@map("posts")
}
```

Then, in order:

```powershell
npm run db:format
npm run db:validate
npm run db:migrate -- --name add_posts
```

Expected: new migration folder `add_posts`, `posts` table created.
Update `prisma/seed.js` with an upsert only if you need sample posts.

**B4. Controller.** Create `controllers/postController.js`:

```js
import prisma from '../config/prisma.js';
import catchAsync from '../utils/catchAsync.js';
import AppError from '../utils/AppError.js';

/** POST /posts — logged-in user creates a post. Author comes from the token, NEVER from the body. */
export const createPost = catchAsync(async (req, res, next) => {
  const { title, content } = req.body;
  if (!title || !content)
    return next(new AppError('Please provide title and content', 400));
  const post = await prisma.post.create({
    data: { title: title.trim(), content, authorId: req.user.id },
  });
  return res.status(201).json({ status: 'success', data: { post } });
});

/** GET /posts — public list, newest first. */
export const getAllPosts = catchAsync(async (req, res) => {
  const posts = await prisma.post.findMany({
    orderBy: { createdAt: 'desc' },
    include: { author: { select: { id: true, name: true } } },
  });
  return res.status(200).json({ status: 'success', results: posts.length, data: { posts } });
});

/** GET /posts/:id — public single post, 404 if missing. */
export const getPost = catchAsync(async (req, res, next) => {
  const post = await prisma.post.findUnique({ where: { id: req.params.id } });
  if (!post) return next(new AppError('No post found with that ID', 404));
  return res.status(200).json({ status: 'success', data: { post } });
});
```

**B5. Routes.** Create `routes/postRoutes.js` — note `/` literal routes
before `/:id`, and `protect` only on the write route:

```js
import express from 'express';
import * as postController from '../controllers/postController.js';
import { protect } from '../controllers/authController.js';

const router = express.Router();

router
  .route('/')
  .get(postController.getAllPosts)
  .post(protect, postController.createPost);

router.route('/:id').get(postController.getPost);

export default router;
```

Then mount it in `app.js` *before* the 404 catch-all (add the import at the
top, and this line next to the users mount):

```js
app.use('/api/v1/posts', postRouter);
```

**B6. Test.** Add to `tests/app.test.js` a DB-free case in the existing style:
`POST /api/v1/posts` with no token must return 401. (Cases that need real
rows need a separate test database — don't point tests at your dev DB.)

**B7. Verify, in this exact order:**

```powershell
npm run lint
npm test
npm run db:migrate -- --name add_posts   # skip if B3 already created it
npm run dev
```

Then smoke-test (second terminal; reuse `$token` from A11, or log in again):

```powershell
$body = @{ title = "Hello"; content = "First post" } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/v1/posts" -ContentType "application/json" -Body $body -Headers @{ Authorization = "Bearer $token" }
Invoke-RestMethod -Uri "http://localhost:3000/api/v1/posts"
try { Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/v1/posts" -ContentType "application/json" -Body $body } catch { "expected 401, got: $([int]$_.Exception.Response.StatusCode)" }
```

Expected: create → 201 with your post, list → contains it, no-token → 401.

**B8. Document and ship:** add the new endpoints (and any env var from B2)
to the tables above, then:

```powershell
git status        # .env must NOT appear here
git add .
git commit -m "Add posts feature"
git push
```

### Worked example: adding a `Product` feature (with its migration)

This is B1–B9 applied to one concrete feature. Follow it top to bottom
whenever you add a model-backed feature. **Nothing in this example exists
in the code yet** — it is the exact recipe to create it.

**Step 1 — Contract.** Decide and write down:

| Endpoint | Who | Body / notes |
|---|---|---|
| `POST /api/v1/products` | logged-in (`protect`) | `{ name, description?, priceCents, stock?, imageUrl? }` → 201 |
| `GET /api/v1/products` | public | list, newest first |
| `GET /api/v1/products/:id` | public | one product, 404 if missing |
| `PATCH /api/v1/products/:id` | token owner only | partial update |
| `DELETE /api/v1/products/:id` | owner **or** `admin` | hard delete |

Rules decided here: `priceCents` is an integer (money in cents, no floats);
the owner is always taken from the JWT (`req.user.id`), never from the body;
only the owner (or an admin) may edit/delete.

**Step 2 — Env vars.** This feature needs none. If yours does, add it to
`config/env.js` + `.env` + the env table first (see B2), before any code.

**Step 3 — Schema (`prisma/schema.prisma`).** Add `products Product[]`
inside `model User`, then append:

```prisma
model Product {
  id          String   @id @default(cuid())
  name        String
  slug        String   @unique
  description String?
  priceCents  Int
  stock       Int      @default(0)
  imageUrl    String?
  ownerId     String
  owner       User     @relation(fields: [ownerId], references: [id], onDelete: Cascade)
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  @@index([createdAt])
  @@map("products")
}
```

**Step 4 — Generate the migration (this is the part people skip).**
A migration is generated SQL that creates/changes tables. Prisma creates it
by comparing the *previous* schema (last migration) with the *new* schema:

```powershell
npm run db:format     # formats schema.prisma
npm run db:validate   # must print "schema is valid"
npm run db:migrate -- --name add_product
```

What this does, in order: connects to the dev database in `DATABASE_URL`
(it must be running — Step A2/A4), computes the diff, creates
`prisma/migrations/<timestamp>_add_product/migration.sql` containing the
`CREATE TABLE "products" (...);` SQL, applies it to the dev database, and
regenerates the Prisma Client. **Commit the `prisma/migrations/` folder to
Git** — it is the repeatable history of your database shape.
First time ever (no migrations yet)? `init` from the launch walkthrough
creates the `User` table migration; `add_product` then diffs on top of it.
Never hand-edit an already-applied `migration.sql`; fix mistakes with a
*new* migration. `db:push` is not a substitute — it changes the database
without writing any migration history.

**Step 5 — Optional seed.** If you want sample products, add an idempotent
upsert-by-slug block to `prisma/seed.js` and run `npm run db:seed`.

**Step 6 — Controller.** Create `controllers/productController.js`:

```js
import slugify from 'slugify';
import prisma from '../config/prisma.js';
import catchAsync from '../utils/catchAsync.js';
import AppError from '../utils/AppError.js';

/** POST /products — logged-in user creates a product they own. */
export const createProduct = catchAsync(async (req, res, next) => {
  const { name, description, priceCents, stock, imageUrl } = req.body;
  if (!name || priceCents == null)
    return next(new AppError('Please provide name and priceCents', 400));
  if (!Number.isInteger(Number(priceCents)) || Number(priceCents) < 0)
    return next(new AppError('priceCents must be a non-negative integer', 400));
  const product = await prisma.product.create({
    data: {
      name: name.trim(),
      slug: slugify(name, { lower: true }),
      description,
      priceCents: Number(priceCents),
      stock: stock ? Number(stock) : 0,
      imageUrl,
      ownerId: req.user.id, // from the JWT — never trust req.body.ownerId
    },
  });
  return res.status(201).json({ status: 'success', data: { product } });
});

/** GET /products — public list, newest first, with owner name. */
export const getAllProducts = catchAsync(async (req, res) => {
  const products = await prisma.product.findMany({
    orderBy: { createdAt: 'desc' },
    include: { owner: { select: { id: true, name: true } } },
  });
  return res.status(200).json({ status: 'success', results: products.length, data: { products } });
});

/** GET /products/:id — public single product, 404 if missing. */
export const getProduct = catchAsync(async (req, res, next) => {
  const product = await prisma.product.findUnique({
    where: { id: req.params.id },
    include: { owner: { select: { id: true, name: true } } },
  });
  if (!product) return next(new AppError('No product found with that ID', 404));
  return res.status(200).json({ status: 'success', data: { product } });
});

/** PATCH /products/:id — only the owner or an admin. Ownership is checked here, in the handler. */
export const updateProduct = catchAsync(async (req, res, next) => {
  const existing = await prisma.product.findUnique({ where: { id: req.params.id } });
  if (!existing) return next(new AppError('No product found with that ID', 404));
  if (existing.ownerId !== req.user.id && req.user.role !== 'admin')
    return next(new AppError('You can only update your own products.', 403));
  const { ownerId, owner, ...data } = req.body; // owner fields are never client-writable
  if (data.name) data.slug = slugify(data.name, { lower: true });
  const product = await prisma.product.update({ where: { id: req.params.id }, data });
  return res.status(200).json({ status: 'success', data: { product } });
});

/** DELETE /products/:id — only the owner or an admin. */
export const deleteProduct = catchAsync(async (req, res, next) => {
  const existing = await prisma.product.findUnique({ where: { id: req.params.id } });
  if (!existing) return next(new AppError('No product found with that ID', 404));
  if (existing.ownerId !== req.user.id && req.user.role !== 'admin')
    return next(new AppError('You can only delete your own products.', 403));
  await prisma.product.delete({ where: { id: req.params.id } });
  return res.status(204).json({ status: 'success', data: null });
});
```

**Step 7 — Routes.** Create `routes/productRoutes.js` (literal `/` before
`/:id`; `protect` before every write):

```js
import express from 'express';
import * as productController from '../controllers/productController.js';
import { protect } from '../controllers/authController.js';

const router = express.Router();

router
  .route('/')
  .get(productController.getAllProducts)
  .post(protect, productController.createProduct);

router
  .route('/:id')
  .get(productController.getProduct)
  .patch(protect, productController.updateProduct)
  .delete(protect, productController.deleteProduct);

export default router;
```

Mount it in `app.js` next to the users mount, **before** the 404 catch-all:

```js
import productRouter from './routes/productRoutes.js';
// ...
app.use('/api/v1/products', productRouter); // alongside app.use('/api/v1/users', ...)
```

**Step 8 — Test.** Add a DB-free case to `tests/app.test.js` (same style as
the existing ones): `POST /api/v1/products` with no token → 401. It runs
before any DB call, so it needs no database.

**Step 9 — Verify, in this exact order:**

```powershell
npm run lint
npm test
npm run dev
```

Then smoke-test (second PowerShell window; log in first to get `$token` as
in A11):

```powershell
$body = @{ name = "Keyboard"; priceCents = 4999; stock = 10 } | ConvertTo-Json
$created = Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/v1/products" -ContentType "application/json" -Body $body -Headers @{ Authorization = "Bearer $token" }
$created.data.product.id

Invoke-RestMethod -Uri "http://localhost:3000/api/v1/products"
try { Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/v1/products" -ContentType "application/json" -Body $body } catch { "expected 401, got: $([int]$_.Exception.Response.StatusCode)" }
```

Expected: create → 201 with a `slug: "keyboard"` product owned by you;
list → contains it; logged-out create → 401. Also verify a *second* user
gets 403 on `PATCH`/`DELETE` of your product.

**Step 10 — Ship it (migration included).** On any other environment
(production/staging), migrations are applied — never generated — like this:

```powershell
git status            # .env must NOT appear; prisma/migrations/ MUST appear
git add .
git commit -m "Add Product feature with migration"
git push
# on the server:
npm install
npm run db:deploy     # applies all migrations in order, incl. add_product
npm run start:prod
```

If a migration fails on a shared database (`P3005`/`P3018`, drift, shadow
database errors): stop, read the error, fix by editing the schema and
generating a *new* named migration — never edit an applied
`migration.sql` and never run `db:push`/`db:reset` on a database with real
data. There is no automatic rollback: to undo a released change, add a new
migration that reverses it.

## Scripts

`npm run dev|start|start:prod` · `npm test` · `npm run lint|lint:fix|format`
`npm run db:migrate|db:push|db:seed|db:studio|db:reset|db:validate|db:format`

## Notes

- **Prisma is pinned to 6.x**: Prisma 7 moved `url` out of the schema and
  requires a driver adapter; 6.x keeps `env("DATABASE_URL")`.
- **ES Modules (`import`/`export`, `"type": "module"`)** — the modern Node standard. The original Natours project used CommonJS (`require`/`module.exports`); new projects should use ESM. Relative imports therefore include the `.js` extension, which Node's ESM loader requires.
- PostgreSQL is provisioned by you (local install or hosted provider); this template includes no Docker setup.

> Security: never reuse secrets from another project. The original Natours
> `config.env` contained live credentials in plain text — rotate those.
