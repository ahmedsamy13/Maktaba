import express from 'express';
import { protect } from '../controllers/authController.js';
import {
  createReview,
  getBookReviews,
  updateReview,
  deleteReview,
} from '../controllers/reviewController.js';
import validateBody from '../validations/validateBody.js';
import {
  createReviewSchema,
  updateReviewSchema,
} from '../validations/reviewValidation.js';

// Review routes, mounted at /api/v1 in app.js (full paths here).
// Listing a book's reviews is public; writing needs a login.

const router = express.Router();

router
  .route('/books/:id/reviews')
  .post(protect, validateBody(createReviewSchema), createReview)
  .get(getBookReviews);

router
  .route('/reviews/:id')
  .patch(protect, validateBody(updateReviewSchema), updateReview)
  .delete(protect, deleteReview);

export default router;
