import { HttpException, HttpStatus } from '@nestjs/common';

/** Match FastAPI: `{ "detail": "..." }` */
export function notFound(message: string): never {
  throw new HttpException({ detail: message }, HttpStatus.NOT_FOUND);
}

/** Match FastAPI: `{ "detail": "..." }` */
export function badRequest(message: string): never {
  throw new HttpException({ detail: message }, HttpStatus.BAD_REQUEST);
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
