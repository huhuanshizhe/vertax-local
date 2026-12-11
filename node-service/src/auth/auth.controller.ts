import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Post,
} from '@nestjs/common';
import { AuthService } from './auth.service.js';
import type { ClientLoginCompleteBody } from './auth.types.js';

@Controller('api/auth')
export class AuthController {
  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  @Get('client-user')
  getClientUser() {
    return this.authService.getClientUser();
  }

  @Post('client-user/complete')
  @HttpCode(200)
  complete(@Body() body: ClientLoginCompleteBody) {
    try {
      return this.authService.completeLogin(body ?? { userId: '' });
    } catch (err) {
      throw new HttpException(
        err instanceof Error ? err.message : '登录写入失败',
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  @Post('client-user/logout')
  @HttpCode(200)
  logout() {
    return this.authService.logout();
  }
}
