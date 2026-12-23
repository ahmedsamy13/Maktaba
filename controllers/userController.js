import validator from 'validator';
import prisma from '../config/prisma.js';
import catchAsync from '../utils/catchAsync.js';
import AppError from '../utils/AppError.js';
import {
  USER_PUBLIC_SELECT,
  hashPassword,
  normalizeEmail,
} from '../utils/authUtils.js';

// GET /users/me — protect already loaded the user into req.user.
export const getMe = (req, res) => {
  res.status(200).json({ status: 'success', data: { user: req.user } });
};

// PATCH /users/updateMe — name/photo only. Password and role are rejected
// here so a user cannot escalate their own privileges.
export const updateMe = catchAsync(async (req, res, next) => {
  if (req.body.password || req.body.role)
    return next(
      new AppError(
        400,
        'VALIDATION_ERROR',
        'This route is not for updating password or role. Use /updatePassword or an admin.',
      ),
    );
  const data = {};
  if (req.body.name) data.name = req.body.name.trim();
  if (req.body.photo !== undefined) data.photo = req.body.photo;
  if (Object.keys(data).length === 0)
    return next(new AppError(400, 'VALIDATION_ERROR', 'Nothing to update'));

  const user = await prisma.user.update({
    where: { id: req.user.id },
    data,
    select: USER_PUBLIC_SELECT,
  });
  return res.status(200).json({ status: 'success', data: { user } });
});

// DELETE /users/deleteMe — soft delete (active = false), the row stays.
export const deleteMe = catchAsync(async (req, res) => {
  await prisma.user.update({
    where: { id: req.user.id },
    data: { active: false },
  });
  return res.status(204).json({ status: 'success', data: null });
});

// --- Admin only below (enforced in userRoutes) ---

// GET /users (admin) — public fields only, never passwordHash.
export const getAllUsers = catchAsync(async (req, res) => {
  const users = await prisma.user.findMany({ select: USER_PUBLIC_SELECT });
  return res
    .status(200)
    .json({ status: 'success', results: users.length, data: { users } });
});

// POST /users (admin) — an admin may set the role here.
export const createUser = catchAsync(async (req, res, next) => {
  const { name, email, password, role } = req.body;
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
  if (typeof password !== 'string' || password.length < 8)
    return next(
      new AppError(
        400,
        'VALIDATION_ERROR',
        'Password must be at least 8 characters',
      ),
    );
  if (Buffer.byteLength(password, 'utf8') > 72)
    return next(
      new AppError(
        400,
        'VALIDATION_ERROR',
        'Password must be at most 72 bytes',
      ),
    );

  const user = await prisma.user.create({
    data: {
      name: typeof name === 'string' ? name.trim() : name,
      email: normalizedEmail,
      passwordHash: await hashPassword(password),
      ...(role && { role }),
    },
    select: USER_PUBLIC_SELECT,
  });
  return res.status(201).json({ status: 'success', data: { user } });
});

// GET /users/:id (admin)
export const getUser = catchAsync(async (req, res, next) => {
  const user = await prisma.user.findUnique({
    where: { id: req.params.id },
    select: USER_PUBLIC_SELECT,
  });
  if (!user)
    return next(new AppError(404, 'NOT_FOUND', 'No user found with that ID'));
  return res.status(200).json({ status: 'success', data: { user } });
});

// PATCH /users/:id (admin) — password fields are stripped first.
export const updateUser = catchAsync(async (req, res, next) => {
  const { password, passwordHash, confirmPassword, ...data } = req.body; // eslint-disable-line no-unused-vars -- stripped on purpose
  if (data.email) data.email = normalizeEmail(data.email);

  const user = await prisma.user.update({
    where: { id: req.params.id },
    data,
    select: USER_PUBLIC_SELECT,
  });
  return res.status(200).json({ status: 'success', data: { user } });
});

// DELETE /users/:id (admin) — hard delete. Prisma throws P2025 for a
// missing id, which errorController turns into a 404.
export const deleteUser = catchAsync(async (req, res) => {
  await prisma.user.delete({ where: { id: req.params.id } });
  return res.status(204).json({ status: 'success', data: null });
});
