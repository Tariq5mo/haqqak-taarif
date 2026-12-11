import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class LoginDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  badgeNumber: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  password: string;
}
