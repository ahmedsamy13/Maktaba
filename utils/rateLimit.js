import { rateLimit } from 'express-rate-limit';

const AUTH_WINDOW_MS = 15 * 60 * 1000;
const AUTH_MAX_ATTEMPTS = 20;

/**
 * authRateLimiter — strict limit for credential endpoints (register/login,
 * legacy signup/login): 20 attempts per IP per 15 minutes. Rejections use
 * the unified error shape with code RATE_LIMITED (429). A stricter limit
 * applies to /auth than the general limit planned for Phase 0.
 */
export const authRateLimiter = rateLimit({
  windowMs: AUTH_WINDOW_MS,
  limit: AUTH_MAX_ATTEMPTS,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many attempts. Try again later.',
      },
    });
  },
});

export default authRateLimiter;
