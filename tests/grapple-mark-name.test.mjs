/** MNU-109: the « Grappling: … » effect on the grappler is stored and read by its player: it has the victim's public name. */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";

const world = vi.hoisted(() => ({ handlers: [], victim: null, grappler: null }));
vi.mock("../module/scripts/runtime/router.mjs", () => ({
  route: (hook, fn, { label }={}) => { if ( (hook === "createActiveEffect") && (label === "grapple: grappler's mark") ) world.handlers.push(fn); }
}));
vi.mock("../module/scripts/runtime/shared.mjs", () => ({
  loc: (key, data) => (data?.name ? `${key}: ${data.name}` : key), notice: () => {}, log: () => {}, rolledAndShown: async () => {}, tokenOfActor: () => null
}));
vi.mock("../module/scripts/adapter/attack/grapple.mjs", async importOriginal => ({
  ...(await importOriginal()), grapplerOf: () => world.grappler, grappledTokenOf: () => world.victim, grapplingMarksOf: () => []
}));

const saved = globalThis.CONST;
beforeAll(async () => {
  globalThis.CONST = { ...saved, ACTIVE_EFFECT_SHOW_ICON: { ALWAYS: 2 } };
  (await import("../module/scripts/runtime/attack/grapple.mjs")).registerGrapple();
});
afterAll(() => { globalThis.CONST = saved; });

/** The effect the grappler receives when it grapples a victim with this nameplate setting. */
async function markFor(displayName) {
  const made = [];
  world.victim = { name: "Dragon", displayName, uuid: "Token.v" };
  world.grappler = { name: "Hero", createEmbeddedDocuments: async (_type, [data]) => made.push(data) };
  await world.handlers[0]({ uuid: "Effect.g", statuses: new Set(["grappled"]) });
  return made[0];
}

describe("the grappler's mark", () => {
  it("a victim whose name is not shown to everybody: « Creature », still linked to it", async () => {
    const mark = await markFor(0);
    expect(mark.name).toBe("Empoignade.Marque: Menu.Creature");
    expect(mark.flags["dnd5e-combat"].grappling).toEqual({ target: "Token.v", effect: "Effect.g" });
  });
  it("opposite: a name shown to everybody is printed", async () => {
    expect((await markFor(50)).name).toBe("Empoignade.Marque: Dragon");
  });
});
