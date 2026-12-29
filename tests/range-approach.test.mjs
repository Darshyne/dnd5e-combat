import { describe, it, expect, vi, beforeEach } from "vitest";

const state = vi.hoisted(() => ({ planPath: vi.fn() }));

vi.mock("../module/scripts/adapter/movement/movement.mjs", async importOriginal => ({
  ...(await importOriginal()),
  planPath: (...args) => state.planPath(...args)
}));
vi.mock("../module/scripts/adapter/turn/turn.mjs", async importOriginal => ({
  ...(await importOriginal()),
  distanceBetween: (_a, b) => ({ value: b.gap * 5 }),
  rangeOf: () => ({ value: 5, long: 15, units: "ft" })
}));
vi.mock("../module/scripts/adapter/movement/units.mjs", async importOriginal => ({
  ...(await importOriginal()),
  lengthIn: value => value
}));
vi.mock("../module/scripts/adapter/vision/vision.mjs", async importOriginal => ({
  ...(await importOriginal()),
  hasLineOfSight: () => true
}));
vi.mock("../module/scripts/adapter/summons/pilot.mjs", async importOriginal => ({
  ...(await importOriginal()),
  pilotOfActor: () => null,
  pilotOf: () => null
}));
vi.mock("../module/scripts/adapter/vision/plane.mjs", async importOriginal => ({
  ...(await importOriginal()),
  samePlane: () => true
}));
vi.mock("../module/scripts/adapter/engine/facts.mjs", async importOriginal => ({
  ...(await importOriginal()),
  enclosureBetween: () => null
}));
vi.mock("../module/scripts/adapter/content/content.mjs", async importOriginal => ({
  ...(await importOriginal()),
  identifierOf: () => ({ id: "fire-bolt" })
}));
vi.mock("../module/scripts/adapter/turn/basics.mjs", async importOriginal => ({
  ...(await importOriginal()),
  basicActionOf: () => null
}));
vi.mock("../module/scripts/core/movement/space.mjs", async importOriginal => ({
  ...(await importOriginal()),
  verticalGap: () => 0,
  verticalExtent: () => ({})
}));

const { rangedApproachPlan } = await import("../module/scripts/runtime/engine/actions.mjs");

const scene = { grid: { distance: 5, units: "ft" } };
const token = { object: {}, isOwner: true, actor: null, parent: scene, _source: { x: 0, y: 0, width: 1, height: 1 } };
const target = { parent: scene, actor: null, _source: { x: 100, y: 0, width: 1, height: 1 }, gap: 20 };
const activity = { type: "spell", actor: null, item: { name: "Fire Bolt" } };

beforeEach(() => {
  state.planPath.mockReset();
  globalThis.canvas = { scene };
  globalThis.game = { settings: { get: () => true } };
});

describe("approach within range of a distant action", () => {
  it("chooses normal range first", () => {
    const plan = { arrives: true, waypoints: [{ x: 5, y: 0 }] };
    state.planPath.mockReturnValue(plan);

    expect(rangedApproachPlan(token, target, activity)).toEqual({ plan, reach: 1, long: false });
    expect(state.planPath).toHaveBeenCalledTimes(1);
    expect(state.planPath.mock.calls[0][1]).toMatchObject({ target, reachCells: 1, seeing: true });
  });

  it("falls back to long range when normal range exceeds the budget", () => {
    const plan = { arrives: true, waypoints: [{ x: 10, y: 0 }] };
    state.planPath.mockImplementation((_token, to) => (to.reachCells === 3 ? plan : null));

    expect(rangedApproachPlan(token, target, activity)).toEqual({ plan, reach: 3, long: true });
    expect(state.planPath.mock.calls.map(([, to]) => to.reachCells)).toEqual([1, 3]);
  });

  it("offers nothing if neither path gets in range this turn", () => {
    state.planPath.mockReturnValue(null);

    expect(rangedApproachPlan(token, target, activity)).toBeNull();
    expect(state.planPath.mock.calls.map(([, to]) => to.reachCells)).toEqual([1, 3]);
  });

  it("does not plan movement when the target is already at normal range", () => {
    state.planPath.mockReturnValue(null);

    expect(rangedApproachPlan(token, { ...target, gap: 1 }, activity)).toBeNull();
    expect(state.planPath).not.toHaveBeenCalled();
  });
});
