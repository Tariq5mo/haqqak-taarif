import { Global, Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { CsrfGuard } from './csrf.guard';
import { RateLimitGuard } from './rate-limit.guard';
import { RateLimiterService } from './rate-limiter.service';
import { RolesGuard } from './roles.guard';
import { SessionAuthGuard } from './session-auth.guard';

@Global()
@Module({
  controllers: [AuthController],
  providers: [
    AuthService,
    RateLimiterService,
    RateLimitGuard,
    SessionAuthGuard,
    RolesGuard,
    CsrfGuard,
  ],
  exports: [
    AuthService,
    RateLimiterService,
    RateLimitGuard,
    SessionAuthGuard,
    RolesGuard,
    CsrfGuard,
  ],
})
export class AuthModule {}
