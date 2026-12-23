import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { config } from '../config/env.js';

// Fields that are safe to send to clients. passwordHash / reset tokens are never selected.
export const USER_PUBLIC_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
  photo: true,
  active: true,
  createdAt: true,
  updatedAt: true,
};

export const BCRYPT_COST = 12;
export const TOKEN_TTL = '1h';
export const TOKEN_ALGORITHM = 'HS256';

// A real cost-12 bcrypt hash of a throwaway string. Login compares against
// this when the account does not exist, so response timing does not reveal
// whether an email is registered.
export const DUMMY_PASSWORD_HASH =
  '$2b$12$tKyqOoN/yrWClqxRHqYe1e0NvwElXmRN.mgwv/v43WPMjpQYWJhAm';

// Trim + lowercase, so emails are stored and looked up case-insensitively.
export const normalizeEmail = (email) =>
  typeof email === 'string' ? email.trim().toLowerCase() : '';

// The token only carries the user id; everything else is read from the DB.
export const signToken = (id) =>
  jwt.sign({ id }, config.jwtSecret, {
    expiresIn: TOKEN_TTL,
    algorithm: TOKEN_ALGORITHM,
  });

// Sends { status: 'success', token, data: { user } }.
// passwordHash is stripped here too, even if a full row slips through.
export const sendToken = (user, statusCode, res) => {
  const token = signToken(user.id);
  // eslint-disable-next-line no-unused-vars -- omitted on purpose, never sent to clients
  const { passwordHash, ...safeUser } = user;
  res
    .status(statusCode)
    .json({ status: 'success', token, data: { user: safeUser } });
};

// Hashes a plain password with bcrypt. The plain password is never stored.
export const hashPassword = (password) => bcrypt.hash(password, BCRYPT_COST);

// Compares a candidate password with a stored hash. Bad input fails closed.
export const correctPassword = (candidate, hash) =>
  typeof candidate === 'string' && typeof hash === 'string'
    ? bcrypt.compare(candidate, hash)
    : Promise.resolve(false);

// True when the password changed after this token was issued (jwtTimestamp
// is in whole seconds). Such tokens must be rejected.
export const changedPasswordAfter = (user, jwtTimestamp) => {
  if (!user.passwordChangedAt) return false;
  const changedTimestamp = Math.floor(user.passwordChangedAt.getTime() / 1000);
  return jwtTimestamp < changedTimestamp;
};

// Generates the reset token that is emailed to the user.
// Only its SHA-256 hash is stored, plus a 10-minute expiry.
export const createPasswordResetToken = () => {
  const resetToken = crypto.randomBytes(32).toString('hex');
  const hashed = crypto.createHash('sha256').update(resetToken).digest('hex');
  const expires = new Date(Date.now() + 10 * 60 * 1000);
  return { resetToken, hashed, expires };
};

// Hashes a token the same way createPasswordResetToken does.
export const hashToken = (token) =>
  crypto.createHash('sha256').update(token).digest('hex');
