import validator from 'validator';
import prisma from '../config/prisma.js';
import catchAsync from '../utils/catchAsync.js';
import AppError from '../utils/AppError.js';
import { USER_PUBLIC_SELECT, hashPassword } from '../utils/authUtils.js';

// --- Self-service ("me"): the logged-in user acting on their own account ---

/**
 * getMe — GET /users/me
 * Returns the current user. `protect` already loaded it into req.user, so no
 * database query is needed here.
 */
export const getMe = (req, res) => {
  res.status(200).json({ status: 'success', data: { user: req.user } });
};

/**
 * updateMe — PATCH /users/updateMe
 * Updates only name/photo. Password changes must go through /updatePassword
 * and role changes are admin-only — both are rejected here so a user cannot
 * escalate their own privileges.
 */
export const updateMe = catchAsync(async (req, res, next) => {
  if (req.body.password || req.body.role)
    return next(
      new AppError(
        'This route is not for updating password or role. Use /updatePassword or an admin.',
        400,
      ),
    );
  const data = {};
  if (req.body.name) data.name = req.body.name.trim();
  if (req.body.photo !== undefined) data.photo = req.body.photo;
  if (Object.keys(data).length === 0)
    return next(new AppError('Nothing to update', 400));

  const user = await prisma.user.update({
    where: { id: req.user.id },
    data,
    select: USER_PUBLIC_SELECT,
  });
  return res.status(200).json({ status: 'success', data: { user } });
});

/**
 * deleteMe — DELETE /users/deleteMe
 * Soft delete: sets active=false instead of deleting the row, because other
 * real projects will reference this user. login/protect reject inactive
 * users, so the account is effectively closed while data is preserved.
 */
export const deleteMe = catchAsync(async (req, res) => {
  await prisma.user.update({
    where: { id: req.user.id },
    data: { active: false },
  });
  return res.status(204).json({ status: 'success', data: null });
});

// --- Admin only (enforced in userRoutes via protect + restrictTo('admin')) ---

/**
 * getAllUsers — GET /users  (admin)
 * Lists every user with public fields only (never passwordHash).
 */
export const getAllUsers = catchAsync(async (req, res) => {
  const users = await prisma.user.findMany({ select: USER_PUBLIC_SELECT });
  return res
    .status(200)
    .json({ status: 'success', results: users.length, data: { users } });
});

/**
 * createUser — POST /users  (admin)
 * Creates a user with an explicit role. This is the safe counterpart to public
 * signup: only an existing admin can reach it, so setting `role` here is fine.
 */
export const createUser = catchAsync(async (req, res, next) => {
  const { name, email, password, role } = req.body;
  if (!name || !email || !password)
    return next(new AppError('Please provide name, email and password', 400));
  if (!validator.isEmail(email))
    return next(new AppError('Please provide a valid email', 400));
  if (password.length < 8)
    return next(new AppError('Password must be at least 8 characters', 400));

  const user = await prisma.user.create({
    data: {
      name: name.trim(),
      email: email.toLowerCase(),
      passwordHash: await hashPassword(password),
      ...(role && { role }),
    },
    select: USER_PUBLIC_SELECT,
  });
  return res.status(201).json({ status: 'success', data: { user } });
});

/**
 * getUser — GET /users/:id  (admin)
 * Returns one user by id, or a 404 AppError if there is none.
 */
export const getUser = catchAsync(async (req, res, next) => {
  const user = await prisma.user.findUnique({
    where: { id: req.params.id },
    select: USER_PUBLIC_SELECT,
  });
  if (!user) return next(new AppError('No user found with that ID', 404));
  return res.status(200).json({ status: 'success', data: { user } });
});

/**
 * updateUser — PATCH /users/:id  (admin)
 * Updates name/email/role/photo. Password fields are stripped first —
 * passwords only ever change via resetPassword/updatePassword.
 */
export const updateUser = catchAsync(async (req, res, next) => {
  const { password, passwordHash, confirmPassword, ...data } = req.body; // eslint-disable-line no-unused-vars -- stripped on purpose
  if (data.email) data.email = data.email.toLowerCase();

  const user = await prisma.user.update({
    where: { id: req.params.id },
    data,
    select: USER_PUBLIC_SELECT,
  });
  return res.status(200).json({ status: 'success', data: { user } });
});

/**
 * deleteUser — DELETE /users/:id  (admin)
 * Hard-deletes the row. (Prisma throws P2025 for a missing id, which
 * errorController turns into a 404.)
 */
export const deleteUser = catchAsync(async (req, res) => {
  await prisma.user.delete({ where: { id: req.params.id } });
  return res.status(204).json({ status: 'success', data: null });
});
