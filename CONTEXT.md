# Library System API — Project Context

## 1. Overview

A REST API for a small library: members search, borrow and return books, and the admin manages books and tracks overdue loans. Backend only.

## 2. Roles

| Role   | Permissions                                                 |
| ------ | ----------------------------------------------------------- |
| Guest  | Browse and search books, register                           |
| Member | Borrow, return own books, view own history and fines        |
| Admin  | Add, edit and delete books, view all loans and overdue ones |

## 3. Database

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

enum Role {
  MEMBER
  ADMIN
}

model User {
  id           String   @id @default(uuid())
  name         String
  email        String   @unique
  passwordHash String
  role         Role     @default(MEMBER)
  loans        Loan[]
  createdAt    DateTime @default(now())
}

model Book {
  id              String    @id @default(uuid())
  title           String
  author          String
  isbn            String    @unique
  totalCopies     Int
  availableCopies Int
  deletedAt       DateTime?
  loans           Loan[]
  createdAt       DateTime  @default(now())
}

model Loan {
  id         String    @id @default(uuid())
  userId     String
  bookId     String
  borrowedAt DateTime  @default(now())
  dueAt      DateTime
  returnedAt DateTime?
  fine       Int       @default(0) // EGP
  user       User      @relation(fields: [userId], references: [id])
  book       Book      @relation(fields: [bookId], references: [id])

  @@index([userId, returnedAt])
  @@index([bookId])
}
```

## 4. Business rules

1. A loan lasts 14 days.
2. A member can have at most 3 open loans.
3. A member with an overdue book cannot borrow.
4. A member cannot borrow the same book twice at the same time.
5. A book with `availableCopies = 0` cannot be borrowed.
6. The fine is 5 EGP per late day (any part of a day counts as a day), calculated on return.
7. A book with copies on loan cannot be deleted. Deletion is a soft delete.
8. When `totalCopies` changes, `availableCopies` changes by the same amount and can never be negative.
9. Only a member who has borrowed a book can review it, and only once per book.

## 5. Borrow flow

Everything runs in one transaction:

1. Lock the member's row (`SELECT ... FOR UPDATE` via `$queryRaw`) so parallel requests cannot exceed the limit.
2. Check rules 2, 3 and 4.
3. Decrease the copies with a conditional update:

```js
const { count } = await tx.book.updateMany({
  where: { id: bookId, deletedAt: null, availableCopies: { gt: 0 } },
  data: { availableCopies: { decrement: 1 } },
});
if (count === 0) throw new AppError(409, 'NO_COPIES');
```

4. Create the `Loan`.

**Return flow:** update the loan only where `returnedAt: null` (prevents double returns), calculate the fine and increase `availableCopies`, all in one transaction.

## 6. Endpoints

| Method | Path | Access | Description |
|---|---|---|---|---|
| POST | /auth/register | Guest | `{ name, email, password }` |
| POST | /auth/login | Guest | `{ email, password }` → `{ token }` |
| GET | /books | Public | `?search=&page=1&limit=20` |
| GET | /books/:id | Public | Book details |
| POST | /books | Admin | `{ title, author, isbn, totalCopies }` |
| PATCH | /books/:id | Admin | Update |
| DELETE | /books/:id | Admin | Soft delete |
| POST | /loans | Member or Admin | `{ bookId }` (always for yourself) |
| POST | /loans/:id/return | Owner or Admin | Return a book |
| GET | /me/loans | Member or Admin | My loans (no filters or pagination) |
| GET | /loans/:id | Owner or Admin | One loan |
| GET | /loans/current | Admin | All open loans only (returned ones are removed) |
| GET | /loans | Admin | `?status=active\|overdue\|returned` |
| POST | /books/:id/reviews | Member or Admin | `{ rating, comment }` — borrowers only, once per book |
| GET | /books/:id/reviews | Public | Reviews of a book, newest first |
| PATCH | /reviews/:id | Owner | Update my review |
| DELETE | /reviews/:id | Owner or Admin | Delete a review |

## 7. Errors

Unified shape:

```json
{ "error": { "code": "NO_COPIES", "message": "No copies available" } }
```

| Status | Code                                                                                                                         |
| ------ | ---------------------------------------------------------------------------------------------------------------------------- |
| 400    | VALIDATION_ERROR                                                                                                             |
| 401    | UNAUTHORIZED                                                                                                                 |
| 403    | FORBIDDEN                                                                                                                    |
| 404    | NOT_FOUND                                                                                                                    |
| 409    | EMAIL_TAKEN, ISBN_TAKEN, NO_COPIES, LOAN_LIMIT, HAS_OVERDUE, ALREADY_BORROWED, ALREADY_RETURNED, BOOK_ON_LOAN, REVIEW_EXISTS |

## 8. Security

- Register always creates a `MEMBER`. Admins come from the seed only.
- Never expose `passwordHash` in any response.
- Rate limit `/auth`.

## 9. Environment

```
DATABASE_URL="postgresql://USER:PASSWORD@localhost:5432/library"
JWT_SECRET="change-me-to-a-long-random-string"
PORT=3000
```

## 10. Implementation plan

- [x] Setup: project, env validation, error handler
- [x] Schema, migration and seed
- [x] Auth and role middleware
- [x] Books CRUD, search and pagination
- [x] Borrow and return
- [x] Overdue and fines
- [x] Reviews
- [x] Tests
- [ ] README and deploy

## 11. Required tests

- Two simultaneous requests for the last copy: only one succeeds.
- A fourth loan returns `LOAN_LIMIT`.
- A member with an overdue book gets `HAS_OVERDUE`.
- Returning the same loan twice returns `ALREADY_RETURNED`.
- 3 days late = 15 EGP fine.
- A member cannot add a book (403).

## 12. Instructions for the AI assistant

- Work one phase at a time, following section 10.
- Provide complete, ready-to-use files with brief explanations.
- Do not add features outside this document without asking.

---

# Simplicity

- Build only what CONTEXT.md lists. No extra filters, sorting, field selection or options.
- Write the simplest readable code. A junior developer must understand every line.
- No dynamic or generated schemas, no clever reduce or Object.fromEntries, no abstractions before real repetition.
- Validation: one small Zod schema per input using z.strictObject, and one simple validate middleware for all modules.
- Short comments, only to explain WHY. No long JSDoc blocks.
- Simplicity never removes security, auth checks, validation limits, transactions, locks or tests.
