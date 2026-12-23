import express from 'express';
import {
  signup,
  loginLegacy,
  forgotPassword,
  resetPassword,
  updatePassword,
  protect,
  restrictTo,
} from '../controllers/authController.js';
import {
  getMe,
  updateMe,
  deleteMe,
  getAllUsers,
  createUser,
  getUser,
  updateUser,
  deleteUser,
} from '../controllers/userController.js';
import { authRateLimiter } from '../utils/rateLimit.js';

// Everything under /api/v1/users (mounted in app.js).

const router = express.Router();

// Public auth routes (no token needed)
router.post('/signup', authRateLimiter, signup);
router.post('/login', authRateLimiter, loginLegacy);
router.post('/forgotPassword', forgotPassword);
router.patch('/resetPassword/:token', resetPassword);

// Logged-in routes. These must stay BEFORE the admin /:id routes below,
// otherwise Express would treat "me" as an :id value.
router.patch('/updatePassword', protect, updatePassword);
router.get('/me', protect, getMe);
router.patch('/updateMe', protect, updateMe);
router.delete('/deleteMe', protect, deleteMe);

// Admin routes: router.use guards everything registered after this line.
router.use(protect, restrictTo('admin'));

router.route('/').get(getAllUsers).post(createUser);
router.route('/:id').get(getUser).patch(updateUser).delete(deleteUser);

export default router;
