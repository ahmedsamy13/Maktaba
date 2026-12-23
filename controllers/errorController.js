import { Prisma } from '@prisma/client';
import AppError from '../utils/AppError.js';

// Prisma error codes: https://www.prisma.io/docs/orm/reference/error-reference

// The one error handler for the whole app.
// Known errors become the unified shape { error: { code, message } };
// anything else becomes a generic 500 (logged, never leaked).
// eslint-disable-next-line no-unused-vars -- `next` must stay: Express detects error handlers by arity (4 args)
const errorController = (err, req, res, next) => {
  let handled = err;

  if (!(err instanceof AppError)) {
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      if (err.code === 'P2002') {
        // Unique constraint failed: pick the code by the field that collided.
        const target = err.meta?.target;
        const field = (
          Array.isArray(target) ? target.join(', ') : String(target ?? '')
        ).toLowerCase();
        if (field.includes('email'))
          handled = new AppError(409, 'EMAIL_TAKEN', 'Email already taken');
        else if (field.includes('isbn'))
          handled = new AppError(409, 'ISBN_TAKEN', 'ISBN already taken');
        else if (field.includes('userid') && field.includes('bookid'))
          handled = new AppError(
            409,
            'REVIEW_EXISTS',
            'You already reviewed this book',
          );
        else
          handled = new AppError(
            409,
            'VALIDATION_ERROR',
            'Duplicate value. Please use another value.',
          );
      } else if (err.code === 'P2025') {
        handled = new AppError(
          404,
          'NOT_FOUND',
          'No record found with that ID',
        );
      } else if (err.code === 'P2003') {
        handled = new AppError(
          400,
          'VALIDATION_ERROR',
          'Invalid reference: the related record does not exist',
        );
      }
    } else if (err instanceof Prisma.PrismaClientValidationError) {
      handled = new AppError(
        400,
        'VALIDATION_ERROR',
        'Invalid input data. Please check the fields you sent.',
      );
    } else if (
      err.type === 'entity.parse.failed' ||
      (err instanceof SyntaxError && 'body' in err)
    ) {
      handled = new AppError(
        400,
        'VALIDATION_ERROR',
        'Invalid JSON body. Use valid JSON with ordinary spaces.',
      );
    } else if (
      err.name === 'JsonWebTokenError' ||
      err.name === 'TokenExpiredError' ||
      err.name === 'NotBeforeError'
    ) {
      handled = new AppError(
        401,
        'UNAUTHORIZED',
        'Invalid token. Please log in again.',
      );
    }
  }

  handled.statusCode = handled.statusCode || 500;
  handled.code = handled.code || 'INTERNAL_ERROR';

  if (handled.isOperational) {
    return res.status(handled.statusCode).json({
      error: { code: handled.code, message: handled.message },
    });
  }
  console.error('ERROR', handled);
  return res.status(500).json({
    error: { code: 'INTERNAL_ERROR', message: 'Internal server error' },
  });
};

export default errorController;
