import { describe, it, expect } from "vitest";
import { buildSettingsExport, planSettingsImport } from "../module/scripts/core/settings-transfer.mjs";

const spec = (value, extra={}) => ({ kind: typeof value === "boolean" ? "Boolean" : typeof value === "number" ? "Number" : "String",
  default: value, value, ...extra });
const current = new Map([
  ["dnd5e-combat", new Map([
    ["cover", spec(true)],
    ["mode", spec("a", { choices: { a: "A", b: "B" } })],
    ["seconds", spec(20, { range: { min: 5, max: 60 } })],
    ["windowed", { ...spec(true), value: false }]
  ])]
]);

describe("settings export / import (issue #176)", () => {
  it("exports only values that differ from their default", () => {
    const file = buildSettingsExport([{ namespace: "dnd5e-combat", version: "0.297.0", settings: current.get("dnd5e-combat") }]);
    expect(file.modules["dnd5e-combat"].settings).toEqual({ windowed: false });
  });

  it("plans changes, resets omitted settings and lists skipped entries", () => {
    const file = { format: "das-settings", formatVersion: 1, scope: "world", modules: {
      "dnd5e-combat": { version: "0.297.0", settings: { cover: true, mode: "b", seconds: 90, removed: 1 } },
      "darsh-missing": { version: "1.0.0", settings: { x: 1 } }
    } };
    const plan = planSettingsImport(file, current);
    expect(plan).toMatchObject({ ok: true, unchanged: 1, unknown: ["dnd5e-combat.removed"], invalid: ["dnd5e-combat.seconds"],
      modules: ["dnd5e-combat"], missingModules: ["darsh-missing"] });
    expect(plan.changes).toEqual([
      { id: "dnd5e-combat.mode", namespace: "dnd5e-combat", key: "mode", from: "a", to: "b" },
      { id: "dnd5e-combat.windowed", namespace: "dnd5e-combat", key: "windowed", from: false, to: true, reset: true }
    ]);
  });

  it("rejects another file format, and a file of another scope", () => {
    expect(planSettingsImport({ modules: {} }, current)).toEqual({ ok: false, error: "format" });
    const table = { format: "das-settings", formatVersion: 1, scope: "world", modules: {} };
    expect(planSettingsImport(table, current, undefined, "client")).toEqual({ ok: false, error: "scope" });
  });
});
