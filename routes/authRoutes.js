import express from 'express';
import { z } from 'zod';
import * as authController from '../controllers/authController.js';
import validateBody from '../utils/validate.js';
import { authRateLimiter } from '../utils/rateLimit.js';

// Router for everything under /api/v1/auth (CONTEXT §6), mounted in app.js.
// Every auth route is rate-limited (stricter than the general Phase 0 limit).

const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

const registerPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, {
    message: 'Password must be at most 72 bytes',
  });

// strictObject rejects unknown fields, so a client-supplied `role` is a 400
// instead of being silently dropped or, worse, stored.
// confirmPassword is required and must match password; it is compared here
// and never stored or passed to Prisma.
const registerSchema = z
  .strictObject({
    name: z.string().trim().min(1, 'Name is required').max(100),
    email: emailSchema,
    password: registerPasswordSchema,
    confirmPassword: z.string().min(1, 'Confirm password is required'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords are not the same',
    path: ['confirmPassword'],
  });

const loginSchema = z.strictObject({
  email: emailSchema,
  password: z.string().min(1, 'Password is required').max(256),
});

const router = express.Router();

router.use(authRateLimiter);

router.post('/register', validateBody(registerSchema), authController.register);
router.post('/login', validateBody(loginSchema), authController.login);

export default router;
