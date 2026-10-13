import { HttpException, HttpStatus } from '@nestjs/common';

/** Prefer FastAPI-shaped `{ detail }` so frontend clients keep working. */
export function badRequest(message: string): never {
  throw new HttpException({ detail: message }, HttpStatus.BAD_REQUEST);
}

export function notFound(message: string): never {
  throw new HttpException({ detail: message }, HttpStatus.NOT_FOUND);
}

export function conflict(message: string): never {
  throw new HttpException({ detail: message }, HttpStatus.CONFLICT);
}

export function serviceUnavailable(message: string): never {
  throw new HttpException({ detail: message }, HttpStatus.SERVICE_UNAVAILABLE);
}

export function badGateway(message: string): never {
  throw new HttpException({ detail: message }, HttpStatus.BAD_GATEWAY);
}

/**
 * Match FastAPI business errors:
 * `{ "detail": { "code", "message", ... } }`
 */
export function businessError(
  message: string,
  code: string,
  statusCode: HttpStatus = HttpStatus.BAD_REQUEST,
  meta: Record<string, unknown> = {},
): never {
  throw new HttpException({ detail: { code, message, ...meta } }, statusCode);
}
