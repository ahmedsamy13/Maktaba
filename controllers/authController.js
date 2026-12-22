import { promisify } from 'node:util';
import jwt from 'jsonwebtoken';
import validator from 'validator';
import prisma from '../config/prisma.js';
import catchAsync from '../utils/catchAsync.js';
import AppError from '../utils/AppError.js';
import sendEmail from '../utils/email.js';
import { config } from '../config/env.js';
import {
  USER_PUBLIC_SELECT,
  DUMMY_PASSWORD_HASH,
  TOKEN_ALGORITHM,
  normalizeEmail,
  sendToken,
  hashPassword,
  correctPassword,
  changedPasswordAfter,
  createPasswordResetToken,
  hashToken,
} from '../utils/authUtils.js';

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_BYTES = 72; // bcrypt silently truncates beyond 72 bytes

/**
 * validatePasswordPair — shared check for signup / reset / update password:
 * password must be 8+ characters, at most 72 bytes, and match confirmation.
 *
 * @returns {string|null} an error message, or null when valid.
 */
const validatePasswordPair = (password, confirmPassword) => {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH)
    return 'Password must be at least 8 characters';
  if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES)
    return 'Password must be at most 72 bytes';
  if (password !== confirmPassword) return 'Passwords are not the same!';
  return null;
};

/**
 * authenticateUser — loads a user by normalized email and verifies the
 * password. Always runs a bcrypt compare (against DUMMY_PASSWORD_HASH when
 * the account does not exist) so timing does not reveal registered emails.
 * Returns only the public fields (USER_PUBLIC_SELECT) on success — password
 * and reset-token fields never leave this function — or null on any failure;
 * callers send one generic 401 for every failure mode.
 *
 * @param {string} email     Already-normalized email.
 * @param {string} password  Candidate password.
 * @returns {Promise<object|null>}
 */
const authenticateUser = async (email, password) => {
  const user = await prisma.user.findUnique({ where: { email } });
  const hashToCheck = user?.passwordHash ?? DUMMY_PASSWORD_HASH;
  const passwordMatches = await correctPassword(password, hashToCheck);
  if (!user || !user.active || !passwordMatches) return null;
  return Object.fromEntries(
    Object.entries(user).filter(([field]) => field in USER_PUBLIC_SELECT),
  );
};

/**
 * register — POST /api/v1/auth/register  { name, email, password, confirmPassword }
 * Body arrives Zod-validated (strictObject: a `role` field is rejected, so
 * privilege escalation via the body is impossible; `confirmPassword` is
 * checked against `password` by the schema and never stored). Role is never taken
 * from the client: the database default applies (template `user` role;
 * becomes MEMBER with the Phase 1 schema). Duplicate emails surface from
 * the unique constraint as 409 EMAIL_TAKEN via errorController (P2002),
 * which also covers the two-requests-at-once race.
 * Responds like Natours signup (owner decision): 201
 * { status: 'success', token, data: { user } } with public fields only.
 */
export const register = catchAsync(async (req, res) => {
  const { name, email, password } = req.body;
  const newUser = await prisma.user.create({
    data: {
      name,
      email,
      passwordHash: await hashPassword(password),
    },
    select: USER_PUBLIC_SELECT,
  });
  return sendToken(newUser, 201, res);
});

/**
 * login — POST /api/v1/auth/login  { email, password }
 * Body arrives Zod-validated (email trimmed/lowercased). Every credential
 * failure is the same 401 UNAUTHORIZED message.
 * Responds like Natours signup (owner decision, instead of token-only):
 * 200 { status: 'success', token, data: { user } } with public fields only.
 */
export const login = catchAsync(async (req, res, next) => {
  const { email, password } = req.body;
  const user = await authenticateUser(email, password);
  if (!user)
    return next(new AppError(401, 'UNAUTHORIZED', 'Invalid email or password'));
  return sendToken(user, 200, res);
});

/**
 * signup — POST /users/signup (legacy template endpoint, kept by owner decision)
 * Creates a user (role is ALWAYS the DB default here — taking role from the
 * request body would let anyone create an admin). Passwords are hashed,
 * never stored plain, and confirmPassword is only compared, never saved.
 * Responds 201 with a fresh JWT.
 */
export const signup = catchAsync(async (req, res, next) => {
  const { name, email, password, confirmPassword } = req.body ?? {};
  if (!name || !email || !password)
    return next(
      new AppError(
        400,
        'VALIDATION_ERROR',
        'Please provide name, email and password',
      ),
    );
  const normalizedEmail = normalizeEmail(email);
  if (!validator.isEmail(normalizedEmail))
    return next(
      new AppError(400, 'VALIDATION_ERROR', 'Please provide a valid email'),
    );
  const pwError = validatePasswordPair(password, confirmPassword);
  if (pwError) return next(new AppError(400, 'VALIDATION_ERROR', pwError));

  const newUser = await prisma.user.create({
    data: {
      name: typeof name === 'string' ? name.trim() : name,
      email: normalizedEmail,
      passwordHash: await hashPassword(password),
    },
    select: USER_PUBLIC_SELECT,
  });
  return sendToken(newUser, 201, res);
});

/**
 * loginLegacy — POST /users/login (legacy template endpoint, kept by owner decision)
 * Same dummy-hash credential check as /api/v1/auth/login; responds with the
 * template shape { status, token, data: { user } } for existing clients.
 */
export const loginLegacy = catchAsync(async (req, res, next) => {
  const { email, password } = req.body ?? {};
  if (!email || !password)
    return next(
      new AppError(
        400,
        'VALIDATION_ERROR',
        'Please provide email and password',
      ),
    );

  const user = await authenticateUser(normalizeEmail(email), password);
  if (!user)
    return next(
      new AppError(401, 'UNAUTHORIZED', 'Incorrect email or password'),
    );

  return sendToken(user, 200, res);
});

/**
 * protect — route guard middleware: "is there a valid logged-in user?"
 * 1) Reads the Bearer token, 2) verifies signature/expiry with the algorithm
 * pinned to HS256, 3) loads the user fresh from the DB in ONE query (so
 * role/active/passwordChangedAt are always current), 4) rejects tokens
 * issued before the last password change.
 * On success attaches the public user (no passwordChangedAt) to req.user.
 */
export const protect = catchAsync(async (req, res, next) => {
  const authHeader = req.headers.authorization ?? '';
  const token = /^Bearer\s+(.+)$/i.exec(authHeader)?.[1];
  if (!token)
    return next(
      new AppError(
        401,
        'UNAUTHORIZED',
        'You are not logged in. Please log in to get access.',
      ),
    );

  // jwt.verify is callback-based; promisify turns it into an awaitable call.
  // It throws on invalid/expired tokens → errorController maps those to 401.
  const decoded = await promisify(jwt.verify)(token, config.jwtSecret, {
    algorithms: [TOKEN_ALGORITHM],
  });
  if (typeof decoded?.id !== 'string' || !decoded.id)
    return next(
      new AppError(401, 'UNAUTHORIZED', 'Invalid token. Please log in again.'),
    );

  const freshUser = await prisma.user.findUnique({
    where: { id: decoded.id },
    select: { ...USER_PUBLIC_SELECT, passwordChangedAt: true },
  });
  if (!freshUser || !freshUser.active)
    return next(
      new AppError(
        401,
        'UNAUTHORIZED',
        'The user belonging to this token no longer exists.',
      ),
    );

  if (changedPasswordAfter(freshUser, decoded.iat))
    return next(
      new AppError(
        401,
        'UNAUTHORIZED',
        'User recently changed password. Please log in again.',
      ),
    );

  const publicUser = { ...freshUser };
  delete publicUser.passwordChangedAt;
  req.user = publicUser;
  return next();
});

/**
 * restrictTo — authorization guard factory: "does this user's role allow it?"
 * Usage in routes:  restrictTo('admin')
 * Must run AFTER protect (it trusts req.user.role, loaded from the DB).
 * Deny by default: no user → 401, wrong role → 403.
 *
 * @param {...string} roles  Roles allowed to pass, e.g. ('admin').
 * @returns {Function} Express middleware.
 */
export const restrictTo =
  (...roles) =>
  (req, res, next) => {
    if (!req.user)
      return next(
        new AppError(
          401,
          'UNAUTHORIZED',
          'You are not logged in. Please log in to get access.',
        ),
      );
    if (!roles.includes(req.user.role))
      return next(
        new AppError(
          403,
          'FORBIDDEN',
          'You do not have permission to perform this action.',
        ),
      );
    return next();
  };

/**
 * forgotPassword — POST /users/forgotPassword (legacy template endpoint)
 * Generates a random reset token, stores only its hash + 10-min expiry, and
 * emails the plain token (inside a reset URL) to the user. If sending fails,
 * the stored token is cleared so no half-valid reset link remains usable.
 */
export const forgotPassword = catchAsync(async (req, res, next) => {
  const user = await prisma.user.findUnique({
    where: { email: normalizeEmail(req.body?.email) },
  });
  if (!user)
    return next(
      new AppError(
        404,
        'NOT_FOUND',
        'There is no user with that email address.',
      ),
    );

  const { resetToken, hashed, expires } = createPasswordResetToken();
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordResetToken: hashed, passwordResetExpires: expires },
  });

  const resetUrl = `${req.protocol}://${req.get('host')}/api/v1/users/resetPassword/${resetToken}`;
  const message = `Forgot your password? Submit a PATCH request with your new password and confirmPassword to: ${resetUrl}.\nIf you didn't forget your password, please ignore this email!`;

  try {
    await sendEmail({
      email: user.email,
      subject: 'Your password reset token (valid for 10 minutes)',
      message,
    });
    return res
      .status(200)
      .json({ status: 'success', message: 'Token sent to your email' });
  } catch (err) {
    console.error('EMAIL ERROR:', err);
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordResetToken: null, passwordResetExpires: null },
    });
    return next(
      new AppError(
        500,
        'INTERNAL_ERROR',
        'There was an error sending the email. Try again later.',
      ),
    );
  }
});

/**
 * resetPassword — PATCH /users/resetPassword/:token (legacy template endpoint)
 * Hashes the URL token and finds a user whose stored hash matches and has not
 * expired. Sets the new (hashed) password, clears the token (single-use), and
 * stamps passwordChangedAt so all previously issued JWTs stop working.
 * Responds 200 with a fresh JWT.
 */
export const resetPassword = catchAsync(async (req, res, next) => {
  const pwError = validatePasswordPair(
    req.body.password,
    req.body.confirmPassword,
  );
  if (pwError) return next(new AppError(400, 'VALIDATION_ERROR', pwError));

  const user = await prisma.user.findFirst({
    where: {
      passwordResetToken: hashToken(req.params.token),
      passwordResetExpires: { gt: new Date() },
    },
  });
  if (!user)
    return next(
      new AppError(400, 'VALIDATION_ERROR', 'Token is invalid or has expired'),
    );

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordHash: await hashPassword(req.body.password),
      passwordResetToken: null,
      passwordResetExpires: null,
      passwordChangedAt: new Date(),
    },
    select: USER_PUBLIC_SELECT,
  });
  return sendToken(updated, 200, res);
});

/**
 * updatePassword — PATCH /users/updatePassword  (Bearer token required, legacy)
 * For logged-in users who know their current password: verifies it, stores
 * the new hash, stamps passwordChangedAt (invalidating other sessions), and
 * returns a fresh JWT for this session.
 */
export const updatePassword = catchAsync(async (req, res, next) => {
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!(await correctPassword(req.body.currentPassword, user.passwordHash)))
    return next(
      new AppError(401, 'UNAUTHORIZED', 'Your current password is wrong.'),
    );
  const pwError = validatePasswordPair(
    req.body.password,
    req.body.confirmPassword,
  );
  if (pwError) return next(new AppError(400, 'VALIDATION_ERROR', pwError));

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordHash: await hashPassword(req.body.password),
      passwordChangedAt: new Date(),
    },
    select: USER_PUBLIC_SELECT,
  });
  return sendToken(updated, 200, res);
});
