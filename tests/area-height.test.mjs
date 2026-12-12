import { describe, it, expect } from "vitest";
import { bandLine, sphereLine, coneLine, heightLabel, labelShown } from "../module/scripts/core/areas/area-height.mjs";

// Issue #416, step H1 (draft rows AOE-H06 to AOE-H10): the text of an area's height label. Heights in the scene's units.
// The rule's cone is as wide as it is far: full angle 2 × atan(1/2), computed here rather than copied.
const ANGLE = 2 * Math.atan(0.5) * (180 / Math.PI);

describe("area height labels — the band (issue #416)", () => {
  it("a Cylinder's band gives its bottom and top (Moonbeam, 0 to 40 ft)", () => {
    expect(bandLine({ bottom: 0, top: 40 })).toEqual({ key: "Band", data: { bottom: 0, top: 40 } });
  });
  it("heights are counted from the floor of the level shown (a level based at 30 ft)", () => {
    expect(bandLine({ bottom: 30, top: 45 }, 30)).toEqual({ key: "Band", data: { bottom: 0, top: 15 } });
  });
  it("metres are kept as they are, rounded to the hundredth", () => {
    expect(bandLine({ bottom: 0, top: 4.5 })).toEqual({ key: "Band", data: { bottom: 0, top: 4.5 } });
    expect(bandLine({ bottom: 1 / 3, top: 2 })).toEqual({ key: "Band", data: { bottom: 0.33, top: 2 } });
  });
  it("an area with no height band says it has no height limit", () => {
    expect(bandLine({ bottom: -Infinity, top: Infinity })).toEqual({ key: "NoLimit", data: {} });
    expect(bandLine({ bottom: null, top: null })).toEqual({ key: "NoLimit", data: {} });
    expect(bandLine()).toEqual({ key: "NoLimit", data: {} });
  });
  it("a band open on one side gives the other end only", () => {
    expect(bandLine({ bottom: 10, top: Infinity })).toEqual({ key: "From", data: { bottom: 10 } });
    expect(bandLine({ bottom: -Infinity, top: 20 })).toEqual({ key: "UpTo", data: { top: 20 } });
  });
});

describe("area height labels — the true shapes (issue #416)", () => {
  it("a Sphere gives its bottom and top at its centre (Fireball centred at 0 ft: -20 to +20 ft)", () => {
    expect(sphereLine({ centre: 0, radius: 20 })).toEqual({ key: "Sphere", data: { bottom: -20, top: 20 } });
  });
  it("a Cone gives its point and the band at its far end (Burning Hands from the ground: 2.5 ft, -5 to +10 ft)", () => {
    expect(coneLine({ point: 2.5, length: 15, angle: ANGLE })).toEqual({ key: "Cone", data: { point: 2.5, bottom: -5, top: 10 } });
  });
  it("the true shape wins over the band; without one, the band is used", () => {
    const band = { bottom: -20, top: 20 };
    expect(heightLabel({ name: "Fireball", band, sphere: { centre: 0, radius: 20 } }).lines).toEqual([{ key: "Sphere", data: { bottom: -20, top: 20 } }]);
    expect(heightLabel({ name: "Moonbeam", band: { bottom: 0, top: 40 } }).lines).toEqual([{ key: "Band", data: { bottom: 0, top: 40 } }]);
    expect(heightLabel({ name: "Cone", band, cone: { point: 2.5, length: 0, angle: ANGLE } }).lines[0].key).toBe("Band");
  });
  it("the level's floor applies to the true shapes too", () => {
    expect(heightLabel({ name: "Fireball", sphere: { centre: 35, radius: 20 } }, 30).lines[0].data).toEqual({ bottom: -15, top: 25 });
  });
  it("a hidden area's label says so; the name is kept as given (empty when the player may not read it)", () => {
    const label = heightLabel({ name: "", band: { bottom: 0, top: 10 }, hidden: true });
    expect(label.name).toBe("");
    expect(label.lines.map(l => l.key)).toEqual(["Band", "Hidden"]);
  });
});

describe("area height labels — who sees one (issue #416)", () => {
  const area = { fromActivity: true, drawn: true, hidden: false, inSight: true };
  it("only areas placed from an activity, never the GM's own regions", () => {
    expect(labelShown(area, true)).toBe(true);
    expect(labelShown({ ...area, fromActivity: false }, true)).toBe(false);
    expect(labelShown({ ...area, fromActivity: false }, false)).toBe(false);
  });
  it("an area Foundry does not draw for this user gets no label", () => {
    expect(labelShown({ ...area, drawn: false }, false)).toBe(false);
    expect(labelShown({ ...area, drawn: false }, true)).toBe(false);
  });
  it("a player never gets a hidden area, nor one whose label point is out of sight; the GM does", () => {
    expect(labelShown({ ...area, hidden: true }, false)).toBe(false);
    expect(labelShown({ ...area, inSight: false }, false)).toBe(false);
    expect(labelShown({ ...area, hidden: true, inSight: false }, true)).toBe(true);
  });
});
