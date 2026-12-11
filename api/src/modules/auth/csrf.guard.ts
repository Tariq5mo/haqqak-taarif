import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Request } from 'express';
import { AppException } from '../../common/errors/app-error';
import { ENV_CONFIG } from '../../config/config.module';
import { EnvConfig } from '../../config/env';

@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(@Inject(ENV_CONFIG) private readonly env: EnvConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const requestedWith = req.header('x-requested-with');

    if (requestedWith !== 'haqqak-taarif') {
      throw new AppException(
        403,
        'CSRF_VALIDATION_FAILED',
        'فشل التحقق الأمني للطلب (CSRF).',
      );
    }

    const origin = req.header('origin');
    if (origin !== undefined && !this.env.allowedOrigins.includes(origin)) {
      throw new AppException(
        403,
        'CSRF_ORIGIN_NOT_ALLOWED',
        'مصدر الطلب غير مصرح به.',
      );
    }

    return true;
  }
}
