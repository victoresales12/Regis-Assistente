import { Request, Response, NextFunction } from 'express';
import { logger } from '../config/logger';
import { alertError } from '../services/alertAdmin';

export class AppError extends Error {
  constructor(
    public message: string,
    public statusCode: number = 500,
    public code?: string
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export function errorHandler(
  err: Error,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
    });
    return;
  }

  logger.error('Erro nao tratado', { message: err.message, stack: err.stack });

  // Alerta admins via WhatsApp para erros 500 inesperados
  alertError(`${req.method} ${req.path}`, err).catch(() => {});

  res.status(500).json({
    error: 'Erro interno do servidor',
    code: 'INTERNAL_ERROR',
  });
}
