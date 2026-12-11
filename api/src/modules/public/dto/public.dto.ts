import { IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class LookupViolationDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  referenceCode: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  plateNumber: string;
}

export class CreatePaymentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  referenceCode: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  plateNumber: string;

  @IsOptional()
  @IsIn(['BANKAK_SIM'])
  providerChannel?: 'BANKAK_SIM';

  @IsOptional()
  @IsIn(['SUCCESS', 'NETWORK_TIMEOUT', 'PROVIDER_DECLINED'])
  simulateMode?: 'SUCCESS' | 'NETWORK_TIMEOUT' | 'PROVIDER_DECLINED';
}

export class CreateDisputeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  referenceCode: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  plateNumber: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reason: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  citizenPhone?: string;
}
