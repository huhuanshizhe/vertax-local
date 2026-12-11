---
name: video-generate-edit
description: >-
  通过 scripts/run_video_generate.py 调用本项目生视频能力做文生视频（T2V），
  或基于参考图/参考视频重生成。在用户要求生视频、改视频、优化短视频成片、重写视频提示词出片时使用。
  成功时 stdout 仅输出一行本地绝对路径；不要读写业务数据库。
  单次任务只提交一次生成：写好提示词 → 跑脚本 → 立刻 patch；禁止成片 QA / 反复改词重跑。
---

# Video Generate Edit

只用本目录脚本，不要手写 curl。脚本**不碰业务库**，只落本地文件并打印绝对路径。

## 一次出片（硬规则，省 token）

单次用户请求内流程固定为：

1. （可选）若需理解**现片**，最多 `read_video(content_context.videoPath 原文)` **一次**；不要为挑刺反复抽帧。
2. 写好分镜提示词（短用 `--prompt`，长写 `output/video_prompt.txt` 一次即可）。
3. 调用 `run_video_generate.py` **恰好一次**。
4. stdout 得到绝对路径后：**立刻**在回复末尾 `content_patch` 写入 `videoPath`，结束本任务。

**禁止：**

- 对**新成片**再 `read_video` / 抽帧 / 逐镜挑毛病（不做 QA）。
- 因成片不完美而改提示词并**再次**提交生成。
- 「再优化一轮」「修一下乱码/手部/看镜头」式连环重跑。
- 并行或连打多次 `run_video_generate.py`。

**允许再跑脚本的唯一例外：** 同一次调用里脚本/API **明确失败**（非 0 退出、无路径输出）。此时可**最多再试 1 次**（可略缩提示词）；仍失败则如实告知用户，**不要**第三次提交，**不要**改去 QA 已有旧成片。

质量约束写进**第一次**的提示词即可（无字幕/口播/CTA、无乱码假 UI、肢体正确等）；交付后由用户决定是否再开一轮新请求。

## 执行约定（必守）

1. **工作目录**：shell 默认已在 workspace 根（含 `skills/`、`output/`）。命令固定一行： 
   `python skills/video-generate-edit/scripts/run_video_generate.py ...`
2. **解释器**：直接用当前 `python`（服务端已把便携 Python 目录前置到 PATH）。
3. **提示词**：`--prompt` 与 `--prompt-file` **必填其一**（不可同时传）。
   - 短提示词用 `--prompt "..."`。
   - 超长或分镜复杂文案用 `--prompt-file`（UTF-8）：可用绝对路径，或相对 workspace 路径如 `output/video_prompt.txt` / `/output/video_prompt.txt`。
   - **禁止**写 `tmp_run_*.py` 等包装脚本。
4. **分镜式 prompt（优先）**：新写/重写视频提示词时用多段 `Next Scene: 时长(开始-结束s)+主体+场景+运动+美学控制+风格化`；
   时间轴连续覆盖 `0`～**`content_context.durationSec`** 秒（有则同时传 `--duration <秒>`）；镜头数自定，供**一次** T2V，勿散文一段带过，勿写比例/分辨率/帧率。
   - 若 context **没有** `durationSec`：省略 `--duration`（脚本用环境默认），分镜仍写连贯时间轴，**禁止**去读 `VIDEO_*` / 翻脚本猜默认秒数。
5. **禁止探路**：不要反复 `ls` / 猜虚拟路径 / 写到 `workspace/workspace/`。参考片用 `content_context.videoPath` **原样**作 `--video1`。
   - **禁止**为定比例/分辨率去量原片、读环境变量、或翻脚本参数表；分辨率/比例由脚本/环境配置，提示词里也不要写这些数字。
6. **成片约定（写入首次提示词，勿靠事后 QA）**：
   - 叙事贴合标题/正文；全程同一视觉风格与主体设定，勿硬切到无关美学。
   - **真实感优先**：像实拍纪录片/手持广告片，自然光与真实材质；**禁止**数码科技感、霓虹 HUD、赛博霓虹、过度磨皮、塑料感皮肤、假 HDR、明显 AI 生成感；场景落在可辨认的真实场所，勿抽象虚空或科幻舞台。
   - **动作与物理（必写进提示词）**：动作连续、自然、符合重力与接触；**禁止**瞬移、穿模、肢体异常（粘连/多余指、畸形关节）、物体凭空出现或消失、道具突然变形或无支撑悬浮。
   - 运镜稳定：轻推/轻移即可；**禁止**放射状狂模糊、万花筒/镜像残影、画面翻转复制。
   - 旁白/口播/**画面文字**/字幕须为**可读英文**；禁止中文汉字/中文语音；禁止乱码、不可读假字、虚构仪表盘/假 UI 读数。
   - 语音：真人自然英文，禁机械音/合成音/AI 腔；画外音时闭嘴；勿叠声；环境声压低。
   - **禁止**引导 CTA/招揽动作/二维码；**禁止**水印/`AI 生成`、分屏竖缝、叠字裁断（API 侧已关 watermark）。
7. **`--output-dir output`**（workspace 下的 `output/`）。
8. **结果**：stdout 第一行绝对路径 → 立刻 patch `"videoPath"`；不要先审片再决定是否 patch。

## 模式

| 场景 | 做法 |
|------|------|
| 纯文生视频 | `--prompt` 或 `--prompt-file` |
| 按现片优化 | `--video1` + `--prompt` / `--prompt-file` |
| 参考图驱动 | `--image1` + `--prompt` / `--prompt-file` |

有 `content_context.durationSec` 时加 `--duration`。其余配置由环境注入（模型、分辨率、比例、密钥等），脚本已读取——**运行时无需也不要去核对或写入命令**。

## 命令示例

```bash
python skills/video-generate-edit/scripts/run_video_generate.py --prompt "Next Scene: 时长(0-3s)+主体（…）+场景（真实室内/户外…）+运动（连续自然，无瞬移穿模）+美学控制（中景，自然光）+风格化（实拍纪录片感，无AI感）" --output-dir output
```

```bash
python skills/video-generate-edit/scripts/run_video_generate.py --video1 "F:/data/.../clip.mp4" --prompt-file "output/video_prompt.txt" --output-dir output
```
