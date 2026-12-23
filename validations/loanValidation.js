import { z } from 'zod';

// borrowLoan body: only bookId (never userId — you always borrow for yourself)
export const borrowLoanSchema = z.strictObject({
  bookId: z.uuid('bookId must be a valid ID'),
});

// getAllLoans query: optional status filter for the admin list
export const loansQuerySchema = z.strictObject({
  status: z
    .enum(
      ['active', 'overdue', 'returned'],
      'status must be active, overdue or returned',
    )
    .optional(),
});
