---
name: image-generate-edit
description: >-
  通过 scripts/run_image_generate.py 调用本项目生图能力做文生图（T2I）或参考图编辑（I2I）。
  在用户要求画图、生图、改图、换背景、优化配图、Qwen/DashScope 出图时使用。
  成功时 stdout 仅输出一行本地绝对路径；不要读写业务数据库。
  首次生成后最多 QA 一次（可再改词重跑一轮）；禁止连环审图重跑。
---

# Image Generate Edit

只用本目录脚本，不要手写 curl。同步接口可能较慢。脚本**不碰业务库**，只落本地文件并打印绝对路径。

## 出图与 QA（硬规则，省 token）

单次用户请求内：

1. （可选）若需理解**现图**，最多 `read_image(content_context.imagePath 原文)` **一次**。
2. 写好提示词 → 调用 `run_image_generate.py` **第一次**。
3. **最多一轮 QA（可选）**：对**本次新图**可 `read_image` **一次**；若有明显硬伤（乱码/假 UI、错字、CTA 按钮、二维码等），可改提示词后再跑脚本 **恰好一次**。
4. 选定最终路径后：**立刻** `content_patch` 写入 `imagePath`，结束本任务。

**禁止：**

- 第二次（或更多）对新图做 `read_image` / 挑刺后继续第三轮生成。
- 「再优化一点」式无限连环重跑。
- 并行或连打多次 `run_image_generate.py`（除下述失败重试与上述最多一轮 QA 重跑外）。

**脚本/API 失败**（非 0、无路径）：与 QA 无关，可**最多再试 1 次**；仍失败则告知用户并停止。

质量约束尽量写进**第一次**提示词；QA 只修硬伤，不追求完美。

## 执行约定（必守）

1. **工作目录**：shell 默认已在 workspace 根（含 `skills/`、`output/`）。命令固定一行：  
   `python skills/image-generate-edit/scripts/run_image_generate.py ...`
2. **解释器**：直接用当前 `python`（服务端已把便携 Python 目录前置到 PATH）。
3. **提示词**：`--prompt` 与 `--prompt-file` **必填其一**（不可同时传）。
   - 短提示词用 `--prompt "..."`。
   - 超长或格式复杂（多分镜、多段约束）用 `--prompt-file`（UTF-8）：可用绝对路径，或相对 workspace 路径如 `output/image_prompt.txt` / `/output/image_prompt.txt`。
   - **禁止**写 `tmp_run_*.py` 等包装脚本。
4. **禁止探路**：不要反复 `ls` / 猜虚拟路径 / 写到 `workspace/workspace/`。参考图用 `content_context.imagePath` **原样**作 `--image1`。
   - **禁止**为定尺寸/比例去量原图像素、读 `IMAGE_*` 环境变量、或翻脚本是否有 `--size` 等参数；出图尺寸与模型一律由脚本/环境配置，提示词里也不要写分辨率、像素尺寸、宽高比。
5. **画面约定（写入首次提示词；QA 仅修硬伤）**：
   - **真实感优先**：像实拍照片/纪录片静帧，自然光与真实材质；**禁止**数码科技感、霓虹 HUD、赛博霓虹、过度磨皮、塑料感皮肤、假 HDR、明显 AI 生成感。
   - **解剖与物理**：手/肢体/道具结构正确；禁穿模、粘连手指、多余/缺失指节、比例失调；物体须有合理支撑与接触，勿悬浮或凭空拼贴。
   - 场景尽量落在可辨认的真实场所（工作室、工作室、户外等），勿抽象虚空背景或科幻舞台。
   - 主标题若上图，须与帖子标题一致。
   - **禁止**按钮 / CTA / Explore·Download·Learn more 等引导 UI（正文有号召也不要画进图）。
   - 画面文字英文；禁止二维码、水印、AI 标识。
6. **`--output-dir output`**（workspace 下的 `output/`）。
7. **结果**：最终选用的绝对路径 → 立刻 patch `"imagePath"`；不要多轮审完还不 patch。

## 模式

| 场景 | 做法 |
|------|------|
| 纯文生图 | `--prompt` 或 `--prompt-file` |
| 参考图编辑 | `--image1` + `--prompt` / `--prompt-file` |
| 多参考图 | `--image1`…`--image3` |

配置由环境注入（模型、尺寸、密钥等），脚本已读取——**运行时无需也不要去核对或写入命令**。

## 命令示例

```bash
python skills/image-generate-edit/scripts/run_image_generate.py --prompt "photoreal documentary still, natural light, real-world scene, English text only if any" --output-dir output
```

```bash
python skills/image-generate-edit/scripts/run_image_generate.py --image1 "F:/data/.../photo.png" --prompt-file "output/image_prompt.txt" --output-dir output
```
