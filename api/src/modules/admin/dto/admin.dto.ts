import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class AdminViolationsQueryDto {
  @IsOptional()
  @IsUUID()
  departmentId?: string;

  @IsOptional()
  @IsIn(['UNPAID', 'PAYMENT_PENDING', 'PAID', 'REFERRED_TO_COURT'])
  status?: 'UNPAID' | 'PAYMENT_PENDING' | 'PAID' | 'REFERRED_TO_COURT';

  @IsOptional()
  @IsString()
  @MaxLength(80)
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number = 20;
}

export class UpdateTariffDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  amountSdg: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  currentPassword: string;
}

export class AdminDisputesQueryDto {
  @IsOptional()
  @IsIn(['OPEN', 'UNDER_REVIEW', 'APPROVED', 'REJECTED'])
  status?: 'OPEN' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number = 20;
}

export class ReviewDisputeDto {
  @IsIn(['UNDER_REVIEW', 'APPROVED', 'REJECTED'])
  status: 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED';

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  adminResponse?: string;
}

export class AdminAuditEventsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number = 20;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  entityType?: string;
}
