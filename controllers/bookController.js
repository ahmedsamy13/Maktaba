import prisma from '../config/prisma.js';
import AppError from '../utils/AppError.js';
import catchAsync from '../utils/catchAsync.js';

// Only these fields are sent to clients
const bookFields = {
  id: true,
  title: true,
  author: true,
  isbn: true,
  publishedYear: true,
  totalCopies: true,
  availableCopies: true,
  createdAt: true,
};

const bookNotFound = () =>
  new AppError(404, 'NOT_FOUND', 'No book found with that ID');

// Lock book before updating or deleting
async function findBookForUpdate(tx, id) {
  const [book] = await tx.$queryRaw`
    SELECT *
    FROM "Book"
    WHERE id = ${id}
    AND "deletedAt" IS NULL
    FOR UPDATE
  `;

  if (!book) throw bookNotFound();

  return book;
}

// GET /books
export const getAllBooks = catchAsync(async (req, res) => {
  const { search, page, limit } = req.validatedQuery;

  const where = {
    deletedAt: null,
    ...(search && {
      OR: [
        { title: { contains: search, mode: 'insensitive' } },
        { author: { contains: search, mode: 'insensitive' } },
      ],
    }),
  };

  const [total, books] = await prisma.$transaction(
    [
      prisma.book.count({ where }),
      prisma.book.findMany({
        where,
        select: bookFields,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ],
    {
      isolationLevel: 'RepeatableRead',
    },
  );

  res.json({
    status: 'success',
    results: books.length,
    meta: { page, limit, total },
    data: { books },
  });
});

// GET /books/deleted (admin only) — list soft-deleted books
export const getDeletedBooks = catchAsync(async (req, res) => {
  const { search, page, limit } = req.validatedQuery;

  const where = {
    deletedAt: { not: null },
    ...(search && {
      OR: [
        { title: { contains: search, mode: 'insensitive' } },
        { author: { contains: search, mode: 'insensitive' } },
      ],
    }),
  };

  const [total, books] = await prisma.$transaction(
    [
      prisma.book.count({ where }),
      prisma.book.findMany({
        where,
        select: { ...bookFields, deletedAt: true },
        orderBy: [{ deletedAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ],
    {
      isolationLevel: 'RepeatableRead',
    },
  );

  res.json({
    status: 'success',
    results: books.length,
    meta: { page, limit, total },
    data: { books },
  });
});

// GET /books/:id
export const getBook = catchAsync(async (req, res) => {
  const book = await prisma.book.findFirst({
    where: {
      id: req.params.id,
      deletedAt: null,
    },
    select: bookFields,
  });

  if (!book) throw bookNotFound();

  res.json({
    status: 'success',
    data: { book },
  });
});

// POST /books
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
    select: bookFields,
  });

  res.status(201).json({
    status: 'success',
    data: { book },
  });
});

// PATCH /books/:id
export const updateBook = catchAsync(async (req, res) => {
  const { id } = req.params;

  const { title, author, isbn, publishedYear, totalCopies } = req.body;

  const book = await prisma.$transaction(async (tx) => {
    const oldBook = await findBookForUpdate(tx, id);

    let availableCopies;

    if (totalCopies !== undefined) {
      const difference = totalCopies - oldBook.totalCopies;

      availableCopies = oldBook.availableCopies + difference;

      if (availableCopies < 0) {
        throw new AppError(409, 'BOOK_ON_LOAN', 'Too many copies are on loan');
      }
    }

    return tx.book.update({
      where: { id },
      data: {
        title,
        author,
        isbn,
        publishedYear,
        totalCopies,
        availableCopies,
      },
      select: bookFields,
    });
  });

  res.json({
    status: 'success',
    data: { book },
  });
});

// DELETE /books/:id
export const deleteBook = catchAsync(async (req, res) => {
  const { id } = req.params;

  await prisma.$transaction(async (tx) => {
    await findBookForUpdate(tx, id);

    const openLoans = await tx.loan.count({
      where: {
        bookId: id,
        returnedAt: null,
      },
    });

    if (openLoans > 0) {
      throw new AppError(409, 'BOOK_ON_LOAN', 'This book has copies on loan');
    }

    // Soft delete
    await tx.book.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  });

  res.sendStatus(204);
});
