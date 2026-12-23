import express from 'express';
import { protect } from '../controllers/authController.js';
import { getMyLoans } from '../controllers/loanController.js';

// Everything under /api/v1/me (mounted in app.js): the logged-in user only.

const router = express.Router();

router.get('/loans', protect, getMyLoans);

export default router;
