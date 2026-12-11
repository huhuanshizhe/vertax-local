import { HttpException, HttpStatus } from '@nestjs/common';

/** Prefer FastAPI-shaped `{ detail }` so frontend python-clients keep working. */
export function badRequest(message: string): never {
  throw new HttpException({ detail: message }, HttpStatus.BAD_REQUEST);
}

export function notFound(message: string): never {
  throw new HttpException({ detail: message }, HttpStatus.NOT_FOUND);
}

export function conflict(message: string): never {
  throw new HttpException({ detail: message }, HttpStatus.CONFLICT);
}
