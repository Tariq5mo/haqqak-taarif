import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { AllowedRole, ROLES_METADATA_KEY } from '../../common/decorators/auth-rate.decorators';
import { AppException } from '../../common/errors/app-error';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<AllowedRole[]>(
      ROLES_METADATA_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const req = context.switchToHttp().getRequest<Request>();
    if (!req.user) {
      throw new AppException(401, 'UNAUTHORIZED', 'يرجى تسجيل الدخول للمتابعة.');
    }

    if (!requiredRoles.includes(req.user.role)) {
      throw new AppException(403, 'FORBIDDEN', 'ليست لديك صلاحية لتنفيذ هذا الإجراء.');
    }

    return true;
  }
}
