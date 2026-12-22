import prisma from '../config/prisma.js';
import catchAsync from '../utils/catchAsync.js';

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
