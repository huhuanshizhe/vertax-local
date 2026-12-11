import { createHmac, timingSafeEqual } from 'node:crypto';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';

const TOKEN_PURPOSE = 'task_settings';
const TOKEN_TTL_SECONDS = 12 * 60 * 60;

function accessCode() {
  return (process.env.TASK_SETTINGS_ACCESS_CODE || '').trim();
}

function signingSecret() {
  const secret = (process.env.TASK_SETTINGS_TOKEN_SECRET || process.env.AUTH_SECRET || '').trim();
  if (secret) return secret;
  const code = accessCode();
  return code ? `task-settings:${code}` : '';
}

function b64url(buf: Buffer) {
  return buf.toString('base64url');
}

export function issueUnlockToken(): string {
  const secret = signingSecret();
  if (!secret) throw new Error('TASK_SETTINGS_ACCESS_CODE / AUTH_SECRET not configured');
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(JSON.stringify({ purpose: TOKEN_PURPOSE, iat: now, exp: now + TOKEN_TTL_SECONDS }));
  const payloadPart = b64url(payload);
  const sig = createHmac('sha256', secret).update(payloadPart).digest();
  return `${payloadPart}.${b64url(sig)}`;
}

export function unlockWithCode(code: string) {
  const expected = accessCode();
  if (!expected) throw new ForbiddenException('任务设置访问验证未配置');
  if ((code || '').trim() !== expected) throw new UnauthorizedException('验证码错误');
  return { token: issueUnlockToken(), expiresIn: TOKEN_TTL_SECONDS };
}

export function verifyUnlockToken(token?: string) {
  if (!token?.trim()) throw new UnauthorizedException('需要任务设置页访问验证');
  const secret = signingSecret();
  if (!secret) throw new ForbiddenException('任务设置访问验证未配置');
  const parts = token.trim().split('.');
  if (parts.length !== 2) throw new UnauthorizedException('访问令牌无效');
  const [payloadPart, sigPart] = parts;
  const expected = createHmac('sha256', secret).update(payloadPart).digest();
  const given = Buffer.from(sigPart, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    throw new UnauthorizedException('访问令牌无效');
  }
  const payload = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8')) as {
    purpose?: string;
    exp?: number;
  };
  if (payload.purpose !== TOKEN_PURPOSE) throw new UnauthorizedException('访问令牌无效');
  if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
    throw new UnauthorizedException('访问令牌已过期');
  }
  return payload;
}
