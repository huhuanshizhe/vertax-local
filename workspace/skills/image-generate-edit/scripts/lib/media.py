"""本 skill 内联：文生图 / 参考图编辑（DashScope MultiModalConversation）。"""

from __future__ import annotations

import base64
import mimetypes
import os
import tempfile
from collections.abc import Sequence
from pathlib import Path
from urllib.parse import urlparse

import dashscope
import requests
from dashscope import MultiModalConversation

from .runtime import get_tmp_dir, get_workspace_dir

_UA = "Mozilla/5.0 VertaxImageSkill"


def download2temp(url: str, *, timeout: int = 60, prefix: str | None = None) -> Path:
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
    fd, tmp = tempfile.mkstemp(prefix=prefix or "vertax_img_", suffix=ext, dir=get_tmp_dir())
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


def _mm_image_url(resp) -> str | None:
    if isinstance(resp, dict):
        choices = (resp.get("output") or {}).get("choices") or []
    else:
        output = getattr(resp, "output", None)
        choices = (output.get("choices") or []) if isinstance(output, dict) else []
    for item in choices[:1]:
        for c in (item.get("message") or {}).get("content") or []:
            if isinstance(c, dict) and isinstance(c.get("image"), str) and c["image"].strip():
                return c["image"].strip()
    return None


def _image_cfg() -> tuple[str, str, str, str]:
    api_key = os.getenv("IMAGE_API_KEY", "").strip()
    if not api_key:
        raise ValueError("IMAGE_API_KEY is not configured")
    model = os.getenv("IMAGE_MODEL", "").strip() or "z-image-turbo"
    size = os.getenv("IMAGE_SIZE", "").strip() or "1120*1440"
    base_url = os.getenv("IMAGE_API_BASE_URL", "").strip() or "https://dashscope.aliyuncs.com/api/v1"
    return api_key, model, size, base_url


def generate_image(prompt: str) -> str:
    return edit_image(prompt, images=())


def edit_image(
    prompt: str,
    images: Sequence[str] = (),
    *,
    negative_prompt: str | None = None,
) -> str:
    api_key, model, size, base_url = _image_cfg()
    prompt_text = (
        f"{prompt.strip()}\n\n"
        "Hard constraints: all on-image text in English only; "
        "no Chinese characters; no QR codes or barcodes; "
        "no watermarks; no 'AI generated' / 'AI 生成' labels; "
        "no buttons, CTA bars, or call-to-action UI."
    )
    neg = (negative_prompt or "").strip() or (
        "Chinese text, Chinese characters, QR code, barcode, watermark, "
        "AI generated, AI 生成, logo watermark, stamp, caption overlay, "
        "button, CTA, call to action, explore solutions, learn more, download now"
    )
    content = (
        [{"image": _as_data_or_url(x, default_mime="image/png")} for x in images]
        + [{"text": prompt_text}]
    )

    prev = getattr(dashscope, "base_http_api_url", None)
    try:
        dashscope.base_http_api_url = base_url
        resp = MultiModalConversation.call(
            api_key=api_key,
            model=model,
            messages=[{"role": "user", "content": content}],
            result_format="message",
            stream=False,
            n=1,
            watermark=False,
            negative_prompt=neg,
            prompt_extend=True,
            size=size,
        )
        status_code = getattr(resp, "status_code", None)
        if status_code and int(status_code) >= 400:
            msg = getattr(resp, "message", None) or getattr(resp, "code", None) or "image generation failed"
            raise ValueError(str(msg).strip())
        if isinstance(resp, dict) and resp.get("output") is None and (resp.get("message") or resp.get("code")):
            raise ValueError(str(resp.get("message") or resp.get("code")).strip())
        image_url = _mm_image_url(resp)
        if not image_url:
            raise ValueError("image generation returned no image")
        return image_url
    finally:
        if prev:
            dashscope.base_http_api_url = prev
