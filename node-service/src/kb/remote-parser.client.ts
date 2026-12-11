import { Injectable } from '@nestjs/common';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const DEFAULT_TIMEOUT_MS = 600_000;

export type ParserFileResult = {
  success: boolean;
  text: string;
  error?: string;
  meta?: Record<string, unknown>;
};

export type ParserUrlResult = {
  success: boolean;
  title: string;
  content: string;
  source: string;
  error?: string;
  meta?: Record<string, unknown>;
};

@Injectable()
export class RemoteParserClient {
  private baseUrl(): string {
    return (process.env.PARSER_SERVICE_URL || '').replace(/\/$/, '');
  }

  private token(): string {
    return process.env.PARSER_API_TOKEN || '';
  }

  isConfigured(): boolean {
    return Boolean(this.baseUrl() && this.token());
  }

  async fetchStats(): Promise<{
    online: boolean;
    configured: boolean;
    error?: string;
    service?: string;
    message?: string;
    mode?: string;
    hostname?: string;
    timestamp?: string;
  }> {
    if (!this.isConfigured()) {
      return { online: false, configured: false, error: '未配置 PARSER_SERVICE_URL / PARSER_API_TOKEN' };
    }
    const url = `${this.baseUrl()}/api/stats`;
    try {
      const res = await fetch(url, {
        headers: { 'x-token': this.token() },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        let detail = '';
        try {
          const payload = (await res.json()) as { detail?: string; message?: string };
          detail = String(payload.detail || payload.message || '');
        } catch {
          detail = (await res.text()).slice(0, 200);
        }
        return {
          online: false,
          configured: true,
          error: detail || `解析引擎返回 HTTP ${res.status}`,
        };
      }
      const data = (await res.json()) as Record<string, string>;
      return {
        online: true,
        configured: true,
        service: data.service,
        message: data.message,
        mode: data.mode,
        hostname: data.hostname,
        timestamp: data.timestamp,
      };
    } catch (err) {
      return { online: false, configured: true, error: `无法连接解析引擎: ${String(err)}` };
    }
  }

  async parseFile(filePath: string, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<ParserFileResult> {
    if (!this.isConfigured()) {
      return { success: false, text: '', error: '未配置 PARSER_SERVICE_URL / PARSER_API_TOKEN' };
    }
    try {
      await stat(filePath);
    } catch {
      return {
        success: false,
        text: '',
        error: '源文件不存在或不可访问',
        meta: { fileName: path.basename(filePath) },
      };
    }

    const url = `${this.baseUrl()}/api/parser/parse-file`;
    const fileName = path.basename(filePath);
    const fileBuf = await readFile(filePath);
    const body = new FormData();
    body.append('file', new Blob([fileBuf]), fileName);

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'x-token': this.token() },
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 403) {
        return { success: false, text: '', error: '解析引擎鉴权失败（x-token）', meta: { fileName } };
      }
      const payload = (await res.json().catch(() => null)) as {
        success?: boolean;
        text?: string;
        error?: string;
        meta?: Record<string, unknown>;
      } | null;
      if (!res.ok || !payload?.success) {
        return {
          success: false,
          text: payload?.text || '',
          error: payload?.error || `解析失败 HTTP ${res.status}`,
          meta: payload?.meta || { fileName },
        };
      }
      return { success: true, text: payload.text || '', meta: payload.meta || { fileName } };
    } catch (err) {
      return {
        success: false,
        text: '',
        error: `无法连接解析引擎: ${String(err)}`,
        meta: { fileName },
      };
    }
  }

  async fetchUrl(pageUrl: string, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<ParserUrlResult> {
    if (!this.isConfigured()) {
      return {
        success: false,
        title: '',
        content: '',
        source: '',
        error: '未配置 PARSER_SERVICE_URL / PARSER_API_TOKEN',
      };
    }
    const url = `${this.baseUrl()}/api/parser/fetch-url`;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-token': this.token() },
        body: JSON.stringify({ url: pageUrl }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const payload = (await res.json().catch(() => null)) as ParserUrlResult | null;
      if (!res.ok || !payload?.success) {
        return {
          success: false,
          title: '',
          content: '',
          source: '',
          error: payload?.error || `抓取失败 HTTP ${res.status}`,
        };
      }
      return payload;
    } catch (err) {
      return {
        success: false,
        title: '',
        content: '',
        source: '',
        error: `无法连接解析引擎: ${String(err)}`,
      };
    }
  }
}
