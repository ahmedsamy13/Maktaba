import express from 'express';
import * as authController from '../controllers/authController.js';
import * as userController from '../controllers/userController.js';
import { authRateLimiter } from '../utils/rateLimit.js';

// Router for everything under /api/v1/users (mounted in app.js).
const router = express.Router();

// --- Public auth routes (no token needed) ---
router.post('/signup', authRateLimiter, authController.signup);
router.post('/login', authRateLimiter, authController.loginLegacy);
router.post('/forgotPassword', authController.forgotPassword);
router.patch('/resetPassword/:token', authController.resetPassword);

// --- Logged-in routes (valid Bearer token required: `protect`) ---
// NOTE: /me, /updateMe, /deleteMe and /updatePassword are declared BEFORE the
// admin /:id routes below, otherwise Express would treat "me" as an :id value.
router.patch(
  '/updatePassword',
  authController.protect,
  authController.updatePassword,
);
router.get('/me', authController.protect, userController.getMe);
router.patch('/updateMe', authController.protect, userController.updateMe);
router.delete('/deleteMe', authController.protect, userController.deleteMe);

// --- Admin routes ---
// From here on, EVERY route needs a valid token AND the admin role.
// router.use applies the guards to all routes registered after this line.
router.use(authController.protect, authController.restrictTo('admin'));

router
  .route('/')
  .get(userController.getAllUsers)
  .post(userController.createUser);

router
  .route('/:id')
  .get(userController.getUser)
  .patch(userController.updateUser)
  .delete(userController.deleteUser);

export default router;
