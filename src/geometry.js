"use strict";

/**
 * 将持久化设置归一化为合法的 maxWidth（null 表示不限，否则为 80..1000 且按 20 对齐）。
 */
function normalizeMaxWidth(raw) {
  if (raw === null || raw === undefined || raw === "unlimited" || raw === 0) {
    return null;
  }
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    return DEFAULT_MAX_WIDTH;
  }
  if (num > MAX_MAX_WIDTH) {
    return null;
  }
  const clamped = Math.max(MIN_MAX_WIDTH, Math.min(MAX_MAX_WIDTH, num));
  const snapped =
    Math.round((clamped - MIN_MAX_WIDTH) / MAX_WIDTH_STEP) * MAX_WIDTH_STEP +
    MIN_MAX_WIDTH;
  return Math.max(MIN_MAX_WIDTH, Math.min(MAX_MAX_WIDTH, snapped));
}

function maxWidthToSliderValue(maxWidth) {
  return maxWidth === null ? UNLIMITED_SLIDER_VALUE : normalizeMaxWidth(maxWidth);
}

function sliderValueToMaxWidth(sliderValue) {
  const num = Number(sliderValue);
  if (!Number.isFinite(num) || num >= UNLIMITED_SLIDER_VALUE) {
    return null;
  }
  return normalizeMaxWidth(num);
}

function formatMaxWidthLabel(maxWidth) {
  return maxWidth === null ? "不限" : String(normalizeMaxWidth(maxWidth));
}

/**
 * 由自然内容宽度、内边距、边框与最大宽度上限计算目标卡片总宽度（不设硬性最小宽度）。
 */
function computeTargetWidth({
  naturalContentWidth,
  paddingX = PADDING_X_TOTAL,
  borderX = 0,
  maxWidth = DEFAULT_MAX_WIDTH,
  isEmpty = false,
  epsilon = SUBPIXEL_EPSILON,
}) {
  const safeNatural = Number.isFinite(naturalContentWidth)
    ? Math.max(0, naturalContentWidth)
    : 0;
  const contentW = isEmpty
    ? Math.max(safeNatural, EMPTY_CARET_CONTENT_WIDTH)
    : safeNatural;
  const rawWidth = Math.ceil(contentW + paddingX + borderX + (isEmpty ? 0 : epsilon));
  const normalizedMax = normalizeMaxWidth(maxWidth);
  const targetWidth =
    normalizedMax === null ? rawWidth : Math.min(rawWidth, normalizedMax);
  const overflowX = normalizedMax !== null && rawWidth > normalizedMax;
  return {
    width: Math.max(1, targetWidth),
    rawWidth: Math.max(1, rawWidth),
    overflowX,
  };
}

/**
 * 由指定宽度下的内容高度、内边距与边框计算目标卡片总高度（保底 MIN_CARD_HEIGHT = 44）。
 */
function computeTargetHeight({
  contentHeight,
  paddingY = PADDING_Y_TOTAL,
  borderY = 0,
  minHeight = MIN_CARD_HEIGHT,
  extraScrollbarHeight = 0,
}) {
  const safeContent = Number.isFinite(contentHeight) ? Math.max(0, contentHeight) : 0;
  const rawHeight = Math.ceil(
    safeContent + paddingY + borderY + Math.max(0, extraScrollbarHeight)
  );
  return Math.max(minHeight, rawHeight);
}

/**
 * 双击空白处新建空卡片时，以双击点为卡片左边缘垂直居中锚定。
 */
function computeNewCardAnchor({
  clickX,
  clickY,
  width,
  height,
  paddingLeft = PADDING_LEFT,
}) {
  return {
    x: clickX - paddingLeft,
    y: clickY - height / 2,
    width,
    height,
  };
}

function sizeEquals(a, b) {
  if (!a || !b) return false;
  return (
    Math.abs(a.width - b.width) < 0.5 &&
    Math.abs(a.height - b.height) < 0.5
  );
}
