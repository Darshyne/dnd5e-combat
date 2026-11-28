import { describe, it, expect, vi, afterEach } from "vitest";

const mocks = vi.hoisted(() => ({
  approach: vi.fn(), cap: vi.fn(() => 10), history: vi.fn(() => ({ spent: 0, excluded: 0 })),
  routes: new Map(), place: vi.fn(), aimed: vi.fn(() => null), ranged: vi.fn(() => null)
}));
vi.mock("../module/scripts/runtime/actions.mjs", () => ({ approach: mocks.approach, movementCap: mocks.cap }));
vi.mock("../module/scripts/runtime/router.mjs", () => ({ route: (hook, fn) => mocks.routes.set(hook, fn) }));
vi.mock("../module/scripts/adapter/turn.mjs", () => ({ historyCosts: mocks.history }));
vi.mock("../module/scripts/adapter/movement.mjs", () => ({ stopWalking: () => {} }));
vi.mock("../module/scripts/adapter/basics.mjs", () => ({ basicChoiceOf: () => null }));
vi.mock("../module/scripts/adapter/self-area.mjs", () => ({
  aimedAreaOf: mocks.aimed, rangedAreaOf: mocks.ranged, placeIntentArea: mocks.place,
  aimedShapeData: () => ({ type: "cone" })
}));
vi.mock("../module/scripts/runtime/antimagic.mjs", () => ({ withAntimagicLifted: () => { throw new Error("must not bypass antimagic"); } }));

const { actionsApi, registerPublicActions } = await import("../module/scripts/runtime/public-actions.mjs");
const { trackedHook, trackUseTask } = await import("../module/scripts/runtime/action-tracking.mjs");
const MODULE = "dnd5e-combat";

afterEach(() => {
  vi.clearAllMocks();
  delete globalThis.game; delete globalThis.canvas; delete globalThis.fromUuid;
});
function setup() {
  const actor = { uuid: "Actor.a", id: "a", isOwner: true, system: { spells: { pact: { level: 3, value: 1 } } } };
  const scene = { id: "s", grid: {} };
  const token = { documentName: "Token", uuid: "Scene.s.Token.t", id: "t", isOwner: true, actor, parent: scene,
    _source: { x: 0, y: 0, elevation: 0 }, movementAction: "fly", object: { setTarget: vi.fn() } };
  const item = { uuid: "Actor.a.Item.i", actor };
  const activity = { uuid: `${item.uuid}.Activity.x`, actor, item, activation: { type: "legendary" }, getUsageToken: () => "wrong" };
  activity.use = vi.fn(async (config, dialog, message) => {
    expect(activity.getUsageToken()).toBe(token);
    return { message: { id: crypto.randomUUID(), ...message.data } };
  });
  item.use = activity.use;
  globalThis.game = { user: { targets: new Set() } };
  globalThis.canvas = { ready: true, scene, grid: { getOffset: ({ x, y }) => ({ i: Math.floor(y / 100), j: Math.floor(x / 100) }) } };
  globalThis.fromUuid = vi.fn(async uuid => ({ [token.uuid]: token, [activity.uuid]: activity, [item.uuid]: item })[uuid]);
  const request = { requestId: crypto.randomUUID(), activityUuid: activity.uuid, itemUuid: item.uuid,
    sourceTokenUuid: token.uuid, targetUuids: [token.uuid], spellUse: { resource: { key: "pact", level: 3 } }, options: { legendary: true } };
  return { actor, token, item, activity, request };
}

describe("public native action and movement intents", () => {
  it("passes native pact-slot intent, targets and the exact speaker without bypass flags or skipping configuration", async () => {
    const { activity, token, request } = setup();
    const result = await actionsApi.execute(request);
    expect(result.status).toBe("completed");
    expect(activity.use).toHaveBeenCalledOnce();
    const [config, dialog, message] = activity.use.mock.calls[0];
    expect(config.spell).toEqual({ slot: "pact" });
    expect(config[MODULE].legendary).toBe(true);
    expect(config[MODULE].confirmed).toBeUndefined();
    expect(config[MODULE].forced).toBeUndefined();
    expect(config[MODULE].autoReact).toBeUndefined();
    expect(dialog.configure).toBeUndefined();
    expect(message.data.speaker).toEqual({ actor: "a", token: "t", scene: "s" });
    expect(token.object.setTarget).toHaveBeenCalledWith(true, { releaseOthers: false });
  });

  it("refuses foreign actors and unsupported bonus/free/bypass options before native invocation", async () => {
    const { activity, actor, request } = setup();
    for ( const options of [{ cost: "bonus" }, { cost: "free" }, { confirmed: true }, { autoReact: "none" }] ) {
      expect(await actionsApi.execute({ ...request, requestId: crypto.randomUUID(), options })).toMatchObject({ status: "failed", invocationStarted: false });
    }
    actor.uuid = "Actor.other";
    activity.actor = { uuid: "Actor.a" };
    expect(await actionsApi.execute({ ...request, requestId: crypto.randomUUID() })).toMatchObject({ status: "failed", invocationStarted: false });
    expect(activity.use).not.toHaveBeenCalled();
  });

  it("does not certify completion when a different client's active GM owns execution", async () => {
    const { request, activity } = setup();
    game.user.id = "player";
    game.users = { activeGM: { id: "gm" } };
    expect(await actionsApi.execute(request)).toMatchObject({ status: "accepted", invocationStarted: true,
      ownershipTransferred: true, completionConfirmed: false, continuation: "halt" });
    expect(activity.use).toHaveBeenCalledOnce();
  });

  it("routes horizontal movement through DAS and awaits suspended native vertical movement, clamped to its allowance", async () => {
    const { token } = setup();
    mocks.approach.mockImplementation(async (_, { cells }) => {
      expect(cells).toEqual([{ i: 1, j: 2 }]);
      token._source.x = 200; token._source.y = 100;
      return { arrived: true };
    });
    token.move = vi.fn(async waypoints => {
      trackUseTask(token, new Promise(resolve => setTimeout(() => { token._source.elevation = waypoints[0].elevation; resolve(); }, 15)));
      return false; // synchronous native preMove cancellation, followed by an awaited DAS relaunch
    });
    const result = await actionsApi.move({ tokenUuid: token.uuid, point: { x: 200, y: 100, elevation: 50 } });
    expect(token.move.mock.calls[0][0][0].elevation).toBe(10);
    expect(result).toMatchObject({ status: "completed", moved: true, arrived: false, movementSpent: 0,
      before: { x: 0, y: 0, elevation: 0 }, after: { x: 200, y: 100, elevation: 10 } });
  });

  it("cancels movement aborted during asynchronous preparation without claiming it completed", async () => {
    const { token } = setup();
    const controller = new AbortController();
    const movement = actionsApi.move({ tokenUuid: token.uuid, point: { x: 200, y: 100 }, signal: controller.signal });
    controller.abort();
    expect(await movement).toMatchObject({ status: "cancelled", invocationStarted: false,
      completionConfirmed: false, continuation: "halt", moved: false });
    expect(mocks.approach).not.toHaveBeenCalled();
  });

  it("places fixed-point regions at the final native dimensions and requires region evidence before completion", async () => {
    const { activity, request } = setup();
    let side = 100;
    mocks.ranged.mockImplementation(() => ({ shape: "circle", side, count: 1 }));
    registerPublicActions();
    mocks.place.mockImplementation(async (native, shape) => {
      expect(native).toBe(activity);
      expect(shape).toEqual({ type: "circle", x: 200, y: 300, radius: 200 });
      trackedHook("dnd5e.postCreateMeasuredTemplate", [activity, [{ id: "region" }]]);
      return [{ id: "region" }];
    });
    activity.use.mockImplementation(async (config, dialog, message) => {
      trackedHook("dnd5e.preUseActivity", [activity, config, dialog, message]);
      mocks.routes.get("dnd5e.preUseActivity")(activity, config, dialog, message);
      expect(dialog.configure).toBeUndefined();
      expect(config[MODULE].confirmed).toBeUndefined();
      side = 200; // the user's normal native usage dialog upcasts the spell
      const result = { message: { id: crypto.randomUUID(), ...message.data } };
      await mocks.routes.get("dnd5e.postUseActivity")(activity, config, result);
      return result;
    });
    expect(await actionsApi.execute({ ...request, area: { point: { x: 200, y: 300 } } })).toMatchObject({
      status: "completed", evidence: { regionIds: ["region"] }
    });
    mocks.place.mockResolvedValueOnce(null);
    expect(await actionsApi.execute({ ...request, requestId: crypto.randomUUID(), area: { point: { x: 200, y: 300 } } })).toMatchObject({
      status: "accepted", completionConfirmed: false, continuation: "halt"
    });
  });
});
