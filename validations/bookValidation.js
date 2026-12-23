import { z } from 'zod';

// createBook body: title, author, isbn, publishedYear, totalCopies
export const createBookSchema = z.strictObject({
  title: z.string().trim().min(1, 'Title is required').max(200),
  author: z.string().trim().min(1, 'Author is required').max(100),
  isbn: z.string().trim().max(20),
  publishedYear: z.coerce.number().int(),
  totalCopies: z.coerce.number().int().min(0),
});

// updateBook body: every field optional, but at least one must be given
export const updateBookSchema = z
  .strictObject({
    title: z.string().trim().min(1).max(200).optional(),
    author: z.string().trim().min(1).max(100).optional(),
    isbn: z.string().trim().max(20).optional(),
    publishedYear: z.coerce.number().int().optional(),
    totalCopies: z.coerce.number().int().min(0).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update',
  });

// getAllBooks query: only search, page, limit (per CONTEXT §6)
export const getAllBooksQuerySchema = z.strictObject({
  search: z.string().trim().max(200).optional(),
  page: z.coerce
    .number()
    .int('page must be an integer')
    .min(1, 'page must be at least 1')
    .default(1),
  limit: z.coerce
    .number()
    .int('limit must be an integer')
    .min(1, 'limit must be at least 1')
    .max(100, 'limit cannot exceed 100')
    .default(20),
});
