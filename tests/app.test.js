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
    /** Unknown URL must produce our 404 AppError shape: { status: 'fail', message }. */
    await t.test('unknown route returns 404 AppError', async () => {
      const res = await request(server, 'GET', '/api/v1/does-not-exist');
      assert.equal(res.status, 404);
      assert.equal(res.body.status, 'fail');
      assert.match(res.body.message, /does-not-exist/);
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
        status: 'fail',
        message: 'Invalid JSON body. Use valid JSON with ordinary spaces.',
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
        assert.match(res.body.message, /name, email and password/);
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
      assert.match(res.body.message, /email and password/);
    });

    /** The protect guard must reject requests that carry no Bearer token. */
    await t.test('protected route without a token returns 401', async () => {
      const res = await request(
        server,
        'PATCH',
        '/api/v1/users/updatePassword',
      );
      assert.equal(res.status, 401);
      assert.match(res.body.message, /not logged in/);
    });
  } finally {
    await new Promise((resolve) => {
      server.close(resolve);
    });
    if (previousEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnv;
  }
});
