import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { LoginThrottle } from '../../common/decorators/login-throttle.decorator';
import {
  BASE_SESSION_COOKIE_OPTIONS,
  SESSION_COOKIE_NAME,
} from './auth.constants';
import { AuthService } from './auth.service';
import { CsrfGuard } from './csrf.guard';
import { LoginDto } from './dto/login.dto';
import { SessionAuthGuard } from './session-auth.guard';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  @LoginThrottle()
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.login(
      dto.badgeNumber,
      dto.password,
      req.header('user-agent'),
      req.ip || req.socket?.remoteAddress,
    );

    res.cookie(SESSION_COOKIE_NAME, result.rawToken, {
      ...BASE_SESSION_COOKIE_OPTIONS,
      expires: result.expiresAt,
    });

    return { user: result.user };
  }

  @Post('logout')
  @UseGuards(SessionAuthGuard, CsrfGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const rawToken =
      typeof cookies?.[SESSION_COOKIE_NAME] === 'string'
        ? (cookies[SESSION_COOKIE_NAME] as string)
        : '';

    await this.authService.revokeSessionByToken(rawToken);
    res.clearCookie(SESSION_COOKIE_NAME, BASE_SESSION_COOKIE_OPTIONS);
  }

  @Get('me')
  @UseGuards(SessionAuthGuard)
  me(@Req() req: Request) {
    const user = req.user!;
    return {
      user: {
        id: user.id,
        badgeNumber: user.badgeNumber,
        fullName: user.fullName,
        role: user.role,
        departmentId: user.departmentId,
        departmentCode: user.departmentCode,
        departmentNameAr: user.departmentNameAr,
      },
    };
  }
}
