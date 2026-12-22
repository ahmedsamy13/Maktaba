import prisma from '../config/prisma.js';
import catchAsync from '../utils/catchAsync.js';
import AppError from '../utils/AppError.js';

// Fields safe to send to clients; the select is explicit so internal
// columns can never leak through a future schema change.
const BOOK_PUBLIC_SELECT = {
  id: true,
  title: true,
  author: true,
  isbn: true,
  publishedYear: true,
  totalCopies: true,
  availableCopies: true,
  deletedAt: true,
  createdAt: true,
};

/**
 * createBook — POST /api/v1/books  (admin only, enforced in bookRoutes)
 * Body arrives Zod-validated by validations/bookValidation.js and is never
 * passed to Prisma as-is: each field is picked explicitly here, and
 * availableCopies starts equal to totalCopies. A duplicate ISBN surfaces
 * from the unique constraint as 409 ISBN_TAKEN via errorController (P2002).
 * Responds 201 { status: 'success', data: { book } }.
 */
// eslint-disable-next-line no-unused-vars,import/prefer-default-export
export const createBook = catchAsync(async (req, res) => {
  const { title, author, isbn, publishedYear, totalCopies } = req.body;
  const book = await prisma.book.create({
    data: {
      title,
      author,
      isbn,
      publishedYear,
      totalCopies,
      availableCopies: totalCopies,
    },
    select: BOOK_PUBLIC_SELECT,
  });
  return res.status(201).json({ status: 'success', data: { book } });
});

/**
 * getBook — GET /api/v1/books/:id  (public)
 * Returns one book by id. Soft-deleted books are hidden (AGENTS §6), so a
 * deleted id is answered exactly like a missing one: 404 NOT_FOUND.
 * Responds 200 { status: 'success', data: { book } }.
 */
export const getBook = catchAsync(async (req, res, next) => {
  const book = await prisma.book.findFirst({
    where: { id: req.params.id, deletedAt: null },
    select: BOOK_PUBLIC_SELECT,
  });
  if (!book)
    return next(new AppError(404, 'NOT_FOUND', 'No book found with that ID'));
  return res.status(200).json({ status: 'success', data: { book } });
});
