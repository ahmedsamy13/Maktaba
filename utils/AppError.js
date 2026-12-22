/**
 * AppError — an operational error we create on purpose (e.g. "user not found").
 *
 * Why a custom class? The global error handler needs to tell *expected* errors
 * (bad input, wrong password — safe to show to the client) apart from *bugs*
 * (safe to hide behind a generic 500). Every AppError is marked
 * `isOperational = true`, so errorController may safely send its message.
 *
 * @param {string} message    Human-readable message, safe to show the client.
 * @param {number} statusCode HTTP status, e.g. 400, 401, 403, 404, 500.
 */
class AppError extends Error {
  constructor(message, statusCode) {
    super(message);
    this.statusCode = statusCode;
    // "fail" for 4xx (client's fault), "error" for 5xx (server's fault)
    this.status = `${statusCode}`.startsWith('4') ? 'fail' : 'error';
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

export default AppError;
