/**
 * #549: the legendary question on the GM's client (runtime/turn/legendary-ask.mjs) — an object's turn, an action given back. The real
 * question with the real refund (runtime/turn/legendary-refund.mjs); the use, its card and the windows are played by hand.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MODULE_ID } from "../module/scripts/constants.mjs";

const routes = new Map();
const timedWait = vi.fn();
const table = { teleport: null };
vi.mock("../module/scripts/runtime/router.mjs", () => ({ route: (hook, handler) => routes.set(hook, handler) }));
vi.mock("../module/scripts/runtime/shared.mjs", () => ({ log: () => {}, loc: key => key, locEsc: key => key,
  sleep: ms => new Promise(resolve => setTimeout(resolve, ms)), viaActiveGM: async (_query, handler, payload) => handler(payload, { user: game.user }) }));
vi.mock("../module/scripts/adapter/spells/concentration.mjs", () => ({ rollerFor: () => null }));
vi.mock("../module/scripts/adapter/summons/pilot.mjs", () => ({ isPilotedCombatant: () => false, pilotOf: () => null }));
vi.mock("../module/scripts/adapter/table/awaiting.mjs", () => ({ markAwaiting: () => () => {} }));
vi.mock("../module/scripts/adapter/table/dialogs.mjs", () => ({ timedWait, inLine: { state: () => [] }, combatWindowSeconds: () => 30,
  localPrompts: () => [], answerPrompt: () => {} }));
vi.mock("../module/scripts/adapter/table/player-wait.mjs", () => ({ playerWaits: () => [] }));
vi.mock("../module/scripts/adapter/turn/turn.mjs", () => ({ currentTurnKey: () => "1:0" }));
vi.mock("../module/scripts/runtime/engine/lifecycle.mjs", () => ({ openUsages: () => [] }));
vi.mock("../module/scripts/runtime/movement/teleport.mjs", () => ({ currentTeleport: () => table.teleport }));
vi.mock("../module/scripts/runtime/turn/combat-events.mjs", () => ({ isEvent: () => false }));
vi.mock("../module/scripts/runtime/turn/turn.mjs", () => ({ legendaryIssues: () => [] }));

class ForcedDeletion {}
vi.stubGlobal("foundry", { utils: { getProperty: (doc, path) => doc.data[path], deepClone: v => structuredClone(v) }, data: { operators: { ForcedDeletion } } });
const { registerLegendaryAsk } = await import("../module/scripts/runtime/turn/legendary-ask.mjs");
const { takeLegendary, refundLegendary } = await import("../module/scripts/runtime/turn/legendary-refund.mjs");
afterAll(() => vi.unstubAllGlobals());

const TRAP = { value: "custom", custom: "Trap" };
const combatant = (id, actor) => ({ id, name: id, actor, token: { actor, flags: {} }, isDefeated: false });
const npc = (more={}) => ({ type: "npc", items: [], statuses: new Set(), getFlag: () => null, data: {}, async update(changes) { Object.assign(this.data, changes); },
  system: { attributes: { hp: { value: 20 } }, resources: { legact: { value: 0, max: 0 } }, details: { type: { value: "humanoid" } } }, ...more });

let combat, lich, jump, fights = 0, cards = 0;
beforeEach(() => {
  vi.useFakeTimers();
  routes.clear();
  timedWait.mockReset();
  table.teleport = null;
  jump = { uuid: "Actor.lich.Item.jump.Activity.a", name: "Jump", activation: { type: "legendary", value: 1 }, use: vi.fn(async () => {}) };
  lich = combatant("Lich", npc({ uuid: "Actor.lich", system: { attributes: { hp: { value: 90 } }, resources: { legact: { value: 3, max: 3 } } } }));
  lich.actor.items = [{ name: "Jump", flags: {}, system: { activities: [jump] } }];
  const turns = [combatant("Hero", npc({ type: "character" })), lich,
    combatant("Room", npc({ system: { attributes: { hp: { value: 1 } }, details: { type: TRAP } } }))];
  combat = { id: `c${++fights}`, started: true, round: 1, turn: 0, turns, scene: null, combatants: { get: id => turns.find(c => c.id === id) },
    get combatant() { return turns[this.turn]; }, getFlag: () => null, setFlag: vi.fn(async () => {}), getTimeDelta: () => 6,
    update: vi.fn(async changes => { Object.assign(combat, changes); routes.get("updateCombat")(); }) };
  globalThis.game = { combat, combats: { get: () => combat }, user: { id: "gm", isGM: true }, users: { activeGM: { id: "gm" } },
    settings: { get: (_scope, key) => (key === "legendaryActions" ? "ask" : null) } };
  globalThis.ui = { notifications: { info: () => {} } };
  globalThis.canvas = { tokens: { setTargets: () => {} } };
  globalThis.CONFIG = { queries: {} };
  globalThis.fromUuid = async () => jump;
  registerLegendaryAsk();
});
afterEach(() => { vi.useRealTimers(); for ( const k of ["game", "ui", "canvas", "CONFIG", "fromUuid"] ) delete globalThis[k]; });

/** "Next turn" on this client; false: the update is cancelled, the turn is held. */
const nextTurn = () => routes.get("preUpdateCombat")(combat, { turn: combat.turn + 1 }, { direction: 1 });
/** A legendary action of the Lich leaves: its use begins, its card exists and its cost is written. Returns the card. */
function used() {
  for ( const event of [{ phase: "begin" }, { phase: "end", reason: "used" }] ) routes.get(`${MODULE_ID}.usage`)({ ...event, activity: jump });
  const card = { id: `card${++cards}` };
  takeLegendary(lich.actor, card, { "system.resources.legact.spent": 1 });
  return card;
}
/** The landing is not chosen after all: the engine erases the use and gives the action back. */
const givenBack = card => { table.teleport = null; return refundLegendary(card); };

describe("#549: the turn that ends is an object's", () => {
  it("a creature's turn is held and asked about; the turn of an object let into the tracker passes, nothing is asked", async () => {
    timedWait.mockResolvedValue("none");
    expect(nextTurn()).toBe(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(timedWait).toHaveBeenCalledTimes(1);
    expect(combat.turn).toBe(1);
    combat.turn = 2;
    expect(nextTurn()).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(timedWait).toHaveBeenCalledTimes(1);
  });
});

describe("#549: a legendary action given back after it was paid", () => {
  it("the question comes once more; « none » then passes the turn, which waits for no press", async () => {
    timedWait.mockResolvedValueOnce("use0").mockResolvedValue("none");
    expect(nextTurn()).toBe(false);
    await vi.advanceTimersByTimeAsync(300);
    expect(jump.use).toHaveBeenCalledTimes(1);
    const card = used();
    table.teleport = { token: lich.token };
    await vi.advanceTimersByTimeAsync(5000);
    expect(timedWait).toHaveBeenCalledTimes(1);   // the landing is being chosen
    await givenBack(card);
    await vi.advanceTimersByTimeAsync(300);
    expect(timedWait).toHaveBeenCalledTimes(2);
    expect(combat.setFlag).not.toHaveBeenCalled();
    expect(combat.update).toHaveBeenCalledTimes(1);
    expect(combat.turn).toBe(1);
  });

  it("given back a second time: no third question, the turn passes", async () => {
    timedWait.mockResolvedValue("use0");
    expect(nextTurn()).toBe(false);
    for ( let times = 1; times <= 2; times++ ) {
      await vi.advanceTimersByTimeAsync(300);
      expect(jump.use).toHaveBeenCalledTimes(times);
      await givenBack(used());
      await vi.advanceTimersByTimeAsync(300);
    }
    expect(timedWait).toHaveBeenCalledTimes(2);
    expect(combat.turn).toBe(1);
  });

  it("opposite: the action taken, the question does not come back and the turn waits for the GM's press", async () => {
    timedWait.mockResolvedValueOnce("use0").mockResolvedValue("none");
    expect(nextTurn()).toBe(false);
    await vi.advanceTimersByTimeAsync(300);
    used();
    await vi.advanceTimersByTimeAsync(10000);
    expect(timedWait).toHaveBeenCalledTimes(1);
    expect(combat.setFlag).toHaveBeenCalledWith(MODULE_ID, "legendaryWait", `${combat.id}.1.Hero`);
    expect(combat.update).not.toHaveBeenCalled();
  });

  it("opposite: a second action of the same creature, forced by hand and given up, leaves the first one taken", async () => {
    timedWait.mockResolvedValueOnce("use0").mockResolvedValue("none");
    expect(nextTurn()).toBe(false);
    await vi.advanceTimersByTimeAsync(300);
    used();
    await givenBack(used());
    await vi.advanceTimersByTimeAsync(10000);
    expect(timedWait).toHaveBeenCalledTimes(1);
    expect(combat.setFlag).toHaveBeenCalledWith(MODULE_ID, "legendaryWait", `${combat.id}.1.Hero`);
    expect(combat.update).not.toHaveBeenCalled();
  });
});
