#!/usr/bin/env bash
# ============================================================
# init-portable-python.sh — 为 portable/python 安装 lib 依赖（pip/uv + requirements.txt）
#
# 前置：python 本体已由 init-portable.sh 装好（portable/python/python.exe）。
# 本脚本只负责“装好本体之后”的 Python 包环境，对应三个 bat：
#   python-install-pip.bat          → 装 pip（本脚本自检，缺失自动引导 get-pip.py）
#   pip-install-requirements.bat    → 装 uv 并按根 requirements.txt 装包
#   python-init-requirements.bat    → --force 时先清环境再装
#
# 用法：
#   ./init-portable-python.sh                # 幂等：确保 pip/uv/根 requirements 齐备
#   ./init-portable-python.sh --force        # 清掉已装第三方包后重装（对齐 init bat）
#   ./init-portable-python.sh --req=path.txt # 用指定 requirements 替代根 requirements.txt
#   ./init-portable-python.sh --dir=/tmp/py # 指定 portable 根目录（默认脚本同级 portable/）
#
# 选项：
#   --force           先卸载已有第三方包（保留 pip/uv）再安装
#   --req=<path>      覆盖 requirements.txt 路径（默认项目根 requirements.txt）
#   --dir=<path>      指定 portable 根目录
#   -h, --help        显示帮助
#
# 依赖：bash 4+、curl（get-pip.py 兜底用）；Windows 建议 Git Bash 运行。
#
# 说明：根 requirements.txt 是 image/video 两个 workspace skill 依赖的并集
#（requests / dashscope / opencv-python-headless）；各 skill 自带的
# workspace/skills/*/scripts/requirements.txt 是其子集，无需重复安装。
# ============================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

PORTABLE_ROOT="${PORTABLE_ROOT:-$SCRIPT_DIR/portable}"
FORCE=0
REQ_PATH=""

# ---------- 输出 ----------
if [ -t 1 ]; then
  C_RED=$'\033[31m'; C_GRN=$'\033[32m'; C_YEL=$'\033[33m'; C_CYA=$'\033[36m'; C_END=$'\033[0m'
else
  C_RED=""; C_GRN=""; C_YEL=""; C_CYA=""; C_END=""
fi
info() { printf '%s[*]%s %s\n' "$C_CYA" "$C_END" "$*"; }
ok()   { printf '%s[v]%s %s\n' "$C_GRN" "$C_END" "$*"; }
warn() { printf '%s[!]%s %s\n' "$C_YEL" "$C_END" "$*" >&2; }
err()  { printf '%s[x]%s %s\n' "$C_RED" "$C_END" "$*" >&2; }
die()  { err "$*"; exit 1; }

usage() {
  awk 'NR>1 && /^#/ { sub(/^# ?/, ""); print; next } NR>1 { exit }' "${BASH_SOURCE[0]}"
}

# ---------- 通用工具 ----------
fetch() { # url outfile
  local url="$1" out="$2"
  local max="${MAX_DOWNLOAD_SEC:-300}"
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL --max-time "$max" --retry 3 --retry-delay 3 --connect-timeout 15 \
      -o "${out}.part" "$url" || return 1
  elif command -v wget >/dev/null 2>&1; then
    wget --timeout=30 --tries=2 -O "${out}.part" "$url" || return 1
  else
    err "需要 curl 或 wget"; return 1
  fi
  mv -f "${out}.part" "$out"
}

# ---------- 定位（PY / REQ_PATH 在 main 解析参数后再校验） ----------
PY="$PORTABLE_ROOT/python/python.exe"
REQ_PATH="${REQ_PATH:-$SCRIPT_DIR/requirements.txt}"

rel() { printf '%s' "${1#"$SCRIPT_DIR"/}"; }

# ---------- 步骤 ----------
ensure_pip() {
  info "自检 pip"
  if "$PY" -m pip --version >/dev/null 2>&1; then
    ok "pip 就绪：$("$PY" -m pip --version 2>/dev/null)"
    return 0
  fi
  info "pip 缺失，下载 get-pip.py 引导安装"
  local tmp; tmp="$(mktemp -d)"
  local gp="$tmp/get-pip.py"
  fetch "https://bootstrap.pypa.io/get-pip.py" "$gp" || { rm -rf "$tmp"; die "get-pip.py 下载失败"; }
  "$PY" "$gp" || { rm -rf "$tmp"; die "get-pip.py 安装失败"; }
  rm -rf "$tmp"
  "$PY" -m pip --version >/dev/null 2>&1 || die "pip 安装后仍不可用"
  ok "pip 安装完成：$("$PY" -m pip --version 2>/dev/null)"
}

ensure_uv() {
  info "自检 / 安装 uv"
  if "$PY" -m uv --version >/dev/null 2>&1; then
    ok "uv 就绪：$("$PY" -m uv --version 2>/dev/null)"
  else
    info "安装 uv"
    "$PY" -m pip install -U uv || die "uv 安装失败"
    ok "uv 安装完成：$("$PY" -m uv --version 2>/dev/null)"
  fi
}

# --force：卸载已装第三方包（保留 pip/uv/setuptools），对齐 init bat 的清环境
purge_third_party() {
  [ "$FORCE" -eq 1 ] || return 0
  info "--force：卸载已有第三方包（保留 pip/uv）"
  local keep="^(pip|uv|setuptools|wheel|packaging|pkg_resources|easy_install)$"
  local pkg
  while IFS= read -r pkg; do
    pkg="${pkg%%=*}"
    [ -n "$pkg" ] || continue
    echo "$pkg" | grep -qiE "$keep" && continue
    info "卸载 $pkg"
    "$PY" -m pip uninstall -y "$pkg" >/dev/null 2>&1 || warn "卸载 $pkg 失败，跳过"
  done < <("$PY" -m pip list --format=freeze 2>/dev/null)
}

install_requirements() {
  info "按 requirements.txt 安装：$(rel "$REQ_PATH")"
  "$PY" -m uv pip install --python "$PY" -r "$REQ_PATH" || die "requirements 安装失败"
  ok "requirements 安装完成"
}

verify() {
  info "校验关键包"
  local miss=0
  local pkg
  for pkg in requests dashscope; do
    if "$PY" -c "import ${pkg//-/_}" >/dev/null 2>&1; then
      ok "$pkg 可导入"
    else
      err "$pkg 无法导入"; miss=1
    fi
  done
  # opencv 仅 video skill 用，根 requirements 含则校验
  if grep -qi "opencv" "$REQ_PATH"; then
    if "$PY" -c "import cv2" >/dev/null 2>&1; then
      ok "opencv(cv2) 可导入"
    else
      err "opencv(cv2) 无法导入"; miss=1
    fi
  fi
  [ "$miss" -eq 0 ] || die "存在未装齐的包"
}

# ---------- 参数 ----------
parse_args() {
  local positional=()
  while [ $# -gt 0 ]; do
    case "$1" in
      -h|--help) usage; exit 0 ;;
      --force) FORCE=1 ;;
      --req=*) REQ_PATH="${1#*=}" ;;
      --req) shift; [ $# -gt 0 ] || die "--req 需要参数"; REQ_PATH="$1" ;;
      --dir=*) PORTABLE_ROOT="${1#*=}" ;;
      --dir) shift; [ $# -gt 0 ] || die "--dir 需要参数"; PORTABLE_ROOT="$1" ;;
      -*) die "未知选项：$1（--help 看用法）" ;;
      *) positional+=("$1") ;;
    esac
    shift
  done
}

main() {
  parse_args "$@"
  # PORTABLE_ROOT / REQ_PATH 可能被参数覆盖，重算并校验
  PY="$PORTABLE_ROOT/python/python.exe"
  [ -f "$PY" ] || die "未找到 $PY：请先运行 ./init-portable.sh python 装好本体"
  [ -n "$REQ_PATH" ] || REQ_PATH="$SCRIPT_DIR/requirements.txt"
  [ -f "$REQ_PATH" ] || die "未找到 requirements.txt：$REQ_PATH（用 --req=<path> 指定）"
  info "portable 根目录：$PORTABLE_ROOT"
  ensure_pip
  ensure_uv
  purge_third_party
  install_requirements
  verify
  ok "Python lib 环境就绪"
}

main "$@"
