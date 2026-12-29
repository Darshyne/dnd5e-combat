import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { offerPunchAndGrab } from "../module/scripts/runtime/punch-and-grab.mjs";
import { STEPS } from "../module/scripts/core/engine/action.mjs";
import { askChoice } from "../module/scripts/adapter/engine/choices.mjs";
import { strikeAgainst } from "../module/scripts/adapter/areas/areas.mjs";
import { currentTurnKey } from "../module/scripts/adapter/turn/turn.mjs";
import { rangeStatus } from "../module/scripts/runtime/engine/actions.mjs";

vi.mock("../module/scripts/adapter/engine/choices.mjs", async original => ({ ...await original(), askChoice: vi.fn() }));
vi.mock("../module/scripts/adapter/areas/areas.mjs", async original => ({ ...await original(), strikeAgainst: vi.fn() }));
vi.mock("../module/scripts/adapter/turn/basics.mjs", async original => ({
  ...await original(),
  grappleShoveOf: actor => actor.grappleSave
}));
vi.mock("../module/scripts/adapter/content/content.mjs", async original => ({
  ...await original(),
  identifierOf: item => ({ id: item.system?.identifier })
}));
vi.mock("../module/scripts/adapter/turn/turn.mjs", async original => ({
  ...await original(),
  combatantFor: actor => actor.combatant,
  currentTurnKey: vi.fn(),
  isOwnTurn: combatant => combatant.own
}));
vi.mock("../module/scripts/runtime/engine/actions.mjs", async original => ({ ...await original(), rangeStatus: vi.fn(), contactRefusal: () => null }));

describe("Punch and Grab", () => {
  const turn = "combat.1.0";
  const applied = { type: "applied" };
  const damage = { messageId: "damage" };
  const victim = "Scene.scene.Token.victim";
  const attacker = "Scene.scene.Token.source";
  let source, target, spent, resolution, flags;

  beforeEach(() => {
    vi.resetAllMocks();
    flags = {};
    const feat = { type: "feat", system: { identifier: "grappler" } };
    const grappleEffect = { statuses: new Set(["grappled"]) };
    const grappleSave = { item: { effects: new Map([["grapple", grappleEffect]]) }, applicableEffects: [{ _id: "grapple" }] };
    const combatant = {
      id: "combatant",
      own: true,
      getFlag: (_, key) => flags[key],
      setFlag: async (_, key, value) => { flags[key] = value; },
      unsetFlag: async (_, key) => { delete flags[key]; }
    };
    const parent = {};
    const actor = { uuid: "Actor.grappler", type: "character", items: [feat], grappleSave, combatant, statuses: new Set() };
    source = { actor, parent };
    target = { actor: { type: "npc", statuses: new Set(), effects: [] }, parent, name: "Target" };
    spent = { combatant: combatant.id, unarmedAttackTurn: turn };
    const usage = { speaker: { scene: "scene", token: "source" }, getFlag: (_, key) => key === "spent" ? spent : undefined };
    resolution = { origin: "usage", step: STEPS.DONE, plan: { attack: true }, damageRoll: damage, targets: [{ token: victim, hit: true }] };

    vi.stubGlobal("CONFIG", { DND5E: {} });
    vi.stubGlobal("game", { messages: new Map([["usage", usage]]), i18n: { localize: k => k, format: k => k } });
    vi.stubGlobal("fromUuidSync", uuid => new Map([[attacker, source], [victim, target]]).get(uuid));
    currentTurnKey.mockReturnValue(turn);
    rangeStatus.mockReturnValue({ out: false, blind: false });
    askChoice.mockResolvedValue({ id: "0" });
    strikeAgainst.mockResolvedValue({ id: "follow-up" });
  });

  afterEach(() => vi.unstubAllGlobals());

  it("uses the standard failed-save grapple on the hit target at most once per turn", async () => {
    await Promise.all([offerPunchAndGrab(resolution, applied), offerPunchAndGrab(resolution, applied)]);
    expect(askChoice).toHaveBeenCalledOnce();
    expect(strikeAgainst).toHaveBeenCalledExactlyOnceWith(source.actor.grappleSave, source, target,
      expect.objectContaining({ event: "punchAndGrab", choice: "grapple" }));
    expect(flags.punchAndGrabTurn).toBe(turn);
  });

  it("leaves the use available when the player declines", async () => {
    askChoice.mockResolvedValueOnce({ id: "skip" });
    await offerPunchAndGrab(resolution, applied);
    expect(strikeAgainst).not.toHaveBeenCalled();
    await offerPunchAndGrab(resolution, applied);
    expect(strikeAgainst).toHaveBeenCalledOnce();
  });

  it("skips attacks made outside the Attack action or after the turn changes", async () => {
    spent.unarmedAttackTurn = null;
    await offerPunchAndGrab(resolution, applied);
    spent.unarmedAttackTurn = turn;
    spent.offhand = true;
    await offerPunchAndGrab(resolution, applied);
    spent.offhand = false;
    currentTurnKey.mockReturnValue("combat.1.1");
    await offerPunchAndGrab(resolution, applied);
    expect(askChoice).not.toHaveBeenCalled();
  });

  it("skips an unqualified target or a miss", async () => {
    rangeStatus.mockReturnValueOnce({ out: true, blind: false });
    await offerPunchAndGrab(resolution, applied);
    resolution.targets[0].hit = false;
    await offerPunchAndGrab(resolution, applied);
    expect(askChoice).not.toHaveBeenCalled();
  });

  it("does not use up the turn if the follow-up card fails to create", async () => {
    strikeAgainst.mockRejectedValueOnce(new Error("card failed"));
    await expect(offerPunchAndGrab(resolution, applied)).rejects.toThrow("card failed");
    expect(flags.punchAndGrabTurn).toBeUndefined();
  });
});
