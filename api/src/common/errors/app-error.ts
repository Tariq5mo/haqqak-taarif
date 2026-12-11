import { HttpException, HttpStatus } from '@nestjs/common';

export class AppException extends HttpException {
  public readonly code: string;

  constructor(statusCode: HttpStatus | number, code: string, message: string) {
    super({ statusCode, code, message }, statusCode);
    this.code = code;
  }
}
