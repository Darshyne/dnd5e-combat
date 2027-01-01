/** §884: the marks of two legendary actions of the same creature, on the client that used them (runtime/turn/legendary-refund.mjs). */
import { afterAll, beforeAll, describe, it, expect, vi } from "vitest";

const TURN = "flags.dnd5e-combat.legendaryTurn", SPENT = "system.resources.legact.spent";
class ForcedDeletion {}

/** A creature whose fields are kept by path. */
function creature(name) {
  const doc = { name, data: { [SPENT]: 0 } };
  doc.update = async changes => {
    for ( const [path, value] of Object.entries(changes) ) value instanceof ForcedDeletion ? delete doc.data[path] : (doc.data[path] = value);
  };
  return doc;
}

let takeLegendary, refundLegendary, legendaryGivenBack, legendaryOrder;
beforeAll(async () => {
  vi.stubGlobal("foundry", { utils: { getProperty: (doc, path) => doc.data[path], deepClone: v => structuredClone(v) },
    data: { operators: { ForcedDeletion } } });
  vi.doMock("../module/scripts/runtime/shared.mjs", () => ({ log: () => {} }));
  ({ takeLegendary, refundLegendary, legendaryGivenBack, legendaryOrder } = await import("../module/scripts/runtime/turn/legendary-refund.mjs"));
});
afterAll(() => { vi.unstubAllGlobals(); vi.doUnmock("../module/scripts/runtime/shared.mjs"); });

describe("two legendary actions of one creature, the second forced while the first is aimed", () => {
  it("giving up the first leaves the second's mark and cost; giving up both leaves nothing", async () => {
    const lich = creature("Lich");
    await takeLegendary(lich, { id: "a" }, { [TURN]: "1:2", [SPENT]: 1 });
    await takeLegendary(lich, { id: "b" }, { [TURN]: "1:2", [SPENT]: 2 });
    await refundLegendary({ id: "a" });
    expect(lich.data).toEqual({ [TURN]: "1:2", [SPENT]: 1 });
    await refundLegendary({ id: "b" });
    expect(lich.data).toEqual({ [SPENT]: 0 });
  });
  it("opposite: another creature's later action keeps nothing of the one given up", async () => {
    const lich = creature("Lich"), dragon = creature("Dragon");
    await takeLegendary(lich, { id: "c" }, { [TURN]: "1:3", [SPENT]: 1 });
    await takeLegendary(dragon, { id: "d" }, { [TURN]: "1:3", [SPENT]: 1 });
    await refundLegendary({ id: "c" });
    expect(lich.data).toEqual({ [SPENT]: 0 });
    expect(dragon.data).toEqual({ [TURN]: "1:3", [SPENT]: 1 });
  });
});

describe("#549: what became of the legendary actions a creature took since a given moment, for the question that chose one", () => {
  it("given back once the marks are back, not before; another creature's refund is not its own", async () => {
    const lich = creature("Lich"), dragon = creature("Dragon");
    const since = legendaryOrder();
    expect(legendaryGivenBack(lich, since)).toBe(false);
    await takeLegendary(lich, { id: "e" }, { [TURN]: "1:4", [SPENT]: 1 });
    await takeLegendary(dragon, { id: "f" }, { [TURN]: "1:4", [SPENT]: 1 });
    expect(legendaryGivenBack(lich, since)).toBe(false);
    const refund = refundLegendary({ id: "e" });
    expect(legendaryGivenBack(lich, since)).toBe(false);   // the creature does not have its action again yet
    await refund;
    expect(lich.data).toEqual({ [SPENT]: 0 });
    expect(legendaryGivenBack(lich, since)).toBe(true);
    expect(legendaryGivenBack(dragon, since)).toBe(false);
    expect(legendaryGivenBack(lich, legendaryOrder())).toBe(false);   // an older refund says nothing of an action taken after it
  });

  it("a second action forced by hand and given up leaves the first taken; both given up: given back", async () => {
    const lich = creature("Lich");
    const since = legendaryOrder();
    await takeLegendary(lich, { id: "g" }, { [TURN]: "1:5", [SPENT]: 1 });
    await takeLegendary(lich, { id: "h" }, { [TURN]: "1:5", [SPENT]: 2 });
    await refundLegendary({ id: "h" });
    expect(legendaryGivenBack(lich, since)).toBe(false);
    await refundLegendary({ id: "g" });
    expect(legendaryGivenBack(lich, since)).toBe(true);
  });

  it("an action taken before, still open and given up now, says nothing of the one taken since", async () => {
    const lich = creature("Lich");
    await takeLegendary(lich, { id: "i" }, { [TURN]: "1:6", [SPENT]: 1 });
    const since = legendaryOrder();
    await takeLegendary(lich, { id: "j" }, { [TURN]: "1:7", [SPENT]: 2 });
    await refundLegendary({ id: "i" });
    expect(legendaryGivenBack(lich, since)).toBe(false);
  });
});
