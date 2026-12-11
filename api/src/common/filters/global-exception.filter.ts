import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { AppException } from '../errors/app-error';

interface ErrorEnvelope {
  statusCode: number;
  code: string;
  message: string;
  requestId: string;
  timestamp: string;
}

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();
    const requestId = req.requestId || 'unknown';
    const timestamp = new Date().toISOString();

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_ERROR';
    let message = 'حدث خطأ داخلي في الخادم. يرجى المحاولة لاحقاً.';

    if (exception instanceof AppException) {
      statusCode = exception.getStatus();
      code = exception.code;
      const body = exception.getResponse() as { message?: string };
      message = body.message || message;
    } else if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const body = exception.getResponse();

      if (statusCode === HttpStatus.BAD_REQUEST) {
        code = 'VALIDATION_ERROR';
        if (typeof body === 'object' && body !== null && 'message' in body) {
          const msg = (body as { message?: unknown }).message;
          if (Array.isArray(msg) && msg.length > 0) {
            message = `البيانات المدخلة غير صالحة: ${String(msg[0])}`;
          } else if (typeof msg === 'string' && msg.trim().length > 0) {
            message = 'البيانات المدخلة غير صالحة أو تحتوي على حقول غير مسموح بها.';
          } else {
            message = 'البيانات المدخلة غير صالحة.';
          }
        } else {
          message = 'البيانات المدخلة غير صالحة.';
        }
      } else if (statusCode === HttpStatus.UNAUTHORIZED) {
        code = 'UNAUTHORIZED';
        message = 'يرجى تسجيل الدخول للمتابعة.';
      } else if (statusCode === HttpStatus.FORBIDDEN) {
        code = 'FORBIDDEN';
        message = 'ليست لديك صلاحية لتنفيذ هذا الإجراء.';
      } else if (statusCode === HttpStatus.NOT_FOUND) {
        code = 'NOT_FOUND';
        message = 'العنصر المطلوب غير موجود.';
      } else if (statusCode === HttpStatus.CONFLICT) {
        code = 'CONFLICT';
        message = 'تعارض في حالة العملية الحالية.';
      } else if (statusCode === HttpStatus.TOO_MANY_REQUESTS) {
        code = 'RATE_LIMIT_EXCEEDED';
        message = 'تم تجاوز الحد المسموح من الطلبات. يرجى الانتظار والمحاولة لاحقاً.';
      } else if (statusCode === HttpStatus.PAYLOAD_TOO_LARGE) {
        code = 'PAYLOAD_TOO_LARGE';
        message = 'حجم الطلب يتجاوز الحد الأقصى المسموح به.';
      } else {
        code = `HTTP_${statusCode}`;
      }
    } else if (this.isBodyParserError(exception)) {
      if (exception.status === 413 || exception.type === 'entity.too.large') {
        statusCode = HttpStatus.PAYLOAD_TOO_LARGE;
        code = 'PAYLOAD_TOO_LARGE';
        message = 'حجم الطلب يتجاوز الحد الأقصى المسموح به (100 كيلوبايت).';
      } else {
        statusCode = HttpStatus.BAD_REQUEST;
        code = 'INVALID_JSON_BODY';
        message = 'تنسيق JSON في جسم الطلب غير صالح.';
      }
    } else if (this.isPgError(exception)) {
      const pgCode = exception.code;
      if (pgCode === '23505') {
        statusCode = HttpStatus.CONFLICT;
        code = 'DUPLICATE_RECORD';
        message = 'تعذر إتمام العملية بسبب وجود سجل مكرر.';
      } else if (pgCode === '23503' || pgCode === '23514') {
        statusCode = HttpStatus.BAD_REQUEST;
        code = 'CONSTRAINT_VIOLATION';
        message = 'البيانات المقدمة لا تتوافق مع قيود النظام.';
      } else if (pgCode === '57014') {
        statusCode = HttpStatus.SERVICE_UNAVAILABLE;
        code = 'DATABASE_TIMEOUT';
        message = 'استغرقت قاعدة البيانات وقتاً أطول من المتوقع.';
      }
      this.logger.error(`Database error [${pgCode}] req=${requestId}`);
    } else {
      const errMsg = exception instanceof Error ? exception.message : String(exception);
      this.logger.error(`Unhandled exception req=${requestId}: ${errMsg}`);
    }

    const envelope: ErrorEnvelope = {
      statusCode,
      code,
      message,
      requestId,
      timestamp,
    };

    res.status(statusCode).json(envelope);
  }

  private isBodyParserError(
    err: unknown,
  ): err is { status?: number; type?: string } {
    if (typeof err !== 'object' || err === null) return false;
    const maybe = err as { status?: unknown; type?: unknown };
    return (
      maybe.type === 'entity.too.large' ||
      maybe.type === 'entity.parse.failed' ||
      maybe.status === 413
    );
  }

  private isPgError(err: unknown): err is { code: string } {
    return (
      typeof err === 'object' &&
      err !== null &&
      'code' in err &&
      typeof (err as { code?: unknown }).code === 'string'
    );
  }
}
