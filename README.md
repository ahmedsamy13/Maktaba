# Maktaba — Library System API

Maktaba is a REST API for a small library. Members browse and search books,
borrow and return them, review books they have borrowed, and track their own
loans and fines. The admin manages the book catalog and follows up on all
loans, especially overdue ones.

## Roles

| Role   | Permissions                                                  |
| ------ | ------------------------------------------------------------ |
| Guest  | Browse and search books and reviews, register an account     |
| Member | Borrow books, return their own books, view own loans, review |
| Admin  | Add, edit and delete books, view all loans and overdue ones  |

In the database a member has role `user` and an admin has role `admin`.
Registration always creates a normal `user` account — admins come from the
seed only.

## Borrowing rules

- A loan lasts **14 days**.
- A member can have at most **3 open loans** at a time.
- A member with an overdue book cannot borrow.
- A member cannot borrow the same book twice at the same time.
- A book with no available copies cannot be borrowed.
- Returning late costs **5 EGP per day** (any part of a day counts as a
  full day), calculated on return.
- A book with copies on loan cannot be deleted; deletion is a soft delete.
- When `totalCopies` changes, `availableCopies` changes by the same amount
  and can never go below the number of copies currently on loan.
- Only a member who has borrowed a book can review it, and only once.

## Running locally

Prerequisites: Node.js 18+ and PostgreSQL running.

```bash
npm install
npx prisma migrate deploy   # create the tables
npm run db:seed             # create the admin user
npm start                   # start the server
```

Create a `.env` file in the project root:

```env
DATABASE_URL="postgresql://USER:PASSWORD@localhost:5432/library"
JWT_SECRET="a-long-random-string-at-least-32-characters"
PORT=7777
SEED_ADMIN_PASSWORD="change-me"   # optional, used by the seed only
```

Checks:

```bash
npm run lint   # eslint
npm test       # unit tests + business-rule tests (need the DB, skipped without it)
```

## Authentication

Register or log in to receive a JWT, then send it on protected requests:

```http
Authorization: Bearer <token>
```

The token carries only the user id and expires after 1 hour; the role is
loaded from the database on every protected request. Auth routes are
rate-limited: 20 attempts per IP per 15 minutes, then `429 RATE_LIMITED`.

Passwords must be at least 8 characters and at most 72 bytes, and
`confirmPassword` must match `password` on register. Request bodies are
strict: unknown fields (for example `role` on register, or `availableCopies`
on book update) are rejected with `400 VALIDATION_ERROR`.

## API

Base URL: `http://localhost:7777` (from `PORT` in `.env`)

### Auth

| Method | Path                    | Access | Description                                                         |
| ------ | ----------------------- | ------ | ------------------------------------------------------------------- |
| POST   | `/api/v1/auth/register` | Guest  | Register: `{ name, email, password, confirmPassword }` (must match) |
| POST   | `/api/v1/auth/login`    | Guest  | Log in: `{ email, password }` → `{ status, token, data: { user } }` |

```bash
curl -X POST http://localhost:7777/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"member@example.com","password":"Password123"}'
```

Both register and login answer in the same shape — the token plus the
logged-in user's public profile (never the password hash):

```json
{
  "status": "success",
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "data": {
    "user": {
      "id": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
      "name": "Ahmed Samy",
      "email": "ahmed@example.com",
      "role": "user",
      "photo": null,
      "active": true,
      "createdAt": "2026-12-22T10:00:00.000Z",
      "updatedAt": "2026-12-22T10:00:00.000Z"
    }
  }
}
```

### Books

| Method | Path                    | Access | Description                                                       |
| ------ | ----------------------- | ------ | ----------------------------------------------------------------- |
| GET    | `/api/v1/books`         | Public | List: `?search=&page=&limit=`                                     |
| GET    | `/api/v1/books/deleted` | Admin  | List soft-deleted books: `?search=&page=&limit=`                  |
| GET    | `/api/v1/books/:id`     | Public | Book details (soft-deleted books → `404 NOT_FOUND`)               |
| POST   | `/api/v1/books`         | Admin  | Add a book: `{ title, author, isbn, publishedYear, totalCopies }` |
| PATCH  | `/api/v1/books/:id`     | Admin  | Partial update (at least one field; `totalCopies` shifts copies)  |
| DELETE | `/api/v1/books/:id`     | Admin  | Soft-delete a book (rejected while copies are on loan)            |

```json
{
  "status": "success",
  "data": {
    "book": {
      "id": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
      "title": "The Hobbit",
      "author": "J. R. R. Tolkien",
      "isbn": "9780261102217",
      "publishedYear": 1937,
      "totalCopies": 3,
      "availableCopies": 2,
      "createdAt": "2026-12-22T10:00:00.000Z"
    }
  }
}
```

List responses use `{ status, results, meta: { page, limit, total }, data: { books } }`.
`search` matches title or author (case-insensitive). `page`/`limit` paginate
with `limit` capped at 100 (default 20). Unknown query parameters are
rejected with `400 VALIDATION_ERROR`.

On create, `availableCopies` starts equal to `totalCopies`. On update only
`title`, `author`, `isbn`, `publishedYear` and `totalCopies` may be sent;
when `totalCopies` changes, `availableCopies` moves by the same amount
(refused with `409 BOOK_ON_LOAN` below the copies currently on loan).

### Loans

| Method | Path                       | Access       | Description                                                          |
| ------ | -------------------------- | ------------ | -------------------------------------------------------------------- |
| POST   | `/api/v1/loans`            | Member/Admin | Borrow a book for yourself: `{ bookId }` → `201`, `dueAt` = +14 days |
| POST   | `/api/v1/loans/:id/return` | Owner/Admin  | Return a book → `200`; fine = 5 EGP per late day (any part of a day) |
| GET    | `/api/v1/me/loans`         | Member/Admin | My own loans, newest first (no filters or pagination)                |
| GET    | `/api/v1/loans/:id`        | Owner/Admin  | One loan                                                             |
| GET    | `/api/v1/loans/current`    | Admin        | All open loans only; a returned loan disappears from this list       |
| GET    | `/api/v1/loans`            | Admin        | All loans: `?status=active\|overdue\|returned`                       |

```bash
curl -X POST http://localhost:7777/api/v1/loans \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"bookId":"9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d"}'
```

```json
{
  "status": "success",
  "data": {
    "loan": {
      "id": "b2c3d4e5-1111-4222-8333-944455556666",
      "userId": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
      "bookId": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
      "borrowedAt": "2026-12-22T10:00:00.000Z",
      "dueAt": "2027-01-05T10:00:00.000Z",
      "returnedAt": null,
      "fine": 0,
      "book": {
        "id": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
        "title": "The Hobbit",
        "author": "J. R. R. Tolkien",
        "isbn": "9780261102217"
      },
      "user": {
        "id": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
        "name": "Ahmed Samy",
        "email": "ahmed@example.com"
      }
    }
  }
}
```

Borrow rules: max 3 open loans (`LOAN_LIMIT`), no overdue book (`HAS_OVERDUE`),
same book not twice at once (`ALREADY_BORROWED`), and at least 1 available copy
(`NO_COPIES`). Borrowing always happens for the logged-in user — there is
no way to borrow for someone else. Only logged-in members and admins can use
loan routes; guests get `401 UNAUTHORIZED`.

A member only ever sees and returns their own loans — another member's loan
is answered with `403 FORBIDDEN`. Admins can view all loans and return any
loan. `GET /api/v1/loans` and `GET /api/v1/loans/current` are admin-only
(`403` for members). Status meanings: `active` = not returned and not past
due, `overdue` = not returned and past due, `returned` = returned.

### Reviews

| Method | Path                        | Access       | Description                                           |
| ------ | --------------------------- | ------------ | ----------------------------------------------------- |
| POST   | `/api/v1/books/:id/reviews` | Member/Admin | `{ rating, comment }` — borrowers only, once per book |
| GET    | `/api/v1/books/:id/reviews` | Public       | Reviews of a book, newest first                       |
| PATCH  | `/api/v1/reviews/:id`       | Owner        | Update my review: `{ rating?, comment? }`             |
| DELETE | `/api/v1/reviews/:id`       | Owner/Admin  | Delete a review → `204`                               |

```json
{ "rating": 5, "comment": "A wonderful book." }
```

Rules: `rating` is an integer from 1 to 5. You can only review a book you
have borrowed (`403 FORBIDDEN` otherwise) and only once per book
(`409 REVIEW_EXISTS`). Only the review owner can edit it; the owner or an
admin can delete it.

### Users

Self-service (logged-in user) and account recovery:

| Method | Path                                 | Access | Description                                                     |
| ------ | ------------------------------------ | ------ | --------------------------------------------------------------- |
| POST   | `/api/v1/users/signup`               | Guest  | Register (legacy): `{ name, email, password, confirmPassword }` |
| POST   | `/api/v1/users/login`                | Guest  | Log in (legacy): `{ email, password }`                          |
| POST   | `/api/v1/users/forgotPassword`       | Guest  | `{ email }` → mails a reset token (valid 10 minutes)            |
| PATCH  | `/api/v1/users/resetPassword/:token` | Guest  | `{ password, confirmPassword }` → fresh token                   |
| PATCH  | `/api/v1/users/updatePassword`       | Member | `{ currentPassword, password, confirmPassword }` → fresh token  |
| GET    | `/api/v1/users/me`                   | Member | Current user                                                    |
| PATCH  | `/api/v1/users/updateMe`             | Member | Update `name`/`photo` only (password/role rejected)             |
| DELETE | `/api/v1/users/deleteMe`             | Member | Soft-delete my account (`active = false`) → `204`               |

Admin user management (admin only):

| Method | Path                | Access | Description                                  |
| ------ | ------------------- | ------ | -------------------------------------------- |
| GET    | `/api/v1/users`     | Admin  | List all users (public fields only)          |
| POST   | `/api/v1/users`     | Admin  | Create a user, role may be set               |
| GET    | `/api/v1/users/:id` | Admin  | One user                                     |
| PATCH  | `/api/v1/users/:id` | Admin  | Update a user (password fields are stripped) |
| DELETE | `/api/v1/users/:id` | Admin  | Hard-delete a user → `204`                   |

## Errors

Every error uses the same shape:

```json
{ "error": { "code": "NO_COPIES", "message": "No copies available" } }
```

| Status | Codes                                                                                                                                          |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `VALIDATION_ERROR`                                                                                                                             |
| 401    | `UNAUTHORIZED`                                                                                                                                 |
| 403    | `FORBIDDEN`                                                                                                                                    |
| 404    | `NOT_FOUND`                                                                                                                                    |
| 409    | `EMAIL_TAKEN`, `ISBN_TAKEN`, `NO_COPIES`, `LOAN_LIMIT`, `HAS_OVERDUE`, `ALREADY_BORROWED`, `ALREADY_RETURNED`, `BOOK_ON_LOAN`, `REVIEW_EXISTS` |
| 429    | `RATE_LIMITED` (too many attempts, mainly on `/api/v1/auth`)                                                                                   |
| 500    | `INTERNAL_ERROR`                                                                                                                               |
