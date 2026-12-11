import { HttpStatus } from '@nestjs/common';

export class OutreachBusinessError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly statusCode: HttpStatus = HttpStatus.BAD_REQUEST,
    readonly meta: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'OutreachBusinessError';
  }
}
