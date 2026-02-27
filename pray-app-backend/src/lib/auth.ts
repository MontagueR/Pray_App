import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AppError } from './errors.js';

type AccessPayload = {
  sub: string;
  type: 'access';
};

declare global {
  namespace Express {
    interface Request {
      auth?: {
        userId: string;
      };
    }
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const authHeader = req.header('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new AppError('AUTH_TOKEN_REQUIRED', 'Authorization token is required.', 401);
  }

  const token = authHeader.slice('Bearer '.length);

  let payload: AccessPayload;
  try {
    payload = jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessPayload;
  } catch {
    throw new AppError('AUTH_INVALID_TOKEN', 'Access token is invalid.', 401);
  }

  if (!payload.sub || payload.type !== 'access') {
    throw new AppError('AUTH_INVALID_TOKEN', 'Access token payload is invalid.', 401);
  }

  req.auth = { userId: payload.sub };
  next();
}
