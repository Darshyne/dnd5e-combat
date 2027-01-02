/**
 * The engine's sources hold no control character: a regular expression written `\b` (word boundary) and saved as the
 * character U+0008 still parses, and then matches nothing — the cantrip step of a weapon charged by a spell was never read
 * that way (runtime/engine/triggers.mjs, `@scaling`).
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { allFiles } from "./source-scan.mjs";

const ROOT = fileURLToPath(new URL("../module/scripts/", import.meta.url));
// Tab, line feed and carriage return are the only ones a source file needs.
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

describe("source characters", () => {
  it("no file under module/scripts holds a control character", () => {
    const found = allFiles().flatMap(file => readFileSync(ROOT + file, "utf8").split("\n")
      .map((text, index) => (CONTROL.test(text) ? `${file}:${index + 1}` : null)).filter(Boolean));
    expect(found).toEqual([]);
  });
});
