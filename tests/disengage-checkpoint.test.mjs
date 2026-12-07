import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ ask: vi.fn(), options: vi.fn(() => [{ name: "Sentinel", weapon: true }]) }));
vi.mock("../module/scripts/adapter/reactions.mjs", async original => ({
  ...(await original()), askReaction: mocks.ask, reactionOptions: mocks.options
}));
vi.mock("../module/scripts/runtime/triggers.mjs", async original => ({
  ...(await original()), announce() {}, matching: () => []
}));
vi.mock("../module/scripts/adapter/factions.mjs", async original => ({
  ...(await original()), areEnemies: () => true
}));
vi.mock("../module/scripts/adapter/bodies.mjs", async original => ({
  ...(await original()), isObjectToken: () => false
}));

let windowDisengaged;
beforeAll(async () => {
  const same = fn => fn;
  globalThis.Hooks = { on() {}, once() {}, call() {}, callAll() {} };
  globalThis.foundry = { utils: { throttle: same, debounce: same, isNewerVersion: () => false } };
  globalThis.CONFIG = { queries: {}, DND5E: { statusEffects: {} } };
  globalThis.game = {
    modules: { get: () => null }, system: { version: "6.0.3" }, users: {},
    settings: { register() {}, get() {} }, user: { isGM: true }
  };
  ({ windowDisengaged } = await import("../module/scripts/runtime/reactions.mjs"));
}, 60000);
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

function setup() {
  const mover = { uuid: "Scene.s.Token.m", name: "Mover", actor: { uuid: "Actor.m" } };
  const sentinel = name => ({ name, actor: { uuid: `Actor.${name}`, system: { attributes: { hp: { value: 10 } } } } });
  mover.parent = { tokens: [mover, sentinel("First"), sentinel("Second")] };
  game.messages = { contents: [] };
  return mover;
}

describe("Disengage native reaction checkpoint", () => {
  it("preserves parallel manual offerings and waits for both responses and the chosen attack resolution", async () => {
    vi.useFakeTimers();
    const mover = setup();
    let chooseFirst, chooseSecond;
    mocks.ask.mockImplementation(actor => new Promise(resolve => {
      if ( actor.uuid === "Actor.First" ) chooseFirst = resolve;
      else chooseSecond = resolve;
    }));
    const resolution = { v: 2, carrier: "reaction", step: "awaitingRolls" };
    game.messages.contents.push({ getFlag: () => resolution });
    game.messages.contents.push({ getFlag: () => ({ v: 2, carrier: "child", origin: "reaction", step: "done" }) });
    const checkpoint = windowDisengaged(mover);
    let completed = false;
    checkpoint.then(() => { completed = true; });
    expect(mocks.ask).toHaveBeenCalledTimes(2);
    expect(mocks.ask.mock.calls[0].slice(1)).toEqual([{
      actor: "Actor.First", prompt: { key: "ReactionDesengage", data: { mover: "Mover" } },
      options: [{ name: "Sentinel", weapon: true }], target: mover.uuid
    }, { strictErrors: true }]);
    chooseFirst({ used: "Activity.attack", message: "reaction" });
    await vi.advanceTimersByTimeAsync(500);
    expect(completed).toBe(false);
    resolution.step = "done";
    await vi.advanceTimersByTimeAsync(250);
    expect(completed).toBe(false);
    chooseSecond(null);
    await checkpoint;
    expect(completed).toBe(true);
  });

  it("does not certify an unlinked selected reaction", async () => {
    const mover = setup();
    mocks.ask.mockResolvedValue({ used: "Activity.attack", message: null });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await expect(windowDisengaged(mover)).rejects.toThrow("no confirmed native message");
    } finally { error.mockRestore(); }
  });

  it("rejects rather than returning success when a chosen attack exceeds the native resolution wait", async () => {
    vi.useFakeTimers();
    const mover = setup();
    mocks.ask.mockResolvedValue({ used: "Activity.attack", message: "pending" });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const rejected = expect(windowDisengaged(mover)).rejects.toThrow("resolution did not settle");
      await vi.advanceTimersByTimeAsync(20000);
      await rejected;
    } finally { error.mockRestore(); }
  });
});
