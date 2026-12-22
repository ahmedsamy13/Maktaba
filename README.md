# Maktaba (Shelfy) — Library System API

A REST API for a small library: members search, borrow and return books, and
the admin manages books and tracks overdue loans. Backend only.

- `CONTEXT.md` (project brief, held by the owner) defines **what** to build.
- `AGENTS.md` defines **how** it is built (architecture, security, phases).

## Status

| Phase                                                                                                  | State                                                |
| ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| Auth — register, login/JWT, protect + role middleware                                                  | ✅ Implemented                                       |
| Database — initial migration (`users` table)                                                           | ✅ Applied (`prisma/migrations/20261222174237_init`) |
| Phase 0 foundation upgrades (Express 5, Zod env validation, `/health`, helmet/CORS, structured logger) | ⏳ Planned                                           |
| Phase 1 library schema (`Book`, `Loan`, `MEMBER`/`ADMIN` roles, constraints migration)                 | ⏳ Planned                                           |
| Phase 3 Books CRUD                                                                                     | ⏳ Planned                                           |
| Phase 4 Loans (borrow/return, fines, concurrency)                                                      | ⏳ Planned                                           |
| Phase 5 Release (docs, CI, deploy, `npm audit`)                                                        | ⏳ Planned                                           |

The current schema is still the template `User` model, so a self-registered
user gets the template `user` role (the future `MEMBER`). Admins come from
the seed only (`npm run db:seed`).

## Quick start (Windows / PowerShell)

Prerequisites: Node.js LTS, PostgreSQL.

```powershell
cd D:\backend projects\maktaba
# 1. Create the database (once):
#    psql -U postgres -c "CREATE DATABASE maktaba;"
# 2. Create .env in the project root with the variables below.
npm install
npm run db:migrate        # applies prisma/migrations; first run creates the tables
npm run db:seed           # optional: seeded admin (password: SEED_ADMIN_PASSWORD or Admin123!)
npm run dev               # http://localhost:<PORT from .env, default 3000>
```

## Environment variables

Create `.env` manually (it is gitignored — never commit it):

```ini
NODE_ENV=development
PORT=3000
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/maktaba"
JWT_SECRET=<at least 32 random characters — generate below>
```

`JWT_SECRET` generation:

```powershell
node --input-type=module -e "import crypto from 'node:crypto'; console.log(crypto.randomBytes(64).toString('hex'))"
```

Optional: `SEED_ADMIN_PASSWORD` (seed only) and `EMAIL_*` (legacy
forgot-password endpoint only). JWT expiry/algorithm are pinned in code
(1h / HS256), not configurable via env.

## API

### Implemented (Auth)

| Method                            | Path                                                          | Access | Description                                                                               |
| --------------------------------- | ------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------- |
| POST                              | `/auth/register`                                              | Guest  | `{ name, email, password }` → `201 { token, user }`. Role is never taken from the client. |
| POST                              | `/auth/login`                                                 | Guest  | `{ email, password }` → `200 { token }`                                                   |
| PATCH                             | `/api/v1/users/updatePassword`                                | Member | Legacy template endpoint (kept): change password with a valid token                       |
| GET / PATCH / DELETE              | `/api/v1/users/me`, `/updateMe`, `/deleteMe`                  | Member | Legacy template self-service endpoints                                                    |
| POST                              | `/api/v1/users/forgotPassword`, PATCH `/resetPassword/:token` | Guest  | Legacy template password-reset flow                                                       |
| GET / POST / GET / PATCH / DELETE | `/api/v1/users`, `/api/v1/users/:id`                          | Admin  | Legacy template user administration                                                       |

`/auth` routes are rate-limited (20 attempts / 15 min / IP → `429 RATE_LIMITED`).
Passwords: bcrypt cost 12, 8+ characters, at most 72 bytes. Emails are stored
trimmed and lowercase. `passwordHash` is never returned.

### Planned (per CONTEXT — not implemented yet)

| Method | Path                | Access         | Description                            |
| ------ | ------------------- | -------------- | -------------------------------------- |
| GET    | `/books`            | Public         | `?search=&page=1&limit=20`             |
| GET    | `/books/:id`        | Public         | Book details                           |
| POST   | `/books`            | Admin          | `{ title, author, isbn, totalCopies }` |
| PATCH  | `/books/:id`        | Admin          | Update                                 |
| DELETE | `/books/:id`        | Admin          | Soft delete                            |
| POST   | `/loans`            | Member         | `{ bookId }`                           |
| POST   | `/loans/:id/return` | Owner or Admin | Return a book                          |
| GET    | `/me/loans`         | Member         | My loans                               |
| GET    | `/loans`            | Admin          | `?status=active\|overdue\|returned`    |

### Target business rules (CONTEXT §4)

1. A loan lasts 14 days. 2. At most 3 open loans per member.
2. A member with an overdue book cannot borrow.
3. A member cannot borrow the same book twice at the same time.
4. `availableCopies = 0` cannot be borrowed.
5. Fine: 5 EGP per late day (any part of a day counts), calculated on return.
6. A book with copies on loan cannot be deleted (soft delete).
7. `totalCopies` changes shift `availableCopies` equally, never below 0 or
   below the number on loan (`BOOK_ON_LOAN`).

## Errors

All errors use the unified shape:

```json
{ "error": { "code": "NO_COPIES", "message": "No copies available" } }
```

| Status | Codes                                                                                                                         |
| ------ | ----------------------------------------------------------------------------------------------------------------------------- |
| 400    | `VALIDATION_ERROR`                                                                                                            |
| 401    | `UNAUTHORIZED`                                                                                                                |
| 403    | `FORBIDDEN`                                                                                                                   |
| 404    | `NOT_FOUND`                                                                                                                   |
| 409    | `EMAIL_TAKEN`, `ISBN_TAKEN`, `NO_COPIES`, `LOAN_LIMIT`, `HAS_OVERDUE`, `ALREADY_BORROWED`, `ALREADY_RETURNED`, `BOOK_ON_LOAN` |
| 429    | `RATE_LIMITED`                                                                                                                |
| 500    | `INTERNAL_ERROR`                                                                                                              |

## Scripts

`npm run dev|start` · `npm test` · `npm run lint|format` ·
`npm run db:migrate|db:seed|db:studio|db:validate|db:format`

Tests are DB-free (`node --test`): they cover routing, the unified error
shape, and `/auth` validation that runs before any database access.
DB-backed auth paths were smoke-tested manually against the local database.

## Project structure

```
app.js                  Express app only (no listen) — tests import this
server.js               Env validation, DB connect, listen, graceful shutdown
config/env.js           Env loading/validation (fails fast at startup)
config/prisma.js        Singleton PrismaClient
routes/authRoutes.js    /auth routes (register, login)
routes/userRoutes.js    Legacy /api/v1/users routes
controllers/            authController, userController, errorController
utils/                  AppError, catchAsync, validate (Zod), rateLimit, authUtils, email
prisma/schema.prisma    Current: template User model (library schema planned)
prisma/migrations/      Applied migrations (init)
tests/                  node:test suites
```

## Stack

Current: JavaScript (ES modules), Express 4, Prisma 6, PostgreSQL, Zod,
express-rate-limit, jsonwebtoken, bcryptjs, ESLint + Prettier.
Target versions (Express 5, Prisma 8 RC, Vitest/Supertest, …) are listed in
`AGENTS.md` §2 and land with Phase 0/1 — see Status above.
