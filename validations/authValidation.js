import { z } from 'zod';

const MAX_PASSWORD_BYTES = 72; // bcrypt silently truncates beyond 72 bytes

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email());

export const registerPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .refine((value) => Buffer.byteLength(value, 'utf8') <= MAX_PASSWORD_BYTES, {
    message: 'Password must be at most 72 bytes',
  });

// strictObject rejects unknown fields, so a client-supplied `role` is a 400
// instead of being silently dropped or, worse, stored.
// confirmPassword is required and must match password; it is compared here
// and never stored or passed to Prisma.
export const registerSchema = z
  .strictObject({
    name: z.string().trim().min(1, 'Name is required').max(100),
    email: emailSchema,
    password: registerPasswordSchema,
    confirmPassword: z.string().min(1, 'Confirm password is required'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords are not the same',
    path: ['confirmPassword'],
  });

export const loginSchema = z.strictObject({
  email: emailSchema,
  password: z.string().min(1, 'Password is required').max(256),
});
