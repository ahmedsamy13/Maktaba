import express from 'express';
import * as authController from '../controllers/authController.js';
import validateBody from '../validations/validateBody.js';
import { loginSchema, registerSchema } from '../validations/authValidation.js';
import { authRateLimiter } from '../utils/rateLimit.js';

// Router for everything under /api/v1/auth (CONTEXT §6), mounted in app.js.
// Every auth route is rate-limited (stricter than the general Phase 0 limit).
// All input schemas live in validations/ (authValidation.js).

const router = express.Router();

router.use(authRateLimiter);

router.post('/register', validateBody(registerSchema), authController.register);
router.post('/login', validateBody(loginSchema), authController.login);

export default router;
