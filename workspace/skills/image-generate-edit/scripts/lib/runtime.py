"""Skill 本地运行时：加载 .env，不依赖 python-service。"""

from __future__ import annotations

import os
from pathlib import Path


def _load_env(path: Path) -> None:
    if not path.is_file():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        if line.startswith("export "):
            line = line[7:].strip()
        key, _, value = line.partition("=")
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        if key:
            os.environ.setdefault(key, value)


def skill_root(anchor_file: str | Path) -> Path:
    return Path(anchor_file).resolve().parent.parent


def workspace_dir(anchor_file: str | Path) -> Path:
    return skill_root(anchor_file).parent.parent


def app_root(anchor_file: str | Path) -> Path:
    env = os.getenv("VERTAX_APP_ROOT", "").strip()
    if env:
        return Path(env)
    return workspace_dir(anchor_file).parent


def get_workspace_dir(anchor_file: str | Path | None = None) -> Path:
    env_ws = os.getenv("VERTAX_WORKSPACE_DIR", "").strip()
    if env_ws:
        return Path(env_ws)
    if anchor_file:
        return workspace_dir(anchor_file)
    # cwd 多为 workspace（LocalShellBackend root）
    cwd = Path.cwd()
    if (cwd / "skills").is_dir():
        return cwd
    return cwd


def get_tmp_dir(anchor_file: str | Path | None = None) -> Path:
    data = os.getenv("VERTAX_DATA_DIR", "").strip()
    if data:
        path = Path(data) / "tmp"
    else:
        root = app_root(anchor_file) if anchor_file else Path.cwd()
        path = root / "data" / "tmp"
    path.mkdir(parents=True, exist_ok=True)
    return path


def setup_runtime(anchor_file: str | Path) -> Path:
    """加载仓库 / skill 环境变量，返回 skill 根目录。"""
    root = skill_root(anchor_file)
    repo = workspace_dir(anchor_file).parent
    _load_env(repo / ".env.local")
    _load_env(repo / ".env")
    _load_env(root / ".env")
    return root


def resolve_prompt(*, prompt: str | None, prompt_file: str | None, error, resolve_input_file) -> str:
    """`--prompt` 与 `--prompt-file` 二选一。"""
    text = (prompt or "").strip()
    file_raw = (prompt_file or "").strip()
    if text and file_raw:
        error("只能使用 --prompt 或 --prompt-file 其一，不能同时传")
    if not text and not file_raw:
        error("必须提供 --prompt 或 --prompt-file")
    if file_raw:
        try:
            path, _is_temp = resolve_input_file(file_raw)
        except (OSError, ValueError) as exc:
            error(f"--prompt-file 无效: {exc}")
        text = path.read_text(encoding="utf-8").strip()
        if not text:
            error(f"--prompt-file 内容为空: {path}")
    if not text:
        error("正向提示词不能为空")
    return text
