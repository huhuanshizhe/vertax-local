"""文生视频 / 参考编辑。stdout 打印本地绝对路径。"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from urllib.parse import urlparse

_SCRIPT_DIR = Path(__file__).resolve().parent
if str(_SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(_SCRIPT_DIR))

import requests

from lib.media import download2temp, edit_video, generate_video, resolve_input_file
from lib.runtime import resolve_prompt, setup_runtime


def _save(remote: str, output_dir: Path) -> Path:
    output_dir.mkdir(parents=True, exist_ok=True)
    temp = download2temp(remote, timeout=300, prefix="vertax_video_")
    try:
        dest = output_dir / temp.name
        dest.write_bytes(temp.read_bytes())
        return dest.resolve()
    finally:
        temp.unlink(missing_ok=True)


def main() -> None:
    setup_runtime(__file__)

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--prompt", help="正向提示词（短文本直接传）")
    parser.add_argument(
        "--prompt-file",
        help="正向提示词文件路径（绝对路径或相对 workspace；与 --prompt 二选一）",
    )
    parser.add_argument("--video1", help="参考视频（本地绝对/workspace 相对路径或 http(s) URL）")
    parser.add_argument("--image1", help="参考图 / 首帧（本地绝对/workspace 相对路径或 http(s) URL）")
    parser.add_argument("--duration", type=int, help="时长秒，默认读 VIDEO_DURATION")
    parser.add_argument("--output-dir", type=Path, default=Path("output"))
    args = parser.parse_args()

    prompt = resolve_prompt(
        prompt=args.prompt,
        prompt_file=args.prompt_file,
        error=parser.error,
        resolve_input_file=resolve_input_file,
    )

    def _local_or_url(src: str | None, label: str) -> str | None:
        if not src:
            return None
        if urlparse(src).scheme in ("http", "https"):
            return src
        try:
            path, _is_temp = resolve_input_file(src)
        except (OSError, ValueError) as exc:
            parser.error(f"--{label} 文件不存在: {exc}")
        return str(path)

    video1 = _local_or_url(args.video1, "video1")
    image1 = _local_or_url(args.image1, "image1")

    output_dir = args.output_dir.resolve()
    if video1 or image1:
        remote = edit_video(prompt, duration=args.duration, image=image1, video=video1)
    else:
        remote = generate_video(prompt, duration=args.duration)
    print(str(_save(remote, output_dir)))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, RuntimeError, requests.RequestException) as exc:
        raise SystemExit(f"生成失败: {exc}") from exc
