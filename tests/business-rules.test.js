import assert from 'node:assert/strict';
import test from 'node:test';
import app from '../app.js';
import prisma from '../config/prisma.js';
import { hashPassword } from '../utils/authUtils.js';

// Business-rule tests against a real database (CONTEXT §11).
// Every user/book created here is deleted afterwards, so reruns stay clean.
// If no database is reachable the whole group is skipped instead of failing.

const DAY_MS = 24 * 60 * 60 * 1000;
const stamp = `${Date.now().toString(36)}${Math.floor(Math.random() * 100000)}`;

test('business rules (requires DB)', async (t) => {
  const bookIds = [];
  const userIds = [];
  let server;
  let counter = 0;

  try {
    try {
      await prisma.$connect();
      await prisma.$queryRaw`SELECT 1`;
    } catch {
      t.skip('Database not available, skipping business-rule tests');
      return;
    }

    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    const base = `http://127.0.0.1:${server.address().port}`;

    const call = async (method, path, { token, body } = {}) => {
      const headers = {};
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(base + path, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      let json = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }
      return { status: res.status, json };
    };

    const makeUser = async () => {
      counter += 1;
      const email = `biz-${stamp}-${counter}@example.com`;
      const res = await call('POST', '/api/v1/auth/register', {
        body: {
          name: `Biz User ${counter}`,
          email,
          password: 'Password123',
          confirmPassword: 'Password123',
        },
      });
      assert.equal(
        res.status,
        201,
        `register failed: ${JSON.stringify(res.json)}`,
      );
      userIds.push(res.json.data.user.id);
      return {
        id: res.json.data.user.id,
        name: res.json.data.user.name,
        email,
        token: res.json.token,
      };
    };

    const makeAdmin = async () => {
      counter += 1;
      const email = `biz-admin-${stamp}-${counter}@example.com`;
      const user = await prisma.user.create({
        data: {
          name: `Biz Admin ${counter}`,
          email,
          passwordHash: await hashPassword('Password123'),
          role: 'admin',
        },
      });
      userIds.push(user.id);
      const res = await call('POST', '/api/v1/auth/login', {
        body: { email, password: 'Password123' },
      });
      assert.equal(res.status, 200);
      return { id: user.id, email, token: res.json.token };
    };

    const makeBook = async (totalCopies = 1) => {
      counter += 1;
      const book = await prisma.book.create({
        data: {
          title: `Biz Book ${counter}`,
          author: 'Biz Author',
          isbn: `biz${stamp}${counter}`,
          publishedYear: 2020,
          totalCopies,
          availableCopies: totalCopies,
        },
      });
      bookIds.push(book.id);
      return book;
    };

    const borrow = (token, bookId) =>
      call('POST', '/api/v1/loans', { token, body: { bookId } });
    const returnLoan = (token, loanId) =>
      call('POST', `/api/v1/loans/${loanId}/return`, { token });
    const availableCopies = async (bookId) => {
      const book = await prisma.book.findUnique({
        where: { id: bookId },
        select: { availableCopies: true },
      });
      return book.availableCopies;
    };

    await t.test(
      'two simultaneous borrows for the last copy: only one succeeds',
      async () => {
        const book = await makeBook(1);
        const user1 = await makeUser();
        const user2 = await makeUser();

        const [res1, res2] = await Promise.all([
          borrow(user1.token, book.id),
          borrow(user2.token, book.id),
        ]);
        const statuses = [res1.status, res2.status].sort((a, b) => a - b);
        assert.deepEqual(statuses, [201, 409]);
        const loser = res1.status === 409 ? res1 : res2;
        assert.equal(loser.json.error.code, 'NO_COPIES');
        assert.equal(await availableCopies(book.id), 0);
      },
    );

    await t.test(
      'fourth open loan returns LOAN_LIMIT; same book twice ALREADY_BORROWED',
      async () => {
        const user = await makeUser();
        const book1 = await makeBook();
        const book2 = await makeBook();
        const book3 = await makeBook();
        const book4 = await makeBook();

        let res = await borrow(user.token, book1.id);
        assert.equal(res.status, 201);

        res = await borrow(user.token, book1.id);
        assert.equal(res.status, 409);
        assert.equal(res.json.error.code, 'ALREADY_BORROWED');

        res = await borrow(user.token, book2.id);
        assert.equal(res.status, 201);
        res = await borrow(user.token, book3.id);
        assert.equal(res.status, 201);

        res = await borrow(user.token, book4.id);
        assert.equal(res.status, 409);
        assert.equal(res.json.error.code, 'LOAN_LIMIT');
      },
    );

    await t.test(
      'member with overdue book gets HAS_OVERDUE; 3 days late fine is 15',
      async () => {
        const user = await makeUser();
        const book1 = await makeBook();
        const book2 = await makeBook();

        let res = await borrow(user.token, book1.id);
        assert.equal(res.status, 201);
        const { loan } = res.json.data;

        // Make the loan 2 days and 1 hour overdue, so 3 late days are charged.
        await prisma.loan.update({
          where: { id: loan.id },
          data: { dueAt: new Date(Date.now() - (2 * DAY_MS + 60 * 60 * 1000)) },
        });

        res = await borrow(user.token, book2.id);
        assert.equal(res.status, 409);
        assert.equal(res.json.error.code, 'HAS_OVERDUE');

        res = await returnLoan(user.token, loan.id);
        assert.equal(res.status, 200);
        assert.equal(res.json.data.loan.fine, 15);

        // Overdue cleared, so borrowing works again.
        res = await borrow(user.token, book2.id);
        assert.equal(res.status, 201);
      },
    );

    await t.test(
      'double return returns ALREADY_RETURNED; on-time fine is 0',
      async () => {
        const user = await makeUser();
        const book = await makeBook();

        let res = await borrow(user.token, book.id);
        assert.equal(res.status, 201);
        const { loan } = res.json.data;

        res = await returnLoan(user.token, loan.id);
        assert.equal(res.status, 200);
        assert.equal(res.json.data.loan.fine, 0);
        assert.equal(await availableCopies(book.id), 1);

        res = await returnLoan(user.token, loan.id);
        assert.equal(res.status, 409);
        assert.equal(res.json.error.code, 'ALREADY_RETURNED');
        assert.equal(await availableCopies(book.id), 1);
      },
    );

    await t.test('member cannot add a book (403)', async () => {
      const user = await makeUser();
      const res = await call('POST', '/api/v1/books', {
        token: user.token,
        body: {
          title: 'Should Not Exist',
          author: 'Biz Author',
          isbn: `bizmember${stamp}`,
          publishedYear: 2020,
          totalCopies: 1,
        },
      });
      assert.equal(res.status, 403);
      assert.equal(res.json.error.code, 'FORBIDDEN');
    });

    await t.test(
      'reviews: eligibility, duplicate, update and delete rules',
      async () => {
        const reviewer = await makeUser();
        const other = await makeUser();
        const admin = await makeAdmin();
        const book = await makeBook();

        // Not borrowed yet -> 403
        let res = await call('POST', `/api/v1/books/${book.id}/reviews`, {
          token: reviewer.token,
          body: { rating: 5, comment: 'Great book' },
        });
        assert.equal(res.status, 403);
        assert.equal(res.json.error.code, 'FORBIDDEN');

        // Borrow and return it, so the reviewer has loaned it.
        res = await borrow(reviewer.token, book.id);
        assert.equal(res.status, 201);
        res = await returnLoan(reviewer.token, res.json.data.loan.id);
        assert.equal(res.status, 200);

        // Rating out of range -> 400
        res = await call('POST', `/api/v1/books/${book.id}/reviews`, {
          token: reviewer.token,
          body: { rating: 6, comment: 'Too high' },
        });
        assert.equal(res.status, 400);
        assert.equal(res.json.error.code, 'VALIDATION_ERROR');

        // Create the review
        res = await call('POST', `/api/v1/books/${book.id}/reviews`, {
          token: reviewer.token,
          body: { rating: 5, comment: 'Great book' },
        });
        assert.equal(res.status, 201);
        const { review } = res.json.data;
        assert.equal(review.rating, 5);
        assert.equal(review.user.name, reviewer.name);

        // Second review for the same book -> 409
        res = await call('POST', `/api/v1/books/${book.id}/reviews`, {
          token: reviewer.token,
          body: { rating: 1, comment: 'Changed my mind' },
        });
        assert.equal(res.status, 409);
        assert.equal(res.json.error.code, 'REVIEW_EXISTS');

        // Public list shows it
        res = await call('GET', `/api/v1/books/${book.id}/reviews`);
        assert.equal(res.status, 200);
        assert.equal(res.json.results, 1);
        assert.equal(res.json.data.reviews[0].id, review.id);

        // Another member cannot update or delete it
        res = await call('PATCH', `/api/v1/reviews/${review.id}`, {
          token: other.token,
          body: { rating: 1 },
        });
        assert.equal(res.status, 403);
        res = await call('DELETE', `/api/v1/reviews/${review.id}`, {
          token: other.token,
        });
        assert.equal(res.status, 403);

        // Owner updates it
        res = await call('PATCH', `/api/v1/reviews/${review.id}`, {
          token: reviewer.token,
          body: { rating: 4, comment: 'Updated review' },
        });
        assert.equal(res.status, 200);
        assert.equal(res.json.data.review.rating, 4);
        assert.equal(res.json.data.review.comment, 'Updated review');

        // Admin deletes it
        res = await call('DELETE', `/api/v1/reviews/${review.id}`, {
          token: admin.token,
        });
        assert.equal(res.status, 204);
        res = await call('GET', `/api/v1/books/${book.id}/reviews`);
        assert.equal(res.status, 200);
        assert.equal(res.json.results, 0);

        // Unknown book -> 404
        res = await call(
          'GET',
          '/api/v1/books/00000000-0000-4000-8000-000000000000/reviews',
        );
        assert.equal(res.status, 404);
        assert.equal(res.json.error.code, 'NOT_FOUND');
      },
    );
  } finally {
    try {
      if (bookIds.length > 0) {
        await prisma.review.deleteMany({ where: { bookId: { in: bookIds } } });
        await prisma.loan.deleteMany({ where: { bookId: { in: bookIds } } });
        await prisma.book.deleteMany({ where: { id: { in: bookIds } } });
      }
      if (userIds.length > 0) {
        await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      }
    } catch {
      // Cleanup problems must not hide the real test result.
    }
    if (server) {
      await new Promise((resolve) => {
        server.close(resolve);
      });
    }
    await prisma.$disconnect();
  }
});
