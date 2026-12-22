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
  sendToken,
  hashPassword,
  correctPassword,
  changedPasswordAfter,
  createPasswordResetToken,
  hashToken,
} from '../utils/authUtils.js';

/**
 * validatePasswordPair — shared check for signup / reset / update password:
 * password must be >= 8 chars and match its confirmation.
 *
 * @returns {string|null} an error message, or null when valid.
 */
const validatePasswordPair = (password, confirmPassword) => {
  if (!password || password.length < 8)
    return 'Password must be at least 8 characters';
  if (password !== confirmPassword) return 'Passwords are not the same!';
  return null;
};

/**
 * signup — POST /users/signup
 * Creates a user (role is ALWAYS "user" here — taking role from the request
 * body would let anyone create an admin). Passwords are hashed, never stored
 * plain, and confirmPassword is only compared, never saved.
 * Responds 201 with a fresh JWT.
 */
export const signup = catchAsync(async (req, res, next) => {
  const { name, email, password, confirmPassword } = req.body;
  if (!name || !email || !password)
    return next(new AppError('Please provide name, email and password', 400));
  if (!validator.isEmail(email))
    return next(new AppError('Please provide a valid email', 400));
  const pwError = validatePasswordPair(password, confirmPassword);
  if (pwError) return next(new AppError(pwError, 400));

  const newUser = await prisma.user.create({
    data: {
      name: name.trim(),
      email: email.toLowerCase(),
      passwordHash: await hashPassword(password),
    },
    select: USER_PUBLIC_SELECT,
  });
  return sendToken(newUser, 201, res);
});

/**
 * login — POST /users/login
 * Verifies email + password against the stored hash. One generic 401 message
 * for every failure (unknown email, wrong password, disabled account) so the
 * endpoint cannot be used to probe which emails exist.
 * Responds 200 with a JWT.
 */
export const login = catchAsync(async (req, res, next) => {
  const { email, password } = req.body;
  if (!email || !password)
    return next(new AppError('Please provide email and password', 400));

  const user = await prisma.user.findUnique({
    where: { email: email.toLowerCase() },
  });
  if (
    !user ||
    !user.active ||
    !(await correctPassword(password, user.passwordHash))
  )
    return next(new AppError('Incorrect email or password', 401));

  return sendToken(user, 200, res);
});

/**
 * protect — route guard middleware: "is there a valid logged-in user?"
 * 1) Reads the Bearer token, 2) verifies its signature/expiry,
 * 3) loads the user fresh from the DB (so deleted/disabled users lose access
 *    immediately), 4) rejects tokens issued before the last password change.
 * On success attaches the user to `req.user` and calls next().
 */
export const protect = catchAsync(async (req, res, next) => {
  let token;
  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith('Bearer')
  )
    token = req.headers.authorization.split(' ')[1];
  if (!token)
    return next(
      new AppError('You are not logged in. Please log in to get access.', 401),
    );

  // jwt.verify is callback-based; promisify turns it into an awaitable call.
  // It throws on invalid/expired tokens → errorController maps those to 401.
  const decoded = await promisify(jwt.verify)(token, config.jwtSecret);

  const freshUser = await prisma.user.findUnique({
    where: { id: decoded.id },
    select: USER_PUBLIC_SELECT,
  });
  if (!freshUser || !freshUser.active)
    return next(
      new AppError('The user belonging to this token no longer exists.', 401),
    );

  // passwordChangedAt is not in USER_PUBLIC_SELECT, so re-check it separately.
  const { passwordChangedAt } = await prisma.user.findUnique({
    where: { id: decoded.id },
    select: { passwordChangedAt: true },
  });
  if (changedPasswordAfter({ passwordChangedAt }, decoded.iat))
    return next(
      new AppError('User recently changed password. Please log in again.', 401),
    );

  req.user = freshUser;
  return next();
});

/**
 * restrictTo — authorization guard factory: "does this user's role allow it?"
 * Usage in routes:  restrictTo('admin', 'lead_guide')
 * Must run AFTER protect (it trusts req.user.role). Rejects with 403.
 *
 * @param {...string} roles  Roles allowed to pass, e.g. ('admin').
 * @returns {Function} Express middleware.
 */
export const restrictTo =
  (...roles) =>
  (req, res, next) => {
    if (!roles.includes(req.user.role))
      return next(
        new AppError('You do not have permission to perform this action.', 403),
      );
    return next();
  };

/**
 * forgotPassword — POST /users/forgotPassword
 * Generates a random reset token, stores only its hash + 10-min expiry, and
 * emails the plain token (inside a reset URL) to the user. If sending fails,
 * the stored token is cleared so no half-valid reset link remains usable.
 */
export const forgotPassword = catchAsync(async (req, res, next) => {
  const user = await prisma.user.findUnique({
    where: { email: (req.body.email || '').toLowerCase() },
  });
  if (!user)
    return next(new AppError('There is no user with that email address.', 404));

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
        'There was an error sending the email. Try again later.',
        500,
      ),
    );
  }
});

/**
 * resetPassword — PATCH /users/resetPassword/:token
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
  if (pwError) return next(new AppError(pwError, 400));

  const user = await prisma.user.findFirst({
    where: {
      passwordResetToken: hashToken(req.params.token),
      passwordResetExpires: { gt: new Date() },
    },
  });
  if (!user) return next(new AppError('Token is invalid or has expired', 400));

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
 * updatePassword — PATCH /users/updatePassword  (Bearer token required)
 * For logged-in users who know their current password: verifies it, stores
 * the new hash, stamps passwordChangedAt (invalidating other sessions), and
 * returns a fresh JWT for this session.
 */
export const updatePassword = catchAsync(async (req, res, next) => {
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!(await correctPassword(req.body.currentPassword, user.passwordHash)))
    return next(new AppError('Your current password is wrong.', 401));
  const pwError = validatePasswordPair(
    req.body.password,
    req.body.confirmPassword,
  );
  if (pwError) return next(new AppError(pwError, 400));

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
