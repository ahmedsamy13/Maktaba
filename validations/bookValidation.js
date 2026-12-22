import { z } from 'zod';

const MIN_PUBLISHED_YEAR = 1000;
const MAX_TOTAL_COPIES = 10000;
const MAX_PAGE_LIMIT = 100;
const DEFAULT_PAGE_LIMIT = 20;
const MAX_PAGE = 1000000;

// Public Book fields: exported so bookController's response select and the
// ?fields= whitelist cannot drift apart.
export const BOOK_PUBLIC_FIELDS = [
  'id',
  'title',
  'author',
  'isbn',
  'publishedYear',
  'totalCopies',
  'availableCopies',
  'createdAt',
];

// Fields the client may sort by; '-field' means descending.
export const BOOK_SORTABLE_FIELDS = [
  'createdAt',
  'title',
  'author',
  'publishedYear',
  'totalCopies',
  'availableCopies',
];

// Numeric fields that accept ?field[gte]=... style range filters.
export const BOOK_RANGE_FIELDS = [
  'publishedYear',
  'totalCopies',
  'availableCopies',
];

export const RANGE_OPERATORS = ['gte', 'gt', 'lte', 'lt'];

/**
 * hasValidIsbn13Checksum — ISBN-13 check digit: digits weighted 1,3,1,3...
 * from the left; the weighted sum (including the check digit) must be a
 * multiple of 10.
 *
 * @param {string} isbn  Digits only, 13 characters.
 * @returns {boolean}
 */
const hasValidIsbn13Checksum = (isbn) => {
  let sum = 0;
  for (let i = 0; i < 13; i += 1) {
    const digit = Number(isbn[i]);
    sum += digit * (i % 2 === 0 ? 1 : 3);
  }
  return sum % 10 === 0;
};

/**
 * hasValidIsbn10Checksum — ISBN-10 check digit: digits weighted 10,9,...,1
 * from the left (an `X` check digit counts as 10); the weighted sum must be
 * a multiple of 11.
 *
 * @param {string} isbn  10 characters, digits with optional trailing X.
 * @returns {boolean}
 */
const hasValidIsbn10Checksum = (isbn) => {
  let sum = 0;
  for (let i = 0; i < 10; i += 1) {
    const digit = isbn[i] === 'X' ? 10 : Number(isbn[i]);
    sum += digit * (10 - i);
  }
  return sum % 11 === 0;
};

/**
 * isValidIsbn — checks an ISBN-10 or ISBN-13 (digits/X only, already
 * stripped of hyphens and spaces) including its check digit.
 *
 * @param {string} isbn
 * @returns {boolean}
 */
const isValidIsbn = (isbn) =>
  /^\d{13}$/.test(isbn)
    ? hasValidIsbn13Checksum(isbn)
    : /^\d{9}[\dX]$/.test(isbn) && hasValidIsbn10Checksum(isbn);

// ISBNs are accepted with or without hyphens/spaces, stored digits-only
// (X kept for ISBN-10 check digits), and verified including the checksum.
export const isbnSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/[-\s]/g, '').toUpperCase())
  .pipe(z.string().refine(isValidIsbn, { message: 'Invalid ISBN' }));

export const publishedYearSchema = z
  .int()
  .min(MIN_PUBLISHED_YEAR, 'Published year is out of range')
  .max(new Date().getFullYear() + 1, 'Published year is out of range');

// strictObject rejects unknown fields: clients cannot send availableCopies
// or deletedAt — the server derives availableCopies from totalCopies.
export const createBookSchema = z.strictObject({
  title: z.string().trim().min(1, 'Title is required').max(200),
  author: z.string().trim().min(1, 'Author is required').max(100),
  isbn: isbnSchema,
  publishedYear: publishedYearSchema,
  totalCopies: z
    .int('Total copies must be an integer')
    .min(0, 'Total copies cannot be negative')
    .max(MAX_TOTAL_COPIES, 'Total copies is too large'),
});

// PATCH body: every field optional (partial update), but at least one must be
// present. strictObject keeps availableCopies/deletedAt out of the client's
// reach — the server derives availableCopies from totalCopies.
export const updateBookSchema = z
  .strictObject({
    title: z
      .string()
      .trim()
      .min(1, 'Title cannot be empty')
      .max(200)
      .optional(),
    author: z
      .string()
      .trim()
      .min(1, 'Author cannot be empty')
      .max(100)
      .optional(),
    isbn: isbnSchema.optional(),
    publishedYear: publishedYearSchema.optional(),
    totalCopies: z
      .int('Total copies must be an integer')
      .min(0, 'Total copies cannot be negative')
      .max(MAX_TOTAL_COPIES, 'Total copies is too large')
      .optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update',
  });

export const bookSortSchema = z
  .string()
  .trim()
  .max(200)
  .transform((value) =>
    value
      .split(',')
      .map((token) => token.trim())
      .filter(Boolean),
  )
  .pipe(
    z
      .array(
        z
          .string()
          .refine(
            (token) => BOOK_SORTABLE_FIELDS.includes(token.replace(/^-/, '')),
            {
              message: `sort must be a comma-separated list of: ${BOOK_SORTABLE_FIELDS.join(', ')} (prefix a field with - for descending)`,
            },
          ),
      )
      .min(1, 'sort cannot be empty'),
  );

export const bookFieldsSchema = z
  .string()
  .trim()
  .max(400)
  .transform((value) =>
    value
      .split(',')
      .map((field) => field.trim())
      .filter(Boolean),
  )
  .pipe(
    z
      .array(
        z.string().refine((field) => BOOK_PUBLIC_FIELDS.includes(field), {
          message: `fields must be a comma-separated list of: ${BOOK_PUBLIC_FIELDS.join(', ')}`,
        }),
      )
      .min(1, 'fields cannot be empty'),
  );

// strictObject rejects unknown query parameters. Range filters arrive as
// `field[gte]` keys (validateQuery flattens Express's nested parsing).
export const getAllBooksQuerySchema = z.strictObject({
  search: z.string().trim().max(200).optional(),
  author: z.string().trim().max(100).optional(),
  available: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
  sort: bookSortSchema.optional(),
  fields: bookFieldsSchema.optional(),
  page: z.coerce
    .number()
    .int('page must be an integer')
    .min(1, 'page must be at least 1')
    .max(MAX_PAGE, 'page is too large')
    .default(1),
  limit: z.coerce
    .number()
    .int('limit must be an integer')
    .min(1, 'limit must be at least 1')
    .max(MAX_PAGE_LIMIT, `limit cannot exceed ${MAX_PAGE_LIMIT}`)
    .default(DEFAULT_PAGE_LIMIT),
  ...Object.fromEntries(
    BOOK_RANGE_FIELDS.flatMap((field) =>
      RANGE_OPERATORS.map((operator) => [
        `${field}[${operator}]`,
        z.coerce.number().int().optional(),
      ]),
    ),
  ),
});
