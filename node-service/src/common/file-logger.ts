import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ConsoleLogger } from '@nestjs/common';
import { getLogDir } from './paths.js';

export type VertaxProcessRole = 'main' | 'worker';

const origConsole = {
  log: console.log.bind(console),
  warn: console.warn.bind(console),
  error: console.error.bind(console),
  debug: console.debug.bind(console),
};

/** Align with Python `logs/backend/YYYY-MM-DD/{main,celery,error}.log`. */
export function getDatedBackendLogDir(date = new Date()): string {
  const ymd = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
  const dir = join(getLogDir(), 'backend', ymd);
  mkdirSync(dir, { recursive: true });
  return dir;
}

function stamp(): string {
  const d = new Date();
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

function stringifyMessage(message: unknown): string {
  if (typeof message === 'string') return message;
  if (message instanceof Error) return message.stack || message.message;
  try {
    return JSON.stringify(message);
  } catch {
    return String(message);
  }
}

function appendLine(filePath: string, line: string) {
  try {
    appendFileSync(filePath, `${line}\n`, { encoding: 'utf8' });
  } catch {
    // Never throw from logger.
  }
}

function writeToFiles(role: VertaxProcessRole, level: string, context: string, message: unknown, stack?: string) {
  const dir = getDatedBackendLogDir();
  const processFile = join(dir, role === 'main' ? 'main.log' : 'worker.log');
  const errorFile = join(dir, 'error.log');
  const line = `${stamp()} | ${level.padEnd(5)} | [${role}] [${context}] ${stringifyMessage(message)}`;
  appendLine(processFile, line);
  if (stack) appendLine(processFile, stack);
  if (level === 'ERROR' || level === 'FATAL' || level === 'WARN') {
    appendLine(errorFile, line);
    if (stack) appendLine(errorFile, stack);
  }
}

/**
 * Nest Logger → console (original) + dated files.
 * - main.log / worker.log
 * - error.log (WARN+)
 */
export class VertaxFileLogger extends ConsoleLogger {
  constructor(private readonly role: VertaxProcessRole, context?: string) {
    super(context ?? (role === 'main' ? 'NestAPI' : 'NestWorker'));
  }

  private ctx(context?: string) {
    return context || this.context || this.role;
  }

  log(message: unknown, context?: string) {
    origConsole.log(this.formatMessageForConsole('LOG', message, context));
    writeToFiles(this.role, 'LOG', this.ctx(context), message);
  }

  error(message: unknown, stackOrContext?: string, context?: string) {
    const hasStack = typeof stackOrContext === 'string' && /\n/.test(stackOrContext);
    const stack = hasStack ? stackOrContext : undefined;
    const ctx = hasStack ? context : stackOrContext || context;
    origConsole.error(this.formatMessageForConsole('ERROR', message, ctx), stack || '');
    writeToFiles(this.role, 'ERROR', this.ctx(ctx), message, stack);
  }

  warn(message: unknown, context?: string) {
    origConsole.warn(this.formatMessageForConsole('WARN', message, context));
    writeToFiles(this.role, 'WARN', this.ctx(context), message);
  }

  debug(message: unknown, context?: string) {
    origConsole.debug(this.formatMessageForConsole('DEBUG', message, context));
    writeToFiles(this.role, 'DEBUG', this.ctx(context), message);
  }

  verbose(message: unknown, context?: string) {
    origConsole.log(this.formatMessageForConsole('VERBOSE', message, context));
    writeToFiles(this.role, 'VERBOSE', this.ctx(context), message);
  }

  fatal(message: unknown, context?: string) {
    origConsole.error(this.formatMessageForConsole('FATAL', message, context));
    writeToFiles(this.role, 'FATAL', this.ctx(context), message);
  }

  private formatMessageForConsole(level: string, message: unknown, context?: string) {
    return `[${this.role}] ${level} [${this.ctx(context)}] ${stringifyMessage(message)}`;
  }
}

/** Capture bootstrap console.* + fatal process events into the same files. */
export function installProcessFileLogging(role: VertaxProcessRole): VertaxFileLogger {
  const nestLogger = new VertaxFileLogger(role);

  console.log = (...args: unknown[]) => {
    const msg = args.map(stringifyMessage).join(' ');
    origConsole.log(...args);
    writeToFiles(role, 'LOG', 'console', msg);
  };
  console.warn = (...args: unknown[]) => {
    const msg = args.map(stringifyMessage).join(' ');
    origConsole.warn(...args);
    writeToFiles(role, 'WARN', 'console', msg);
  };
  console.error = (...args: unknown[]) => {
    const msg = args.map(stringifyMessage).join(' ');
    origConsole.error(...args);
    writeToFiles(role, 'ERROR', 'console', msg);
  };

  process.on('uncaughtException', (err) => {
    writeToFiles(role, 'ERROR', 'process', `uncaughtException: ${err.message}`, err.stack);
    origConsole.error(err);
  });
  process.on('unhandledRejection', (reason) => {
    const msg = reason instanceof Error ? reason.message : String(reason);
    const stack = reason instanceof Error ? reason.stack : undefined;
    writeToFiles(role, 'ERROR', 'process', `unhandledRejection: ${msg}`, stack);
    origConsole.error('unhandledRejection', reason);
  });

  writeToFiles(role, 'LOG', 'bootstrap', `file logging ready dir=${getDatedBackendLogDir()}`);
  return nestLogger;
}
