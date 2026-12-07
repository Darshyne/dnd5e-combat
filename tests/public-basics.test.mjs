import { describe, it, expect, vi, afterEach } from "vitest";

const mocks = vi.hoisted(() => ({
  combatant: null, budget: null, write: vi.fn(), window: vi.fn(), execute: vi.fn(async () => ({ completionConfirmed: true }))
}));
vi.mock("../module/scripts/adapter/turn.mjs", () => ({
  combatantFor: () => mocks.combatant, isOwnTurn: () => true,
  readBudget: () => mocks.budget, writeBudget: mocks.write,
  ruleEffectItem: (actor, rule) => actor.ruleEffects?.[rule] ?? null
}));
vi.mock("../module/scripts/runtime/public-actions.mjs", () => ({ actionsApi: { execute: mocks.execute } }));
vi.mock("../module/scripts/runtime/reactions.mjs", () => ({ windowDisengaged: mocks.window }));
vi.mock("../module/scripts/adapter/orders.mjs", () => ({ dropHeld: () => {} }));
vi.mock("../module/scripts/adapter/basics.mjs", () => ({
  declaredBasicsOf: activity => activity.declared,
  basicChoiceOf: activity => activity.choices,
  basicActionOfActivity: activity => activity.declared
}));
const { takeBasicAction } = await import("../module/scripts/runtime/neighbours.mjs");
const { freshBudget } = await import("../module/scripts/core/turn.mjs");
afterEach(() => { vi.clearAllMocks(); delete globalThis.game; });

function setup() {
  const actor = { uuid: "Actor.a", items: [] };
  mocks.combatant = { actor, token: { uuid: "Scene.s.Token.t" } };
  mocks.budget = freshBudget();
  globalThis.game = { combat: { started: true } };
  return actor;
}

describe("public bonus basics require a native actor capability", () => {
  it("declared native bonus Disengage is used once, with its ordinary resource/dialogue path rather than a duplicate budget write", async () => {
    const actor = setup();
    const item = { uuid: "Actor.a.Item.i" };
    const activity = { uuid: `${item.uuid}.Activity.x`, item, activation: { type: "bonus" },
      choices: ["disengage", "hide"], declared: { choose: ["disengage", "hide"] } };
    item.system = { activities: new Map([["x", activity]]) };
    actor.items.push(item);
    expect(await takeBasicAction(actor, "disengage", { cost: "bonus", requestId: "once" })).toBe(true);
    expect(mocks.execute).toHaveBeenCalledExactlyOnceWith({
      requestId: "once", activityUuid: activity.uuid, itemUuid: item.uuid, sourceTokenUuid: "Scene.s.Token.t",
      targetUuids: [], options: { basicChoice: "disengage" }
    });
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it("no declaration or no bonus budget cannot fabricate a bonus Dash; default action still works", async () => {
    const actor = setup();
    expect(await takeBasicAction(actor, "dash", { cost: "bonus" })).toBe(false);
    mocks.budget.bonus = 0;
    expect(await takeBasicAction(actor, "disengage", { cost: "bonus" })).toBe(false);
    expect(mocks.execute).not.toHaveBeenCalled();
    expect(mocks.write).not.toHaveBeenCalled();
    expect(await takeBasicAction(actor, "dash")).toBe(true);
    expect(mocks.write.mock.calls[0][1]).toMatchObject({ action: 0, dashed: true, dashes: 1 });
  });

  it("blocks both action and native bonus Dash under a noDash effect", async () => {
    const actor = setup();
    const item = { uuid: "Actor.a.Item.i" };
    const activity = { uuid: `${item.uuid}.Activity.x`, item, activation: { type: "bonus" }, declared: "dash" };
    item.system = { activities: new Map([["x", activity]]) };
    actor.items.push(item);
    actor.ruleEffects = { noDash: item };

    expect(await takeBasicAction(actor, "dash")).toBe(false);
    expect(await takeBasicAction(actor, "dash", { cost: "bonus" })).toBe(false);
    expect(mocks.write).not.toHaveBeenCalled();
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it("does not return true from action Disengage until its native reaction window has settled", async () => {
    const actor = setup();
    let finish;
    mocks.window.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const taken = takeBasicAction(actor, "disengage");
    let complete = false;
    taken.then(() => { complete = true; });
    await Promise.resolve();
    expect(mocks.write).toHaveBeenCalledOnce();
    expect(mocks.window).toHaveBeenCalledExactlyOnceWith(mocks.combatant.token);
    await Promise.resolve();
    expect(complete).toBe(false);
    finish();
    expect(await taken).toBe(true);
  });
});
