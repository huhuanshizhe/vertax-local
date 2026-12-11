import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  getAppRoot,
  getDataDir,
  getUploadRootDir,
  getLogDir,
  getTmpDir,
  getWorkspaceDir,
  getPortableDir,
  getPortablePythonDir,
  getFfmpegBinDir,
  getFfmpegExe,
  getSqliteVecExt,
} from '../paths.js';

const ORIGINAL = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL };
  // 清理可能被本次测试设置的覆盖变量
  delete process.env.VERTAX_APP_ROOT;
  delete process.env.VERTAX_DATA_DIR;
  delete process.env.VERTAX_LOG_DIR;
});

describe('paths 环境分支与派生目录', () => {
  it('VERTAX_APP_ROOT 优先并被 resolve', () => {
    const root = mkdtempSync(join(tmpdir(), 'vertax-path-'));
    process.env.VERTAX_APP_ROOT = root;
    expect(getAppRoot()).toBe(root);
  });

  it('getDataDir / getUploadRootDir / getTmpDir 基于 data 目录并落盘', () => {
    const root = mkdtempSync(join(tmpdir(), 'vertax-path-'));
    process.env.VERTAX_APP_ROOT = root;
    expect(getDataDir()).toBe(join(root, 'data'));
    expect(existsSync(getDataDir())).toBe(true);
    expect(getUploadRootDir()).toBe(join(root, 'data', 'upload'));
    expect(getTmpDir()).toBe(join(root, 'data', 'tmp'));
  });

  it('VERTAX_DATA_DIR 覆盖 data 目录', () => {
    const custom = mkdtempSync(join(tmpdir(), 'vertax-data-'));
    process.env.VERTAX_DATA_DIR = custom;
    expect(getDataDir()).toBe(custom);
  });

  it('getLogDir：VERTAX_LOG_DIR 优先，否则在 app_root/logs', () => {
    const root = mkdtempSync(join(tmpdir(), 'vertax-path-'));
    process.env.VERTAX_APP_ROOT = root;
    expect(getLogDir()).toBe(join(root, 'logs'));
    const custom = mkdtempSync(join(tmpdir(), 'vertax-log-'));
    process.env.VERTAX_LOG_DIR = custom;
    expect(getLogDir()).toBe(custom);
  });

  it('workspace / portable / python / ffmpeg 目录拼接正确', () => {
    const root = mkdtempSync(join(tmpdir(), 'vertax-path-'));
    process.env.VERTAX_APP_ROOT = root;
    expect(getWorkspaceDir()).toBe(join(root, 'workspace'));
    expect(getPortableDir()).toBe(join(root, 'portable'));
    expect(getPortablePythonDir()).toBe(join(root, 'portable', 'python'));
    expect(getFfmpegBinDir()).toBe(join(root, 'portable', 'ffmpeg', 'bin'));
  });

  it('getSqliteVecExt 按平台取 dll/so 路径', () => {
    const root = mkdtempSync(join(tmpdir(), 'vertax-path-'));
    process.env.VERTAX_APP_ROOT = root;
    const ext = getSqliteVecExt();
    expect(ext).toContain(join('portable', 'lib', 'sqlite-vec'));
    expect(ext.endsWith(process.platform === 'win32' ? 'vec0.dll' : 'vec0.so')).toBe(true);
  });

  it('getFfmpegExe：便携 ffmpeg 缺失时抛清晰错误', () => {
    const root = mkdtempSync(join(tmpdir(), 'vertax-path-'));
    process.env.VERTAX_APP_ROOT = root;
    expect(() => getFfmpegExe()).toThrow(/未找到便携 ffmpeg/);
  });
});
