import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { RateLimitPolicy } from '../../common/decorators/auth-rate.decorators';
import { AppException } from '../../common/errors/app-error';
import {
  CreateDisputeDto,
  CreatePaymentDto,
  LookupViolationDto,
} from './dto/public.dto';
import { PublicService } from './public.service';

@Controller('public')
export class PublicController {
  constructor(private readonly publicService: PublicService) {}

  @Get('departments')
  getDepartments() {
    return this.publicService.getDepartments();
  }

  @Get('tariffs')
  getTariffs() {
    return this.publicService.getTariffs();
  }

  @Post('violations/lookup')
  @RateLimitPolicy({ limit: 15, windowSeconds: 60, scope: 'ip' })
  @HttpCode(HttpStatus.OK)
  lookupViolation(@Body() dto: LookupViolationDto) {
    return this.publicService.lookupViolation(dto);
  }

  @Post('payments')
  async createPayment(
    @Req() req: Request,
    @Body() dto: CreatePaymentDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const idempotencyKey = req.header('idempotency-key')?.trim();
    if (!idempotencyKey || idempotencyKey.length > 100) {
      throw new AppException(
        400,
        'MISSING_IDEMPOTENCY_KEY',
        'ترويسة Idempotency-Key مطلوبة ويجب ألا تتجاوز 100 حرف.',
      );
    }

    const result = await this.publicService.processPayment(idempotencyKey, dto);
    res.status(
      result.outcome === 'REPLAYED_SUCCESS' ? HttpStatus.OK : HttpStatus.CREATED,
    );
    return result.body;
  }

  @Get('receipts/verify')
  @RateLimitPolicy({ limit: 15, windowSeconds: 60, scope: 'ip' })
  verifyReceipt(@Query('rcp') rcp?: string, @Query('sig') sig?: string) {
    return this.publicService.verifyReceipt(rcp, sig);
  }

  @Post('disputes')
  @HttpCode(HttpStatus.CREATED)
  createDispute(@Body() dto: CreateDisputeDto) {
    return this.publicService.createDispute(dto);
  }

  @Get('disputes/:trackingCode')
  @RateLimitPolicy({ limit: 15, windowSeconds: 60, scope: 'ip' })
  trackDispute(
    @Param('trackingCode') trackingCode: string,
    @Query('plate') plate?: string,
  ) {
    return this.publicService.trackDispute(trackingCode, plate);
  }
}
