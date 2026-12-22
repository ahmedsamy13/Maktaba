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

/**
 * normalizeEmail — trims and lowercases an email so storage and lookups are
 * case-insensitive. Callers validate the result before use.
 *
 * @param {string} email
 * @returns {string}
 */
export const normalizeEmail = (email) =>
  typeof email === 'string' ? email.trim().toLowerCase() : '';

/**
 * signToken — creates a signed JWT for a user id.
 * The token only carries the id (+ issued-at/expiry added by the library);
 * everything else is fetched fresh from the DB on each protected request.
 * Algorithm and expiry are pinned here (HS256, 1h) regardless of env config.
 *
 * @param {string} id  The user's id.
 * @returns {string}   The signed token string.
 */
export const signToken = (id) =>
  jwt.sign({ id }, config.jwtSecret, {
    expiresIn: TOKEN_TTL,
    algorithm: TOKEN_ALGORITHM,
  });

/**
 * sendToken — sends the Natours-style auth success response:
 * { status: 'success', token, data: { user } }. Used by /api/v1/auth/*
 * (owner decision: token plus public user, not token-only) and by the
 * legacy /api/v1/users/* endpoints. Callers pass public fields only;
 * passwordHash is stripped defensively even if a full row slips through.
 *
 * @param {object} user        User record (may contain passwordHash).
 * @param {number} statusCode  201 on signup, 200 on login/reset/update.
 * @param {object} res         Express response object.
 */
export const sendToken = (user, statusCode, res) => {
  const token = signToken(user.id);
  // eslint-disable-next-line no-unused-vars -- omitted on purpose, never sent to clients
  const { passwordHash, ...safeUser } = user;
  res
    .status(statusCode)
    .json({ status: 'success', token, data: { user: safeUser } });
};

/**
 * hashPassword — bcrypt-hashes a plain password (cost factor 12).
 * The plain password is never stored anywhere.
 *
 * @param {string} password
 * @returns {Promise<string>} the hash to store in passwordHash.
 */
export const hashPassword = (password) => bcrypt.hash(password, BCRYPT_COST);

/**
 * correctPassword — compares a candidate password with a stored bcrypt hash.
 * Non-string candidates (malformed input that slipped past validation) fail
 * closed instead of throwing.
 *
 * @returns {Promise<boolean>}
 */
export const correctPassword = (candidate, hash) =>
  typeof candidate === 'string' && typeof hash === 'string'
    ? bcrypt.compare(candidate, hash)
    : Promise.resolve(false);

/**
 * changedPasswordAfter — true if the password was changed AFTER this token was issued.
 * Such tokens must be rejected (the user effectively logged out old sessions).
 *
 * @param {object} user          User record with passwordChangedAt.
 * @param {number} jwtTimestamp  Token `iat` (issued-at), in whole seconds.
 * @returns {boolean}
 */
export const changedPasswordAfter = (user, jwtTimestamp) => {
  if (!user.passwordChangedAt) return false;
  const changedTimestamp = Math.floor(user.passwordChangedAt.getTime() / 1000);
  return jwtTimestamp < changedTimestamp;
};

/**
 * createPasswordResetToken — generates the random token emailed to the user.
 * We store only its SHA-256 hash (so a DB leak can't be used to reset
 * passwords) plus a 10-minute expiry. The plain token is shown exactly once.
 *
 * @returns {{resetToken: string, hashed: string, expires: Date}}
 */
export const createPasswordResetToken = () => {
  const resetToken = crypto.randomBytes(32).toString('hex');
  const hashed = crypto.createHash('sha256').update(resetToken).digest('hex');
  // 10 minutes (Natours had a bug: 50000000 * 60 * 1000 ms ≈ 95 years)
  const expires = new Date(Date.now() + 10 * 60 * 1000);
  return { resetToken, hashed, expires };
};

/**
 * hashToken — SHA-256 hashes a token the same way createPasswordResetToken did,
 * so resetPassword can look the user up by the token from the URL.
 *
 * @param {string} token  Plain token from the reset URL.
 * @returns {string}      Hex digest to compare with passwordResetToken in DB.
 */
export const hashToken = (token) =>
  crypto.createHash('sha256').update(token).digest('hex');
