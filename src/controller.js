"use strict";

/**
 * 管理 Canvas 文字卡片的自适应生命周期：
 * - 新建空卡片（双击定位）
 * - 编辑态（CM6 文档变更、光标切换、中文 IME 组词、Live Preview 异步 widget 渲染）
 * - 退出编辑态（同步测量 + 异步公式/预览就绪收敛）
 * - 手动拖拽边框保护（非编辑态天然保留；编辑态拖拽暂停本次会话自动扩缩）
 */
class CanvasAutoResizeController {
  constructor(plugin) {
    this.plugin = plugin;
    this.restoreFns = [];
    this.patchedCanvases = new WeakSet();
    this.patchedNodeProtos = new WeakSet();
    this.patchedEditModeProtos = new WeakSet();
    this.nodeByEl = new WeakMap();
    this.nodeByCmDom = new WeakMap();
    this.nodeByDoc = new WeakMap();

    this.isAutoResizing = false;
    this.draggingNodeId = null;
    this.sessionPausedIds = new Set();
    this.lastDblClick = null; // { canvas, x, y, time }

    this.activeEditSessions = new Map(); // nodeId -> { contentEl, cleanup() }
    this.exitSettlers = new Map(); // nodeId -> cleanup()
    this.editingNodeIds = new Set(); // 用于去重 startEditing/setIsEditing/stopEditing 的重复触发
  }

  get maxWidth() {
    return this.plugin.settings.maxWidth;
  }

  attachAllOpenCanvases() {
    const views = getCanvasViews(this.plugin.app);
    for (const view of views) {
      this.attachCanvas(view.canvas);
    }
  }

  attachCanvas(canvas) {
    if (!canvas || this.patchedCanvases.has(canvas)) return;
    this.patchedCanvases.add(canvas);

    // 1. 仅给已有的文字卡片打上 DOM 标记，便于 CSS 作用范围隔离（绝不触发重新定尺寸！）
    if (canvas.nodes && typeof canvas.nodes.forEach === "function") {
      canvas.nodes.forEach((node) => {
        if (isTextNode(node)) {
          markTextNodeEl(node);
          if (node.nodeEl) this.nodeByEl.set(node.nodeEl, node);
          this.ensureNodePrototypePatched(node);
        }
      });
    }

    // 2. 捕获双击画布空白点的精确世界坐标，确保新建卡片首帧就出现在双击点
    if (canvas.wrapperEl) {
      const onDblClick = (evt) => {
        if (!evt.target || evt.target.closest(".canvas-node")) return;
        const pos = getCanvasPosFromEvent(canvas, evt);
        if (pos) {
          this.lastDblClick = {
            canvas,
            x: pos.x,
            y: pos.y,
            time: Date.now(),
          };
        }
      };
      canvas.wrapperEl.addEventListener("dblclick", onDblClick, true);
      this.restoreFns.push(() => {
        canvas.wrapperEl.removeEventListener("dblclick", onDblClick, true);
      });

      // 3. 捕获手动拖拽卡片边框手柄
      const onPointerDown = (evt) => {
        const resizer = evt.target && evt.target.closest(".canvas-node-resizer");
        if (!resizer) return;
        const nodeEl = resizer.closest(".canvas-node");
        if (!nodeEl) return;
        const node = this.findNodeByEl(canvas, nodeEl);
        if (!node || !isTextNode(node)) return;
        this.draggingNodeId = node.id;
        if (isNodeEditing(node)) {
          this.sessionPausedIds.add(node.id);
        }
        syncNodeAttr(node, ATTR_MANUAL, "true");
      };
      const onPointerUp = () => {
        this.draggingNodeId = null;
      };
      canvas.wrapperEl.addEventListener("pointerdown", onPointerDown, true);
      window.addEventListener("pointerup", onPointerUp, true);
      window.addEventListener("pointercancel", onPointerUp, true);
      this.restoreFns.push(() => {
        canvas.wrapperEl.removeEventListener("pointerdown", onPointerDown, true);
        window.removeEventListener("pointerup", onPointerUp, true);
        window.removeEventListener("pointercancel", onPointerUp, true);
      });
    }

    // 4. 包装 createTextNode：双击创建空卡片时在首帧就传入紧凑尺寸与精确锚点
    wrapMethod(
      canvas,
      "createTextNode",
      (orig) => {
        const ctrl = this;
        return function (opts, ...rest) {
          const isBlank = !opts || !opts.text || String(opts.text).length === 0;
          const recentDbl =
            ctrl.lastDblClick &&
            ctrl.lastDblClick.canvas === this &&
            Date.now() - ctrl.lastDblClick.time <= DBLCLICK_TTL_MS;

          let nextOpts = opts;
          let targetAnchor = null;

          // Obsidian 1.15+ 双击画布直接传入 { pos, position: "center" }
          if (isBlank && opts && opts.pos && opts.position === "center") {
            const est = estimateEmptyCardSize(this);
            targetAnchor = computeNewCardAnchor({
              clickX: opts.pos.x,
              clickY: opts.pos.y,
              width: est.width,
              height: est.height,
            });
            ctrl.lastDblClick = null;
            nextOpts = Object.assign({}, opts, {
              pos: { x: targetAnchor.x, y: targetAnchor.y },
              size: { width: targetAnchor.width, height: targetAnchor.height },
            });
            delete nextOpts.position;
          } else if (isBlank && recentDbl) {
            const est = estimateEmptyCardSize(this);
            targetAnchor = computeNewCardAnchor({
              clickX: ctrl.lastDblClick.x,
              clickY: ctrl.lastDblClick.y,
              width: est.width,
              height: est.height,
            });
            ctrl.lastDblClick = null;
            nextOpts = Object.assign({}, opts, {
              pos: { x: targetAnchor.x, y: targetAnchor.y },
              size: { width: targetAnchor.width, height: targetAnchor.height },
            });
            delete nextOpts.position;
          } else if (isBlank && opts && opts.pos && !opts.size) {
            const est = estimateEmptyCardSize(this);
            nextOpts = Object.assign({}, opts, {
              size: { width: est.width, height: est.height },
            });
          }

          const node = orig.call(this, nextOpts, ...rest);
          if (node && isTextNode(node)) {
            markTextNodeEl(node);
            if (node.nodeEl) ctrl.nodeByEl.set(node.nodeEl, node);
            ctrl.ensureNodePrototypePatched(node);
            if (targetAnchor) {
              ctrl.applyGeometry(node, targetAnchor, true);
            }
            // 若创建后立即进入编辑态，立刻同步绑定与精确校准一次
            if (isNodeEditing(node)) {
              ctrl.beginEditSession(node);
              ctrl.resizeNodeNow(node, "edit");
              if (targetAnchor) {
                // 若实际首帧高度与估算高度有细微偏差，以真实高度重新垂直居中对齐双击点
                const exactAnchor = computeNewCardAnchor({
                  clickX: targetAnchor.x + PADDING_LEFT,
                  clickY: targetAnchor.y + targetAnchor.height / 2,
                  width: node.width,
                  height: node.height,
                });
                if (
                  Math.abs(exactAnchor.x - node.x) >= 0.5 ||
                  Math.abs(exactAnchor.y - node.y) >= 0.5
                ) {
                  ctrl.applyGeometry(node, exactAnchor, true);
                }
              }
            }
          }
          return node;
        };
      },
      this.restoreFns
    );

    // 5. 包装 addNode：为新加入画布的文字卡片标记 DOM 与挂载原型钩子（不重算尺寸）
    wrapMethod(
      canvas,
      "addNode",
      (orig) => {
        const ctrl = this;
        return function (node, ...rest) {
          const result = orig.call(this, node, ...rest);
          if (node && isTextNode(node)) {
            markTextNodeEl(node);
            if (node.nodeEl) ctrl.nodeByEl.set(node.nodeEl, node);
            ctrl.ensureNodePrototypePatched(node);
          }
          return result;
        };
      },
      this.restoreFns
    );
  }

  ensureNodePrototypePatched(node) {
    const proto = Object.getPrototypeOf(node);
    if (!proto || this.patchedNodeProtos.has(proto)) return;
    this.patchedNodeProtos.add(proto);
    const ctrl = this;

    // 进入编辑态
    wrapMethod(
      proto,
      "startEditing",
      (orig) =>
        function (...args) {
          const result = orig.apply(this, args);
          if (isTextNode(this)) {
            ctrl.onEnterEditing(this);
          }
          return result;
        },
      this.restoreFns
    );

    // 切换编辑态（Obsidian 多个入口会调用 setIsEditing）
    wrapMethod(
      proto,
      "setIsEditing",
      (orig) =>
        function (editing, ...args) {
          const wasEditing = Boolean(this.isEditing);
          const result = orig.call(this, editing, ...args);
          if (isTextNode(this)) {
            if (editing && !wasEditing) {
              ctrl.onEnterEditing(this);
            } else if (!editing && wasEditing) {
              ctrl.onExitEditing(this);
            }
          }
          return result;
        },
      this.restoreFns
    );

    // 退出编辑态
    wrapMethod(
      proto,
      "stopEditing",
      (orig) =>
        function (...args) {
          const wasEditing = isNodeEditing(this);
          const result = orig.apply(this, args);
          if (isTextNode(this) && wasEditing) {
            ctrl.onExitEditing(this);
          }
          return result;
        },
      this.restoreFns
    );

    // 防止 Obsidian 内部 resize 强制把宽度拉回硬性下限
    wrapMethod(
      proto,
      "resize",
      (orig) =>
        function (size, ...args) {
          if (ctrl.isAutoResizing && isTextNode(this) && size) {
            const ret = orig.call(this, size, ...args);
            this.width = size.width;
            this.height = size.height;
            ctrl.syncDomSize(this, size.width, size.height);
            return ret;
          }
          return orig.call(this, size, ...args);
        },
      this.restoreFns
    );
  }

  ensureEditModePrototypePatched(node) {
    const em = node && node.child && node.child.editMode;
    if (!em) return;
    const proto = Object.getPrototypeOf(em);
    if (!proto || this.patchedEditModeProtos.has(proto)) return;
    this.patchedEditModeProtos.add(proto);
    const ctrl = this;

    wrapMethod(
      proto,
      "onIframeLoad",
      (orig) =>
        function (...args) {
          // 在原逻辑执行前先标记 iframe 文档根节点，避免样式未就绪的闪烁
          if (this.iframeEl && this.iframeEl.contentDocument && this.iframeEl.contentDocument.documentElement) {
            this.iframeEl.contentDocument.documentElement.setAttribute(ATTR_TEXT_NODE, "true");
          }
          const result = orig.apply(this, args);
          const ownerNode = this.owner && this.owner.node;
          if (ownerNode && isTextNode(ownerNode)) {
            markTextNodeEl(ownerNode);
            if (isNodeEditing(ownerNode) || ctrl.editingNodeIds.has(ownerNode.id)) {
              ctrl.beginEditSession(ownerNode);
              ctrl.resizeNodeNow(ownerNode, "edit");
            }
          }
          return result;
        },
      this.restoreFns
    );
  }

  findNodeByEl(canvas, nodeEl) {
    if (this.nodeByEl.has(nodeEl)) {
      return this.nodeByEl.get(nodeEl);
    }
    if (canvas && canvas.nodes && typeof canvas.nodes.forEach === "function") {
      let found = null;
      canvas.nodes.forEach((n) => {
        if (n.nodeEl === nodeEl) found = n;
      });
      if (found) this.nodeByEl.set(nodeEl, found);
      return found;
    }
    return null;
  }

  findNodeByDom(el) {
    if (!el) return null;
    if (this.nodeByCmDom.has(el)) {
      return this.nodeByCmDom.get(el);
    }
    const doc = el.ownerDocument;
    if (doc && this.nodeByDoc.has(doc)) {
      return this.nodeByDoc.get(doc);
    }
    if (doc && doc !== document && doc.defaultView && doc.defaultView.frameElement) {
      return this.findNodeByDom(doc.defaultView.frameElement);
    }
    if (typeof el.closest !== "function") return null;
    const nodeEl = el.closest(".canvas-node");
    if (!nodeEl) return null;
    if (this.nodeByEl.has(nodeEl)) {
      return this.nodeByEl.get(nodeEl);
    }
    const views = getCanvasViews(this.plugin.app);
    for (const view of views) {
      const node = this.findNodeByEl(view.canvas, nodeEl);
      if (node) return node;
    }
    return null;
  }

  onEnterEditing(node) {
    markTextNodeEl(node);
    this.ensureEditModePrototypePatched(node);
    if (node.nodeEl) {
      this.nodeByEl.set(node.nodeEl, node);
      node.nodeEl.classList.remove(CLS_EXIT_SETTLING);
    }
    syncNodeAttr(node, ATTR_MANUAL, null);
    this.editingNodeIds.add(node.id);
    this.clearExitSettler(node.id);
    this.sessionPausedIds.delete(node.id);
    this.beginEditSession(node);
    this.resizeNodeNow(node, "edit");
  }

  onExitEditing(node) {
    if (!this.editingNodeIds.has(node.id) && !this.activeEditSessions.has(node.id)) {
      return;
    }
    this.editingNodeIds.delete(node.id);
    markTextNodeEl(node);
    this.endEditSession(node.id);
    this.sessionPausedIds.delete(node.id);
    syncNodeAttr(node, ATTR_MANUAL, null);
    if (node.nodeEl) {
      node.nodeEl.classList.add(CLS_EXIT_SETTLING);
    }

    const sizerEl = getPreviewSizerEl(node);
    const ready = isPreviewDomReady(node, sizerEl);
    if (ready) {
      this.resizeNodeNow(node, "preview");
      if (node.nodeEl) {
        node.nodeEl.classList.remove(CLS_EXIT_SETTLING);
      }
      // 部分公式/嵌入可能在退出后的下一帧完成排版，挂一个极短期的收敛观察器，稳定后立刻销毁
      this.watchExitSettle(node, 2);
    } else {
      // 异步渲染（如首次 MathJax 加载）完成前锁住滚动条，就绪后原子定尺寸
      this.watchExitSettle(node, 6);
    }
  }

  /**
   * 为处于编辑态的单张卡片绑定 IME 组词事件与轻量 MutationObserver（退出时立刻解除）。
   */
  beginEditSession(node) {
    this.endEditSession(node.id);
    this.editingNodeIds.add(node.id);
    this.ensureEditModePrototypePatched(node);
    const contentEl = getEditorContentEl(node);
    if (!contentEl) {
      // 某些 Obsidian 版本（如 1.15+ iframe 编辑器）可能在下一帧才挂载 .cm-content
      let stopped = false;
      let nodeObserver = null;
      let retries = 0;
      const tryBind = () => {
        if (stopped || !this.editingNodeIds.has(node.id) || !isNodeEditing(node)) return false;
        this.ensureEditModePrototypePatched(node);
        const mountedEl = getEditorContentEl(node);
        if (mountedEl) {
          this.beginEditSession(node);
          this.resizeNodeNow(node, "edit");
          return true;
        }
        return false;
      };
      if (node.nodeEl) {
        nodeObserver = new MutationObserver(() => {
          tryBind();
        });
        nodeObserver.observe(node.nodeEl, { childList: true, subtree: true });
      }
      const scheduleRetry = () => {
        if (stopped || retries > 10) return;
        retries += 1;
        retryRaf = requestAnimationFrame(() => {
          if (!tryBind()) scheduleRetry();
        });
      };
      let retryRaf = 0;
      scheduleRetry();
      this.activeEditSessions.set(node.id, {
        contentEl: null,
        cleanup: () => {
          stopped = true;
          if (retryRaf) cancelAnimationFrame(retryRaf);
          if (nodeObserver) nodeObserver.disconnect();
        },
      });
      return;
    }

    const cm = node.child && node.child.editMode && node.child.editMode.cm;
    const hostDoc = contentEl.ownerDocument || document;
    markTextNodeEl(node);
    this.nodeByCmDom.set(contentEl, node);
    if (cm && cm.dom) this.nodeByCmDom.set(cm.dom, node);
    if (hostDoc && hostDoc !== document) {
      this.nodeByDoc.set(hostDoc, node);
    }

    const onSyncEdit = () => {
      if (this.isAutoResizing || this.sessionPausedIds.has(node.id)) return;
      if (!isNodeEditing(node)) return;
      this.resizeNodeNow(node, "edit");
    };

    contentEl.addEventListener("compositionstart", onSyncEdit, true);
    contentEl.addEventListener("compositionupdate", onSyncEdit, true);
    contentEl.addEventListener("compositionend", onSyncEdit, true);
    contentEl.addEventListener("input", onSyncEdit, true);

    // 兜底监听光标移动（在编辑器真实所属 document 上监听，兼容 Obsidian 1.15+ iframe）
    const onSelectionChange = () => {
      if (this.isAutoResizing || this.sessionPausedIds.has(node.id)) return;
      if (!isNodeEditing(node)) return;
      const sel = typeof hostDoc.getSelection === "function" ? hostDoc.getSelection() : null;
      if (!sel || !sel.anchorNode || !contentEl.contains(sel.anchorNode)) return;
      this.resizeNodeNow(node, "edit");
    };
    hostDoc.addEventListener("selectionchange", onSelectionChange, true);

    let rafId = 0;
    const observer = new MutationObserver(() => {
      if (this.isAutoResizing || this.sessionPausedIds.has(node.id)) return;
      if (!isNodeEditing(node)) return;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      this.resizeNodeNow(node, "edit");
    });

    observer.observe(contentEl, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    // 若 Obsidian 稍后把编辑器从主文档迁移/重建到 iframe 中，立即重绑并同步标记
    let hostSwapObserver = null;
    let iframeLoadHandler = null;
    const iframeEl =
      node.child && node.child.editMode && node.child.editMode.iframeEl
        ? node.child.editMode.iframeEl
        : null;
    if (hostDoc === document && node.nodeEl) {
      const checkSwap = () => {
        if (!this.editingNodeIds.has(node.id) || !isNodeEditing(node)) return;
        const latestEl = getEditorContentEl(node);
        if (latestEl && latestEl !== contentEl) {
          this.beginEditSession(node);
          this.resizeNodeNow(node, "edit");
        }
      };
      hostSwapObserver = new MutationObserver(checkSwap);
      hostSwapObserver.observe(node.nodeEl, { childList: true, subtree: true });
      if (iframeEl) {
        iframeLoadHandler = () => {
          if (iframeEl.contentDocument && iframeEl.contentDocument.documentElement) {
            iframeEl.contentDocument.documentElement.setAttribute(ATTR_TEXT_NODE, "true");
          }
          checkSwap();
        };
        iframeEl.addEventListener("load", iframeLoadHandler, true);
      }
    }

    this.activeEditSessions.set(node.id, {
      contentEl,
      cleanup: () => {
        contentEl.removeEventListener("compositionstart", onSyncEdit, true);
        contentEl.removeEventListener("compositionupdate", onSyncEdit, true);
        contentEl.removeEventListener("compositionend", onSyncEdit, true);
        contentEl.removeEventListener("input", onSyncEdit, true);
        hostDoc.removeEventListener("selectionchange", onSelectionChange, true);
        if (rafId) cancelAnimationFrame(rafId);
        observer.disconnect();
        if (hostSwapObserver) hostSwapObserver.disconnect();
        if (iframeEl && iframeLoadHandler) {
          iframeEl.removeEventListener("load", iframeLoadHandler, true);
        }
      },
    });
  }

  endEditSession(nodeId) {
    const entry = this.activeEditSessions.get(nodeId);
    if (entry) {
      if (typeof entry.cleanup === "function") entry.cleanup();
      this.activeEditSessions.delete(nodeId);
    }
  }

  /**
   * 退出编辑后的短生命周期收敛观察器：等待异步公式/Markdown 排版完成后立即卸载，空闲开销为 0。
   */
  watchExitSettle(node, stableFramesNeeded) {
    this.clearExitSettler(node.id);
    if (!node || !node.nodeEl) return;

    const startTime = Date.now();
    let stableFrames = 0;
    let observer = null;
    let timerId = 0;
    let rafId = 0;

    const cleanup = () => {
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      if (timerId) {
        window.clearTimeout(timerId);
        timerId = 0;
      }
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (node.nodeEl) {
        node.nodeEl.classList.remove(CLS_EXIT_SETTLING);
      }
      this.exitSettlers.delete(node.id);
    };

    const tick = () => {
      rafId = 0;
      if (isNodeEditing(node) || !node.nodeEl || !node.nodeEl.isConnected) {
        cleanup();
        return;
      }
      if (Date.now() - startTime > EXIT_SETTLE_MAX_MS) {
        const sizer = getPreviewSizerEl(node);
        if (sizer) this.resizeNodeNow(node, "preview");
        cleanup();
        return;
      }
      const sizer = getPreviewSizerEl(node);
      if (!sizer) {
        rafId = requestAnimationFrame(tick);
        return;
      }
      const ready = isPreviewDomReady(node, sizer);
      if (!ready) {
        stableFrames = 0;
        rafId = requestAnimationFrame(tick);
        return;
      }
      const changed = this.resizeNodeNow(node, "preview");
      if (node.nodeEl) {
        node.nodeEl.classList.remove(CLS_EXIT_SETTLING);
      }
      if (changed) {
        stableFrames = 0;
        rafId = requestAnimationFrame(tick);
      } else {
        stableFrames += 1;
        if (stableFrames >= stableFramesNeeded) {
          cleanup();
        } else {
          rafId = requestAnimationFrame(tick);
        }
      }
    };

    const observeTarget = node.nodeEl.querySelector(".canvas-node-content") || node.nodeEl;
    observer = new MutationObserver(() => {
      stableFrames = 0;
      if (!rafId) {
        const sizer = getPreviewSizerEl(node);
        if (sizer && isPreviewDomReady(node, sizer)) {
          this.resizeNodeNow(node, "preview");
          node.nodeEl.classList.remove(CLS_EXIT_SETTLING);
        }
        rafId = requestAnimationFrame(tick);
      }
    });
    observer.observe(observeTarget, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    timerId = window.setTimeout(cleanup, EXIT_SETTLE_MAX_MS + 100);
    rafId = requestAnimationFrame(tick);
    this.exitSettlers.set(node.id, cleanup);
  }

  clearExitSettler(nodeId) {
    const cleanup = this.exitSettlers.get(nodeId);
    if (cleanup) {
      cleanup();
      this.exitSettlers.delete(nodeId);
    }
  }

  /**
   * 供 CM6 EditorView.updateListener 调用（仅在 Canvas 文字卡片中生效）。
   */
  handleCmUpdate(update) {
    if (!update || !update.view || !update.view.dom) return;
    if (!update.docChanged && !update.selectionSet) return;
    const node = this.findNodeByDom(update.view.dom);
    if (!node || !isTextNode(node)) return;
    if (this.isAutoResizing || this.sessionPausedIds.has(node.id)) return;
    if (!isNodeEditing(node)) return;
    this.resizeNodeNow(node, "edit");
  }

  /**
   * 执行一次同步测量并更新卡片尺寸。返回尺寸是否发生变化。
   */
  resizeNodeNow(node, mode, opts = {}) {
    if (!node || !isTextNode(node) || !node.nodeEl) return false;
    if (this.isAutoResizing) return false;
    if (mode === "edit" && this.sessionPausedIds.has(node.id)) return false;

    if (mode === "edit") {
      const latestEl = getEditorContentEl(node);
      const entry = this.activeEditSessions.get(node.id);
      if (latestEl && (!entry || entry.contentEl !== latestEl)) {
        // 确保 iframe 切换后已重新绑定并打上 data-car-text="true"
        this.beginEditSession(node);
      } else {
        markTextNodeEl(node);
      }
    }

    const measured = measureNodeSize(node, mode, this.maxWidth);
    if (!measured) return false;

    if (measured.overflowX) {
      syncNodeAttr(node, ATTR_OVERFLOW_X, "true");
    } else {
      syncNodeAttr(node, ATTR_OVERFLOW_X, null);
    }

    const prev = { width: node.width, height: node.height };
    const changed = !sizeEquals(prev, measured);

    if (changed || opts.force) {
      this.applyGeometry(
        node,
        {
          x: node.x,
          y: node.y,
          width: measured.width,
          height: measured.height,
        },
        false
      );
      return true;
    }

    // 确保 DOM 与数据模型绝对一致（防止 Obsidian rAF 延迟导致一帧差异）
    this.syncDomSize(node, measured.width, measured.height);
    return false;
  }

  applyGeometry(node, rect, alsoMove) {
    if (!node) return;
    this.isAutoResizing = true;
    try {
      if (alsoMove && typeof node.moveAndResize === "function") {
        node.moveAndResize({
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
        });
      } else if (typeof node.resize === "function") {
        node.resize({ width: rect.width, height: rect.height });
      }
      // 二次强制同步数据与内联样式，绕过 Canvas 内置硬性最小宽度限制与 rAF 延迟
      if (typeof rect.x === "number" && alsoMove) node.x = rect.x;
      if (typeof rect.y === "number" && alsoMove) node.y = rect.y;
      node.width = rect.width;
      node.height = rect.height;
      this.syncDomSize(node, rect.width, rect.height, alsoMove ? rect : null);

      if (node.canvas && typeof node.canvas.requestSave === "function") {
        node.canvas.requestSave();
      }
    } finally {
      this.isAutoResizing = false;
    }
  }

  syncDomSize(node, width, height, pos) {
    if (!node || !node.nodeEl) return;
    const style = node.nodeEl.style;
    style.width = `${width}px`;
    style.height = `${height}px`;
    style.setProperty("--canvas-node-width", `${width}px`);
    style.setProperty("--canvas-node-height", `${height}px`);
    if (pos && typeof pos.x === "number" && typeof pos.y === "number") {
      style.transform = `translate(${pos.x}px, ${pos.y}px)`;
    }
  }

  destroy() {
    for (const entry of this.activeEditSessions.values()) {
      if (entry && typeof entry.cleanup === "function") entry.cleanup();
    }
    this.activeEditSessions.clear();

    for (const cleanup of this.exitSettlers.values()) cleanup();
    this.exitSettlers.clear();

    while (this.restoreFns.length > 0) {
      const fn = this.restoreFns.pop();
      try {
        fn();
      } catch (_err) {
        // 卸载期间忽略单个清理错误
      }
    }

    this.sessionPausedIds.clear();
    this.editingNodeIds.clear();
    this.draggingNodeId = null;
  }
}
