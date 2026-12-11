"""本 skill 内联：文生视频 / 参考图视频（DashScope VideoSynthesis）。"""

from __future__ import annotations

import base64
import mimetypes
import os
import tempfile
from http import HTTPStatus
from pathlib import Path
from urllib.parse import urlparse

import dashscope
import requests
from dashscope import VideoSynthesis

from .runtime import get_tmp_dir, get_workspace_dir

_UA = "Mozilla/5.0 VertaxVideoSkill"


def download2temp(url: str, *, timeout: int = 300, prefix: str | None = None) -> Path:
    resp = requests.get(url, stream=True, timeout=timeout, headers={"User-Agent": _UA})
    resp.raise_for_status()
    clean_url = url.split("?")[0]
    ext = Path(urlparse(clean_url).path).suffix
    if not ext:
        content_type = (resp.headers.get("Content-Type") or "").split(";", 1)[0].strip().lower()
        if content_type:
            ext = mimetypes.guess_extension(content_type) or ".bin"
        if not ext:
            ext = ".bin"
    fd, tmp = tempfile.mkstemp(prefix=prefix or "vertax_vid_", suffix=ext, dir=get_tmp_dir())
    with open(fd, "wb") as f:
        for chunk in resp.iter_content(chunk_size=8192):
            f.write(chunk)
    return Path(tmp)


def resolve_input_file(
    path_or_url: str,
    *,
    exts: set[str] | None = None,
    timeout: int = 120,
) -> tuple[Path, bool]:
    raw = (path_or_url or "").strip().strip('"').strip("'")
    if not raw:
        raise ValueError("path 不能为空")

    def _check_ext(path: Path) -> None:
        if exts is None:
            return
        suffix = path.suffix.lower()
        if suffix not in exts:
            raise ValueError(f"不支持的格式: {suffix or '(无后缀)'}")

    if urlparse(raw).scheme in ("http", "https"):
        path = download2temp(raw, timeout=timeout).resolve()
        _check_ext(path)
        return path, True

    tried: list[str] = []
    candidate = Path(raw).expanduser().resolve()
    tried.append(str(candidate))
    if candidate.is_file():
        _check_ext(candidate)
        return candidate, False

    ws_candidate = (get_workspace_dir() / raw.lstrip("/\\")).resolve()
    if str(ws_candidate) not in tried:
        tried.append(str(ws_candidate))
    if ws_candidate.is_file():
        _check_ext(ws_candidate)
        return ws_candidate, False

    raise FileNotFoundError(f"文件不存在: {raw}（已试: {', '.join(tried)}）")


def _as_data_or_url(src: str, *, default_mime: str) -> str:
    if urlparse(src).scheme in ("http", "https"):
        return src
    path, _is_temp = resolve_input_file(src)
    mime = mimetypes.guess_type(path.name)[0] or default_mime
    return f"data:{mime};base64,{base64.b64encode(path.read_bytes()).decode()}"


def _video_cfg(duration: int | None = None) -> tuple[str, str, str, str, int, str]:
    api_key = os.getenv("VIDEO_API_KEY", "").strip()
    if not api_key:
        raise ValueError("VIDEO_API_KEY is not configured")
    model = os.getenv("VIDEO_MODEL", "").strip() or "wan2.7-t2v-2026-04-25"
    resolution = os.getenv("VIDEO_RESOLUTION", "").strip() or "720P"
    ratio = os.getenv("VIDEO_RATIO", "").strip() or "16:9"
    default_dur = os.getenv("VIDEO_DURATION", "").strip() or "5"
    dur = duration if duration is not None else int(default_dur)
    base_url = os.getenv("VIDEO_API_BASE_URL", "").strip() or "https://dashscope.aliyuncs.com/api/v1"
    return api_key, model, resolution, ratio, dur, base_url


def generate_video(prompt: str, *, duration: int | None = None) -> str:
    return edit_video(prompt, duration=duration)


def edit_video(
    prompt: str,
    *,
    duration: int | None = None,
    image: str | None = None,
    video: str | None = None,
) -> str:
    api_key, model, resolution, ratio, dur, base_url = _video_cfg(duration)
    prompt_text = (
        f"{prompt.strip()}\n\n"
        "Hard constraints: no guiding CTAs in captions, voiceover, or on-screen UI; "
        "no beckoning-to-camera or sign-holding call-to-action gestures; "
        "no QR codes or link teasers; "
        "all speech, voiceover, dialogue, and on-screen text/captions in English only; "
        "no Chinese characters; no Chinese narration or Chinese subtitles; "
        "no gibberish, illegible fake glyphs, or invented dashboard/UI readouts; "
        "stable camera only—gentle push/pan/track; "
        "no radical zoom blur, kaleidoscope, mirrored ghosting, or flipped duplicate frames; "
        "one coherent visual style and subject continuity across the whole clip; "
        "physically plausible hands, limbs, and props—no melted fingers, impossible mechanisms, or object morphing; "
        "Voice polish: natural human English speech only—no robotic, synthetic, or AI-sounding voice; "
        "clear single speaker, unhurried natural pace, clean close-mic tone; "
        "if off-screen voiceover, lips stay closed; no muddy/overlapping talk; "
        "ambient bed soft so speech stays intelligible; "
        "no watermarks; no 'AI generated' / 'AI 生成' labels; "
        "no invented metrics, percentage HUDs, or compliance badges; "
        "no vertical split-screen seam / duplicate half-frame artifact; "
        "no cut-off or repeated on-screen text."
    )

    img_url = None
    reference_video_url = None
    if image:
        img_url = _as_data_or_url(image, default_mime="image/png")
    if video:
        if urlparse(video).scheme in ("http", "https"):
            reference_video_url = video
        else:
            import cv2

            path, is_temp = resolve_input_file(video)
            try:
                cap = cv2.VideoCapture(str(path))
                if not cap.isOpened():
                    raise RuntimeError(f"无法打开视频: {path}")
                ok, frame = cap.read()
                cap.release()
                if not ok:
                    raise RuntimeError("无法读取视频首帧")
                ok_enc, buf = cv2.imencode(".jpg", frame)
                if not ok_enc:
                    raise RuntimeError("写入首帧失败")
                fd, name = tempfile.mkstemp(prefix="vertax_vframe_", suffix=".jpg", dir=get_tmp_dir())
                frame_path = Path(name)
                try:
                    with os.fdopen(fd, "wb") as f:
                        f.write(buf.tobytes())
                    img_url = img_url or _as_data_or_url(str(frame_path), default_mime="image/jpeg")
                except Exception:
                    try:
                        os.close(fd)
                    except OSError:
                        pass
                    raise
                finally:
                    frame_path.unlink(missing_ok=True)
            finally:
                if is_temp:
                    path.unlink(missing_ok=True)

    kwargs: dict = {
        "api_key": api_key,
        "model": model,
        "prompt": prompt_text,
        "resolution": resolution,
        "ratio": ratio,
        "duration": dur,
        "prompt_extend": True,
        "watermark": False,
    }
    if img_url:
        kwargs["img_url"] = img_url
        kwargs["first_frame_url"] = img_url
    if reference_video_url:
        kwargs["reference_video_urls"] = [reference_video_url]
        kwargs["reference_url"] = reference_video_url

    prev = getattr(dashscope, "base_http_api_url", None)
    try:
        dashscope.base_http_api_url = base_url
        resp = VideoSynthesis.call(**kwargs)
        status_code = getattr(resp, "status_code", None)
        if status_code and int(status_code) != int(HTTPStatus.OK):
            msg = getattr(resp, "message", None) or getattr(resp, "code", None) or "video generation failed"
            raise ValueError(str(msg).strip())
        if isinstance(resp, dict) and resp.get("output") is None and (resp.get("message") or resp.get("code")):
            raise ValueError(str(resp.get("message") or resp.get("code")).strip())
        video_url = None
        output = getattr(resp, "output", None)
        if isinstance(output, dict):
            video_url = (output.get("video_url") or "").strip() or None
        if not video_url and isinstance(resp, dict):
            output = resp.get("output") or {}
            video_url = (output.get("video_url") or "").strip() or None
        if not video_url:
            raise ValueError("video generation returned no video")
        return video_url
    finally:
        if prev:
            dashscope.base_http_api_url = prev
