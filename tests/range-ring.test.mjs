import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";

vi.mock("../module/scripts/adapter/turn/turn.mjs", () => ({
  committedPosition: token => token._source, combatantFor: () => null
}));
vi.mock("../module/scripts/runtime/engine/actions.mjs", () => ({ reachCells: activity => activity.reach }));
import { showRange, clearRange, rangeShapeOf, rangeShown, onRangeTokenUpdate } from "../module/scripts/ui/range-ring.mjs";

let token, graphics, settings;
beforeEach(() => {
  settings = { rangeDisplay: true, rangeDisplayOutOfCombat: true, rangeShape: "grid" };
  vi.stubGlobal("game", { settings: { get: (_ns, key) => settings[key] }, user: { color: "#ff0000" } });
  vi.stubGlobal("foundry", { utils: { Color: { from: () => 0xff0000 } } });
  vi.stubGlobal("PIXI", { Graphics: class {
    constructor() { graphics = this; }
    lineStyle = vi.fn().mockReturnThis();
    beginFill = vi.fn().mockReturnThis();
    endFill = vi.fn().mockReturnThis();
    drawCircle = vi.fn();
    destroy() { this.destroyed = true; }
  } });
  const scene = { grid: { size: 100, sizeX: 100, sizeY: 100, isSquare: true } };
  vi.stubGlobal("canvas", { ready: true, scene, controls: { addChild: vi.fn() } });
  token = { uuid: "Token.test", parent: scene, object: {}, _source: { x: 100, y: 200, width: 1, height: 1 } };
});
afterEach(() => { clearRange(); vi.unstubAllGlobals(); });

describe("action range preview", () => {
  it("uses a circle even when an old grid-shape setting is stored", () => {
    expect(rangeShapeOf(token, 6)).toEqual({ x: 150, y: 250, radius: 650 });
  });
  it("draws casting range, not the spell's cone, and preserves long range", () => {
    const activity = { uuid: "Activity.test", reach: { normal: 6, long: 12 },
      target: { template: { type: "cone", size: 15 } } };
    showRange(token, activity);
    expect(graphics.drawCircle.mock.calls).toEqual([[150, 250, 1250], [150, 250, 650]]);
    expect(rangeShown().activity).toBe(activity);
    token._source.x = 200;
    onRangeTokenUpdate(token, { x: 200 });
    expect(graphics.drawCircle).toHaveBeenLastCalledWith(250, 250, 650);
    clearRange();
    expect(rangeShown()).toBeNull();
  });
  it("respects display settings and clears actions without casting range", () => {
    const activity = { uuid: "Activity.test", reach: { normal: 6, long: 6 } };
    showRange(token, activity);
    settings.rangeDisplay = false;
    showRange(token, activity);
    expect(rangeShown()).toBeNull();
    settings.rangeDisplay = true;
    settings.rangeDisplayOutOfCombat = false;
    showRange(token, activity);
    expect(rangeShown()).toBeNull();
    settings.rangeDisplayOutOfCombat = true;
    showRange(token, { uuid: "Activity.self", reach: null });
    expect(rangeShown()).toBeNull();
  });
});
