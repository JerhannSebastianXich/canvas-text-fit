"use strict";

const DEFAULT_MAX_WIDTH = 400;
const MIN_MAX_WIDTH = 80;
const MAX_MAX_WIDTH = 1000;
const MAX_WIDTH_STEP = 20;
const UNLIMITED_SLIDER_VALUE = MAX_MAX_WIDTH + MAX_WIDTH_STEP; // 1020 -> 不限

const MIN_CARD_HEIGHT = 44;
const PADDING_X_TOTAL = 24; // left 12 + right 12
const PADDING_Y_TOTAL = 20; // top 10 + bottom 10
const PADDING_LEFT = 12;
const PADDING_RIGHT = 12;
const PADDING_TOP = 10;
const PADDING_BOTTOM = 10;

// 极小的亚像素防裁切余量，编辑态与阅读态严格共用同一数值，确保普通文字切换时宽度不动
const SUBPIXEL_EPSILON = 1;
const EMPTY_CARET_CONTENT_WIDTH = 4;

const DEFAULT_SETTINGS = Object.freeze({
  maxWidth: DEFAULT_MAX_WIDTH, // number (80..1000) | null (不限)
});

const ATTR_TEXT_NODE = "data-car-text";
const ATTR_MANUAL = "data-car-manual";
const ATTR_OVERFLOW_X = "data-car-overflow-x";

const CLS_MEASURE_WIDTH = "car-measure-width";
const CLS_MEASURE_HEIGHT = "car-measure-height";
const CLS_EXIT_SETTLING = "car-exit-settling";

const DBLCLICK_TTL_MS = 120;
const EXIT_SETTLE_MAX_MS = 1500;
