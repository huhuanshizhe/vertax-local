import { Controller, Get } from '@nestjs/common';
import { getAppRoot, getDataDir, getLogDir, getUploadRootDir } from '../common/paths.js';
import { getSqliteFilePath } from '../db/index.js';

@Controller()
export class SystemController {
  @Get('/paths')
  paths() {
    const sqlite = getSqliteFilePath();
    return {
      sqlite,
      dataDir: getDataDir(),
      uploadRootDir: getUploadRootDir(),
      appRoot: getAppRoot(),
      logDir: getLogDir(),
      vertaxDataDir: process.env.VERTAX_DATA_DIR || null,
      cwd: process.cwd(),
      node: process.version,
    };
  }
}
