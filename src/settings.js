"use strict";

/**
 * 插件设置页：复刻 Obsidian 原生字体大小滑块样式（左侧标题/描述，右侧 重置按钮 + 数值 + 滑块）。
 */
class CanvasAutoResizeSettingTab extends obsidian.PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();

    const setting = new obsidian.Setting(containerEl)
      .setName("最大宽度")
      .setDesc(
        "限制文字卡片的最大宽度（单位为画布单位）。超过后文字自动换行，最右侧为「不限」。"
      );

    setting.settingEl.addClass("car-slider-setting");

    let valueEl = null;
    let sliderComp = null;
    let resetBtn = null;

    const refreshControls = () => {
      const current = normalizeMaxWidth(this.plugin.settings.maxWidth);
      if (valueEl) {
        valueEl.setText(formatMaxWidthLabel(current));
      }
      if (resetBtn) {
        const isDefault = current === DEFAULT_MAX_WIDTH;
        resetBtn.extraSettingsEl.toggleClass("is-disabled", isDefault);
      }
      if (sliderComp) {
        const targetSliderVal = maxWidthToSliderValue(current);
        if (sliderComp.getValue() !== targetSliderVal) {
          sliderComp.setValue(targetSliderVal);
        }
      }
    };

    // 1. 恢复默认值按钮（旋转箭头图标）
    setting.addExtraButton((btn) => {
      resetBtn = btn;
      btn
        .setIcon("rotate-ccw")
        .setTooltip(`恢复默认值（${DEFAULT_MAX_WIDTH}）`)
        .onClick(async () => {
          this.plugin.settings.maxWidth = DEFAULT_MAX_WIDTH;
          await this.plugin.saveSettings();
          refreshControls();
        });
      btn.extraSettingsEl.addClass("car-slider-reset");
    });

    // 2. 当前数值显示
    valueEl = setting.controlEl.createSpan({
      cls: "car-slider-value",
      text: formatMaxWidthLabel(this.plugin.settings.maxWidth),
    });

    // 3. Obsidian 风格滑块（80..1000 步长 20，最右 1020 表示「不限」）
    setting.addSlider((slider) => {
      sliderComp = slider;
      if (typeof slider.setInstant === "function") {
        slider.setInstant(true);
      }
      slider
        .setLimits(MIN_MAX_WIDTH, UNLIMITED_SLIDER_VALUE, MAX_WIDTH_STEP)
        .setValue(maxWidthToSliderValue(this.plugin.settings.maxWidth))
        .onChange(async (val) => {
          this.plugin.settings.maxWidth = sliderValueToMaxWidth(val);
          refreshControls();
          await this.plugin.saveSettings();
        });
      // 拖动过程中实时刷新数值显示（即使尚未松手）
      if (slider.sliderEl) {
        slider.sliderEl.addEventListener("input", () => {
          const liveVal = sliderValueToMaxWidth(slider.sliderEl.value);
          if (valueEl) valueEl.setText(formatMaxWidthLabel(liveVal));
          if (resetBtn) {
            resetBtn.extraSettingsEl.toggleClass(
              "is-disabled",
              liveVal === DEFAULT_MAX_WIDTH
            );
          }
        });
      }
    });

    refreshControls();
  }
}
