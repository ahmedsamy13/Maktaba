// An error we create on purpose. errorController turns it into
// { error: { code, message } } with this status and code.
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
