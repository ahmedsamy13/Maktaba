// Forwards async errors to next(err) instead of crashing the process.
// Without this, an await throwing in a handler becomes an unhandled
// rejection and the request hangs (or the server goes down).
const catchAsync = (fn) => (req, res, next) => {
  fn(req, res, next).catch((err) => next(err));
};

export default catchAsync;
