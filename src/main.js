"use strict";

let EditorView = null;
try {
  const cmView = require("@codemirror/view");
  if (cmView && cmView.EditorView) {
    EditorView = cmView.EditorView;
  }
} catch (_err) {
  // 极端环境下若未能加载 @codemirror/view，控制器仍通过 DOM input/IME/MutationObserver 工作
  EditorView = null;
}

class CanvasAutoResizePlugin extends obsidian.Plugin {
  async onload() {
    await this.loadSettings();
    this.controller = new CanvasAutoResizeController(this);

    // 注册轻量 CM6 更新监听（非 Canvas 节点立即 O(1) 返回）
    if (EditorView && typeof EditorView.updateListener === "object") {
      this.registerEditorExtension(
        EditorView.updateListener.of((update) => {
          if (this.controller) {
            this.controller.handleCmUpdate(update);
          }
        })
      );
    }

    // 监听工作区布局变化，挂载新打开的 Canvas 视图（不触发已有卡片重新定尺寸）
    this.registerEvent(
      this.app.workspace.on("layout-change", () => {
        if (this.controller) this.controller.attachAllOpenCanvases();
      })
    );
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => {
        if (this.controller) this.controller.attachAllOpenCanvases();
      })
    );

    this.addSettingTab(new CanvasAutoResizeSettingTab(this.app, this));

    // 等待 workspace 初始化完成后绑定当前打开的画布
    this.app.workspace.onLayoutReady(() => {
      if (this.controller) this.controller.attachAllOpenCanvases();
    });
    this.controller.attachAllOpenCanvases();
  }

  onunload() {
    if (this.controller) {
      this.controller.destroy();
      this.controller = null;
    }
  }

  async loadSettings() {
    const saved = await this.loadData();
    const rawMax =
      saved && Object.prototype.hasOwnProperty.call(saved, "maxWidth")
        ? saved.maxWidth
        : DEFAULT_MAX_WIDTH;
    this.settings = {
      maxWidth: normalizeMaxWidth(rawMax),
    };
  }

  async saveSettings() {
    await this.saveData({
      maxWidth: this.settings.maxWidth,
    });
  }
}

module.exports = CanvasAutoResizePlugin;
