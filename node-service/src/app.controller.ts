import { Controller, Get } from '@nestjs/common';
import { getSqliteFilePath } from './db/index.js';

@Controller()
export class AppController {
  @Get('health')
  health() {
    return {
      ok: true,
      // Frontend header still reads legacy Python shape `status === 'ok'`
      status: 'ok',
      service: 'vertax-node-service',
      sqlite: getSqliteFilePath(),
    };
  }
}
