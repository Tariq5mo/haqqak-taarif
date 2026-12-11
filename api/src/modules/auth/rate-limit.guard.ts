import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import {
  RATE_LIMIT_POLICY_KEY,
  RateLimitPolicyOptions,
  SKIP_THROTTLE_KEY,
} from '../../common/decorators/auth-rate.decorators';
import { LOGIN_THROTTLE_KEY } from '../../common/decorators/login-throttle.decorator';
import { SESSION_COOKIE_NAME } from './auth.constants';
import { AuthService } from './auth.service';
import { RateLimiterService } from './rate-limiter.service';

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly rateLimiter: RateLimiterService,
    private readonly authService: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const skip = this.reflector.getAllAndOverride<boolean>(SKIP_THROTTLE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (skip) {
      return true;
    }

    const req = context.switchToHttp().getRequest<Request>();
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';

    const isLogin = this.reflector.getAllAndOverride<boolean>(LOGIN_THROTTLE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isLogin) {
      const body = req.body as { badgeNumber?: unknown } | undefined;
      await this.rateLimiter.enforceLoginLimits(ip, body?.badgeNumber);
      return true;
    }

    const policy = this.reflector.getAllAndOverride<RateLimitPolicyOptions>(
      RATE_LIMIT_POLICY_KEY,
      [context.getHandler(), context.getClass()],
    );

    const routeIdentity = `${req.method}:${req.route?.path ?? req.path}`;
    if (policy) {
      await this.rateLimiter.enforceFailOpenLimit(
        `rl:policy:${routeIdentity}:ip:${ip}`,
        policy.limit,
        policy.windowSeconds,
      );
      return true;
    }

    let actorKey = `ip:${ip}`;
    if (!req.user) {
      const cookies = req.cookies as Record<string, unknown> | undefined;
      const rawToken =
        typeof cookies?.[SESSION_COOKIE_NAME] === 'string'
          ? (cookies[SESSION_COOKIE_NAME] as string)
          : '';
      if (rawToken) {
        try {
          const resolved = await this.authService.resolveSession(rawToken);
          if (resolved) {
            req.user = resolved;
          }
        } catch {
          // Ignore session lookup errors during rate limiting; SessionAuthGuard handles auth
        }
      }
    }

    if (req.user) {
      actorKey = `user:${req.user.id}`;
    }

    await this.rateLimiter.enforceFailOpenLimit(`rl:default:${actorKey}`, 100, 60);
    return true;
  }
}
