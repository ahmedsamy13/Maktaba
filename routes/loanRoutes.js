import express from 'express';
import * as authController from '../controllers/authController.js';
import * as loanController from '../controllers/loanController.js';
import validateBody from '../validations/validateBody.js';
import validateQuery from '../validations/validateQuery.js';
import {
  borrowLoanSchema,
  loansQuerySchema,
} from '../validations/loanValidation.js';

// Routes for /api/v1/loans (mounted in app.js).
// Any logged-in user (member or admin) can borrow, return and view a loan;
// listing all loans is admin-only. Guests are rejected by protect (401).

const router = express.Router();

router.post(
  '/',
  authController.protect,
  validateBody(borrowLoanSchema),
  loanController.borrowBook,
);

router.get(
  '/',
  authController.protect,
  authController.restrictTo('admin'),
  validateQuery(loansQuerySchema),
  loanController.getAllLoans,
);

router.get(
  '/current',
  authController.protect,
  authController.restrictTo('admin'),
  loanController.getCurrentLoans,
);

router.get('/:id', authController.protect, loanController.getLoan);

router.post('/:id/return', authController.protect, loanController.returnBook);

export default router;
