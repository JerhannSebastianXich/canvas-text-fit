"use strict";

/**
 * 判断 Canvas 节点是否为文字卡片（排除文件、图片、网页链接、分组等节点）。
 */
function isTextNode(node) {
  if (!node) return false;
  if (typeof node.getData === "function") {
    try {
      const data = node.getData();
      if (data && typeof data.type === "string") {
        return data.type === "text";
      }
    } catch (_err) {
      // 忽略异常并回退到属性判断
    }
  }
  if (node.unknownData && typeof node.unknownData.type === "string") {
    return node.unknownData.type === "text";
  }
  return typeof node.text === "string" && !node.file && !node.url;
}

/**
 * 从当前 Obsidian App 获取所有已打开的 Canvas 视图实例。
 */
function getCanvasViews(app) {
  if (!app || !app.workspace || typeof app.workspace.getLeavesOfType !== "function") {
    return [];
  }
  const leaves = app.workspace.getLeavesOfType("canvas");
  const views = [];
  for (const leaf of leaves) {
    if (leaf && leaf.view && leaf.view.canvas) {
      views.push(leaf.view);
    }
  }
  return views;
}

/**
 * 获取当前 Canvas 视图缩放比例（用于将屏幕像素精确换算为画布单位）。
 */
function getCanvasScale(nodeEl, canvas) {
  if (nodeEl && nodeEl.offsetWidth > 0 && typeof nodeEl.getBoundingClientRect === "function") {
    const rect = nodeEl.getBoundingClientRect();
    const measured = rect.width / nodeEl.offsetWidth;
    if (Number.isFinite(measured) && measured > 0.01) {
      return measured;
    }
  }
  if (canvas && typeof canvas.tZoom === "number" && Number.isFinite(canvas.tZoom)) {
    return Math.pow(2, canvas.tZoom);
  }
  if (canvas && typeof canvas.zoom === "number" && Number.isFinite(canvas.zoom)) {
    return Math.pow(2, canvas.zoom);
  }
  return 1;
}

/**
 * 判断节点当前是否处于编辑态。
 */
function isNodeEditing(node) {
  if (!node) return false;
  if (typeof node.isEditing === "boolean") {
    return node.isEditing;
  }
  if (node.nodeEl && node.nodeEl.classList && node.nodeEl.classList.contains("is-editing")) {
    return true;
  }
  if (node.child && node.child.editMode && node.child.editMode.cm) {
    const cmDom = node.child.editMode.cm.dom;
    if (cmDom && cmDom.isConnected && cmDom.offsetParent !== null) {
      return true;
    }
  }
  return false;
}

/**
 * 获取文字卡片编辑态的 .cm-content 元素。
 */
function getEditorContentEl(node) {
  if (node && node.child && node.child.editMode && node.child.editMode.cm) {
    const el = node.child.editMode.cm.contentDOM;
    if (el && el.isConnected) return el;
  }
  if (node && node.nodeEl) {
    const el = node.nodeEl.querySelector(".cm-content");
    if (el) return el;
  }
  return null;
}

/**
 * 获取文字卡片阅读态的 .markdown-preview-sizer 元素。
 */
function getPreviewSizerEl(node) {
  if (node && node.nodeEl) {
    const el = node.nodeEl.querySelector(".markdown-preview-sizer");
    if (el) return el;
  }
  return null;
}

/**
 * 标记文字卡片 DOM（含 Obsidian 1.15+ iframe 编辑器文档根节点），确保 CSS 规则精确作用。
 */
function markTextNodeEl(node) {
  if (!node) return;
  if (node.nodeEl && node.nodeEl.getAttribute(ATTR_TEXT_NODE) !== "true") {
    node.nodeEl.setAttribute(ATTR_TEXT_NODE, "true");
  }
  const hostEl = getEditorContentEl(node);
  if (hostEl && hostEl.ownerDocument && hostEl.ownerDocument !== document) {
    const docEl = hostEl.ownerDocument.documentElement;
    if (docEl && docEl.getAttribute(ATTR_TEXT_NODE) !== "true") {
      docEl.setAttribute(ATTR_TEXT_NODE, "true");
    }
  }
}

/**
 * 解析元素所属窗口的 getComputedStyle（兼容 iframe 文档）。
 */
function getComputedStyleFor(el) {
  if (!el) return null;
  const doc = el.ownerDocument || (typeof document !== "undefined" ? document : null);
  const win = (doc && doc.defaultView) || (typeof window !== "undefined" ? window : null);
  if (!win || typeof win.getComputedStyle !== "function") return null;
  return win.getComputedStyle(el);
}

/**
 * 同步状态属性（如 data-car-overflow-x / data-car-manual）到节点与 iframe 编辑器文档。
 */
function syncNodeAttr(node, attr, value) {
  if (node && node.nodeEl) {
    if (value === null) {
      node.nodeEl.removeAttribute(attr);
    } else {
      node.nodeEl.setAttribute(attr, value);
    }
  }
  const cm = node && node.child && node.child.editMode && node.child.editMode.cm;
  const doc = cm && cm.contentDOM && cm.contentDOM.ownerDocument;
  if (doc && doc !== document && doc.documentElement) {
    if (value === null) {
      doc.documentElement.removeAttribute(attr);
    } else {
      doc.documentElement.setAttribute(attr, value);
    }
  }
}

/**
 * 解析 .canvas-node 元素的边框总宽高。
 */
function getNodeBorderTotals(nodeEl) {
  let borderX = 0;
  let borderY = 0;
  if (!nodeEl) {
    return { borderX, borderY };
  }
  const checkEl = (el) => {
    if (!el) return;
    const cs = getComputedStyleFor(el);
    if (!cs) return;
    const bl = parseFloat(cs.borderLeftWidth) || 0;
    const br = parseFloat(cs.borderRightWidth) || 0;
    const bt = parseFloat(cs.borderTopWidth) || 0;
    const bb = parseFloat(cs.borderBottomWidth) || 0;
    borderX += bl + br;
    borderY += bt + bb;
  };
  checkEl(nodeEl);
  const container = nodeEl.querySelector(".canvas-node-container");
  if (container) checkEl(container);
  return { borderX, borderY };
}

/**
 * 解析内容宿主（.cm-content 或 .markdown-preview-sizer）的 padding。
 */
function getHostPadding(hostEl) {
  const cs = getComputedStyleFor(hostEl);
  if (!cs) {
    return {
      left: PADDING_LEFT,
      right: PADDING_RIGHT,
      top: PADDING_TOP,
      bottom: PADDING_BOTTOM,
      totalX: PADDING_X_TOTAL,
      totalY: PADDING_Y_TOTAL,
    };
  }
  const left = parseFloat(cs.paddingLeft);
  const right = parseFloat(cs.paddingRight);
  const top = parseFloat(cs.paddingTop);
  const bottom = parseFloat(cs.paddingBottom);
  const pL = Number.isFinite(left) ? left : PADDING_LEFT;
  const pR = Number.isFinite(right) ? right : PADDING_RIGHT;
  const pT = Number.isFinite(top) ? top : PADDING_TOP;
  const pB = Number.isFinite(bottom) ? bottom : PADDING_BOTTOM;
  return {
    left: pL,
    right: pR,
    top: pT,
    bottom: pB,
    totalX: pL + pR,
    totalY: pT + pB,
  };
}

/**
 * 同步保存并恢复元素的内联样式。
 */
function snapshotInlineStyles(elements, props) {
  const snapshots = [];
  for (const el of elements) {
    if (!el || !el.style) continue;
    const saved = {};
    for (const prop of props) {
      saved[prop] = [el.style.getPropertyValue(prop), el.style.getPropertyPriority(prop)];
    }
    snapshots.push({ el, saved });
  }
  return () => {
    for (const item of snapshots) {
      for (const prop of Object.keys(item.saved)) {
        const [val, prio] = item.saved[prop];
        if (val) {
          item.el.style.setProperty(prop, val, prio);
        } else {
          item.el.style.removeProperty(prop);
        }
      }
    }
  };
}

/**
 * 可逆地包装对象方法，便于插件卸载时完全恢复。
 */
function wrapMethod(target, methodName, wrapperFactory, restoreList) {
  if (!target || typeof target[methodName] !== "function") return false;
  const original = target[methodName];
  if (original.__carWrapped) return false;
  const wrapped = wrapperFactory(original);
  wrapped.__carWrapped = true;
  target[methodName] = wrapped;
  restoreList.push(() => {
    if (target[methodName] === wrapped) {
      target[methodName] = original;
    }
  });
  return true;
}

/**
 * 将事件坐标转换为 Canvas 世界坐标。
 */
function getCanvasPosFromEvent(canvas, evt) {
  if (!canvas || !evt) return null;
  if (typeof canvas.posFromEvt === "function") {
    try {
      const pos = canvas.posFromEvt(evt);
      if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
        return { x: pos.x, y: pos.y };
      }
    } catch (_err) {
      // 回退计算
    }
  }
  if (canvas.wrapperEl && typeof canvas.x === "number" && typeof canvas.y === "number") {
    const rect = canvas.wrapperEl.getBoundingClientRect();
    const scale =
      typeof canvas.tZoom === "number" && Number.isFinite(canvas.tZoom)
        ? Math.pow(2, canvas.tZoom)
        : typeof canvas.zoom === "number" && Number.isFinite(canvas.zoom)
        ? Math.pow(2, canvas.zoom)
        : 1;
    const cx = evt.clientX - rect.left - rect.width / 2;
    const cy = evt.clientY - rect.top - rect.height / 2;
    return {
      x: canvas.x + cx / scale,
      y: canvas.y + cy / scale,
    };
  }
  return null;
}

/**
 * 获取当前 Canvas 视图默认空白卡片的紧凑尺寸。
 */
function estimateEmptyCardSize(canvas) {
  let fontSize = 16;
  let lineHeightRatio = 1.5;
  let borderX = 2;
  let borderY = 2;
  const host = (canvas && canvas.wrapperEl) || document.body;
  if (host && typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
    const cs = window.getComputedStyle(host);
    // 必须读取正文变量 --font-text-size（避免误读 canvas.wrapperEl 上的 UI 字号 15px）
    const fsVar = parseFloat(cs.getPropertyValue("--font-text-size"));
    if (Number.isFinite(fsVar) && fsVar > 0) fontSize = fsVar;
    const lhVar = parseFloat(cs.getPropertyValue("--line-height-normal"));
    if (Number.isFinite(lhVar) && lhVar > 0) lineHeightRatio = lhVar;
    const bw = parseFloat(cs.getPropertyValue("--canvas-card-border-width"));
    if (Number.isFinite(bw) && bw >= 0) {
      borderX = bw * 2;
      borderY = bw * 2;
    }
  }
  const lineHeightPx = fontSize * lineHeightRatio;
  const { width } = computeTargetWidth({
    naturalContentWidth: EMPTY_CARET_CONTENT_WIDTH,
    paddingX: PADDING_X_TOTAL,
    borderX,
    maxWidth: null,
    isEmpty: true,
  });
  const height = computeTargetHeight({
    contentHeight: lineHeightPx,
    paddingY: PADDING_Y_TOTAL,
    borderY,
    minHeight: MIN_CARD_HEIGHT,
  });
  return { width, height };
}
