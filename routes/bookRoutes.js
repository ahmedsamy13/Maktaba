import express from 'express';
import { protect, restrictTo } from '../controllers/authController.js';
import {
  getAllBooks,
  getDeletedBooks,
  getBook,
  createBook,
  updateBook,
  deleteBook,
} from '../controllers/bookController.js';
import validateBody from '../validations/validateBody.js';
import validateQuery from '../validations/validateQuery.js';
import {
  createBookSchema,
  getAllBooksQuerySchema,
  updateBookSchema,
} from '../validations/bookValidation.js';

// Everything under /api/v1/books (mounted in app.js).
// Reads are public; writes need a token + admin role.

const router = express.Router();

router
  .route('/')
  .get(validateQuery(getAllBooksQuerySchema), getAllBooks)
  .post(
    protect,
    restrictTo('admin'),
    validateBody(createBookSchema),
    createBook,
  );

// Must stay before /:id, otherwise Express would read "deleted" as an id.
router
  .route('/deleted')
  .get(
    protect,
    restrictTo('admin'),
    validateQuery(getAllBooksQuerySchema),
    getDeletedBooks,
  );

router
  .route('/:id')
  .get(getBook)
  .patch(
    protect,
    restrictTo('admin'),
    validateBody(updateBookSchema),
    updateBook,
  )
  .delete(protect, restrictTo('admin'), deleteBook);

export default router;
