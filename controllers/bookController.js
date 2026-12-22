import prisma from '../config/prisma.js';
import catchAsync from '../utils/catchAsync.js';
import AppError from '../utils/AppError.js';
import {
  BOOK_PUBLIC_FIELDS,
  BOOK_RANGE_FIELDS,
  RANGE_OPERATORS,
} from '../validations/bookValidation.js';

// Fields safe to send to clients; the select is explicit so internal
// columns can never leak through a future schema change.
const BOOK_PUBLIC_SELECT = Object.fromEntries(
  BOOK_PUBLIC_FIELDS.map((field) => [field, true]),
);

const DEFAULT_SORT = '-createdAt';

/**
 * buildBookWhere — turns the validated query into a Prisma `where`.
 * Soft-deleted books are always excluded (AGENTS §6). `search` matches
 * title or author (case-insensitive); `author` and `available` filter;
 * `field[gte|gt|lte|lt]` becomes a numeric range on that field.
 *
 * @param {object} query  req.validatedQuery.
 * @returns {object} Prisma where clause.
 */
const buildBookWhere = (query) => {
  const where = { deletedAt: null };
  if (query.search) {
    where.OR = [
      { title: { contains: query.search, mode: 'insensitive' } },
      { author: { contains: query.search, mode: 'insensitive' } },
    ];
  }
  if (query.author) {
    where.author = { contains: query.author, mode: 'insensitive' };
  }
  BOOK_RANGE_FIELDS.forEach((field) => {
    const range = RANGE_OPERATORS.reduce((acc, operator) => {
      const value = query[`${field}[${operator}]`];
      return value === undefined ? acc : { ...acc, [operator]: value };
    }, {});
    if (Object.keys(range).length > 0) where[field] = range;
  });
  if (query.available !== undefined) {
    where.availableCopies = {
      ...where.availableCopies,
      ...(query.available ? { gt: 0 } : { equals: 0 }),
    };
  }
  return where;
};

/**
 * buildBookOrderBy — maps sort tokens ('title,-createdAt') to Prisma
 * orderBy. Always appends id as a tiebreaker so the order is stable
 * (AGENTS §8) and pagination cannot repeat or skip rows.
 *
 * @param {string[]} [sortTokens]  Validated sort tokens.
 * @returns {object[]} Prisma orderBy array.
 */
const buildBookOrderBy = (sortTokens = [DEFAULT_SORT]) => [
  ...sortTokens.map((token) => {
    const descending = token.startsWith('-');
    const field = descending ? token.slice(1) : token;
    return { [field]: descending ? 'desc' : 'asc' };
  }),
  { id: 'asc' },
];

/**
 * buildBookSelect — ?fields= limiting: only whitelisted public fields can be
 * selected, and id is always included so clients can still address the book.
 *
 * @param {string[]} [fields]  Validated field names.
 * @returns {object} Prisma select.
 */
const buildBookSelect = (fields) =>
  fields
    ? Object.fromEntries(
        [...new Set(['id', ...fields])].map((field) => [field, true]),
      )
    : BOOK_PUBLIC_SELECT;

/**
 * getAllBooks — GET /api/v1/books  (public)
 * Search (?search=), filter (?author=, ?available=, ?field[gte]=...),
 * sort (?sort=), field limiting (?fields=) and pagination
 * (?page=, ?limit=, capped at 100 by validation).
 * Count and page are read in ONE transaction so meta.total matches the page
 * even when books are added between the two queries.
 * Responds 200 { status, results, meta: { page, limit, total }, data: { books } }.
 */
export const getAllBooks = catchAsync(async (req, res) => {
  const { page, limit, sort, fields } = req.validatedQuery;
  const where = buildBookWhere(req.validatedQuery);
  const [total, books] = await prisma.$transaction([
    prisma.book.count({ where }),
    prisma.book.findMany({
      where,
      orderBy: buildBookOrderBy(sort),
      select: buildBookSelect(fields),
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);
  return res.status(200).json({
    status: 'success',
    results: books.length,
    meta: { page, limit, total },
    data: { books },
  });
});

/**
 * createBook — POST /api/v1/books  (admin only, enforced in bookRoutes)
 * Body arrives Zod-validated by validations/bookValidation.js and is never
 * passed to Prisma as-is: each field is picked explicitly here, and
 * availableCopies starts equal to totalCopies. A duplicate ISBN surfaces
 * from the unique constraint as 409 ISBN_TAKEN via errorController (P2002).
 * Responds 201 { status: 'success', data: { book } }.
 */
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
 * updateBook — PATCH /api/v1/books/:id  (admin only, enforced in bookRoutes)
 * Runs in ONE transaction that first locks the book row (SELECT ... FOR UPDATE,
 * parameterized), so concurrent copy changes serialize instead of racing.
 * availableCopies moves by the SAME delta as totalCopies (CONTEXT §4 rule 8);
 * reducing totalCopies below the number on loan is refused with
 * 409 BOOK_ON_LOAN. A duplicate ISBN surfaces as 409 ISBN_TAKEN (P2002).
 * Soft-deleted books are treated as missing → 404 NOT_FOUND.
 * Responds 200 { status: 'success', data: { book } }.
 */
export const updateBook = catchAsync(async (req, res, next) => {
  const { id } = req.params;
  const { title, author, isbn, publishedYear, totalCopies } = req.body;

  const book = await prisma.$transaction(async (tx) => {
    // Lock order (AGENTS §6): this endpoint touches only the book row.
    await tx.$queryRaw`SELECT id FROM "Book" WHERE id = ${id} FOR UPDATE`;
    const existing = await tx.book.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing)
      throw new AppError(404, 'NOT_FOUND', 'No book found with that ID');

    const data = { title, author, isbn, publishedYear };
    if (totalCopies !== undefined && totalCopies !== existing.totalCopies) {
      const delta = totalCopies - existing.totalCopies;
      const nextAvailableCopies = existing.availableCopies + delta;
      if (nextAvailableCopies < 0)
        throw new AppError(
          409,
          'BOOK_ON_LOAN',
          'Cannot reduce total copies below the number currently on loan',
        );
      data.totalCopies = totalCopies;
      data.availableCopies = nextAvailableCopies;
    }

    return tx.book.update({
      where: { id },
      data,
      select: BOOK_PUBLIC_SELECT,
    });
  });

  return res.status(200).json({ status: 'success', data: { book } });
});

/**
 * deleteBook — DELETE /api/v1/books/:id  (admin only, enforced in bookRoutes)
 * Soft delete in ONE transaction that locks the book row first. A book with
 * any open loan (returnedAt = null) is refused with 409 BOOK_ON_LOAN; the
 * row is kept and only deletedAt is stamped, so it disappears from every
 * public read while loan history stays intact.
 * Responds 204 with no body; a missing/already deleted book is 404 NOT_FOUND.
 */
export const deleteBook = catchAsync(async (req, res, next) => {
  const { id } = req.params;

  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Book" WHERE id = ${id} FOR UPDATE`;
    const existing = await tx.book.findFirst({
      where: { id, deletedAt: null },
    });
    if (!existing)
      throw new AppError(404, 'NOT_FOUND', 'No book found with that ID');

    const openLoans = await tx.loan.count({
      where: { bookId: id, returnedAt: null },
    });
    if (openLoans > 0)
      throw new AppError(
        409,
        'BOOK_ON_LOAN',
        'Cannot delete a book with copies on loan',
      );

    await tx.book.update({ where: { id }, data: { deletedAt: new Date() } });
  });

  return res.status(204).json({ status: 'success', data: null });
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
