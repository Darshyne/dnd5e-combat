import { describe, it, expect } from "vitest";
import { diagonalMetric, reachRows, rowsOutline } from "../module/scripts/core/range-shape.mjs";

describe("range outline", () => {
  it("counts diagonals according to the scene rule", () => {
    expect(diagonalMetric("EQUIDISTANT")(3, 2)).toBe(3);
    expect(diagonalMetric("RECTILINEAR")(1, 1)).toBe(2);
    expect(diagonalMetric("ALTERNATING_1")(2, 1)).toBe(2);
    expect(diagonalMetric("ALTERNATING_2")(2, 1)).toBe(3);
    expect(diagonalMetric("APPROXIMATE")(2, 2)).toBe(3);
    expect(diagonalMetric("EXACT")(1, 1)).toBe(1);
  });

  it("forms a square for equidistant diagonals and a rectilinear cross", () => {
    const footprint = { i: 5, j: 5, w: 1, h: 1 };
    expect(reachRows(footprint, 1, "EQUIDISTANT").map(row => [row.j0, row.j1])).toEqual([[4, 6], [4, 6], [4, 6]]);
    expect(reachRows(footprint, 1, "RECTILINEAR").map(row => [row.j0, row.j1])).toEqual([[5, 5], [4, 6], [5, 5]]);
  });

  it("forms the 5-10-5 octagon and respects the footprint", () => {
    expect(reachRows({ i: 0, j: 0, w: 1, h: 1 }, 2, "ALTERNATING_1").map(row => row.j1 - row.j0 + 1))
      .toEqual([3, 5, 5, 5, 3]);
    expect(reachRows({ i: 3, j: 4, w: 2, h: 3 }, 1, "RECTILINEAR")).toEqual([
      { i: 2, j0: 4, j1: 5 },
      { i: 3, j0: 3, j1: 6 },
      { i: 4, j0: 3, j1: 6 },
      { i: 5, j0: 3, j1: 6 },
      { i: 6, j0: 4, j1: 5 }
    ]);
  });

  it("draws a closed outline in pixels", () => {
    const rows = reachRows({ i: 5, j: 5, w: 1, h: 1 }, 1, "EQUIDISTANT");
    const points = rowsOutline(rows, { w: 10, h: 20 }, { x: 100, y: 200 });
    expect(points.slice(0, 2)).toEqual(points.slice(-2));
    expect(points).toContain(170);
    expect(points).toContain(280);
  });
});
