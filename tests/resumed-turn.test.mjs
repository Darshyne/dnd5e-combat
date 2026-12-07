import { afterEach, describe, it, expect, vi } from "vitest";
import { currentTurnKey } from "../module/scripts/adapter/turn.mjs";
import { freshBudget, reactionAvailable, rekeyReactionForResume, turnUnspent } from "../module/scripts/core/turn.mjs";
import { combatApi } from "../module/scripts/runtime/combat-events.mjs";

afterEach(() => vi.unstubAllGlobals());

describe("reprise de tour et budget", () => {
  it("n'autorise pas une seconde réaction dans le tour repris si une a été dépensée pendant l'attente", () => {
    const original = "combat.2.1";
    const duringWait = { ...freshBudget({ reactions: 3 }), reaction: 2, reactedAt: "combat.2.4" };
    const resumed = rekeyReactionForResume(duringWait, original);

    expect(reactionAvailable(duringWait, original)).toBe(true);
    expect(reactionAvailable(resumed, original)).toBe(false);
  });

  it("reconnaît le budget sans dépense et refuse actions ou mouvement déjà pris", () => {
    const fresh = freshBudget();
    expect(turnUnspent(fresh, fresh)).toBe(true);
    expect(turnUnspent({ ...fresh, action: 0 }, fresh)).toBe(false);
    expect(turnUnspent(fresh, fresh, 5)).toBe(false);
  });

  it("keeps the original turn key after the combatant moves in the initiative order", () => {
    const combat = {
      id: "combat", started: true, round: 2, turn: 5, combatant: { id: "delayed" },
      getFlag: () => ({ combatantId: "delayed", round: 2, turnKey: "combat.2.1" })
    };
    vi.stubGlobal("game", { combat });

    expect(currentTurnKey()).toBe("combat.2.1");
  });

  it("uses the current initiative index for ordinary turns", () => {
    const combat = { id: "combat", started: true, round: 2, turn: 5, combatant: { id: "other" }, getFlag: () => null };
    vi.stubGlobal("game", { combat });

    expect(currentTurnKey()).toBe("combat.2.5");
  });

  it("counts a successive extra turn as new, even while the resumed-turn marker is still present", () => {
    const flags = {
      resumedTurn: { combatantId: "delayed", round: 2, turnKey: "combat.2.1" },
      extraTurn: { round: 2, turn: 5, n: 1 }
    };
    const combat = {
      id: "combat", started: true, round: 2, turn: 5, combatant: { id: "delayed" },
      getFlag: (_module, key) => flags[key]
    };
    vi.stubGlobal("game", { combat });

    expect(combatApi.isResumedTurn()).toBe(false);
    expect(combatApi.isResumedTurn(combat, { combatantId: "delayed", round: 2, extra: 1 })).toBe(false);
    expect(currentTurnKey()).toBe("combat.2.5+1");
  });
});
