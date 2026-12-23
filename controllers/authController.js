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

// Returns an error message, or null when the password pair is valid.
const validatePasswordPair = (password, confirmPassword) => {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH)
    return 'Password must be at least 8 characters';
  if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES)
    return 'Password must be at most 72 bytes';
  if (password !== confirmPassword) return 'Passwords are not the same!';
  return null;
};

// Loads a user by email and checks the password.
// Always compares against a dummy hash when the user does not exist,
// so timing does not reveal which emails are registered.
// Returns only public fields, or null on any failure.
const authenticateUser = async (email, password) => {
  const user = await prisma.user.findUnique({
    where: { email },
    select: { ...USER_PUBLIC_SELECT, passwordHash: true },
  });
  const hashToCheck = user?.passwordHash ?? DUMMY_PASSWORD_HASH;
  const passwordMatches = await correctPassword(password, hashToCheck);
  if (!user || !user.active || !passwordMatches) return null;
  // eslint-disable-next-line no-unused-vars -- stripped on purpose, never sent to clients
  const { passwordHash, ...publicUser } = user;
  return publicUser;
};

// POST /api/v1/auth/register — body is validated first (a `role` field is
// rejected, so nobody can register as admin). Role always comes from the DB.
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

// POST /api/v1/auth/login — every credential failure is the same 401.
export const login = catchAsync(async (req, res, next) => {
  const { email, password } = req.body;
  const user = await authenticateUser(email, password);
  if (!user)
    return next(new AppError(401, 'UNAUTHORIZED', 'Invalid email or password'));
  return sendToken(user, 200, res);
});

// POST /users/signup (legacy) — role is always the DB default here.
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

// POST /users/login (legacy) — same credential check as /auth/login.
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

// Route guard: is there a valid logged-in user?
// Loads the user fresh from the DB, so role/active/password changes apply
// immediately. Tokens from before a password change are rejected.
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

  // eslint-disable-next-line no-unused-vars -- stripped on purpose, internal only
  const { passwordChangedAt, ...publicUser } = freshUser;
  req.user = publicUser;
  return next();
});

// Route guard factory: does this user's role allow it?
// Must run AFTER protect. Deny by default: no user → 401, wrong role → 403.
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

// POST /users/forgotPassword (legacy) — emails a reset token.
// Only the token hash is stored; if sending fails the token is cleared.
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

// PATCH /users/resetPassword/:token (legacy) — the token is single-use:
// it is cleared here, and passwordChangedAt invalidates old sessions.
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

// PATCH /users/updatePassword (legacy) — logged-in user, knows current password.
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
