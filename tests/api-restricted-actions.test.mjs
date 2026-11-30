import { beforeAll, describe, expect, it, vi } from "vitest";
import { freshBudget, checkUse, spendUse } from "../module/scripts/core/turn.mjs";

let uiApi;
beforeAll(async () => {
  const same = fn => fn;
  globalThis.Hooks = { on() {}, once() {}, call() {}, callAll() {} };
  globalThis.foundry = { utils: { throttle: same, debounce: same, isNewerVersion: () => false } };
  globalThis.CONFIG = { queries: {}, DND5E: { statusEffects: {} } };
  globalThis.game = {
    modules: { get: () => null }, system: { version: "6.0.3" }, users: {},
    settings: { register() {}, get() {} }, user: { isGM: true }
  };
  ({ uiApi } = await import("../module/scripts/ui/api.mjs"));
}, 60000);

function fixture(initial) {
  let state = initial;
  const combatant = {
    id: "c", actor: { effects: [] }, combat: { started: true },
    getFlag: () => state, setFlag: vi.fn()
  };
  game.combat = { id: "combat", started: true, round: 1, turn: 0, combatant };
  return { combatant, update: next => { state = next; } };
}

describe("api.ui.budget restricted actions", () => {
  it("keeps Haste separate from the spent ordinary action and follows its native single-attack consumption", () => {
    const before = { ...freshBudget(), action: 0, limited: 1 };
    const { combatant, update } = fixture(before);
    expect(uiApi.budget(combatant)).toEqual({
      action: false, bonus: true, reaction: true,
      attacks: { used: 0, granted: 0, left: 0 },
      restrictedActions: { haste: 1 },
      dashed: false, disengaged: false, dodging: false, ownTurn: true
    });
    const request = { cost: "action", weaponAttack: true, usesSpellSlot: false };
    expect(checkUse(before, request, { isOwnTurn: true })).toEqual([]);
    const after = spendUse(before, request, { isOwnTurn: true, attacksPerAction: 3 });
    update(after);
    expect(uiApi.budget(combatant)).toMatchObject({
      action: false, restrictedActions: { haste: 0 },
      attacks: { used: 1, granted: 1, left: 0 }
    });
    expect(checkUse(after, request, { isOwnTurn: true })).toContain("noAction");
    expect(before.limited).toBe(1);
    expect(combatant.setFlag).not.toHaveBeenCalled();
  });

  it("does not invent Haste in legacy budgets or change ordinary availability and outside-combat behavior", () => {
    const legacy = freshBudget();
    delete legacy.limited;
    const { combatant } = fixture(legacy);
    expect(uiApi.budget(combatant)).toMatchObject({
      action: true, bonus: true, reaction: true, restrictedActions: { haste: 0 }
    });
    expect(legacy).not.toHaveProperty("limited");
    combatant.combat.started = false;
    expect(uiApi.budget(combatant)).toBeNull();
    expect(combatant.setFlag).not.toHaveBeenCalled();
  });
});
