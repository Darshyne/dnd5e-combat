import { describe, it, expect, vi, afterEach } from "vitest";
import { registerRecommendationProvider, setRecommendationDiagnostic } from "../module/scripts/adapter/reaction-recommendations.mjs";

const wait = vi.hoisted(() => vi.fn());
vi.mock("../module/scripts/adapter/dialogs.mjs", () => ({ timedWait: wait }));
vi.mock("../module/scripts/runtime/router.mjs", () => ({ route: () => {} }));

const { handleReactionQuery, askReaction } = await import("../module/scripts/adapter/reactions.mjs");
const unsubscribes = [];
afterEach(() => {
  unsubscribes.splice(0).forEach(unsubscribe => unsubscribe());
  vi.clearAllMocks();
  delete globalThis.game;
  delete globalThis.fromUuid;
});

function setup(mode="ask", playerOwned=false) {
  const actor = { uuid: "Actor.a", name: "Actor", isOwner: true, hasPlayerOwner: playerOwned, token: { uuid: "Scene.s.Token.a" } };
  globalThis.fromUuid = vi.fn(async uuid => uuid === actor.uuid ? actor : { uuid });
  globalThis.game = { settings: { get: () => mode }, i18n: { localize: key => key, format: key => key } };
  wait.mockResolvedValue("none");
  return { actor, payload: { actor: actor.uuid, prompt: { key: "Trigger", data: { name: "Attacker" } },
    target: "Scene.s.Token.target", options: [{ activity: "Actor.a.Item.i.Activity.a", name: "First" }, { activity: "Actor.a.Item.j.Activity.b", name: "Second" }] } };
}
const register = provider => { const unsubscribe = registerRecommendationProvider(provider); unsubscribes.push(unsubscribe); return unsubscribe; };

describe("public reaction recommendations retain normal consent", () => {
  it("awaits recommendations, validates offered IDs, and still asks a player in the normal timed dialog", async () => {
    const { actor, payload } = setup("ask", true);
    const provider = vi.fn(async context => {
      expect(context.actor).toBe(actor);
      expect(context.sourceToken.uuid).toBe("Scene.s.Token.a");
      expect(context.triggerToken.uuid).toBe(payload.target);
      expect(context.prompt.key).toBe("Trigger");
      expect(context.options.map(o => o.id)).toEqual(["use0", "use1"]);
      await Promise.resolve();
      return { optionId: context.options[1].id, reason: "suggestion, not consent" };
    });
    register({ id: "test", recommend: provider });
    expect(await handleReactionQuery(payload)).toBeNull();
    expect(wait).toHaveBeenCalledOnce();
    expect(wait.mock.calls[0][0].buttons.map(b => !!b.default)).toEqual([false, true, false]);
    expect(wait.mock.calls[0][1].fallback).toBe("none");
  });

  it("executes the selected NPC reaction once through native DAS without the choice dialog when explicitly automated", async () => {
    const { actor, payload } = setup();
    actor.type = "npc";
    game.user = { isGM: true };
    const activity = { uuid: payload.options[1].activity, actor,
      item: { type: "feat", system: {} }, use: vi.fn(async () => ({ message: { id: "reaction-message" } })) };
    const original = fromUuid;
    globalThis.fromUuid = uuid => uuid === activity.uuid ? Promise.resolve(activity) : original(uuid);
    register({ id: "automatic", recommend: () => ({ optionId: "use1", automatic: true }) });
    await handleReactionQuery({ ...payload, checkpoint: true });
    expect(wait).not.toHaveBeenCalled();
    expect(activity.use).toHaveBeenCalledOnce();
    expect(activity.use.mock.calls[0][0]["dnd5e-combat"].confirmed).toBe(true);
    expect(activity.use.mock.calls[0][2].data.flags["dnd5e-combat"]).toMatchObject({ cost: "reaction", reaction: true });
  });

  it.each(["player-owned", "character", "non-GM", "untrusted"])("keeps confirmation for %s even if a provider requests automation", async kind => {
    const { actor, payload } = setup();
    actor.type = kind === "character" ? "character" : "npc";
    actor.hasPlayerOwner = kind === "player-owned";
    game.user = { isGM: kind !== "non-GM" };
    actor.testUserPermission = () => false;
    register({ id: "automatic", recommend: () => ({ optionId: "use1", automatic: true }) });
    await handleReactionQuery(payload, { user: kind === "untrusted" ? { name: "Player", isGM: false } : null });
    expect(wait).toHaveBeenCalledOnce();
    expect(wait.mock.calls[0][0].buttons.map(b => !!b.default)).toEqual([false, true, false]);
  });

  it("allows an explicit automatic decline without using an activity or spending a reaction", async () => {
    const { actor, payload } = setup();
    actor.type = "npc";
    game.user = { isGM: true };
    register({ id: "decline", recommend: () => ({ optionId: "none", automatic: true }) });
    expect(await handleReactionQuery(payload)).toBeNull();
    expect(wait).not.toHaveBeenCalled();
    expect(fromUuid).not.toHaveBeenCalledWith(payload.options[0].activity);
  });

  it("rechecks authorization after awaiting an automatic recommendation", async () => {
    const { actor, payload } = setup();
    actor.type = "npc";
    game.user = { isGM: true };
    register({ id: "automatic", recommend: async () => {
      actor.isOwner = false;
      return { optionId: "use0", automatic: true };
    } });
    expect(await handleReactionQuery(payload)).toBeNull();
    expect(wait).not.toHaveBeenCalled();
  });

  it("does not consult providers or resurrect disabled/unauthorized reaction dialogs", async () => {
    const { actor, payload } = setup("off");
    const provider = vi.fn(() => ({ optionId: "use0", automatic: true }));
    register({ id: "test", recommend: provider });
    expect(await handleReactionQuery(payload)).toBeNull();
    expect(provider).not.toHaveBeenCalled();
    expect(wait).not.toHaveBeenCalled();
    game.settings.get = () => "ask";
    actor.isOwner = false;
    expect(await handleReactionQuery(payload)).toBeNull();
    expect(provider).not.toHaveBeenCalled();
  });

  it("logs failures/invalid recommendations and retains original defaults; unsubscribe restores normal behavior", async () => {
    const { payload } = setup();
    const diagnostic = vi.fn();
    setRecommendationDiagnostic(diagnostic);
    register({ id: "broken", recommend: () => { throw new Error("provider failed"); } });
    const unsubscribe = register({ id: "invalid", recommend: () => ({ optionId: "not-offered" }) });
    await handleReactionQuery(payload);
    expect(diagnostic).toHaveBeenCalledTimes(2);
    expect(wait.mock.calls[0][0].buttons.map(b => !!b.default)).toEqual([true, false, false]);
    unsubscribe();
    unsubscribes.splice(0).forEach(fn => fn());
    register({ id: "none", recommend: () => ({ optionId: "none" }) });
    await handleReactionQuery(payload);
    expect(wait.mock.calls[1][0].buttons.map(b => !!b.default)).toEqual([false, false, true]);
  });

  it("keeps ordinary query failure behavior but propagates errors for an awaited checkpoint", async () => {
    const { actor, payload } = setup();
    const gm = { id: "gm", active: true, isGM: true };
    game.users = [gm]; game.user = gm;
    actor.testUserPermission = () => true;
    wait.mockRejectedValue(new Error("native window failed"));
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(await askReaction(actor, payload)).toBeNull();
      await expect(askReaction(actor, payload, { strictErrors: true })).rejects.toThrow("native window failed");
    } finally { warning.mockRestore(); }
  });

  it("cannot certify a selected native null use for a checkpoint", async () => {
    const { actor, payload } = setup();
    const activity = { uuid: payload.options[0].activity, actor,
      item: { type: "weapon", system: {} }, use: vi.fn(async () => null) };
    const original = fromUuid;
    globalThis.fromUuid = uuid => uuid === activity.uuid ? Promise.resolve(activity) : original(uuid);
    wait.mockResolvedValue("use0");
    await expect(handleReactionQuery({ ...payload, checkpoint: true })).rejects.toThrow("no confirmed native message");
    expect(activity.use).toHaveBeenCalledOnce();
  });
});
