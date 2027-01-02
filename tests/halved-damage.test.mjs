import { describe, expect, it } from "vitest";
import { halvedDamage, validateHalvesDamageWith, withShares } from "../module/scripts/core/damage/halved-damage.mjs";
import { undoPlan } from "../module/scripts/core/engine/action.mjs";
import { CONTENT } from "../module/scripts/content/index.mjs";
import { validateEntry } from "../module/scripts/core/content/content.mjs";

const d = (type, value) => ({ type, value });

describe("halvesDamageWith: the damage taken is halved, round down on the whole", () => {
  it("15 damage: 7, one point lost; an even amount is cut in two", () => {
    expect(halvedDamage([d("slashing", 15)], 15)).toEqual({ amount: 7, values: [7] });
    expect(halvedDamage([d("fire", 20)], 20)).toEqual({ amount: 10, values: [10] });
  });
  it("several types: rounded once, and the parts add up to the half", () => {
    const r = halvedDamage([d("slashing", 7), d("fire", 5), d("cold", 3)], 15);
    expect(r.amount).toBe(7);
    expect(r.values.reduce((a, b) => a + b, 0)).toBe(7);
    expect(halvedDamage([d("slashing", 7), d("fire", 5)], 12)).toEqual({ amount: 6, values: [4, 2] });
  });
  it("a half already left by a save (7.5) counts as the damage it deals", () => {
    expect(halvedDamage([d("fire", 7.5)], 7)).toEqual({ amount: 3, values: [3] });
  });
  it("a single point: nothing is taken", () => {
    expect(halvedDamage([d("fire", 1)], 1)).toEqual({ amount: 0, values: [0] });
  });
  it("an amount without a type is damage; healing, Temporary Hit Points and a maximum are not halved", () => {
    expect(halvedDamage([{ value: 9 }], 9)).toEqual({ amount: 4, values: [4] });
    expect(halvedDamage([d("fire", 10), d("temphp", 6)], 10)).toEqual({ amount: 5, values: [5, 6] });
    expect(halvedDamage([d("fire", 10), d("healing", -4)], 6)).toEqual({ amount: 1, values: [5, -4] });
  });
  it("no damage: nothing to halve", () => {
    expect(halvedDamage([d("healing", -8)], -8)).toBeNull();
    expect(halvedDamage([d("fire", 0)], 0)).toBeNull();
  });
});

describe("undo: what the share took comes back with the rest", () => {
  const entry = (actor, from, to, failures) => ({ at: "applyDamage", actor, before: { value: from, temp: 0, ...(failures ? { failures: 0 } : {}) }, after: { value: to, temp: 0, ...(failures ? { failures } : {}) } });
  const restored = (log, shares) => Object.fromEntries(withShares(undoPlan({ log }).hp, shares).map(h => [h.actor, h.restore.value]));
  const share = (value, more={}) => ({ actor: "target", restore: { value, temp: 0 }, failures: 0, ...more });
  it("a creature that only took the share", () => {
    expect(restored([entry("cloaker", 91, 84)], [share(60)])).toEqual({ cloaker: 91, target: 60 });
  });
  it("hurt by the action as well: the Hit Points of before, whichever came first", () => {
    expect(restored([entry("cloaker", 91, 81), entry("target", 50, 30)], [share(60)]).target).toBe(60);
    expect(restored([entry("target", 60, 40), entry("cloaker", 91, 81)], [share(40)]).target).toBe(60);
  });
  it("several shares of one action, and Temporary Hit Points", () => {
    expect(restored([entry("cloaker", 91, 88)], [share(60), share(57), share(54)]).target).toBe(60);
    expect(withShares([], [{ actor: "target", restore: { value: 20, temp: 5 }, failures: 0 }])[0].restore).toEqual({ value: 20, temp: 5 });
  });
  it("the death saving throw failures of both are taken back", () => {
    const hp = withShares(undoPlan({ log: [entry("target", 0, 0, 1)] }).hp, [share(0, { failures: 1 })]);
    expect(hp).toEqual([{ actor: "target", restore: { value: 0, temp: 0, failures: 0 }, failures: 2 }]);
  });
  it("no share: the plan as it was", () => {
    const plan = undoPlan({ log: [entry("cloaker", 91, 84)] }).hp;
    expect(withShares(plan, [])).toEqual(plan);
  });
});

describe("the key", () => {
  it("one effect id, nothing else", () => {
    expect(validateEntry({ halvesDamageWith: { effect: "m1rBdxxAM8FGk5gI" } })).toEqual([]);
    for ( const bad of [null, {}, { effect: "short" }, { effect: "m1rBdxxAM8FGk5gI", share: 1 }] ) expect(validateHalvesDamageWith(bad, "", v => v?.length === 16)).toHaveLength(1);
  });
  it("the Cloaker's Attach declares it, and its fall ends the attachment", () => {
    const entry = CONTENT["xmm-cloaker-attach"];
    expect(entry.halvesDamageWith).toEqual({ effect: "m1rBdxxAM8FGk5gI" });
    expect(Object.keys(entry.actionEnds)).toEqual([entry.halvesDamageWith.effect]);
    expect(entry.endsWhen).toEqual({ zeroHp: "caster" });
  });
});
