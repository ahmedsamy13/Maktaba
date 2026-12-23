import express from 'express';
import * as authController from '../controllers/authController.js';
import * as reviewController from '../controllers/reviewController.js';
import validateBody from '../validations/validateBody.js';
import {
  createReviewSchema,
  updateReviewSchema,
} from '../validations/reviewValidation.js';

// Routes for reviews, mounted at /api/v1 in app.js (full paths here).
// Listing reviews of a book is public; writing requires login.

const router = express.Router();

router.post(
  '/books/:id/reviews',
  authController.protect,
  validateBody(createReviewSchema),
  reviewController.createReview,
);

router.get('/books/:id/reviews', reviewController.getBookReviews);

router.patch(
  '/reviews/:id',
  authController.protect,
  validateBody(updateReviewSchema),
  reviewController.updateReview,
);

router.delete(
  '/reviews/:id',
  authController.protect,
  reviewController.deleteReview,
);

export default router;
