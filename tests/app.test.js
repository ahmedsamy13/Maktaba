import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import app from '../app.js';

// These tests intentionally avoid the database: routing 404, malformed JSON,
// and request validation that runs before any DB call.

/**
 * request — tiny promisified HTTP client for talking to the test server.
 * Resolves with { status, body } where body is the parsed JSON response.
 *
 * @param {object} server  Listening http server (to read its ephemeral port).
 * @param {string} method  HTTP method, e.g. 'GET'.
 * @param {string} path    URL path, e.g. '/api/v1/users/login'.
 * @param {string} [body]  Raw request body (sent as-is, so tests can send broken JSON).
 * @returns {Promise<{status: number, body: object}>}
 */
const request = (server, method, path, body) =>
  new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: server.address().port,
        method,
        path,
        headers: { 'Content-Type': 'application/json' },
      },
      // Response callback: collect chunks, then parse the finished body as JSON.
      (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, body: JSON.parse(data) });
          } catch (err) {
            reject(err);
          }
        });
      },
    );
    req.on('error', reject);
    req.setTimeout(5000, () => req.destroy(new Error('Request timed out')));
    req.end(body);
  });

/**
 * The single test group: boots the real app on a random port (0 = OS picks)
 * in production error mode, then runs each subtest against it over HTTP and
 * always closes the server afterwards (finally), so the test process can exit.
 */
test('app basics (no DB required)', async (t) => {
  const previousEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  try {
    /** Unknown URL must produce the unified error shape { error: { code, message } }. */
    await t.test('unknown route returns 404 NOT_FOUND', async () => {
      const res = await request(server, 'GET', '/api/v1/does-not-exist');
      assert.equal(res.status, 404);
      assert.equal(res.body.error.code, 'NOT_FOUND');
      assert.match(res.body.error.message, /does-not-exist/);
    });

    /** A body that is not valid JSON (non-breaking space) must yield the friendly 400. */
    await t.test('malformed JSON returns a parsing message', async () => {
      const res = await request(
        server,
        'POST',
        '/api/v1/users/signup',
        '{\n\u00a0 "name": "Bob"\n}',
      );
      assert.equal(res.status, 400);
      assert.deepEqual(res.body, {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid JSON body. Use valid JSON with ordinary spaces.',
        },
      });
    });

    /** Missing fields are rejected by validation BEFORE any database access. */
    await t.test(
      'signup without password returns 400 before touching the DB',
      async () => {
        const res = await request(
          server,
          'POST',
          '/api/v1/users/signup',
          '{"name":"Bob","email":"bob@example.com"}',
        );
        assert.equal(res.status, 400);
        assert.equal(res.body.error.code, 'VALIDATION_ERROR');
        assert.match(res.body.error.message, /name, email and password/);
      },
    );

    /** Same validation-first behaviour for login. */
    await t.test('login without password returns 400', async () => {
      const res = await request(
        server,
        'POST',
        '/api/v1/users/login',
        '{"email":"bob@example.com"}',
      );
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
      assert.match(res.body.error.message, /email and password/);
    });

    /** The protect guard must reject requests that carry no Bearer token. */
    await t.test('protected route without a token returns 401', async () => {
      const res = await request(
        server,
        'PATCH',
        '/api/v1/users/updatePassword',
      );
      assert.equal(res.status, 401);
      assert.equal(res.body.error.code, 'UNAUTHORIZED');
      assert.match(res.body.error.message, /not logged in/);
    });

    /** /api/v1/auth/register is Zod-validated before any DB access: missing password → 400. */
    await t.test(
      'register without password returns 400 before touching the DB',
      async () => {
        const res = await request(
          server,
          'POST',
          '/api/v1/auth/register',
          '{"name":"Bob","email":"bob@example.com"}',
        );
        assert.equal(res.status, 400);
        assert.equal(res.body.error.code, 'VALIDATION_ERROR');
      },
    );

    /** strictObject must reject a client-supplied role (privilege escalation). */
    await t.test('register with a role field returns 400', async () => {
      const res = await request(
        server,
        'POST',
        '/api/v1/auth/register',
        '{"name":"Bob","email":"bob@example.com","password":"Password123","confirmPassword":"Password123","role":"admin"}',
      );
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    });

    /** Passwords over 72 bytes are rejected (bcrypt would silently truncate). */
    await t.test('register with a >72-byte password returns 400', async () => {
      const longPassword = 'a'.repeat(73);
      const res = await request(
        server,
        'POST',
        '/api/v1/auth/register',
        JSON.stringify({
          name: 'Bob',
          email: 'bob@example.com',
          password: longPassword,
          confirmPassword: longPassword,
        }),
      );
      assert.equal(res.status, 400);
      assert.match(res.body.error.message, /72 bytes/);
    });

    /** confirmPassword must match password — mismatch is a 400 before any DB access. */
    await t.test(
      'register with mismatched confirmPassword returns 400',
      async () => {
        const res = await request(
          server,
          'POST',
          '/api/v1/auth/register',
          '{"name":"Bob","email":"bob@example.com","password":"Password123","confirmPassword":"Different123"}',
        );
        assert.equal(res.status, 400);
        assert.equal(res.body.error.code, 'VALIDATION_ERROR');
        assert.match(res.body.error.message, /not the same/);
      },
    );

    /** confirmPassword is required on register. */
    await t.test('register without confirmPassword returns 400', async () => {
      const res = await request(
        server,
        'POST',
        '/api/v1/auth/register',
        '{"name":"Bob","email":"bob@example.com","password":"Password123"}',
      );
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    });

    /** ?limit is capped at 100 by the query schema (rejected before any DB access). */
    await t.test('GET /api/v1/books?limit=1000 returns 400', async () => {
      const res = await request(server, 'GET', '/api/v1/books?limit=1000');
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
      assert.match(res.body.error.message, /cannot exceed 100/);
    });

    /** Non-numeric pagination values are rejected. */
    await t.test('GET /api/v1/books?page=abc returns 400', async () => {
      const res = await request(server, 'GET', '/api/v1/books?page=abc');
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    });

    /** strictObject: unknown query parameters are rejected. */
    await t.test('GET /api/v1/books?unknown=1 returns 400', async () => {
      const res = await request(server, 'GET', '/api/v1/books?unknown=1');
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    });

    /** Soft-deleted books list is admin-only (and not the public /:id route). */
    await t.test(
      'GET /api/v1/books/deleted without a token returns 401',
      async () => {
        const res = await request(server, 'GET', '/api/v1/books/deleted');
        assert.equal(res.status, 401);
        assert.equal(res.body.error.code, 'UNAUTHORIZED');
      },
    );

    /** Admin-only writes must reject anonymous callers before any DB access. */
    await t.test(
      'PATCH /api/v1/books/:id without a token returns 401',
      async () => {
        const res = await request(
          server,
          'PATCH',
          '/api/v1/books/some-id',
          '{"title":"X"}',
        );
        assert.equal(res.status, 401);
        assert.equal(res.body.error.code, 'UNAUTHORIZED');
      },
    );

    await t.test(
      'DELETE /api/v1/books/:id without a token returns 401',
      async () => {
        const res = await request(server, 'DELETE', '/api/v1/books/some-id');
        assert.equal(res.status, 401);
        assert.equal(res.body.error.code, 'UNAUTHORIZED');
      },
    );

    /** Loan routes require a logged-in user (guests get 401 before any DB access). */
    await t.test('POST /api/v1/loans without a token returns 401', async () => {
      const res = await request(
        server,
        'POST',
        '/api/v1/loans',
        '{"bookId":"1a58db1a-20f4-4b63-86cd-1bab02635bbe"}',
      );
      assert.equal(res.status, 401);
      assert.equal(res.body.error.code, 'UNAUTHORIZED');
    });

    await t.test(
      'POST /api/v1/loans with a bad body and no token still returns 401',
      async () => {
        const res = await request(server, 'POST', '/api/v1/loans', '{}');
        assert.equal(res.status, 401);
        assert.equal(res.body.error.code, 'UNAUTHORIZED');
      },
    );

    await t.test(
      'GET /api/v1/me/loans without a token returns 401',
      async () => {
        const res = await request(server, 'GET', '/api/v1/me/loans');
        assert.equal(res.status, 401);
        assert.equal(res.body.error.code, 'UNAUTHORIZED');
      },
    );

    await t.test('GET /api/v1/loans without a token returns 401', async () => {
      const res = await request(server, 'GET', '/api/v1/loans');
      assert.equal(res.status, 401);
      assert.equal(res.body.error.code, 'UNAUTHORIZED');
    });

    await t.test(
      'GET /api/v1/loans/current without a token returns 401',
      async () => {
        const res = await request(server, 'GET', '/api/v1/loans/current');
        assert.equal(res.status, 401);
        assert.equal(res.body.error.code, 'UNAUTHORIZED');
      },
    );

    await t.test(
      'GET /api/v1/loans/:id without a token returns 401',
      async () => {
        const res = await request(server, 'GET', '/api/v1/loans/some-id');
        assert.equal(res.status, 401);
        assert.equal(res.body.error.code, 'UNAUTHORIZED');
      },
    );

    await t.test(
      'POST /api/v1/loans/:id/return without a token returns 401',
      async () => {
        const res = await request(
          server,
          'POST',
          '/api/v1/loans/some-id/return',
        );
        assert.equal(res.status, 401);
        assert.equal(res.body.error.code, 'UNAUTHORIZED');
      },
    );

    /** Review writes require a logged-in user (guests get 401 before any DB access). */
    await t.test(
      'POST /api/v1/books/:id/reviews without a token returns 401',
      async () => {
        const res = await request(
          server,
          'POST',
          '/api/v1/books/some-id/reviews',
          '{"rating":5,"comment":"Great"}',
        );
        assert.equal(res.status, 401);
        assert.equal(res.body.error.code, 'UNAUTHORIZED');
      },
    );

    await t.test(
      'PATCH /api/v1/reviews/:id without a token returns 401',
      async () => {
        const res = await request(
          server,
          'PATCH',
          '/api/v1/reviews/some-id',
          '{"rating":4}',
        );
        assert.equal(res.status, 401);
        assert.equal(res.body.error.code, 'UNAUTHORIZED');
      },
    );

    await t.test(
      'DELETE /api/v1/reviews/:id without a token returns 401',
      async () => {
        const res = await request(server, 'DELETE', '/api/v1/reviews/some-id');
        assert.equal(res.status, 401);
        assert.equal(res.body.error.code, 'UNAUTHORIZED');
      },
    );

    /** Wrong-typed /api/v1/auth/login input is a 400, also before any DB access. */
    await t.test('login with a numeric email returns 400', async () => {
      const res = await request(
        server,
        'POST',
        '/api/v1/auth/login',
        '{"email":123,"password":"Password123"}',
      );
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    });
  } finally {
    await new Promise((resolve) => {
      server.close(resolve);
    });
    if (previousEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnv;
  }
});
