import { z } from 'zod';

const MIN_PUBLISHED_YEAR = 1000;
const MAX_TOTAL_COPIES = 10000;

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
  .pipe(
    z
      .string()
      .refine(isValidIsbn, { message: 'Invalid ISBN' }),
  );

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
