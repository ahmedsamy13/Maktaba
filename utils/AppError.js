/**
 * AppError — an operational error we create on purpose (e.g. "email taken").
 *
 * The central error handler turns every AppError into the unified response
 * shape `{ error: { code, message } }`, so the status and machine code are
 * carried here, next to the safe-to-show message.
 *
 * @param {number} statusCode HTTP status, e.g. 400, 401, 403, 404, 409, 429, 500.
 * @param {string} code       Machine code, e.g. 'VALIDATION_ERROR', 'EMAIL_TAKEN'.
 * @param {string} message    Human-readable message, safe to show the client.
 */
class AppError extends Error {
  constructor(statusCode, code, message) {
    if (!Number.isInteger(statusCode) || !code || !message) {
      throw new TypeError(
        'AppError requires (statusCode: integer, code: string, message: string)',
      );
    }
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

export default AppError;
