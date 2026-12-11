import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { Roles } from '../../common/decorators/auth-rate.decorators';
import { CsrfGuard } from '../auth/csrf.guard';
import { RolesGuard } from '../auth/roles.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { AmendPlateDto, CreateViolationDto } from './dto/officer-violations.dto';
import { OfficerService } from './officer.service';

@Controller('officer')
export class OfficerController {
  constructor(private readonly officerService: OfficerService) {}

  @Post('violations')
  @UseGuards(SessionAuthGuard, RolesGuard, CsrfGuard)
  @Roles('OFFICER')
  async createViolation(
    @Req() req: Request,
    @Body() dto: CreateViolationDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.officerService.createViolation(req.user!, dto);
    res.status(result.replayed ? HttpStatus.OK : HttpStatus.CREATED);
    return result;
  }

  @Get('violations/shift')
  @UseGuards(SessionAuthGuard, RolesGuard)
  @Roles('OFFICER')
  getShiftViolations(@Req() req: Request) {
    return this.officerService.getShiftViolations(req.user!);
  }

  @Patch('violations/:id/amend-plate')
  @UseGuards(SessionAuthGuard, RolesGuard, CsrfGuard)
  @Roles('OFFICER', 'ADMIN')
  amendPlate(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AmendPlateDto,
  ) {
    return this.officerService.amendPlate(req.user!, id, dto);
  }
}
