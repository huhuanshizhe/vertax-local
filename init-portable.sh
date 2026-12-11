#!/usr/bin/env bash
# ============================================================
# init-portable.sh — 初始化 portable/ 下不入库的便携应用
#
# 背景：portable/ 里 node / redis / ffmpeg / python 是第三方便携二进制
# （体积大、版本来回变），不进 git；只有我们自管的 lib/（sqlite-vec 扩展）
# 和根目录脚本/文档入库。新机器 clone 完跑一遍本脚本补齐即可。
#
# 用法：
#   ./init-portable.sh                 # 初始化所有缺失的便携应用
#   ./init-portable.sh list            # 查看各应用状态与版本
#   ./init-portable.sh node            # 只初始化 node
#   ./init-portable.sh redis --force   # 已存在也重装/升级
#   ./init-portable.sh ffmpeg --version=6.0
#   ./init-portable.sh --dir=/tmp/test-portable   # 装到别处（自测）
#
# 选项：
#   --version=<ver>   覆盖钉选版本（仅当前应用生效）
#   --force           已安装也重新下载安装
#   --keep-zip        安装后保留缓存的 zip
#   --dir=<path>      指定 portable 根目录（默认脚本同级的 portable/）
#   -h, --help        显示帮助
#
# 依赖：bash 4+、curl（或 wget）、解压工具（unzip / Windows 自带 tar / PowerShell）
#       Windows 建议用 Git Bash 运行："C:\Program Files\Git\bin\bash.exe" init-portable.sh
#
# 说明：
# - python 仅下载嵌入式本体；pip/uv 与 requirements.txt 依赖沿用根目录
#   portable/python-install-pip.bat 与 portable/pip-install-requirements.bat 安装。
# - lib/sqlite-vec/vec0.dll 在 git 里，无需初始化。
# ============================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# 各应用钉选版本（与现网一致；可用 --version 覆盖，多源依次尝试）
PINNED_NODE_VERSION="24.19.0"
PINNED_REDIS_VERSION="8.6.2"
PINNED_FFMPEG_VERSION="6.0"
PINNED_PYTHON_VERSION="3.13.14"

# GitHub 加速前缀（直连失败时兜底；留空可在下面去掉该源）
GH_PROXY="https://ghproxy.net/"

APPS=(node redis ffmpeg python)

PORTABLE_ROOT="${PORTABLE_ROOT:-$SCRIPT_DIR/portable}"
MIRROR="auto"
FORCE=0
KEEP_ZIP=0
VERSION_ARG=""

# ---------- 输出 ----------
if [ -t 1 ]; then
  C_RED=$'\033[31m'; C_GRN=$'\033[32m'; C_YEL=$'\033[33m'; C_CYA=$'\033[36m'; C_DIM=$'\033[2m'; C_END=$'\033[0m'
else
  C_RED=""; C_GRN=""; C_YEL=""; C_CYA=""; C_DIM=""; C_END=""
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
to_win_path() {
  if command -v cygpath >/dev/null 2>&1; then cygpath -w "$1"; else printf '%s' "$1"; fi
}

rel() {
  printf '%s' "${1#"$SCRIPT_DIR"/}"
}

fetch() { # url outfile
  local url="$1" out="$2"
  # MAX_DOWNLOAD_SEC：单源整体超时，防止某代理/镜像挂住零字节长期阻塞回退
  local max="${MAX_DOWNLOAD_SEC:-300}"
  if command -v curl >/dev/null 2>&1; then
    if [ -t 1 ]; then
      curl -fL --progress-bar --max-time "$max" --retry 3 --retry-delay 3 \
        --connect-timeout 15 -o "${out}.part" "$url"
    else
      curl -fsSL --max-time "$max" --retry 3 --retry-delay 3 \
        --connect-timeout 15 -o "${out}.part" "$url"
    fi || return 1
  elif command -v wget >/dev/null 2>&1; then
    wget --timeout=30 --tries=2 -O "${out}.part" "$url" || return 1
  else
    err "需要 curl 或 wget 才能下载"
    return 1
  fi
  mv -f "${out}.part" "$out"
}

extract_zip() { # zip destdir
  local zip="$1" dest="$2"
  if command -v unzip >/dev/null 2>&1; then
    unzip -q -o "$zip" -d "$dest" && return 0
  fi
  # Windows 自带 bsdtar 支持 zip（Git Bash 的 GNU tar 不支持）
  if [ -x /c/Windows/System32/tar.exe ]; then
    /c/Windows/System32/tar.exe -xf "$(to_win_path "$zip")" -C "$(to_win_path "$dest")" && return 0
  fi
  if command -v powershell.exe >/dev/null 2>&1; then
    powershell.exe -NoProfile -NonInteractive -Command \
      "Expand-Archive -LiteralPath '$(to_win_path "$zip")' -DestinationPath '$(to_win_path "$dest")' -Force" && return 0
  fi
  err "没有可用的解压工具（unzip / bsdtar / PowerShell 均不可用）"
  return 1
}

zip_ok() { # 只做体积粗检，真正完整性由关键可执行文件校验
  [ -f "$1" ] || return 1
  local size
  size="$(wc -c < "$1" | tr -d '[:space:]')"
  [ "${size:-0}" -gt 2097152 ] || return 1
  return 0
}

# 从候选源数组（每行一个 URL）依次下载，命中即停；url outfile
download_from() { # urls_file(out) url...
  local out="$1"; shift
  local url got=0
  for url in "$@"; do
    info "下载 $url"
    if fetch "$url" "$out" && zip_ok "$out"; then got=1; break; fi
    warn "该源失败，换下一个"
    rm -f "$out" "${out}.part"
  done
  [ "$got" -eq 1 ] || return 1
}

# 用临时解压目录替换目标目录（重试应对 Windows 占用）
replace_dir() { # src_dir target_dir
  local src="$1" dir="$2"
  mkdir -p "$PORTABLE_ROOT"
  local try=0 moved=0
  while [ "$try" -lt 5 ]; do
    try=$((try + 1))
    rm -rf "$dir" 2>/dev/null || true
    if mv "$src" "$dir" 2>/dev/null; then moved=1; break; fi
    [ "$try" -lt 5 ] && { warn "第 $try 次替换失败（目录可能被占用），2 秒后重试…"; sleep 2; }
  done
  [ "$moved" -eq 1 ] || { err "替换 $(rel "$dir") 失败：目录仍被占用，先退出应用后重试。"; return 1; }
  return 0
}

# ---------- 应用描述 ----------
app_title() {
  case "$1" in
    node)    echo "node（便携 Node.js 运行时，Nest/worker 用）" ;;
    redis)   echo "redis（BullMQ 队列 broker，redis-server）" ;;
    ffmpeg)  echo "ffmpeg（音视频处理，bin/ffmpeg.exe）" ;;
    python)  echo "python（嵌入式解释器，workspace/skills 用）" ;;
    *) echo "$1" ;;
  esac
}

app_dir() {
  case "$1" in
    node)    echo "$PORTABLE_ROOT/node" ;;
    redis)   echo "$PORTABLE_ROOT/redis" ;;
    ffmpeg)  echo "$PORTABLE_ROOT/ffmpeg" ;;
    python)  echo "$PORTABLE_ROOT/python" ;;
    *) echo "" ;;
  esac
}

# 打印已安装版本；未安装返回 1。
# 无 .vertax-version 标记时（旧目录/手工放置），探测关键可执行文件存在即视为就绪，
# 版本号显示 present，避免误报缺失、误触发重装。
app_version() {
  local dir; dir="$(app_dir "$1")"
  local marker exe
  case "$1" in
    node)    marker="$dir/.vertax-version"; exe="$dir/node.exe" ;;
    redis)   marker="$dir/.vertax-version"; exe="$dir/redis-server.exe" ;;
    ffmpeg)  marker="$dir/.vertax-version"; exe="$dir/bin/ffmpeg.exe" ;;
    python)  marker="$dir/.vertax-version"; exe="$dir/python.exe" ;;
    *) return 1 ;;
  esac
  [ -f "$exe" ] || return 1
  if [ -f "$marker" ]; then
    tr -d '\r\n' < "$marker" 2>/dev/null; echo
  else
    echo "present"
  fi
}

# ---------- Node.js ----------
install_node() {
  local ver="${VERSION_ARG:-$PINNED_NODE_VERSION}"
  local dir; dir="$(app_dir node)"
  local cache="$PORTABLE_ROOT/.cache"
  local zip="$cache/node-v$ver-win-x64.zip"
  local tmp="$cache/tmp/node-$ver.$$"
  mkdir -p "$cache/tmp"
  info "目标：Node.js $ver → $(rel "$dir")"

  local urls=(
    "https://cdn.npmmirror.com/binaries/node/v$ver/node-v$ver-win-x64.zip"
    "https://nodejs.org/dist/v$ver/node-v$ver-win-x64.zip"
  )
  download_from "$zip" "${urls[@]}" || { err "Node.js $ver 所有下载源失败"; rm -rf "$tmp"; return 1; }

  rm -rf "$tmp"; mkdir -p "$tmp"
  info "解压中…"
  extract_zip "$zip" "$tmp" || { rm -rf "$tmp"; return 1; }
  local src="$tmp/node-v$ver-win-x64"
  [ -f "$src/node.exe" ] || { err "压缩包结构异常：未找到 node.exe"; rm -rf "$tmp"; return 1; }

  replace_dir "$src" "$dir" || { rm -rf "$tmp"; return 1; }
  rm -rf "$tmp"
  printf '%s\n' "$ver" > "$dir/.vertax-version"
  [ "$KEEP_ZIP" -eq 1 ] || rm -f "$zip"
  ok "node 就绪：$(rel "$dir")（$ver）"
}

# ---------- Redis for Windows ----------
install_redis() {
  local ver="${VERSION_ARG:-$PINNED_REDIS_VERSION}"
  local dir; dir="$(app_dir redis)"
  local cache="$PORTABLE_ROOT/.cache"
  local zip="$cache/redis-$ver.zip"
  local tmp="$cache/tmp/redis-$ver.$$"
  mkdir -p "$cache/tmp"
  info "目标：Redis $ver → $(rel "$dir")"

  local gh="https://github.com/redis-windows/redis-windows/releases/download/$ver/Redis-$ver-Windows-x64-msys2.zip"
  local urls=(
    "${GH_PROXY}${gh}"
    "$gh"
  )
  download_from "$zip" "${urls[@]}" || { err "Redis $ver 所有下载源失败（可换 --version=<可用版本>）"; rm -rf "$tmp"; return 1; }

  rm -rf "$tmp"; mkdir -p "$tmp"
  info "解压中…"
  extract_zip "$zip" "$tmp" || { rm -rf "$tmp"; return 1; }
  # 压缩包可能带一层顶层目录，递归定位 redis-server.exe
  local src; src="$(find "$tmp" -maxdepth 3 -name redis-server.exe -printf '%h' | head -n1)"
  [ -n "$src" ] || { err "压缩包结构异常：未找到 redis-server.exe"; rm -rf "$tmp"; return 1; }

  replace_dir "$src" "$dir" || { rm -rf "$tmp"; return 1; }
  rm -rf "$tmp"
  printf '%s\n' "$ver" > "$dir/.vertax-version"
  [ "$KEEP_ZIP" -eq 1 ] || rm -f "$zip"
  ok "redis 就绪：$(rel "$dir")（$ver）"
}

# ---------- FFmpeg ----------
install_ffmpeg() {
  local ver="${VERSION_ARG:-$PINNED_FFMPEG_VERSION}"
  local dir; dir="$(app_dir ffmpeg)"
  local cache="$PORTABLE_ROOT/.cache"
  local zip="$cache/ffmpeg-$ver.zip"
  local tmp="$cache/tmp/ffmpeg-$ver.$$"
  mkdir -p "$cache/tmp"
  info "目标：FFmpeg $ver → $(rel "$dir")"

  local gh="https://github.com/GyanD/codexffmpeg/releases/download/$ver/ffmpeg-$ver-essentials_build.zip"
  # github 直连优先（实测可达、0.9MB/s）；ghproxy、gyan.dev 兜底
  local gyan="https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip"
  local urls=(
    "$gh"
    "${GH_PROXY}${gh}"
    "$gyan"
  )
  download_from "$zip" "${urls[@]}" || { err "FFmpeg $ver 所有下载源失败"; rm -rf "$tmp"; return 1; }

  rm -rf "$tmp"; mkdir -p "$tmp"
  info "解压中…"
  extract_zip "$zip" "$tmp" || { rm -rf "$tmp"; return 1; }
  local src; src="$(find "$tmp" -maxdepth 3 -name ffmpeg.exe -printf '%h' | head -n1)"
  [ -n "$src" ] || { err "压缩包结构异常：未找到 ffmpeg.exe"; rm -rf "$tmp"; return 1; }
  # src 是 bin/ 所在目录的父级（bin 需保留在 ffmpeg/bin）
  local parent; parent="$(dirname "$src")"

  replace_dir "$parent" "$dir" || { rm -rf "$tmp"; return 1; }
  rm -rf "$tmp"
  printf '%s\n' "$ver" > "$dir/.vertax-version"
  [ "$KEEP_ZIP" -eq 1 ] || rm -f "$zip"
  ok "ffmpeg 就绪：$(rel "$dir")（$ver）"
}

# ---------- Python（嵌入式本体） ----------
install_python() {
  local ver="${VERSION_ARG:-$PINNED_PYTHON_VERSION}"
  local dir; dir="$(app_dir python)"
  local cache="$PORTABLE_ROOT/.cache"
  local zip="$cache/python-$ver-embed-amd64.zip"
  local tmp="$cache/tmp/python-$ver.$$"
  mkdir -p "$cache/tmp"
  info "目标：Python $ver（嵌入式）→ $(rel "$dir")"

  local urls=(
    "https://mirrors.zju.edu.cn/python/$ver/python-$ver-embed-amd64.zip"
    "https://mirrors.bfsu.edu.cn/python/$ver/python-$ver-embed-amd64.zip"
    "https://www.python.org/ftp/python/$ver/python-$ver-embed-amd64.zip"
  )
  download_from "$zip" "${urls[@]}" || { err "Python $ver 所有下载源失败"; rm -rf "$tmp"; return 1; }

  rm -rf "$tmp"; mkdir -p "$tmp"
  info "解压中…"
  extract_zip "$zip" "$tmp" || { rm -rf "$tmp"; return 1; }
  [ -f "$tmp/python.exe" ] || { err "压缩包结构异常：未找到 python.exe"; rm -rf "$tmp"; return 1; }

  replace_dir "$tmp" "$dir" || { rm -rf "$tmp"; return 1; }
  printf '%s\n' "$ver" > "$dir/.vertax-version"
  [ "$KEEP_ZIP" -eq 1 ] || rm -f "$zip"
  ok "python 本体就绪：$(rel "$dir")（$ver）"
  info "pip/uv 与 requirements.txt 依赖请运行：./init-portable-python.sh（--force 可清环境重装）"
}

# ---------- 调度 ----------
normalize_app() {
  case "$1" in
    node|nodejs) echo "node" ;;
    redis) echo "redis" ;;
    ffmpeg|ffmpeg-win64) echo "ffmpeg" ;;
    python|py) echo "python" ;;
    *) echo "$1" ;;
  esac
}

init_app() {
  case "$1" in
    node) install_node ;;
    redis) install_redis ;;
    ffmpeg) install_ffmpeg ;;
    python) install_python ;;
    *) die "未知应用：$1" ;;
  esac
}

show_list() {
  printf '%-10s %-10s %s\n' "应用" "状态" "版本"
  local id ver
  for id in "${APPS[@]}"; do
    if ver="$(app_version "$id")"; then
      printf '%-10s %-10s %s\n' "$id" "已就绪" "$ver"
    else
      printf '%-10s %-10s %s\n' "$id" "缺失" "-"
    fi
  done
  printf '\nlib/sqlite-vec（git 内，无需初始化）：%s\n' "$([ -f "$PORTABLE_ROOT/lib/sqlite-vec/vec0.dll" ] && echo 就绪 || echo 缺失)"
  printf 'portable 根目录：%s\n' "$PORTABLE_ROOT"
}

run_one() {
  local id="$1" ver
  if ver="$(app_version "$id")"; then
    if [ "$FORCE" -eq 1 ]; then
      info "$id 已安装（$ver），--force 重装"
    else
      ok "$id 已就绪（$ver），跳过；需要重装/升级加 --force"
      return 0
    fi
  fi
  init_app "$id"
}

parse_args() {
  local positional=()
  while [ $# -gt 0 ]; do
    case "$1" in
      -h|--help) usage; exit 0 ;;
      --force) FORCE=1 ;;
      --keep-zip) KEEP_ZIP=1 ;;
      --version=*) VERSION_ARG="${1#*=}" ;;
      --version) shift; [ $# -gt 0 ] || die "--version 需要参数"; VERSION_ARG="$1" ;;
      --dir=*) PORTABLE_ROOT="${1#*=}" ;;
      --dir) shift; [ $# -gt 0 ] || die "--dir 需要参数"; PORTABLE_ROOT="$1" ;;
      -*) die "未知选项：$1（--help 看用法）" ;;
      *) positional+=("$1") ;;
    esac
    shift
  done
  COMMANDS=("${positional[@]:-}")
}

main() {
  parse_args "$@"

  if [ "${#COMMANDS[@]}" -eq 1 ] && { [ "${COMMANDS[0]}" = "list" ] || [ "${COMMANDS[0]}" = "status" ]; }; then
    show_list
    return 0
  fi

  if [ "${#COMMANDS[@]}" -eq 0 ] || [ -z "${COMMANDS[0]:-}" ]; then
    info "初始化全部缺失的便携应用（portable 根目录：$PORTABLE_ROOT）"
    local id
    for id in "${APPS[@]}"; do run_one "$id"; done
    echo
    show_list
    return 0
  fi

  local name id
  for name in "${COMMANDS[@]}"; do
    id="$(normalize_app "$name")"
    case " ${APPS[*]} " in
      *" $id "*) run_one "$id" ;;
      *) die "未知应用：$name（可用：${APPS[*]}；list 看状态）" ;;
    esac
  done
}

main "$@"
