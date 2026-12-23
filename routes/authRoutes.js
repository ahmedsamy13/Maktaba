import express from 'express';
import { register, login } from '../controllers/authController.js';
import validateBody from '../validations/validateBody.js';
import { loginSchema, registerSchema } from '../validations/authValidation.js';
import { authRateLimiter } from '../utils/rateLimit.js';

// Everything under /api/v1/auth (mounted in app.js), rate-limited.

const router = express.Router();

router.use(authRateLimiter);

router.route('/register').post(validateBody(registerSchema), register);
router.route('/login').post(validateBody(loginSchema), login);

export default router;
