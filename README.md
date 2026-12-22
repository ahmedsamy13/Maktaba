# Maktaba — Library System API

Maktaba is a REST API for a small library. Members browse and search books,
borrow and return them, and track their own loans and fines. The admin
manages the book catalog and follows up on all loans, especially overdue
ones.

## Roles

| Role   | Permissions                                                    |
| ------ | -------------------------------------------------------------- |
| Guest  | Browse and search books, register an account                   |
| Member | Borrow books, return their own books, view own loans and fines |
| Admin  | Add, edit and delete books, view all loans and overdue ones    |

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

## Authentication

Register or log in to receive a JWT, then send it on protected requests:

```http
Authorization: Bearer <token>
```

The token carries only the user id; the role is loaded from the database on
every protected request. Registration always creates a `MEMBER` account —
admins are created by the seed only.

## API

Base URL: `http://localhost:3000`

### Auth

| Method | Path                    | Access | Description                                                         |
| ------ | ----------------------- | ------ | ------------------------------------------------------------------- |
| POST   | `/api/v1/auth/register` | Guest  | Register: `{ name, email, password, confirmPassword }` (must match) |
| POST   | `/api/v1/auth/login`    | Guest  | Log in: `{ email, password }` → `{ status, token, data: { user } }` |

```bash
curl -X POST http://localhost:3000/api/v1/auth/login \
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
      "createdAt": "2026-12-22T10:00:00.000Z"
    }
  }
}
```

### Books

| Method | Path                | Access | Description                                                                        |
| ------ | ------------------- | ------ | ---------------------------------------------------------------------------------- |
| GET    | `/api/v1/books`     | Public | List: `?search=&author=&available=&page=&limit=&sort=&fields=&publishedYear[gte]=` |
| GET    | `/api/v1/books/:id` | Public | Book details (soft-deleted books → `404 NOT_FOUND`)                                |
| POST   | `/api/v1/books`     | Admin  | Add a book: `{ title, author, isbn, totalCopies }`                                 |
| PATCH  | `/api/v1/books/:id` | Admin  | Update a book (including `totalCopies`)                                            |
| DELETE | `/api/v1/books/:id` | Admin  | Soft-delete a book (rejected while copies are on loan)                             |

```json
{
  "id": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
  "title": "The Hobbit",
  "author": "J. R. R. Tolkien",
  "isbn": "9780261102217",
  "totalCopies": 3,
  "availableCopies": 2,
  "createdAt": "2026-12-22T10:00:00.000Z"
}
```

List responses use `{ data, meta: { page, limit, total } }` with a stable
sort order. `limit` is capped at 100 (default 20).

`GET /api/v1/books` supports:

- `search` — matches title or author (case-insensitive)
- `author` — author filter, `available=true|false` — has copies or not
- `publishedYear[gte|gt|lte|lt]` (also `totalCopies[...]`, `availableCopies[...]`)
- `sort=title,-createdAt` (allowed: `createdAt`, `title`, `author`, `publishedYear`, `totalCopies`, `availableCopies`)
- `fields=title,author` — return only the listed public fields
- `page=1`, `limit=20`

### Loans

| Method | Path                       | Access      | Description                                                |
| ------ | -------------------------- | ----------- | ---------------------------------------------------------- |
| POST   | `/api/v1/loans`            | Member      | Borrow a book: `{ bookId }` → loan with `dueAt` = +14 days |
| POST   | `/api/v1/loans/:id/return` | Owner/Admin | Return a book; calculates the fine for late returns        |
| GET    | `/api/v1/me/loans`         | Member      | My loans (active, overdue and returned, with fines)        |
| GET    | `/api/v1/loans`            | Admin       | All loans: `?status=active\|overdue\|returned`             |

```bash
curl -X POST http://localhost:3000/api/v1/loans \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"bookId":"9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d"}'
```

```json
{
  "id": "b2c3d4e5-1111-4222-8333-944455556666",
  "userId": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  "bookId": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
  "borrowedAt": "2026-12-22T10:00:00.000Z",
  "dueAt": "2027-01-05T10:00:00.000Z",
  "returnedAt": null,
  "fine": 0
}
```

A member only ever sees and returns their own loans — another member's loan
is answered with `404 NOT_FOUND`.

## Errors

Every error uses the same shape:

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
| 429    | `RATE_LIMITED` (too many attempts, mainly on `/api/v1/auth`)                                                                  |
| 500    | `INTERNAL_ERROR`                                                                                                              |
