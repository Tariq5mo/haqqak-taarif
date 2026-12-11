import { IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateViolationDto {
  @IsOptional()
  @IsUUID()
  clientRequestId?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  driverName: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  plateNumber: string;

  @IsIn(['PRIVATE_WHITE', 'COMMERCIAL_GREEN'])
  plateType: 'PRIVATE_WHITE' | 'COMMERCIAL_GREEN';

  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  tariffCode: string;
}

export class AmendPlateDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  newPlateNumber: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  reason: string;
}
