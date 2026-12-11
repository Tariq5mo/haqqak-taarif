import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Request } from 'express';
import { AppException } from '../../common/errors/app-error';
import { SESSION_COOKIE_NAME } from './auth.constants';
import { AuthService } from './auth.service';

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    if (req.user) {
      return true;
    }

    const cookies = req.cookies as Record<string, unknown> | undefined;
    const rawToken = typeof cookies?.[SESSION_COOKIE_NAME] === 'string'
      ? (cookies[SESSION_COOKIE_NAME] as string)
      : '';

    if (!rawToken) {
      throw new AppException(401, 'UNAUTHORIZED', 'يرجى تسجيل الدخول للمتابعة.');
    }

    const user = await this.authService.resolveSession(rawToken);
    if (!user) {
      throw new AppException(401, 'UNAUTHORIZED', 'الجلسة غير صالحة أو منتهية الصلاحية.');
    }

    req.user = user;
    return true;
  }
}
