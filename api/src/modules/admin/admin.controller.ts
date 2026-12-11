import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { Roles } from '../../common/decorators/auth-rate.decorators';
import { CsrfGuard } from '../auth/csrf.guard';
import { RolesGuard } from '../auth/roles.guard';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { AdminService } from './admin.service';
import {
  AdminAuditEventsQueryDto,
  AdminDisputesQueryDto,
  AdminViolationsQueryDto,
  ReviewDisputeDto,
  UpdateTariffDto,
} from './dto/admin.dto';

@Controller('admin')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('dashboard/summary')
  @UseGuards(SessionAuthGuard, RolesGuard)
  @Roles('ADMIN', 'AUDITOR')
  getDashboardSummary() {
    return this.adminService.getDashboardSummary();
  }

  @Get('violations')
  @UseGuards(SessionAuthGuard, RolesGuard)
  @Roles('ADMIN', 'AUDITOR')
  getViolations(@Query() query: AdminViolationsQueryDto) {
    return this.adminService.getViolations(query);
  }

  @Patch('tariffs/:id')
  @UseGuards(SessionAuthGuard, RolesGuard, CsrfGuard)
  @Roles('ADMIN')
  updateTariff(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTariffDto,
  ) {
    return this.adminService.updateTariff(req.user!, id, dto);
  }

  @Get('disputes')
  @UseGuards(SessionAuthGuard, RolesGuard)
  @Roles('ADMIN', 'AUDITOR')
  getDisputes(@Query() query: AdminDisputesQueryDto) {
    return this.adminService.getDisputes(query);
  }

  @Patch('disputes/:id/review')
  @UseGuards(SessionAuthGuard, RolesGuard, CsrfGuard)
  @Roles('ADMIN')
  reviewDispute(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewDisputeDto,
  ) {
    return this.adminService.reviewDispute(req.user!, id, dto);
  }

  @Get('anomalies')
  @UseGuards(SessionAuthGuard, RolesGuard)
  @Roles('ADMIN', 'AUDITOR')
  getAnomalies() {
    return this.adminService.getAnomalies();
  }

  @Get('audit-events')
  @UseGuards(SessionAuthGuard, RolesGuard)
  @Roles('ADMIN', 'AUDITOR')
  getAuditEvents(@Query() query: AdminAuditEventsQueryDto) {
    return this.adminService.getAuditEvents(query);
  }

  @Post('audit-events/verify-chain')
  @UseGuards(SessionAuthGuard, RolesGuard, CsrfGuard)
  @Roles('ADMIN', 'AUDITOR')
  @HttpCode(HttpStatus.OK)
  verifyAuditChain() {
    return this.adminService.verifyAuditChain();
  }
}
