/** #464: a weapon with an Action attack and a Bonus Action attack (Psychic Blade) — which one the turn's next attack is, and the budget that says so. */
import { describe, it, expect } from "vitest";
import { secondAttack } from "../module/scripts/core/turn/second-attack.mjs";
import { freshBudget, spendUse, refundUse, checkUse } from "../module/scripts/core/turn/turn.mjs";

const mine = { isOwnTurn: true, attacksPerAction: 1 };
const attack = (weapon, extra={}) => ({ cost: "action", weaponAttack: true, weapon, ...extra });
const bonus = (extra={}) => ({ cost: "bonus", melee: true, spends: false, issues: [], ...extra });

describe("secondAttack", () => {
  const spent = { struck: true, melee: true, issues: ["noAction"] };
  it("the Attack action used up with this weapon: its Bonus Action attack", () => {
    expect(secondAttack({ ...spent, others: [bonus()] })).toBe(0);
    expect(secondAttack({ ...spent, others: [bonus({ cost: "action" }), bonus()] })).toBe(1);
  });
  it("the main attack while it is still allowed, or when this weapon has not struck", () => {
    expect(secondAttack({ ...spent, issues: [], others: [bonus()] })).toBe(-1);
    expect(secondAttack({ ...spent, struck: false, others: [bonus()] })).toBe(-1);
    expect(secondAttack({ ...spent, issues: ["notYourTurn"], others: [bonus()] })).toBe(-1);
  });
  it("the main attack when the other one is refused, of another kind or cost, or spends a use of its own", () => {
    for ( const o of [{ issues: ["noBonus"] }, { melee: false }, { cost: "action" }, { cost: "reaction" }, { spends: true }] ) {
      expect(secondAttack({ ...spent, others: [bonus(o)] })).toBe(-1);
    }
    expect(secondAttack({ ...spent, others: [] })).toBe(-1);
  });
});

describe("the weapons of the turn's Action attacks (`struckWith`)", () => {
  it("one entry per Action attack; nothing for the Bonus Action, a free or an unarmed attack, or a spell", () => {
    const b = spendUse(freshBudget(), attack("blade"), mine);
    expect(b.struckWith).toEqual(["blade"]);
    for ( const r of [attack("blade", { cost: "bonus" }), attack("blade", { cost: "free" }), attack(null), { cost: "action", weaponAttack: false, weapon: "blade" }] ) {
      expect(spendUse(freshBudget(), r, mine).struckWith).toEqual([]);
    }
  });
  it("Extra Attack: the action attack stays allowed until the last one", () => {
    const two = { ...mine, attacksPerAction: 2 };
    const one = spendUse(freshBudget(), attack("blade"), two);
    expect(checkUse(one, attack("blade"), mine)).toEqual([]);
    const all = spendUse(one, attack("blade"), two);
    expect(checkUse(all, attack("blade"), mine)).toEqual(["noAction"]);
    expect(all.struckWith).toEqual(["blade", "blade"]);
  });
  it("a cancelled attack is taken back, and only that one", () => {
    const fresh = freshBudget();
    const one = spendUse(fresh, attack("blade"), { ...mine, attacksPerAction: 2 });
    const two = spendUse(one, attack("mace"), { ...mine, attacksPerAction: 2 });
    expect(refundUse(one, fresh, one).struckWith).toEqual([]);
    expect(refundUse(two, fresh, one).struckWith).toEqual(["mace"]);
    expect(refundUse(two, one, two).struckWith).toEqual(["blade"]);
  });
  it("a budget written before this rule has no list", () => {
    const { struckWith, ...old } = freshBudget();
    expect(struckWith).toEqual([]);
    expect(spendUse(old, attack("blade"), mine).struckWith).toEqual(["blade"]);
    expect(refundUse(old, old, old).struckWith).toBeUndefined();
  });
});
