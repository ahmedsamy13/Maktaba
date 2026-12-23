import express from 'express';
import * as authController from '../controllers/authController.js';
import * as bookController from '../controllers/bookController.js';
import validateBody from '../validations/validateBody.js';
import validateQuery from '../validations/validateQuery.js';
import {
  createBookSchema,
  getAllBooksQuerySchema,
  updateBookSchema,
} from '../validations/bookValidation.js';

// Router for everything under /api/v1/books (mounted in app.js).
// Reads are public (CONTEXT §6); writes are deny-by-default (token + admin).
// Input schemas live in validations/bookValidation.js.
// Literal routes come before /:id.

const router = express.Router();

router.get(
  '/',
  validateQuery(getAllBooksQuerySchema),
  bookController.getAllBooks,
);
router.get(
  '/deleted',
  authController.protect,
  authController.restrictTo('admin'),
  validateQuery(getAllBooksQuerySchema),
  bookController.getDeletedBooks,
);
router.get('/:id', bookController.getBook);

router.post(
  '/',
  authController.protect,
  authController.restrictTo('admin'),
  validateBody(createBookSchema),
  bookController.createBook,
);

router.patch(
  '/:id',
  authController.protect,
  authController.restrictTo('admin'),
  validateBody(updateBookSchema),
  bookController.updateBook,
);

router.delete(
  '/:id',
  authController.protect,
  authController.restrictTo('admin'),
  bookController.deleteBook,
);

export default router;
