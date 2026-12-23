import prisma from '../config/prisma.js';
import AppError from '../utils/AppError.js';
import catchAsync from '../utils/catchAsync.js';

const LOAN_DAYS = 14;
const MAX_OPEN_LOANS = 3;
const FINE_PER_DAY = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

// Loan fields sent to clients, plus book info and safe user info
const loanFields = {
  id: true,
  userId: true,
  bookId: true,
  borrowedAt: true,
  dueAt: true,
  returnedAt: true,
  fine: true,
  book: {
    select: { id: true, title: true, author: true, isbn: true },
  },
  user: {
    select: { id: true, name: true, email: true },
  },
};

const loanNotFound = () =>
  new AppError(404, 'NOT_FOUND', 'No loan found with that ID');

// 5 EGP per late day; any part of a day counts
const calculateFine = (dueAt, returnedAt) => {
  const lateMs = returnedAt.getTime() - dueAt.getTime();
  if (lateMs <= 0) return 0;
  return Math.ceil(lateMs / DAY_MS) * FINE_PER_DAY;
};

// POST /loans — member or admin, always for self
export const borrowBook = catchAsync(async (req, res) => {
  const { bookId } = req.body;
  const userId = req.user.id;

  const loan = await prisma.$transaction(async (tx) => {
    // Why the lock: parallel requests from the same user cannot exceed the limit
    await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${userId} FOR UPDATE`;

    const now = new Date();

    const openLoans = await tx.loan.findMany({
      where: { userId, returnedAt: null },
      select: { bookId: true, dueAt: true },
    });

    if (openLoans.length >= MAX_OPEN_LOANS)
      throw new AppError(409, 'LOAN_LIMIT', 'You can only have 3 open loans');

    if (openLoans.some((openLoan) => openLoan.dueAt < now))
      throw new AppError(409, 'HAS_OVERDUE', 'You have an overdue book');

    if (openLoans.some((openLoan) => openLoan.bookId === bookId))
      throw new AppError(
        409,
        'ALREADY_BORROWED',
        'You already borrowed this book',
      );

    const book = await tx.book.findFirst({
      where: { id: bookId, deletedAt: null },
      select: { id: true },
    });
    if (!book)
      throw new AppError(404, 'NOT_FOUND', 'No book found with that ID');

    // Conditional decrement: the last copy can only go to one request
    const { count } = await tx.book.updateMany({
      where: { id: bookId, deletedAt: null, availableCopies: { gt: 0 } },
      data: { availableCopies: { decrement: 1 } },
    });
    if (count === 0)
      throw new AppError(409, 'NO_COPIES', 'No copies available');

    const dueAt = new Date(now.getTime() + LOAN_DAYS * DAY_MS);

    return tx.loan.create({
      data: { userId, bookId, borrowedAt: now, dueAt },
      select: loanFields,
    });
  });

  res.status(201).json({ status: 'success', data: { loan } });
});

// POST /loans/:id/return — owner or admin
export const returnBook = catchAsync(async (req, res) => {
  const { id } = req.params;

  const existing = await prisma.loan.findUnique({ where: { id } });
  if (!existing) throw loanNotFound();

  const isOwner = existing.userId === req.user.id;
  const isAdmin = req.user.role === 'admin';
  if (!isOwner && !isAdmin)
    throw new AppError(403, 'FORBIDDEN', 'You can only return your own loans');

  const loan = await prisma.$transaction(async (tx) => {
    const now = new Date();
    const fine = calculateFine(existing.dueAt, now);

    // Conditional update: prevents double returns and double copy returns
    const { count } = await tx.loan.updateMany({
      where: { id, returnedAt: null },
      data: { returnedAt: now, fine },
    });
    if (count === 0)
      throw new AppError(
        409,
        'ALREADY_RETURNED',
        'This loan was already returned',
      );

    await tx.book.update({
      where: { id: existing.bookId },
      data: { availableCopies: { increment: 1 } },
    });

    return tx.loan.findUnique({ where: { id }, select: loanFields });
  });

  res.json({ status: 'success', data: { loan } });
});

// GET /me/loans — only my own loans, no filters or pagination
export const getMyLoans = catchAsync(async (req, res) => {
  const loans = await prisma.loan.findMany({
    where: { userId: req.user.id },
    select: loanFields,
    orderBy: [{ borrowedAt: 'desc' }, { id: 'asc' }],
  });

  res.json({ status: 'success', results: loans.length, data: { loans } });
});

// GET /loans/:id — owner or admin
export const getLoan = catchAsync(async (req, res) => {
  const loan = await prisma.loan.findUnique({
    where: { id: req.params.id },
    select: loanFields,
  });
  if (!loan) throw loanNotFound();

  const isOwner = loan.userId === req.user.id;
  const isAdmin = req.user.role === 'admin';
  if (!isOwner && !isAdmin)
    throw new AppError(403, 'FORBIDDEN', 'You can only view your own loans');

  res.json({ status: 'success', data: { loan } });
});

// GET /loans/current (admin only) — all open loans (returned ones are excluded)
export const getCurrentLoans = catchAsync(async (req, res) => {
  const loans = await prisma.loan.findMany({
    where: { returnedAt: null },
    select: loanFields,
    orderBy: [{ borrowedAt: 'desc' }, { id: 'asc' }],
  });

  res.json({ status: 'success', results: loans.length, data: { loans } });
});

// GET /loans (admin only) — optional ?status=active|overdue|returned
export const getAllLoans = catchAsync(async (req, res) => {
  const { status } = req.validatedQuery;
  const now = new Date();

  const where = {};
  if (status === 'active') {
    where.returnedAt = null;
    where.dueAt = { gte: now };
  } else if (status === 'overdue') {
    where.returnedAt = null;
    where.dueAt = { lt: now };
  } else if (status === 'returned') {
    where.returnedAt = { not: null };
  }

  const loans = await prisma.loan.findMany({
    where,
    select: loanFields,
    orderBy: [{ borrowedAt: 'desc' }, { id: 'asc' }],
  });

  res.json({ status: 'success', results: loans.length, data: { loans } });
});
