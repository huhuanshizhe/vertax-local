import { HttpStatus } from '@nestjs/common';

export class RadarBusinessError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly statusCode: HttpStatus = HttpStatus.BAD_REQUEST,
    readonly meta: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'RadarBusinessError';
  }
}
