import express from 'express';
import * as authController from '../controllers/authController.js';
import * as loanController from '../controllers/loanController.js';

// Routes for /api/v1/me (mounted in app.js).
// Every route here is for the logged-in user only.

const router = express.Router();

router.get('/loans', authController.protect, loanController.getMyLoans);

export default router;
