import AppError from '../utils/AppError.js';

/**
 * flattenQuery — Express's extended query parser turns `?price[gte]=10` into
 * nested objects (`{ price: { gte: '10' } }`); flatten them back to
 * `price[gte]` keys so a Zod strictObject schema can validate every
 * parameter explicitly and reject anything unknown.
 *
 * @param {object} query  req.query as parsed by Express.
 * @returns {object} Flat key/value pairs.
 */
const flattenQuery = (query) =>
  Object.entries(query).reduce((flat, [key, value]) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return {
        ...flat,
        ...Object.fromEntries(
          Object.entries(value).map(([subKey, subValue]) => [
            `${key}[${subKey}]`,
            subValue,
          ]),
        ),
      };
    }
    return { ...flat, [key]: value };
  }, {});

/**
 * validateQuery — middleware factory: parses req.query with a Zod schema
 * (strictObject schemas reject unknown parameters) and exposes the parsed,
 * coerced value as req.validatedQuery. req.query itself is a read-only getter
 * in Express and is deliberately not reassigned.
 * Runs before any database access; failures become 400 VALIDATION_ERROR with
 * every issue message joined into one string.
 *
 * @param {object} schema  Zod schema for the query string.
 * @returns {Function} Express middleware.
 */
const validateQuery = (schema) => (req, res, next) => {
  const parsed = schema.safeParse(flattenQuery(req.query ?? {}));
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
