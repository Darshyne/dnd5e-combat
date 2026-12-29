import { describe, it, expect, vi, beforeEach } from "vitest";

const state = vi.hoisted(() => ({
  clearPathTo: vi.fn(),
  planPath: vi.fn()
}));

vi.mock("../module/scripts/adapter/attack/cover.mjs", async importOriginal => ({
  ...(await importOriginal()),
  clearPathTo: (...args) => state.clearPathTo(...args)
}));
vi.mock("../module/scripts/adapter/movement/movement.mjs", async importOriginal => ({
  ...(await importOriginal()),
  cellUnder: () => ({ i: 10, j: 10 }),
  planPath: (...args) => state.planPath(...args),
  sizeOf: () => ({ w: 1, h: 1 })
}));
vi.mock("../module/scripts/adapter/turn/turn.mjs", async importOriginal => ({
  ...(await importOriginal()),
  committedPosition: () => ({ x: 0, y: 0, width: 1, height: 1, level: 0 })
}));
vi.mock("../module/scripts/adapter/areas/self-area.mjs", async importOriginal => ({
  ...(await importOriginal()),
  rangedAreaOf: () => null,
  rangedCenter: shape => shape.type === "rectangle"
    ? { x: shape.x + (shape.width / 2), y: shape.y + (shape.height / 2) }
    : { x: shape.x, y: shape.y },
  rangedTooFar: (area, shape, height=null, position=null) => {
    const point = shape.type === "rectangle"
      ? { x: shape.x + (shape.width / 2), y: shape.y + (shape.height / 2) }
      : { x: shape.x, y: shape.y };
    const from = position ? { x: position.x + 5, y: position.y + 5 } : { x: 5, y: 5 };
    const distance = Math.hypot(point.x - from.x, point.y - from.y) / 2;
    return (distance - 2.5) > area.range + 1e-6;
  }
}));
vi.mock("../module/scripts/runtime/engine/actions.mjs", () => ({ movementCap: () => 20 }));

const { rangePlacementPlan } = await import("../module/scripts/ui/range-placement.mjs");

const grid = {
  isSquare: true,
  size: 10,
  sizeX: 10,
  sizeY: 10,
  distance: 5,
  getTopLeftPoint: ({ i, j }) => ({ x: j * 10, y: i * 10 })
};
const token = {
  object: {},
  uuid: "Scene.test.Token.test",
  parent: { grid },
  _source: { x: 0, y: 0, width: 1, height: 1, level: 0 }
};
const area = { token, range: 5 };
const shape = { type: "circle", x: 100, y: 100 };

beforeEach(() => {
  state.clearPathTo.mockReset().mockReturnValue(true);
  state.planPath.mockReset().mockReturnValue({ arrives: true, waypoints: [{ x: 80, y: 100 }] });
});

describe("approach for an area placed on the ground", () => {
  it("finds reachable cells from which every shape is in range and clear", () => {
    const result = rangePlacementPlan(area, [shape]);

    expect(result).toMatchObject({ token, area, far: true, plan: { arrives: true } });
    expect(result.cells).toContainEqual({ i: 10, j: 9 });
    expect(state.clearPathTo).toHaveBeenCalledWith(token, { x: 100, y: 100 }, null, expect.objectContaining({ x: 90, y: 100 }));
    expect(state.planPath).toHaveBeenCalledWith(token, { cells: result.cells, level: 0 }, {
      maxCost: 20,
      throughDoors: true
    });
  });

  it("offers no path when all candidate cells are blocked", () => {
    state.clearPathTo.mockReturnValue(false);

    expect(rangePlacementPlan(area, [shape])).toBeNull();
    expect(state.planPath).not.toHaveBeenCalled();
  });

  it("does not seek an approach if the shape is already in range", () => {
    expect(rangePlacementPlan(area, [{ type: "circle", x: 10, y: 10 }])).toBeNull();
    expect(state.planPath).not.toHaveBeenCalled();
  });
});
