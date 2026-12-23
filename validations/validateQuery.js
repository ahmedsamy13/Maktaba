import AppError from '../utils/AppError.js';

// One simple validate middleware for all modules: parse req.query with the
// given Zod schema (strictObject rejects unknown parameters) and expose the
// parsed result as req.validatedQuery.
const validateQuery = (schema) => (req, res, next) => {
  const parsed = schema.safeParse(req.query ?? {});
  if (!parsed.success) {
    const message = parsed.error.issues
      .map((issue) => issue.message)
      .join('; ');
    return next(new AppError(400, 'VALIDATION_ERROR', message));
  }
  req.validatedQuery = parsed.data;
  return next();
};

export default validateQuery;
