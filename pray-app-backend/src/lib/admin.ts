import type { NextFunction, Request, Response } from 'express';
import { pool } from './db.js';
import { AppError } from './errors.js';

export async function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.auth?.userId) {
    throw new AppError('AUTH_TOKEN_REQUIRED', 'Authorization token is required.', 401);
  }

  const result = await pool.query('SELECT is_admin FROM users WHERE id = $1', [req.auth.userId]);
  if (!result.rowCount) {
    throw new AppError('USER_NOT_FOUND', 'User profile not found.', 404);
  }

  if (!(result.rows[0].is_admin as boolean)) {
    throw new AppError('FORBIDDEN', 'Admin permissions are required.', 403);
  }

  next();
}
