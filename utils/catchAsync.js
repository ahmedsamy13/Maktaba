/**
 * catchAsync — wraps an async route handler so rejected promises are forwarded
 * to Express's error handler (`next(err)`) instead of crashing the process.
 *
 * Usage:  export const login = catchAsync(async (req, res, next) => { ... });
 * Without this wrapper, an `await` throwing inside a handler would become an
 * unhandled rejection and the request would hang.
 *
 * @param {Function} fn  The async (req, res, next) handler to wrap.
 * @returns {Function}   A normal Express handler with error forwarding built in.
 */
const catchAsync = (fn) => (req, res, next) => {
  fn(req, res, next).catch((err) => next(err));
};

export default catchAsync;
