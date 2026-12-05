import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../module/scripts/runtime/shared.mjs", () => ({ log: vi.fn(), loc: k => k }));
vi.mock("../module/scripts/runtime/router.mjs", () => ({ route: vi.fn() }));
const ask = vi.fn();
vi.mock("../module/scripts/adapter/messages.mjs", () => ({
  askDamageType: (...a) => ask(...a),
  damageTypeChoices: a => a.types ?? []
}));

const { setLevelPicker, levelChoiceDialog, blockedWithoutSlot, damageTypeFirstDialog } = await import("../module/scripts/runtime/usage.mjs");

function spell(slots, { level=1, type="utility" }={}) {
  return { type, requiresSpellSlot: true, item: { name: "Fou rire", system: { level } }, actor: { system: { spells: slots } } };
}
const usage = slot => ({ consume: { spellSlot: true }, spell: { slot } });
const slots = { spell1: { value: 1, max: 2, level: 1 }, spell2: { value: 1, max: 1, level: 2 }, spell3: { value: 0, max: 1, level: 3 } };

beforeEach(() => { globalThis.game = { settings: { get: () => true } }; });
afterEach(() => { setLevelPicker(null); delete globalThis.game; });

describe("level picker (api.ui.setLevelPicker)", () => {
  it("nothing registered: the dnd5e dialog", () => expect(levelChoiceDialog(spell(slots), usage("spell1"), {})).toBeNull());

  it("replaces the dialog and sets the chosen slot and upcast", async () => {
    const picker = vi.fn(async () => "spell2");
    setLevelPicker(picker);
    const config = usage("spell1");
    const dialog = levelChoiceDialog(spell(slots), config, {});
    const act = spell(slots);
    await expect(dialog.create(act, config, {})).resolves.toBe(config);
    expect(picker).toHaveBeenCalledWith(act, { level: 1, slot: "spell1" });
    expect(config.spell.slot).toBe("spell2");
    expect(config.scaling).toBe(1);
  });

  it("cancel rejects without error, like a closed dialog", async () => {
    setLevelPicker(async () => null);
    const dialog = levelChoiceDialog(spell(slots), usage("spell1"), {});
    await expect(dialog.create(spell(slots), usage("spell1"), {})).rejects.toBeUndefined();
  });

  it("no higher level available: no picker", () => {
    setLevelPicker(async () => "spell1");
    expect(levelChoiceDialog(spell(slots, { level: 2 }), usage("spell2"), {})).toBeNull();
  });

  it("a picker error returns control to the dnd5e dialog", async () => {
    setLevelPicker(async () => { throw new Error("boom"); });
    const fallback = { create: vi.fn(async (a, c) => c) };
    const config = usage("spell1");
    vi.spyOn(console, "error").mockImplementation(() => {});
    await levelChoiceDialog(spell(slots), config, { applicationClass: fallback }).create(spell(slots), config, {});
    expect(fallback.create).toHaveBeenCalled();
  });
});

describe("no slot available, picker registered", () => {
  const empty = { spell1: { value: 0, max: 2, level: 1 }, spell2: { value: 0, max: 1, level: 2 } };
  it("nothing opens or launches", () => {
    setLevelPicker(async () => null);
    expect(blockedWithoutSlot(spell(empty), usage("spell1"))).toBe(true);
    expect(blockedWithoutSlot(spell(slots), usage("spell1"))).toBe(false);
  });
  it("without a picker or forced reroll: usual behavior (§77)", () => {
    expect(blockedWithoutSlot(spell(empty), usage("spell1"))).toBe(false);
    setLevelPicker(async () => null);
    expect(blockedWithoutSlot(spell(empty), { ...usage("spell1"), "dnd5e-combat": { forced: true } })).toBe(false);
  });
});

describe("damage type at use, before level", () => {
  const orb = () => ({ ...spell(slots), types: ["acid", "fire"] });
  beforeEach(() => {
    ask.mockReset();
    globalThis.foundry = { utils: { setProperty: (o, p, v) => { const k = p.split("."); let x = o;
      k.slice(0, -1).forEach(s => { x = (x[s] ??= {}); }); x[k.at(-1)] = v; } } };
  });
  afterEach(() => { delete globalThis.foundry; });

  it("asks for the type, stores it on the card, then opens the level picker", async () => {
    const order = [];
    ask.mockImplementation(async () => { order.push("type"); return "fire"; });
    const inner = { create: vi.fn(async (a, c) => { order.push("level"); return c; }) };
    const config = usage("spell1");
    const message = {};
    const dialog = damageTypeFirstDialog(orb(), config, { configure: true }, message, { inner });
    await expect(dialog.create(orb(), config, {})).resolves.toBe(config);
    expect(order).toEqual(["type", "level"]);
    expect(config["dnd5e-combat"].damageTypePick).toBe("fire");
    expect(message.data.flags["dnd5e-combat"].damageTypePick).toBe("fire");
  });

  it("cancel: nothing launches", async () => {
    ask.mockResolvedValue(null);
    const dialog = damageTypeFirstDialog(orb(), usage("spell1"), { configure: true }, {});
    await expect(dialog.create(orb(), usage("spell1"), {})).rejects.toBeUndefined();
  });

  it("already chosen (Bar), no choice, or no dialog: no question", () => {
    expect(damageTypeFirstDialog(orb(), { "dnd5e-combat": { damageTypePick: "acid" } }, { configure: true }, {})).toBeNull();
    expect(damageTypeFirstDialog(spell(slots), usage("spell1"), { configure: true }, {})).toBeNull();
    expect(damageTypeFirstDialog(orb(), usage("spell1"), { configure: false }, {})).toBeNull();
  });
});
