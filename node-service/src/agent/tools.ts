import { spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdtempSync, readdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, extname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import sharp from 'sharp';
import { getFfmpegBinDir, getFfmpegExe, getTmpDir, getWorkspaceDir } from '../common/paths.js';
import { chatWithVision } from './llm.js';

const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.tif', '.tiff']);
const VIDEO_EXT = new Set(['.mp4', '.mov', '.avi', '.mkv', '.webm', '.m4v', '.wmv', '.flv']);

function checkExt(filePath: string, exts: Set<string> | null) {
  if (!exts) return;
  const suffix = extname(filePath).toLowerCase();
  if (!exts.has(suffix)) {
    throw new Error(`不支持的格式: ${suffix || '(无后缀)'}`);
  }
}

export async function downloadToTemp(url: string, timeoutMs = 60_000): Promise<string> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'User-Agent': 'Mozilla/5.0 VertaxAgent' },
  });
  if (!res.ok || !res.body) {
    throw new Error(`下载失败 HTTP ${res.status}`);
  }
  const clean = url.split('?')[0] || url;
  let ext = extname(clean);
  if (!ext) {
    const ct = (res.headers.get('content-type') || '').split(';')[0]?.trim().toLowerCase();
    if (ct?.includes('png')) ext = '.png';
    else if (ct?.includes('webp')) ext = '.webp';
    else if (ct?.includes('gif')) ext = '.gif';
    else if (ct?.includes('mp4') || ct?.includes('video')) ext = '.mp4';
    else if (ct?.includes('jpeg') || ct?.includes('jpg')) ext = '.jpg';
    else ext = '.bin';
  }
  const out = join(getTmpDir(), `agent_dl_${Date.now()}_${Math.random().toString(36).slice(2)}${ext}`);
  const file = createWriteStream(out);
  await pipeline(res.body as unknown as NodeJS.ReadableStream, file);
  return out;
}

/** Align Python resolve_input_file. Returns [absPath, isTemp]. */
export async function resolveInputFile(
  pathOrUrl: string,
  exts: Set<string> | null = null,
  timeoutMs = 120_000,
): Promise<[string, boolean]> {
  const raw = (pathOrUrl || '').trim().replace(/^["']|["']$/g, '');
  if (!raw) throw new Error('path 不能为空');

  if (/^https?:\/\//i.test(raw)) {
    const path = await downloadToTemp(raw, timeoutMs);
    checkExt(path, exts);
    return [path, true];
  }

  const tried: string[] = [];
  const candidate = resolve(raw);
  tried.push(candidate);
  if (existsSync(candidate)) {
    checkExt(candidate, exts);
    return [candidate, false];
  }

  const wsCandidate = resolve(getWorkspaceDir(), raw.replace(/^[/\\]+/, ''));
  if (!tried.includes(wsCandidate)) tried.push(wsCandidate);
  if (existsSync(wsCandidate)) {
    checkExt(wsCandidate, exts);
    return [wsCandidate, false];
  }

  throw new Error(`文件不存在: ${raw}（已试: ${tried.join(', ')}）`);
}

async function prepareImageForVision(src: string): Promise<{ path: string; temp: boolean }> {
  const img = sharp(src);
  const meta = await img.metadata();
  const w = meta.width || 0;
  const h = meta.height || 0;
  const maxSide = Math.max(w, h);
  if (!maxSide || maxSide <= 1280) {
    return { path: src, temp: false };
  }
  const scale = 1280 / maxSide;
  const out = join(getTmpDir(), `agent_vision_${Date.now()}_${basename(src, extname(src))}.jpg`);
  await img
    .resize(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)))
    .jpeg({ quality: 85 })
    .toFile(out);
  return { path: out, temp: true };
}

async function extractVideoFrames(videoPath: string, maxFrames: number): Promise<string[]> {
  const ffmpeg = getFfmpegExe();
  const n = Math.max(1, Math.min(maxFrames, 12));
  const dir = mkdtempSync(join(tmpdir(), 'vertax-vframes-'));
  const pattern = join(dir, 'frame_%03d.jpg');

  // Uniform-ish sampling via fps filter when duration unknown: aim ~n frames over video.
  // Prefer select by time using ffprobe duration when available.
  let durationSec = 0;
  try {
    const probe = await new Promise<string>((resolvePromise, reject) => {
      const ffprobe = join(getFfmpegBinDir(), process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');
      const useProbe = existsSync(ffprobe);
      const args = useProbe
        ? [
            '-v',
            'error',
            '-show_entries',
            'format=duration',
            '-of',
            'default=noprint_wrappers=1:nokey=1',
            videoPath,
          ]
        : ['-i', videoPath];
      const child = spawn(useProbe ? ffprobe : ffmpeg, args, { windowsHide: true });
      let out = '';
      let err = '';
      child.stdout.on('data', (d) => {
        out += String(d);
      });
      child.stderr.on('data', (d) => {
        err += String(d);
      });
      child.on('error', reject);
      child.on('close', (code) => {
        if (useProbe && code === 0) {
          resolvePromise(out.trim());
          return;
        }
        const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(err);
        if (m) {
          resolvePromise(String(+m[1]! * 3600 + +m[2]! * 60 + +m[3]!));
        } else resolvePromise('0');
      });
    });
    durationSec = Math.max(0, Number(probe) || 0);
  } catch {
    durationSec = 0;
  }

  // Align Python: uniform N frames when duration known; else every ~15 frames.
  const args =
    durationSec > 0
      ? [
          '-y',
          '-i',
          videoPath,
          '-vf',
          `fps=${(n / Math.max(durationSec, 0.001)).toFixed(6)}`,
          '-frames:v',
          String(n),
          pattern,
        ]
      : [
          '-y',
          '-i',
          videoPath,
          '-vf',
          'select=not(mod(n\\,15))',
          '-frames:v',
          String(n),
          '-vsync',
          'vfr',
          pattern,
        ];

  await new Promise<void>((resolvePromise, reject) => {
    const child = spawn(ffmpeg, args, { windowsHide: true });
    let err = '';
    child.stderr.on('data', (d) => {
      err += String(d);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolvePromise();
      else reject(new Error(`ffmpeg 抽帧失败: ${err.slice(-500)}`));
    });
  });

  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.jpg'))
    .sort()
    .map((f) => join(dir, f));
  if (!files.length) throw new Error('未能抽取视频帧');
  return files;
}

export const getDatetimeTool = tool(
  async () => String(new Date()),
  {
    name: 'get_datetime',
    description: '获取当前日期和时间',
    schema: z.object({}),
  },
);

export const downloadTool = tool(
  async ({ url }) => downloadToTemp(url),
  {
    name: 'download_tool',
    description: '把 url 下载到临时文件，返回临时文件路径',
    schema: z.object({ url: z.string().describe('下载地址') }),
  },
);

export const getGeoTool = tool(
  async ({ ip }) => {
    const target = (ip || '').trim();
    const tryJson = async (url: string) => {
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(String(res.status));
      return res.json() as Promise<Record<string, unknown>>;
    };

    try {
      const data = await tryJson(
        target
          ? `https://free.freeipapi.com/api/json/${encodeURIComponent(target)}`
          : 'https://free.freeipapi.com/api/json',
      );
      if (data?.countryName) {
        return {
          country: String(data.countryName || ''),
          country_code: String(data.countryCode || ''),
          region: String(data.regionName || ''),
          city: String(data.cityName || ''),
          isp: String(data.asnOrganization || ''),
          lat: Number(data.latitude || 0),
          lon: Number(data.longitude || 0),
        };
      }
    } catch {
      /* next */
    }

    try {
      const data = await tryJson(
        target ? `http://ip-api.com/json/${encodeURIComponent(target)}` : 'http://ip-api.com/json',
      );
      if (data?.status === 'success') {
        return {
          country: String(data.country || ''),
          country_code: String(data.countryCode || ''),
          region: String(data.regionName || ''),
          city: String(data.city || ''),
          isp: String(data.isp || ''),
          lat: Number(data.lat || 0),
          lon: Number(data.lon || 0),
        };
      }
    } catch {
      /* next */
    }

    try {
      const data = await tryJson(
        target ? `http://ipinfo.io/${encodeURIComponent(target)}/json` : 'http://ipinfo.io/json',
      );
      if (data?.country) {
        let lat = 0;
        let lon = 0;
        try {
          const [a, b] = String(data.loc || '').split(',', 2);
          lat = Number(a);
          lon = Number(b);
        } catch {
          /* ignore */
        }
        return {
          country: String(data.country || ''),
          country_code: String(data.countryCode || ''),
          region: String(data.region || ''),
          city: String(data.city || ''),
          isp: String(data.org || ''),
          lat,
          lon,
        };
      }
    } catch {
      /* fallthrough */
    }
    return 'error failed';
  },
  {
    name: 'get_geo',
    description:
      '获取指定 IP 地址（或本机公网 IP）的地理位置信息，提供国家、地区、城市、ISP等详细数据。',
    schema: z.object({
      ip: z.string().optional().describe('目标 IP；为空则查本机公网 IP'),
    }),
  },
);

export const readImageTool = tool(
  async ({ path, question }) => {
    let local = '';
    let isTemp = false;
    const temps: string[] = [];
    try {
      [local, isTemp] = await resolveInputFile(path, IMAGE_EXT);
      const prepared = await prepareImageForVision(local);
      if (prepared.temp) temps.push(prepared.path);
      const q =
        (question || '').trim() ||
        '请详细描述这张图片：画面主体、构图布局、可见文字（尽量逐字）、色调风格、以及若用于营销海报时与卖点相关的元素。用中文回答。';
      return await chatWithVision({ question: q, imagePaths: [prepared.path] });
    } catch (err) {
      return `读图失败: ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      for (const p of temps) {
        try {
          unlinkSync(p);
        } catch {
          /* ignore */
        }
      }
      if (isTemp && local) {
        try {
          unlinkSync(local);
        } catch {
          /* ignore */
        }
      }
    }
  },
  {
    name: 'read_image',
    description:
      '读取本地图片（绝对路径或相对 workspace 路径）或 http(s) 图片 URL，用视觉模型理解画面并返回文字描述。社媒改图前若需理解当前配图，传入 content_context 的 imagePath。',
    schema: z.object({
      path: z.string().describe('图片本地绝对路径、workspace 相对路径，或 http(s) URL'),
      question: z.string().optional().describe('可选观察问题'),
    }),
  },
);

export const readVideoTool = tool(
  async ({ path, question, max_frames }) => {
    let local = '';
    let isTemp = false;
    let frames: string[] = [];
    try {
      [local, isTemp] = await resolveInputFile(path, VIDEO_EXT);
      const n = Math.max(1, Math.min(Number(max_frames || 6) || 6, 12));
      frames = await extractVideoFrames(local, n);
      const prepared: string[] = [];
      const temps: string[] = [];
      for (const f of frames) {
        const p = await prepareImageForVision(f);
        prepared.push(p.path);
        if (p.temp) temps.push(p.path);
      }
      const q =
        (question || '').trim() ||
        '以下是同一视频按时间均匀抽取的关键帧。请综合描述：场景、人物/物体、动作变化、可见字幕或标题文字、整体风格。用中文回答。';
      try {
        return await chatWithVision({ question: q, imagePaths: prepared });
      } finally {
        for (const p of temps) {
          try {
            unlinkSync(p);
          } catch {
            /* ignore */
          }
        }
      }
    } catch (err) {
      return `读视频失败: ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      for (const fp of frames) {
        try {
          unlinkSync(fp);
        } catch {
          /* ignore */
        }
      }
      if (isTemp && local) {
        try {
          unlinkSync(local);
        } catch {
          /* ignore */
        }
      }
    }
  },
  {
    name: 'read_video',
    description:
      '读取本地视频或 http(s) 视频 URL：均匀抽帧后用视觉模型理解，返回文字描述。社媒改视频前若需理解当前成片，传入 content_context 的 videoPath。',
    schema: z.object({
      path: z.string().describe('视频本地绝对路径、workspace 相对路径，或 http(s) URL'),
      question: z.string().optional().describe('可选观察问题'),
      max_frames: z.number().optional().describe('抽帧数量，默认 6，范围 1–12'),
    }),
  },
);

export function buildAgentTools() {
  return [getDatetimeTool, downloadTool, getGeoTool, readImageTool, readVideoTool];
}
