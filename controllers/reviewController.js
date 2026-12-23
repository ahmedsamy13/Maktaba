import prisma from '../config/prisma.js';
import AppError from '../utils/AppError.js';
import catchAsync from '../utils/catchAsync.js';

// Review fields sent to clients, plus the reviewer's safe info
const reviewFields = {
  id: true,
  rating: true,
  comment: true,
  userId: true,
  bookId: true,
  createdAt: true,
  user: {
    select: { id: true, name: true },
  },
};

const bookNotFound = () =>
  new AppError(404, 'NOT_FOUND', 'No book found with that ID');

const reviewNotFound = () =>
  new AppError(404, 'NOT_FOUND', 'No review found with that ID');

const findBook = async (bookId) => {
  const book = await prisma.book.findFirst({
    where: { id: bookId, deletedAt: null },
    select: { id: true },
  });
  if (!book) throw bookNotFound();
  return book;
};

// POST /books/:id/reviews — only members who borrowed the book, once per book
export const createReview = catchAsync(async (req, res) => {
  const { id: bookId } = req.params;
  const { rating, comment } = req.body;

  await findBook(bookId);

  const loan = await prisma.loan.findFirst({
    where: { userId: req.user.id, bookId },
    select: { id: true },
  });
  if (!loan)
    throw new AppError(
      403,
      'FORBIDDEN',
      'You can only review a book you have borrowed',
    );

  const existing = await prisma.review.findFirst({
    where: { userId: req.user.id, bookId },
    select: { id: true },
  });
  if (existing)
    throw new AppError(409, 'REVIEW_EXISTS', 'You already reviewed this book');

  const review = await prisma.review.create({
    data: { rating, comment, userId: req.user.id, bookId },
    select: reviewFields,
  });

  res.status(201).json({ status: 'success', data: { review } });
});

// GET /books/:id/reviews — public, newest first
export const getBookReviews = catchAsync(async (req, res) => {
  const { id: bookId } = req.params;

  await findBook(bookId);

  const reviews = await prisma.review.findMany({
    where: { bookId },
    select: reviewFields,
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
  });

  res.json({ status: 'success', results: reviews.length, data: { reviews } });
});

// PATCH /reviews/:id — the review owner only
export const updateReview = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { rating, comment } = req.body;

  const existing = await prisma.review.findUnique({
    where: { id },
    select: { userId: true },
  });
  if (!existing) throw reviewNotFound();

  if (existing.userId !== req.user.id)
    throw new AppError(403, 'FORBIDDEN', 'You can only edit your own reviews');

  const review = await prisma.review.update({
    where: { id },
    data: { rating, comment },
    select: reviewFields,
  });

  res.json({ status: 'success', data: { review } });
});

// DELETE /reviews/:id — the review owner or an admin
export const deleteReview = catchAsync(async (req, res) => {
  const { id } = req.params;

  const existing = await prisma.review.findUnique({
    where: { id },
    select: { userId: true },
  });
  if (!existing) throw reviewNotFound();

  const isOwner = existing.userId === req.user.id;
  const isAdmin = req.user.role === 'admin';
  if (!isOwner && !isAdmin)
    throw new AppError(
      403,
      'FORBIDDEN',
      'You can only delete your own reviews',
    );

  await prisma.review.delete({ where: { id } });

  res.sendStatus(204);
});
