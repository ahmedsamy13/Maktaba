import express from 'express';
import morgan from 'morgan';
import { config } from './config/env.js';
import AppError from './utils/AppError.js';
import errorController from './controllers/errorController.js';
import userRouter from './routes/userRoutes.js';
import authRouter from './routes/authRoutes.js';
import bookRouter from './routes/bookRoutes.js';
import loanRouter from './routes/loanRoutes.js';
import meRouter from './routes/meRoutes.js';
import reviewRouter from './routes/reviewRoutes.js';

/**
 * app.js — builds the Express application WITHOUT listening on a port.
 * Keeping it separate from server.js lets tests import the app and drive it
 * over HTTP on a random port, and lets server.js own startup/shutdown.
 */
const app = express();

// HTTP request logger — development only (too noisy, and no info gain, in production)
if (config.env === 'development') app.use(morgan('dev'));

// Parses JSON request bodies into req.body. The 10kb limit rejects huge/abusive payloads early.
app.use(express.json({ limit: '10kb' }));

// Middleware: stamps every request with its arrival time (req.requestTime).
// Arrow function = the middleware itself; it must call next() to continue the chain.
app.use((req, res, next) => {
  req.requestTime = new Date().toISOString();
  next();
});

// Routes: CONTEXT auth under /api/v1/auth; legacy template user routes under
// /api/v1/users (kept by owner decision — see routes/userRoutes.js).
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/books', bookRouter);
app.use('/api/v1/loans', loanRouter);
app.use('/api/v1/me', meRouter);
app.use('/api/v1', reviewRouter);
app.use('/api/v1/users', userRouter);

// Catch-all for unmatched URLs: turns "no such route" into a 404 AppError
// that flows through the same errorController as every other error.
app.all('*', (req, res, next) => {
  next(
    new AppError(
      404,
      'NOT_FOUND',
      `${req.originalUrl} does not exist on this server.`,
    ),
  );
});

// Final error handler — must be registered LAST so it catches errors from all above.
app.use(errorController);

export default app;
