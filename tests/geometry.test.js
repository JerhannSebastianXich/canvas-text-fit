"use strict";

let passed = 0;
function assertEqual(actual, expected, msg) {
  if (actual !== expected) {
    throw new Error(`Assertion failed: ${msg}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
  }
  passed++;
}

function assertDeepEqual(actual, expected, msg) {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) {
    throw new Error(`Assertion failed: ${msg}\n  expected: ${b}\n  actual:   ${a}`);
  }
  passed++;
}

// ---------- maxWidth 归一化与滑块映射 ----------
assertEqual(normalizeMaxWidth(400), 400, "default 400");
assertEqual(normalizeMaxWidth(80), 80, "min 80");
assertEqual(normalizeMaxWidth(1000), 1000, "max 1000");
assertEqual(normalizeMaxWidth(1020), null, "1020 -> unlimited");
assertEqual(normalizeMaxWidth(null), null, "null -> unlimited");
assertEqual(normalizeMaxWidth(0), null, "0 -> unlimited");
assertEqual(normalizeMaxWidth("unlimited"), null, "'unlimited' -> null");
assertEqual(normalizeMaxWidth(40), 80, "below min clamps to 80");
assertEqual(normalizeMaxWidth(411), 420, "step snapping 411 -> 420");
assertEqual(normalizeMaxWidth(409), 400, "step snapping 409 -> 400");
assertEqual(normalizeMaxWidth(NaN), 400, "NaN falls back to default 400");

assertEqual(maxWidthToSliderValue(null), 1020, "unlimited maps to 1020");
assertEqual(maxWidthToSliderValue(400), 400, "400 maps to 400");
assertEqual(sliderValueToMaxWidth(1020), null, "slider 1020 maps to null");
assertEqual(sliderValueToMaxWidth(80), 80, "slider 80 maps to 80");
assertEqual(sliderValueToMaxWidth(1000), 1000, "slider 1000 maps to 1000");
assertEqual(formatMaxWidthLabel(null), "不限", "label for null");
assertEqual(formatMaxWidthLabel(400), "400", "label for 400");

// ---------- 宽度计算（无硬性最小宽度、上限截断与不限模式） ----------
const emptyW = computeTargetWidth({
  naturalContentWidth: 0,
  paddingX: 24,
  borderX: 2,
  maxWidth: 400,
  isEmpty: true,
});
assertDeepEqual(
  emptyW,
  { width: 30, rawWidth: 30, overflowX: false },
  "empty card stays compact (4 + 24 + 2 = 30)"
);

const singleCharW = computeTargetWidth({
  naturalContentWidth: 16,
  paddingX: 24,
  borderX: 2,
  maxWidth: 400,
  isEmpty: false,
});
assertDeepEqual(
  singleCharW,
  { width: 43, rawWidth: 43, overflowX: false },
  "single CJK char stays narrower than 44 without hard min-width"
);

const cappedW = computeTargetWidth({
  naturalContentWidth: 600,
  paddingX: 24,
  borderX: 2,
  maxWidth: 400,
  isEmpty: false,
});
assertDeepEqual(
  cappedW,
  { width: 400, rawWidth: 627, overflowX: true },
  "over-wide content caps at 400 and flags overflowX"
);

const unlimitedW = computeTargetWidth({
  naturalContentWidth: 1200,
  paddingX: 24,
  borderX: 2,
  maxWidth: null,
  isEmpty: false,
});
assertDeepEqual(
  unlimitedW,
  { width: 1227, rawWidth: 1227, overflowX: false },
  "unlimited mode expands freely"
);

const subpixelW = computeTargetWidth({
  naturalContentWidth: 100.2,
  paddingX: 24,
  borderX: 2,
  maxWidth: 400,
  isEmpty: false,
});
assertEqual(subpixelW.width, 128, "subpixel width rounds up deterministically with epsilon=1");

// ---------- 高度计算（保底 44px） ----------
assertEqual(
  computeTargetHeight({ contentHeight: 0, paddingY: 20, borderY: 0 }),
  44,
  "empty card respects min height 44"
);
assertEqual(
  computeTargetHeight({ contentHeight: 24, paddingY: 20, borderY: 0 }),
  44,
  "single line 16px*1.5 + 20px padding equals 44 exactly"
);
assertEqual(
  computeTargetHeight({ contentHeight: 24, paddingY: 20, borderY: 2 }),
  46,
  "single line includes borderY cleanly"
);
assertEqual(
  computeTargetHeight({ contentHeight: 72, paddingY: 20, borderY: 2, extraScrollbarHeight: 10 }),
  104,
  "multiline with scrollbar height"
);

// ---------- 双击锚点计算（左边缘垂直居中） ----------
assertDeepEqual(
  computeNewCardAnchor({ clickX: 200, clickY: 300, width: 30, height: 46, paddingLeft: 12 }),
  { x: 188, y: 277, width: 30, height: 46 },
  "new card anchors left edge vertically centered at double-click point"
);

// ---------- 尺寸相等判定 ----------
assertEqual(sizeEquals({ width: 100, height: 44 }, { width: 100.2, height: 44.1 }), true, "sub-half-pixel equal");
assertEqual(sizeEquals({ width: 100, height: 44 }, { width: 101, height: 44 }), false, "1px diff not equal");

// ---------- 节点类型识别 ----------
assertEqual(isTextNode({ getData: () => ({ type: "text" }), text: "hi" }), true, "text node via getData");
assertEqual(isTextNode({ getData: () => ({ type: "file" }), text: "hi" }), false, "file node excluded");
assertEqual(isTextNode({ getData: () => ({ type: "link" }), url: "https://example.com" }), false, "link node excluded");
assertEqual(isTextNode({ getData: () => ({ type: "group" }) }), false, "group node excluded");
assertEqual(isTextNode({ unknownData: { type: "text" }, text: "" }), true, "empty text node via unknownData");
assertEqual(isTextNode({ unknownData: { type: "file" }, file: "a.md" }), false, "file node via unknownData excluded");
assertEqual(isTextNode(null), false, "null node excluded");

print(`All ${passed} assertions passed.`);
