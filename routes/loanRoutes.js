import express from 'express';
import { protect, restrictTo } from '../controllers/authController.js';
import {
  borrowBook,
  getAllLoans,
  getCurrentLoans,
  getLoan,
  returnBook,
} from '../controllers/loanController.js';
import validateBody from '../validations/validateBody.js';
import validateQuery from '../validations/validateQuery.js';
import {
  borrowLoanSchema,
  loansQuerySchema,
} from '../validations/loanValidation.js';

// Everything under /api/v1/loans (mounted in app.js).
// Any logged-in user can borrow/return/view a loan; listing is admin-only.

const router = express.Router();

router
  .route('/')
  .post(protect, validateBody(borrowLoanSchema), borrowBook)
  .get(
    protect,
    restrictTo('admin'),
    validateQuery(loansQuerySchema),
    getAllLoans,
  );

// Must stay before /:id, otherwise Express would read "current" as an id.
router.route('/current').get(protect, restrictTo('admin'), getCurrentLoans);

router.route('/:id').get(protect, getLoan);

router.route('/:id/return').post(protect, returnBook);

export default router;
