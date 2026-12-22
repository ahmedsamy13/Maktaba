import express from 'express';
import * as authController from '../controllers/authController.js';
import * as bookController from '../controllers/bookController.js';
import validateBody from '../validations/validateBody.js';
import { createBookSchema } from '../validations/bookValidation.js';

// Router for everything under /api/v1/books (mounted in app.js).
// Deny by default: every route here needs a valid token, and writes are
// admin-only. Input schemas live in validations/bookValidation.js.

const router = express.Router();

router.post(
  '/',
  authController.protect,
  authController.restrictTo('admin'),
  validateBody(createBookSchema),
  bookController.createBook,
);

export default router;
