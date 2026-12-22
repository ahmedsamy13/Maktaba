import AppError from '../utils/AppError.js';

/**
 * validateBody — middleware factory: parses req.body with a Zod schema
 * (strictObject schemas reject unknown fields) and replaces req.body with
 * the parsed value, so handlers only ever see validated, normalized input.
 * Validation runs before any database access. Failures become
 * 400 VALIDATION_ERROR with every issue message joined into one string.
 *
 * @param {object} schema  Zod schema for the request body.
 * @returns {Function} Express middleware.
 */
const validateBody =
  (schema) =>
  (req, res, next) => {
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      const message = parsed.error.issues.map((issue) => issue.message).join('; ');
      return next(new AppError(400, 'VALIDATION_ERROR', message));
    }
    req.body = parsed.data;
    return next();
  };

export default validateBody;
