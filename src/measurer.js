"use strict";

/**
 * 通过 Range 读取元素内文本与内联 widget 的精确浮点宽度（不受祖先 transform: scale 误差影响）。
 */
function measureInlineRangeWidth(el, scale) {
  const doc = el && el.ownerDocument ? el.ownerDocument : typeof document !== "undefined" ? document : null;
  if (!el || !doc || typeof doc.createRange !== "function") {
    return 0;
  }
  if (!el.childNodes || el.childNodes.length === 0) return 0;
  // 若仅包含单个换行占位 <br>，视为 0 宽
  if (el.childNodes.length === 1 && el.childNodes[0].nodeName === "BR") {
    return 0;
  }
  try {
    const range = doc.createRange();
    range.selectNodeContents(el);
    const rects = range.getClientRects();
    let maxLineW = 0;
    if (rects && rects.length > 0) {
      // 同一行内可能有多个 inline rect，按垂直中心近似分组后取行总跨度
      let lineMinL = Infinity;
      let lineMaxR = -Infinity;
      let lastMidY = null;
      for (let i = 0; i < rects.length; i++) {
        const r = rects[i];
        if (!r || (r.width === 0 && r.height === 0)) continue;
        const midY = (r.top + r.bottom) / 2;
        if (lastMidY === null || Math.abs(midY - lastMidY) <= Math.max(4, r.height * 0.6)) {
          if (r.left < lineMinL) lineMinL = r.left;
          if (r.right > lineMaxR) lineMaxR = r.right;
          lastMidY = midY;
        } else {
          if (lineMaxR > lineMinL) {
            maxLineW = Math.max(maxLineW, (lineMaxR - lineMinL) / scale);
          }
          lineMinL = r.left;
          lineMaxR = r.right;
          lastMidY = midY;
        }
      }
      if (lineMaxR > lineMinL) {
        maxLineW = Math.max(maxLineW, (lineMaxR - lineMinL) / scale);
      }
    }
    const boundingW = range.getBoundingClientRect().width / scale;
    range.detach && range.detach();
    return Math.max(maxLineW, boundingW);
  } catch (_err) {
    return 0;
  }
}

/**
 * 测量编辑态（CodeMirror 6 Live Preview）的内容自然宽度。
 */
function measureEditNaturalContentWidth(contentEl, padding, scale) {
  const hostContentWidth = Math.max(0, contentEl.scrollWidth - padding.totalX);
  const hostRect = contentEl.getBoundingClientRect();
  const hostRectContentW =
    hostRect.width > 0 ? Math.max(0, hostRect.width / scale - padding.totalX) : 0;

  let maxLineWidth = 0;
  const lines = contentEl.querySelectorAll(".cm-line");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const rw = measureInlineRangeWidth(line, scale);
    const sw = line.scrollWidth || 0;
    if (rw > maxLineWidth) maxLineWidth = rw;
    if (sw > maxLineWidth) maxLineWidth = sw;
  }

  // 兼容 Live Preview 块级 widget（表格、块级公式、callout、嵌入等）
  const widgets = contentEl.querySelectorAll(
    ".cm-embed-block, .cm-table-widget, mjx-container, .callout, table, pre"
  );
  for (let i = 0; i < widgets.length; i++) {
    const w = widgets[i];
    const r = w.getBoundingClientRect();
    const rw = r.width > 0 ? r.width / scale : 0;
    const sw = w.scrollWidth || 0;
    if (rw > maxLineWidth) maxLineWidth = rw;
    if (sw > maxLineWidth) maxLineWidth = sw;
  }

  return Math.max(maxLineWidth, hostContentWidth, hostRectContentW);
}

/**
 * 测量编辑态在目标宽度下的精确内容高度。
 */
function measureEditContentHeight(contentEl, padding, scale) {
  const contentRect = contentEl.getBoundingClientRect();
  let topOrigin = contentRect.top;
  let maxBottom = contentRect.top + padding.top * scale;
  let hasMeasuredChild = false;

  const lines = contentEl.querySelectorAll(".cm-line");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const r = line.getBoundingClientRect();
    if (r.height > 0) {
      hasMeasuredChild = true;
      if (r.bottom > maxBottom) maxBottom = r.bottom;
    }
  }

  // 检查块级公式或嵌入 widget 是否撑高了底部
  const widgets = contentEl.querySelectorAll(
    ".cm-embed-block, .cm-table-widget, mjx-container, .callout, table, pre"
  );
  for (let i = 0; i < widgets.length; i++) {
    const w = widgets[i];
    const r = w.getBoundingClientRect();
    if (r.height > 0) {
      hasMeasuredChild = true;
      if (r.bottom > maxBottom) maxBottom = r.bottom;
    }
  }

  const fromChildren = hasMeasuredChild
    ? Math.max(0, (maxBottom - topOrigin) / scale - padding.top)
    : 0;
  const fromScroll = Math.max(0, contentEl.scrollHeight - padding.totalY);
  const fromRect =
    contentRect.height > 0
      ? Math.max(0, contentRect.height / scale - padding.totalY)
      : 0;

  return Math.max(fromChildren, fromScroll, fromRect);
}

/**
 * 判断阅读态 sizer 的直接子元素是否为需忽略的内部辅助节点。
 */
function isIgnoredPreviewChild(child) {
  if (!child || child.nodeType !== 1) return true;
  const cls = child.classList;
  if (!cls) return false;
  return (
    cls.contains("markdown-preview-pusher") ||
    cls.contains("mod-header") ||
    cls.contains("mod-footer")
  );
}

/**
 * 测量阅读态（Markdown Preview）的内容自然宽度。
 */
function measurePreviewNaturalContentWidth(sizerEl, padding, scale) {
  let maxChildWidth = 0;
  const sizerRect = sizerEl.getBoundingClientRect();
  const children = sizerEl.children;
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (isIgnoredPreviewChild(child)) continue;

    // 在 car-measure-width 阶段，child 已按 max-content 展开；直接读取其相对于 sizer 左内边界的宽度
    const r = child.getBoundingClientRect();
    const rw = r.width > 0 ? r.width / scale : 0;
    const sw = child.scrollWidth || 0;
    maxChildWidth = Math.max(maxChildWidth, rw, sw);

    // 针对普通段落与标题做 Range 精确浮点校准（排除含嵌套列表的 LI，避免双计缩进与右侧虚胖）
    const textBlocks = child.querySelectorAll(
      "p, h1, h2, h3, h4, h5, h6, li, pre, table, mjx-container"
    );
    for (let j = 0; j < textBlocks.length; j++) {
      const tb = textBlocks[j];
      const tag = tb.tagName;
      if (tag === "P" || /^H[1-6]$/.test(tag)) {
        const rangeW = measureInlineRangeWidth(tb, scale);
        const tbRect = tb.getBoundingClientRect();
        const leftOffset = Math.max(
          0,
          (tbRect.left - sizerRect.left) / scale - padding.left
        );
        if (rangeW + leftOffset > maxChildWidth) {
          maxChildWidth = rangeW + leftOffset;
        }
      } else if (tag === "LI") {
        // 含子列表的 LI 由外层 ul/el-ul 的 max-content 决定；仅测量纯叶子文本 LI
        if (tb.querySelector("ul, ol")) continue;
        const tbRect = tb.getBoundingClientRect();
        const rightEdge = Math.max(
          0,
          (tbRect.right - sizerRect.left) / scale - padding.left
        );
        const rangeW = measureInlineRangeWidth(tb, scale);
        const leftOffset = Math.max(
          0,
          (tbRect.left - sizerRect.left) / scale - padding.left
        );
        if (Math.max(rightEdge, leftOffset + rangeW) > maxChildWidth) {
          maxChildWidth = Math.max(rightEdge, leftOffset + rangeW);
        }
      } else {
        const tbRect = tb.getBoundingClientRect();
        const leftOffset = Math.max(
          0,
          (tbRect.left - sizerRect.left) / scale - padding.left
        );
        const w = Math.max(
          tb.scrollWidth || 0,
          tbRect.width > 0 ? tbRect.width / scale : 0
        );
        if (w + leftOffset > maxChildWidth) {
          maxChildWidth = w + leftOffset;
        }
      }
    }
  }

  const hostContentWidth = Math.max(0, sizerEl.scrollWidth - padding.totalX);
  if (maxChildWidth > 0) {
    return maxChildWidth;
  }
  return hostContentWidth;
}

/**
 * 测量阅读态在目标宽度下的精确内容高度。
 */
function measurePreviewContentHeight(sizerEl, padding, scale) {
  const sizerRect = sizerEl.getBoundingClientRect();
  let maxBottom = sizerRect.top + padding.top * scale;
  let hasChild = false;

  const children = sizerEl.children;
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (isIgnoredPreviewChild(child)) continue;
    const r = child.getBoundingClientRect();
    if (r.height > 0) {
      hasChild = true;
      if (r.bottom > maxBottom) maxBottom = r.bottom;
    }
    // 某些 MathJax 分式/矩阵的内部节点可能略微超出外层包裹盒
    const maths = child.querySelectorAll("mjx-container");
    for (let j = 0; j < maths.length; j++) {
      const mr = maths[j].getBoundingClientRect();
      if (mr.height > 0 && mr.bottom > maxBottom) {
        maxBottom = mr.bottom;
      }
    }
  }

  const fromChildren = hasChild
    ? Math.max(0, (maxBottom - sizerRect.top) / scale - padding.top)
    : 0;
  const fromScroll = Math.max(0, sizerEl.scrollHeight - padding.totalY);
  return Math.max(fromChildren, fromScroll);
}

/**
 * 检测某个容器内不可折行内容在目标宽度下是否真正产生横向溢出，以及滚动条高度。
 */
function detectHorizontalOverflow(hostEl, innerMaxWidth, padding) {
  if (!hostEl) return { hasOverflow: false, scrollbarHeight: 0 };
  const padX = padding && Number.isFinite(padding.totalX) ? padding.totalX : 0;
  const scroller =
    hostEl.closest(".cm-scroller") || hostEl.closest(".markdown-preview-view");
  let hasOverflow = false;
  let scrollbarHeight = 0;

  // 注意：hostEl.scrollWidth 包含左右 padding，必须减去 padX 后再与 innerMaxWidth 比较！
  const contentScrollWidth = Math.max(0, hostEl.scrollWidth - padX);
  if (contentScrollWidth > innerMaxWidth + 1) {
    hasOverflow = true;
  }

  const blocks = hostEl.querySelectorAll(
    "table, pre, mjx-container[display='true'], .math-block, .HyperMD-codeblock"
  );
  for (let i = 0; i < blocks.length; i++) {
    const el = blocks[i];
    if (el.scrollWidth > el.clientWidth + 1) {
      hasOverflow = true;
      const sbH = el.offsetHeight - el.clientHeight;
      if (sbH > scrollbarHeight) scrollbarHeight = sbH;
    }
  }

  if (scroller && scroller.scrollWidth > scroller.clientWidth + 1) {
    hasOverflow = true;
    const sbH = scroller.offsetHeight - scroller.clientHeight;
    if (sbH > scrollbarHeight) scrollbarHeight = sbH;
  }

  return { hasOverflow, scrollbarHeight: Math.max(0, scrollbarHeight) };
}

/**
 * 判断阅读态 DOM 是否已经完成基本渲染（用于区分“已就绪可立刻定尺寸”与“仍在异步渲染”）。
 */
function isPreviewDomReady(node, sizerEl) {
  if (!sizerEl) return false;

  const rawText = typeof node.text === "string" ? node.text.trim() : "";
  if (rawText.length === 0) return true;

  let visibleCount = 0;
  const children = sizerEl.children;
  for (let i = 0; i < children.length; i++) {
    if (!isIgnoredPreviewChild(children[i])) visibleCount++;
  }
  if (visibleCount === 0) return false;

  // 若包含公式语法但尚未出现 mjx-container，说明 MathJax 仍在排版中
  if (/\$.+\$|\$\$[\s\S]+\$\$/m.test(rawText)) {
    const hasMathEl = sizerEl.querySelector("mjx-container");
    const hasCodeOnly = sizerEl.querySelector("pre, code");
    if (!hasMathEl && !hasCodeOnly) {
      return false;
    }
  }
  return true;
}

/**
 * 核心：在同一个同步 JS Tick 内完成双阶段无闪跳测量（Pass 1 自然宽度 -> Pass 2 目标宽度下高度）。
 * 返回 { width, height, overflowX, isEmpty } 或 null（当宿主尚未挂载时）。
 */
function measureNodeSize(node, mode, maxWidth) {
  if (!node || !node.nodeEl || !node.nodeEl.isConnected) return null;
  const nodeEl = node.nodeEl;
  const canvas = node.canvas;
  markTextNodeEl(node);

  const isEdit = mode === "edit";
  const hostEl = isEdit ? getEditorContentEl(node) : getPreviewSizerEl(node);
  if (!hostEl || !hostEl.isConnected) return null;

  const hostDoc = hostEl.ownerDocument || document;
  const inIframe = hostDoc !== document;
  const iframeEl =
    isEdit && node.child && node.child.editMode ? node.child.editMode.iframeEl : null;

  const containerEl = nodeEl.querySelector(".canvas-node-container");
  const contentEl = nodeEl.querySelector(".canvas-node-content");
  const sourceViewEl = isEdit ? hostEl.closest(".markdown-source-view") : null;
  const editorEl = isEdit ? hostEl.closest(".cm-editor") : null;
  const scrollerEl = isEdit
    ? hostEl.closest(".cm-scroller")
    : nodeEl.querySelector(".markdown-preview-view");
  const cmSizerEl = isEdit ? hostEl.closest(".cm-sizer") : null;
  const cmContainerEl = isEdit ? hostEl.closest(".cm-contentContainer") : null;

  // 关键：iframe 内部坐标系不受父层 Canvas CSS transform: scale 缩放影响，scale 恒为 1！
  const scale = inIframe ? 1 : getCanvasScale(nodeEl, canvas);
  const { borderX, borderY } = getNodeBorderTotals(nodeEl);
  const padding = getHostPadding(hostEl);

  const rawText = typeof node.text === "string" ? node.text : "";
  const domText = hostEl.textContent || "";
  const hasWidgets = Boolean(
    hostEl.querySelector("mjx-container, img, table, .callout, .internal-embed, input[type='checkbox']")
  );
  const isEmpty = rawText.length === 0 && domText.length === 0 && !hasWidgets;

  const trackedEls = [
    nodeEl,
    containerEl,
    contentEl,
    iframeEl,
    inIframe ? hostDoc.body : null,
    sourceViewEl,
    editorEl,
    scrollerEl,
    cmSizerEl,
    cmContainerEl,
    hostEl,
  ].filter(Boolean);
  const restoreStyles = snapshotInlineStyles(trackedEls, [
    "width",
    "height",
    "min-width",
    "max-width",
    "min-height",
    "max-height",
    "overflow-x",
    "overflow-y",
  ]);

  const docEl = inIframe ? hostDoc.documentElement : null;
  const setMeasureClass = (widthPhase) => {
    if (widthPhase) {
      nodeEl.classList.add(CLS_MEASURE_WIDTH);
      nodeEl.classList.remove(CLS_MEASURE_HEIGHT);
      if (docEl) {
        docEl.classList.add(CLS_MEASURE_WIDTH);
        docEl.classList.remove(CLS_MEASURE_HEIGHT);
      }
    } else {
      nodeEl.classList.remove(CLS_MEASURE_WIDTH);
      nodeEl.classList.add(CLS_MEASURE_HEIGHT);
      if (docEl) {
        docEl.classList.remove(CLS_MEASURE_WIDTH);
        docEl.classList.add(CLS_MEASURE_HEIGHT);
      }
    }
  };

  try {
    // ---------- Pass 1: 自然无换行宽度 ----------
    setMeasureClass(true);

    // 强制读取布局，获取真实无换行宽度
    const naturalContentWidth = isEdit
      ? measureEditNaturalContentWidth(hostEl, padding, scale)
      : measurePreviewNaturalContentWidth(hostEl, padding, scale);

    const widthResult = computeTargetWidth({
      naturalContentWidth,
      paddingX: padding.totalX,
      borderX,
      maxWidth,
      isEmpty,
    });
    const targetWidth = widthResult.width;
    const innerBoxWidth = Math.max(0, targetWidth - borderX);

    // ---------- Pass 2: 在 targetWidth 下测量精确高度 ----------
    setMeasureClass(false);

    nodeEl.style.setProperty("width", `${targetWidth}px`, "important");
    nodeEl.style.setProperty("min-width", "0px", "important");
    nodeEl.style.setProperty("max-width", "none", "important");
    if (containerEl) {
      containerEl.style.setProperty("width", "100%", "important");
      containerEl.style.setProperty("min-width", "0px", "important");
    }
    if (contentEl) {
      contentEl.style.setProperty("width", "100%", "important");
      contentEl.style.setProperty("min-width", "0px", "important");
    }
    if (iframeEl) {
      iframeEl.style.setProperty("width", `${innerBoxWidth}px`, "important");
    }
    if (inIframe && hostDoc.body) {
      hostDoc.body.style.setProperty("width", `${innerBoxWidth}px`, "important");
    }
    if (sourceViewEl) {
      sourceViewEl.style.setProperty("width", "100%", "important");
    }
    if (editorEl) {
      editorEl.style.setProperty("width", "100%", "important");
    }
    if (scrollerEl) {
      scrollerEl.style.setProperty("width", "100%", "important");
    }
    if (cmSizerEl) {
      cmSizerEl.style.setProperty("width", "100%", "important");
    }
    if (cmContainerEl) {
      cmContainerEl.style.setProperty("width", "100%", "important");
    }
    hostEl.style.setProperty("width", "100%", "important");

    const contentHeight = isEdit
      ? measureEditContentHeight(hostEl, padding, scale)
      : measurePreviewContentHeight(hostEl, padding, scale);

    const innerWidth = Math.max(0, targetWidth - borderX - padding.totalX);
    const overflowInfo = detectHorizontalOverflow(hostEl, innerWidth, padding);
    // 仅在真正产生横向溢出（如超宽公式、表格、代码块）时开启横向滚动，避免普通换行段落虚标 overflow-x
    const overflowX = overflowInfo.hasOverflow;

    const targetHeight = computeTargetHeight({
      contentHeight,
      paddingY: padding.totalY,
      borderY,
      minHeight: MIN_CARD_HEIGHT,
      extraScrollbarHeight: overflowX ? overflowInfo.scrollbarHeight : 0,
    });

    return {
      width: targetWidth,
      height: targetHeight,
      overflowX,
      isEmpty,
    };
  } finally {
    nodeEl.classList.remove(CLS_MEASURE_WIDTH);
    nodeEl.classList.remove(CLS_MEASURE_HEIGHT);
    if (docEl) {
      docEl.classList.remove(CLS_MEASURE_WIDTH);
      docEl.classList.remove(CLS_MEASURE_HEIGHT);
    }
    restoreStyles();
  }
}
