import { afterAll, beforeAll, beforeEach, describe, it, expect, vi } from "vitest";

/**
 * #529: the saving throws a client rolls outside a save request (Topple, Undead Fortitude, a ward's save, `api.save`…) follow the GM switch
 * of the saves row, through `rollSaveHere` (runtime/engine/auto-roll.mjs). The window itself is tests/gm-save-window.test.mjs; here it is
 * stood in for: it asks with the window, and rolls without it when the window gave nothing.
 */
const table = { auto: true, player: null };
const inWindow = vi.fn(async (actor, roll) => {
  const rolls = await roll(true);
  return rolls?.length ? rolls : roll(false);
});
const MOCKED = ["adapter/table/dialogs.mjs", "adapter/spells/concentration.mjs", "adapter/rolls/luck-before.mjs", "runtime/engine/levels.mjs",
  "runtime/engine/reactions.mjs", "adapter/turn/turn.mjs", "adapter/turn/basic-bans.mjs", "adapter/spells/orders.mjs", "adapter/content/content.mjs",
  "adapter/engine/facts.mjs", "runtime/shared.mjs"];
const at = file => `../module/scripts/${file}`;

/** A creature whose roll window is closed without a roll (`closed`) or answered. */
function creature({ closed=false }={}) {
  const actor = { uuid: "Actor.ogre" };
  actor.rollSavingThrow = vi.fn(async (config, { configure }) => ((configure && closed) ? null : [{ total: 14, d20: { total: 11 }, configure }]));
  return actor;
}
const asked = actor => actor.rollSavingThrow.mock.calls.map(([, dialog]) => dialog.configure);
const save = actor => configure => actor.rollSavingThrow({ ability: "con", target: 12 }, { configure });

let rollSaveHere, requestSave, passFailures;
beforeAll(async () => {
  vi.stubGlobal("game", { user: { isGM: true }, settings: { get: (ns, key) => (key === "autoRollSavesNpc") ? table.auto : false } });
  vi.doMock(at("adapter/table/dialogs.mjs"), () => ({ rollInWindow: inWindow }));
  vi.doMock(at("adapter/spells/concentration.mjs"), () => ({ rollerFor: () => table.player }));
  vi.doMock(at("adapter/rolls/luck-before.mjs"), () => ({ luckBeforeFor: () => null }));
  vi.doMock(at("runtime/engine/levels.mjs"), () => ({ automationLevel: () => "full" }));
  vi.doMock(at("runtime/engine/reactions.mjs"), () => ({ windowDisengaged: () => {} }));
  vi.doMock(at("adapter/turn/turn.mjs"), () => ({ combatantFor: () => null, isOwnTurn: () => false, readBudget: () => null, writeBudget: async () => {} }));
  vi.doMock(at("adapter/turn/basic-bans.mjs"), () => ({ basicBanOf: () => null }));
  vi.doMock(at("adapter/spells/orders.mjs"), () => ({ dropHeld: async () => null }));
  vi.doMock(at("adapter/content/content.mjs"), () => ({ identifierOf: () => ({ id: "spell" }), contentOf: () => ({}) }));
  vi.doMock(at("adapter/engine/facts.mjs"), () => ({ originActorOf: () => null, borneItemOf: () => null }));
  vi.doMock(at("runtime/shared.mjs"), () => ({ log: () => {}, loc: key => key, locEsc: key => key, say: async () => {}, notice: () => {}, waitForDice: async () => {} }));
  ({ rollSaveHere } = await import(at("runtime/engine/auto-roll.mjs")));
  ({ passFailures } = await import(at("runtime/engine/spell-failure-gate.mjs")));
  ({ requestSave } = await import(at("runtime/turn/neighbours.mjs")));
}, 60000);
afterAll(() => { vi.unstubAllGlobals(); for ( const file of MOCKED ) vi.doUnmock(at(file)); });
beforeEach(() => { table.auto = true; table.player = null; game.user.isGM = true; inWindow.mockClear(); });

describe("a saving throw rolled here, outside a save request (#529)", () => {
  it("the GM switch on: rolled at once, without a window", async () => {
    const ogre = creature();
    expect(await rollSaveHere(ogre, save(ogre))).toHaveLength(1);
    expect(asked(ogre)).toEqual([false]);
    expect(inWindow).not.toHaveBeenCalled();
  });

  it("the GM switch off: the roll window first, rolled as answered", async () => {
    table.auto = false;
    const ogre = creature();
    expect(await rollSaveHere(ogre, save(ogre))).toHaveLength(1);
    expect(asked(ogre)).toEqual([true]);
  });

  it("the GM switch off, the window closed without a roll: rolled without a window, never left out", async () => {
    table.auto = false;
    const ogre = creature({ closed: true });
    expect(await rollSaveHere(ogre, save(ogre))).toHaveLength(1);
    expect(asked(ogre)).toEqual([true, false]);
  });

  it("a creature a connected player rolls for: at once, whatever the GM switch", async () => {
    table.auto = false;
    table.player = "user1";
    const hero = creature();
    await rollSaveHere(hero, save(hero));
    expect(asked(hero)).toEqual([false]);
    expect(inWindow).not.toHaveBeenCalled();
  });

  it("a save that must not wait (`alone`): at once", async () => {
    table.auto = false;
    const ogre = creature();
    await rollSaveHere(ogre, save(ogre), { alone: true });
    expect(asked(ogre)).toEqual([false]);
  });

  it("on a player's client: at once, the window is the GM's", async () => {
    table.auto = false;
    game.user.isGM = false;
    const ogre = creature();
    await rollSaveHere(ogre, save(ogre));
    expect(asked(ogre)).toEqual([false]);
    expect(inWindow).not.toHaveBeenCalled();
  });
});

describe("the save to be able to cast (#529)", () => {
  const spell = { item: { name: "Fire Bolt" } };
  const failure = { chance: null, saves: [{ save: "con", dc: 14, name: "Power Word Pain" }] };

  it("the GM switch off: in the roll window at the gate of a use, at once for a spell cast inside a Reaction", async () => {
    table.auto = false;
    const mage = creature();
    expect(await passFailures(spell, { actor: mage, name: "Mage" }, failure)).toBe(true);
    expect(await passFailures(spell, { actor: mage, name: "Mage" }, failure, { alone: true })).toBe(true);
    expect(asked(mage)).toEqual([true, false]);
  });
});

describe("the save asked by a neighbour, `api.save` (#529)", () => {
  it("the GM switch on: rolled at once, its result returned", async () => {
    const ogre = creature();
    expect(await requestSave(ogre, { ability: "wis", dc: 12 })).toEqual({ total: 14, d20: 11, dc: 12, success: true });
    expect(asked(ogre)).toEqual([false]);
  });

  it("the GM switch off: in the roll window, the same result returned", async () => {
    table.auto = false;
    const ogre = creature();
    expect(await requestSave(ogre, { ability: "wis", dc: 15, flavor: "Morale" })).toEqual({ total: 14, d20: 11, dc: 15, success: false });
    expect(asked(ogre)).toEqual([true]);
    expect(ogre.rollSavingThrow.mock.calls[0][2]).toEqual({ data: { flavor: "Morale" } });
  });
});
