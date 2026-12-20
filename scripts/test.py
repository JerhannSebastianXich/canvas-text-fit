#!/usr/bin/env python3
"""Run unit tests and syntax check on the bundled Obsidian plugin using macOS JavaScriptCore."""

import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
JSC = "/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc"
MAIN_JS = ROOT / "main.js"
TEST_JS = ROOT / "tests" / "geometry.test.js"

# Minimal CommonJS + Obsidian shim so main.js can be parsed and loaded in jsc
SYNTAX_HARNESS = r"""
const __exports = {};
const module = { exports: __exports };
const exports = __exports;
function require(id) {
  if (id === "obsidian") {
    return {
      Plugin: class Plugin {},
      PluginSettingTab: class PluginSettingTab {},
      Setting: class Setting {},
    };
  }
  if (id === "@codemirror/view") {
    return {
      EditorView: {
        updateListener: { of: (fn) => fn },
      },
    };
  }
  throw new Error("Unexpected require: " + id);
}
"""


def run_jsc(script: str, label: str) -> None:
    with tempfile.NamedTemporaryFile("w", suffix=".js", encoding="utf-8", delete=True) as tmp:
        tmp.write(script)
        tmp.flush()
        proc = subprocess.run([JSC, tmp.name], capture_output=True, text=True)
        if proc.stdout:
            print(proc.stdout.rstrip())
        if proc.stderr:
            print(proc.stderr.rstrip())
        if proc.returncode != 0:
            raise SystemExit(f"[FAIL] {label} exited with {proc.returncode}")
        print(f"[PASS] {label}")


def main() -> None:
    bundle = MAIN_JS.read_text(encoding="utf-8")
    tests = TEST_JS.read_text(encoding="utf-8")

    # 1. Load & verify bundled main.js executes cleanly and exports a Plugin subclass
    smoke_script = (
        SYNTAX_HARNESS
        + "\n"
        + bundle
        + "\n"
        + """
if (typeof module.exports !== "function") {
  throw new Error("main.js must export Plugin class");
}
if (typeof module.exports.prototype.onload !== "function") {
  throw new Error("Plugin must implement onload()");
}
if (typeof module.exports.prototype.onunload !== "function") {
  throw new Error("Plugin must implement onunload()");
}
print("Plugin export smoke check OK");
"""
    )
    run_jsc(smoke_script, "Bundle load & smoke check")

    # 2. Run unit tests against pure source modules + controller logic
    unit_sources = [
        ROOT / "src" / "constants.js",
        ROOT / "src" / "geometry.js",
        ROOT / "src" / "canvas-utils.js",
    ]
    unit_script = "\n".join(p.read_text(encoding="utf-8") for p in unit_sources) + "\n" + tests
    run_jsc(unit_script, "Unit tests")


if __name__ == "__main__":
    main()
