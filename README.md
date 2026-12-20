# Canvas Text Fit

A lightweight desktop Obsidian plugin that automatically resizes **Canvas text cards** to fit live preview while editing and reading view after exiting edit mode — without modifying your Markdown content.

## Features

- **Text cards only**: Targets Canvas text cards created on the board. File, image, link, and group nodes are never touched.
- **No unnecessary reflows**: Opening a canvas, panning, zooming, selecting, or moving cards never triggers resizing.
- **Stable first frame**: Double-clicking blank canvas spawns a compact empty card anchored left-edge vertically centered at the click point.
- **Real-time synchronous measurement**: Measures unwrapped natural width and final wrapped height within the same frame to avoid scrollbar flicker or jump-and-shrink glitches.
- **Editing experience**:
  - Follows the longest line; shrinks smoothly as you delete text.
  - Updates live during CJK IME composition (`compositionstart` / `compositionupdate` / `compositionend`).
  - Reacts when the cursor enters or leaves live-preview widgets (e.g., inline math, links) even without text changes.
  - Supports Obsidian 1.15+ iframe-based Canvas editors.
- **Edit ↔ Reading parity**: Uses compact unified padding (`10px 12px`, minimum height `44px`) and aligns margins so plain text keeps identical width and height when toggling between edit and reading modes.
- **Wrapping & overflow**: Long plain words and URLs wrap cleanly at the max width. Wide tables, code blocks, and display math keep horizontal scrolling inside the card.
- **Manual resize respected**: Dragging a card border outside edit mode keeps that size until you edit the card again. Dragging while editing pauses auto-resizing for that edit session.
- **Minimal settings**: An Obsidian-style **Max width** slider (`80`–`1000` canvas units, step `20`, default `400`, plus **Unlimited** at the far right) with a reset-to-default button. Changes apply only to future edits/exits.

## Known Limitations

- Desktop only (`isDesktopOnly: true`).
- In Reading View, ordered lists with 3 or more digits (e.g., `100.`, `12123.`) may clip on the left because Obsidian's default `::marker` indent is designed for 1–2 digit numbers.
- Late-loading embedded images or notes inside text cards are supported best-effort without sacrificing typing responsiveness.

## Installation

### From Obsidian Community Plugins
1. Open **Settings → Community plugins → Browse**.
2. Search for **Canvas Text Fit**.
3. Click **Install**, then **Enable**.

### Manual Installation
1. Download `manifest.json`, `main.js`, and `styles.css` from the latest GitHub Release.
2. Copy them into `<your-vault>/.obsidian/plugins/canvas-text-fit/`.
3. Reload plugins in **Settings → Community plugins** and enable **Canvas Text Fit**.

## Building from Source

This repository uses zero-dependency ES2020 JavaScript modules under `src/` bundled by Python 3 into `main.js`.

```bash
python3 scripts/build.py
python3 scripts/test.py
```

`scripts/test.py` runs a smoke test and unit tests via macOS JavaScriptCore (`jsc`).

## License

MIT © [JerhannSebastianXich](https://github.com/JerhannSebastianXich)

---

# 中文说明

一个轻量的 Obsidian 桌面端插件，让 **Canvas 文字卡片**的宽高实时贴合当前内容：编辑时以实时预览为准，退出编辑后以阅读排版为准，不改写用户输入的 Markdown 原文。

## 主要特性

- **仅作用于文字卡片**：不影响独立笔记、图片、网页链接与分组节点；打开画布、平移、缩放、选中或移动卡片都不单独触发重新定尺寸。
- **首帧定位稳定**：双击画布空白处新建空卡片时，以双击点为卡片左边缘垂直居中锚定，初始尺寸紧凑自然。
- **同步无闪跳测量**：在同一 JS Tick 内完成「自然无换行宽度测量 → 目标宽度下精确高度测量 → 同步写回 DOM 与节点数据」，避免滚动条闪现与边框先撑大后回缩。
- **编辑态实时响应**：
  - 普通文字按最长行决定宽度，删短后随之收紧。
  - 支持中文拼音 IME 组词实时扩缩。
  - 光标进出公式、链接等 Live Preview 元素时，即使文字未改动也实时适配。
  - 兼容 Obsidian 1.15+ 的 iframe 编辑器。
- **编辑 ↔ 阅读视图一致**：统一紧凑内边距（上下 `10px`、左右 `12px`，最低高度 `44px`），对齐首尾段落外边距，普通文字切换视图时宽高一致。
- **换行与超宽内容**：长单词和长 URL 达到最大宽度后自动折行；超宽公式、表格、代码块保留不折行并允许横向滚动。
- **尊重手动调整**：非编辑态拖动边框会保留该尺寸直到下次进入编辑；编辑态拖动边框会暂停本次编辑会话的自动扩缩，退出编辑后按阅读结果贴合。
- **极简设置页**：提供 Obsidian 风格的「最大宽度」滑块（默认 `400`，范围 `80–1000`，步长 `20`，最右侧「不限」），带一键恢复默认按钮。修改后仅对后续进入/退出编辑的卡片生效。

## 已知限制

- 仅支持桌面端（`isDesktopOnly: true`）。
- 阅读态下 3 位及以上的大数字有序列表（如 `100.`、`12123.`）受 Obsidian 默认 `::marker` 缩进限制，左侧数字可能会显示不全。
- 文字卡片内较晚加载的嵌入图片或笔记以顺带适配为主，不牺牲日常输入流畅性。

## 安装方式

### 从社区插件市场安装
1. 打开 **设置 → 第三方插件 → 浏览**。
2. 搜索 **Canvas Text Fit**。
3. 点击 **安装**，然后 **启用**。

### 手动安装
1. 从最新 GitHub Release 下载 `manifest.json`、`main.js` 和 `styles.css`。
2. 放入 `<你的库>/.obsidian/plugins/canvas-text-fit/` 目录。
3. 在 **设置 → 第三方插件** 中刷新并启用 **Canvas Text Fit**。

## 从源码构建

项目使用 `src/` 下的零依赖 ES2020 模块，通过 Python 3 打包生成 `main.js`：

```bash
python3 scripts/build.py
python3 scripts/test.py
```

（`scripts/test.py` 使用 macOS 自带 JavaScriptCore 执行冒烟与单元测试。）

## 开源协议

MIT © [JerhannSebastianXich](https://github.com/JerhannSebastianXich)
