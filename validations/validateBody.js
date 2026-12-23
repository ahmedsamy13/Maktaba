import AppError from '../utils/AppError.js';

// Parses req.body with a Zod schema (strictObject rejects unknown fields)
// and replaces req.body with the parsed value, before any DB access.
// Failures become 400 VALIDATION_ERROR with all messages joined.
const validateBody = (schema) => (req, res, next) => {
  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    const message = parsed.error.issues
      .map((issue) => issue.message)
      .join('; ');
    return next(new AppError(400, 'VALIDATION_ERROR', message));
  }
  req.body = parsed.data;
  return next();
};

export default validateBody;
