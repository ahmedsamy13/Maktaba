import { Prisma } from '@prisma/client';
import AppError from '../utils/AppError.js';

// Prisma error codes: https://www.prisma.io/docs/orm/reference/error-reference

/**
 * handlePrismaUnique — translates Prisma P2002 (unique constraint failed)
 * into the specific 409 code for the field that collided (email here;
 * isbn arrives with the Phase 3 books schema).
 *
 * @param {object} err  Prisma known-request error with err.meta.target.
 * @returns {AppError}
 */
const handlePrismaUnique = (err) => {
  const target = err.meta?.target;
  const field = (
    Array.isArray(target) ? target.join(', ') : String(target ?? '')
  ).toLowerCase();
  if (field.includes('email'))
    return new AppError(409, 'EMAIL_TAKEN', 'Email already taken');
  if (field.includes('isbn'))
    return new AppError(409, 'ISBN_TAKEN', 'ISBN already taken');
  if (field.includes('userid') && field.includes('bookid'))
    return new AppError(409, 'REVIEW_EXISTS', 'You already reviewed this book');
  return new AppError(
    409,
    'VALIDATION_ERROR',
    'Duplicate value. Please use another value.',
  );
};

/**
 * handleError — converts known/expected error shapes into operational
 * AppErrors with the right status/code. Unknown errors pass through
 * unchanged; the sender hides them behind a generic 500.
 *
 * @param {Error} err  Anything thrown / passed to next(err).
 * @returns {Error}    An AppError for known cases, or the original error.
 */
const handleError = (err) => {
  if (err instanceof AppError) return err;
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') return handlePrismaUnique(err);
    if (err.code === 'P2025')
      return new AppError(404, 'NOT_FOUND', 'No record found with that ID');
    if (err.code === 'P2003')
      return new AppError(
        400,
        'VALIDATION_ERROR',
        'Invalid reference: the related record does not exist',
      );
  }
  if (err instanceof Prisma.PrismaClientValidationError) {
    return new AppError(
      400,
      'VALIDATION_ERROR',
      'Invalid input data. Please check the fields you sent.',
    );
  }
  if (
    err.type === 'entity.parse.failed' ||
    (err instanceof SyntaxError && 'body' in err)
  ) {
    return new AppError(
      400,
      'VALIDATION_ERROR',
      'Invalid JSON body. Use valid JSON with ordinary spaces.',
    );
  }
  if (
    err.name === 'JsonWebTokenError' ||
    err.name === 'TokenExpiredError' ||
    err.name === 'NotBeforeError'
  ) {
    return new AppError(
      401,
      'UNAUTHORIZED',
      'Invalid token. Please log in again.',
    );
  }
  return err;
};

/**
 * sendError — the one error response shape for every environment:
 * `{ error: { code, message } }`. Operational messages are safe to show;
 * anything else becomes a generic 500 (logged server-side, never leaked).
 *
 * @param {Error} err
 * @param {object} res  Express response.
 */
const sendError = (err, res) => {
  if (err.isOperational) {
    return res
      .status(err.statusCode)
      .json({ error: { code: err.code, message: err.message } });
  }
  console.error('ERROR', err);
  return res.status(500).json({
    error: { code: 'INTERNAL_ERROR', message: 'Internal server error' },
  });
};

/**
 * errorController — Express's final error-handling middleware (4 arguments!).
 * Every next(err) in the app lands here: normalize the error, fill in
 * defaults, then send the unified shape.
 */
// eslint-disable-next-line no-unused-vars -- `next` must stay: Express detects error handlers by arity (4 args)
const errorController = (err, req, res, next) => {
  const handled = handleError(err);
  handled.statusCode = handled.statusCode || 500;
  handled.code = handled.code || 'INTERNAL_ERROR';
  return sendError(handled, res);
};

export default errorController;
