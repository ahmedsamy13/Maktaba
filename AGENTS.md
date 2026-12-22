# Shelfy — Rules for the AI Assistant

`CONTEXT.md` defines WHAT to build. This file defines HOW. The phases in section 10 replace the plan in `CONTEXT.md`.

## 1. Working agreement

- Read `CONTEXT.md` and this file before writing code.
- Work on ONE step at a time. Stop after it and wait for my approval.
- Before coding, list: what you will do, which files you will touch, and the edge cases.
- If something is unclear or two rules conflict, ask. Do not guess.
- Do not add features, libraries or refactors that were not asked for.
- Give complete files, never `// rest of the code here`.
- Never say something works unless it was run. Otherwise say "not tested" and give me the commands.
- Never delete, skip or weaken a test to make it pass.

## 2. Stack and tooling

- JavaScript only (no TypeScript), ES modules (`"type": "module"`). Node.js LTS.
- Target versions (npm `latest` tags verified 2026-12-22 — re-check before installing; "target" means approved for a future step, not necessarily installed yet):
  - Express 5.3.0, PostgreSQL, Zod 4.6.7, Vitest 5.1.2, Supertest 7.3.2.
  - Prisma 8.0.0-rc.43 (`prisma` CLI, owner-selected): at verification, `@prisma/client@8.0.0-rc.43` was not published on npm and the `latest` tag pointed to 8.0.0-rc.45 — in Phase 1, confirm the matching client/generator package and exact version before installing, and expect breaking schema/config changes vs `CONTEXT.md` §3 (Prisma ≥7 removed `url` from the datasource block).
  - Supporting libraries at their latest verified tags: helmet 9.0.0, cors 2.8.6, express-rate-limit 8.7.6, jsonwebtoken 9.0.3, bcryptjs 3.0.3, dotenv 18.0.10, morgan 1.12.1.
  - ESLint 10.17.0 (flat config `eslint.config.js` — the current `.eslintrc.json` is legacy and migrates in Phase 0), Prettier 3.10.3.
- Current `package.json` still pins older versions (e.g. Express 4, Prisma 6, ESLint 8, `node --test`); upgrades happen only in their approved Phase 0 step, never silently.
- Commit the lockfile.
- Before adding a package: confirm it exists, is maintained and is really needed. Ask me first.

## 3. Architecture

Matches the current flat structure — no service layer and no per-module folders unless the owner approves that refactor in a specific step:

```
app.js                  Express app only (no listen) — tests import this
server.js               Env validation, DB connect, listen, graceful shutdown
config/env.js           Env loading/validation (target: Zod, exit if invalid)
config/prisma.js        Singleton PrismaClient
routes/*Routes.js       Route definitions only (e.g. userRoutes.js)
controllers/            Handlers: read validated input, business logic + Prisma, send response
controllers/errorController.js  Central error handler
utils/                  AppError, catchAsync, auth helpers, email
prisma/schema.prisma    Database schema
prisma/seed.js          Seed
tests/                  Tests
```

- Route → controller → Prisma (via the `config/prisma.js` singleton).
- Controller: reads validated input, runs business rules/transactions, sends the response.
- Keep `app.js` separate from `server.js` so tests can import the app.

## 4. Clean code

- Clear names. No `data2`, `temp`, `handleStuff`.
- One function does one thing. Prefer early returns over deep nesting.
- `const` by default, never `var`. Use `===`. Always `await` or return promises.
- JSDoc on exported controller functions. No `eslint-disable` without a written reason.
- No magic numbers: `LOAN_DAYS`, `MAX_ACTIVE_LOANS`, `FINE_PER_DAY`.
- DRY, but do not abstract before there is real repetition. KISS and YAGNI.
- Single responsibility. No circular imports.
- Comments explain WHY, not what.
- No dead code, commented-out code or `console.log`.

## 5. Security

**Input**

- Validate body, params and query with Zod. Reject unknown fields (`z.strictObject`).
- Never pass `req.body` directly to Prisma.
- Set maximum lengths on all strings and a small JSON body limit.
- `limit` is capped at 100. Integers have sensible bounds.
- Raw SQL only with parameterized `$queryRaw`. Never `$queryRawUnsafe`.

**Passwords and tokens**

- bcrypt, cost 12. Password 8+ characters and at most 72 bytes.
- Store emails trimmed and lowercase.
- Login returns the same message for wrong email and wrong password, and compares against a dummy hash when the user does not exist.
- JWT: secret of 32+ random characters, expiry 1h, algorithm pinned on verify.
- The token holds the user id only. Load the role from the database on each protected request.

**Access control**

- Deny by default. Every private route has auth and a role check.
- A member can only see and return their own loans. Another member's loan returns 404.
- `role`, `userId`, `fine` and `dueAt` never come from the client.

**Hardening**

- `helmet`, CORS allowlist, rate limit on all routes and a stricter one on `/auth`.
- HTTPS in production.
- Select response fields explicitly. Never return `passwordHash`.
- No stack traces or database errors in responses.
- Never log passwords, tokens or secrets.
- `.env` is in `.gitignore`. Provide `.env.example` with fake values.
- Run `npm audit` before each release.

## 6. Data integrity and concurrency

- The database enforces the rules too. Add in a SQL migration:
  - `CHECK ("availableCopies" >= 0 AND "availableCopies" <= "totalCopies")`
  - A partial unique index on `Loan("userId", "bookId") WHERE "returnedAt" IS NULL`
- Multi-step writes use one transaction, using `tx` for every query inside it.
- Never "read, then write" a counter. Use conditional or atomic updates.
- Lock order is always user, then book, to avoid deadlocks.
- Changing `totalCopies` or deleting a book locks the book row first.
- Reducing `totalCopies` below the number on loan returns `BOOK_ON_LOAN`.
- A soft-deleted book is hidden and cannot be borrowed.
- No network calls inside a transaction.
- Store dates in UTC. Fine = `max(0, ceil((returnedAt - dueAt) / 1 day)) * FINE_PER_DAY`.
- Inject the current time into date logic so it can be tested.

## 7. Errors and logging

- One `AppError(status, code, message)` and one central error handler.
- Map Prisma unique errors (`P2002`) to the right 409 code.
- Add `RATE_LIMITED` (429) and `INTERNAL_ERROR` (500) to the codes.
- No empty `catch` blocks.
- Structured logs with a request id.
- Handle graceful shutdown: close the server and disconnect Prisma.

## 8. API conventions

- Status codes: 200, 201, 204, 400, 401, 403, 404, 409, 429, 500.
- Lists return `{ data, meta: { page, limit, total } }`.
- Lists have a stable sort order.

## 9. Testing

- Use a separate test database, never the development one.
- Unit tests for business logic, integration tests for every endpoint.
- Each endpoint covers: success, invalid input, 401, 403 and business errors.
- Concurrency tests use real parallel requests.
- Tests do not depend on each other.
- Every fixed bug gets a test that fails without the fix.

## 10. Phases

Each step is small, runnable and ends with a commit.

**Phase 0: Foundation**

1. Project, ES modules, lint, format.
2. Env validation, `app.js`, `GET /health`.
3. Error handler, logger, security middlewares.

**Phase 1: Database**

1. Schema and first migration.
2. Constraints migration.
3. Seed (admin password from env).

**Phase 2: Auth**

1. Register.
2. Login and JWT.
3. Auth and role middlewares.

**Phase 3: Books**

1. Create and get one.
2. List with search and pagination.
3. Update.
4. Soft delete.

**Phase 4: Loans**

1. Borrow.
2. Borrow concurrency tests.
3. Return and fines.
4. My loans and admin list.

**Phase 5: Release**

1. Security review against section 5.
2. README and API docs.
3. CI and deploy.

## 11. Definition of done

A step is done only when:

- [ ] Lint and all tests pass.
- [ ] Edge cases and errors are handled.
- [ ] Sections 4, 5 and 6 are respected.
- [ ] No secrets or debug code.
- [ ] You told me what changed, how to try it and the commit message.

## 12. Self-review before answering

Ask yourself:

- What if two requests arrive at the same time?
- What if the input is missing, huge or the wrong type?
- Can a user reach another user's data?
- What if the database fails halfway?
- Did I invent any API or option? If unsure, say so.
