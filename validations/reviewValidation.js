import { z } from 'zod';

// createReview body: rating 1-5 and a comment
export const createReviewSchema = z.strictObject({
  rating: z
    .number()
    .int('rating must be an integer')
    .min(1, 'rating must be at least 1')
    .max(5, 'rating must be at most 5'),
  comment: z.string().trim().min(1, 'Comment is required').max(1000),
});

// updateReview body: rating and/or comment, at least one required
export const updateReviewSchema = z
  .strictObject({
    rating: z
      .number()
      .int('rating must be an integer')
      .min(1, 'rating must be at least 1')
      .max(5, 'rating must be at most 5')
      .optional(),
    comment: z.string().trim().min(1).max(1000).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one field to update',
  });
