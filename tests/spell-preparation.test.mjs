import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { restSpellChoice, restSpellGroups, restSpellLimits } from "../module/scripts/adapter/spell-preparation.mjs";
import { registerSpellPreparation } from "../module/scripts/ui/spell-preparation.mjs";

const routes = new Map();
vi.mock("../module/scripts/runtime/router.mjs", () => ({ route: (hook, handler) => routes.set(hook, handler) }));

class Character {
  static computeClassProgression(progression, cls) {
    progression[cls.spellcasting.type] = cls.effectiveLevel;
  }

  type = "character";
  name = "Test";
  uuid = "Actor.test";
  isOwner = true;
  testUserPermission = vi.fn(user => user.owner);
  updateEmbeddedDocuments = vi.fn();

  constructor(classes, spells) {
    this.spellcastingClasses = Object.fromEntries(classes.map(cls => [cls.system.identifier, cls]));
    this.items = spells;
  }
}

function spellClass(identifier, effectiveLevel=1, max=3) {
  return { name: identifier, effectiveLevel, spellcasting: { type: "spell" },
    system: { identifier, spellcasting: { preparation: { max } } } };
}

function spell(id, prepared, source="", { level=1, method="spell", cached=false }={}) {
  return { id, name: id, img: "spell.webp", type: "spell",
    system: { sourceItem: source && `class:${source}`, level, method, prepared, countsPrepared: prepared === 1 && level > 0 },
    getFlag: (_namespace, key) => key === "cachedFor" && cached };
}

const longRest = actor => routes.get("dnd5e.restCompleted")(actor, {}, { type: "long" });
const wizard = () => new Character([spellClass("wizard")], [spell("shield", 1, "wizard"), spell("sleep", 0, "wizard")]);
const wait = vi.fn();
const settings = vi.fn();

beforeEach(() => {
  wait.mockReset().mockResolvedValue("keep");
  settings.mockReset().mockImplementation(scope => scope === "dnd5e" ? "modern" : true);
  vi.stubGlobal("Hooks", { callAll: vi.fn() });
  vi.stubGlobal("game", { users: [], settings: { get: settings, register: vi.fn() },
    i18n: { lang: "en", localize: key => key, format: key => key } });
  vi.stubGlobal("foundry", {
    applications: { api: { DialogV2: { wait } } },
    utils: { escapeHTML: value => value.replaceAll("<", "&lt;") }
  });
  vi.stubGlobal("CONFIG", { queries: {}, DND5E: { spellLevels: { 1: "Level 1" }, spellcasting: {
    spell: { slots: true, key: "spell", calculateSlots: level => level >= 5 ? { 1: 4, 2: 3, 3: 2 } : { 1: 2 } }
  } } });
  vi.stubGlobal("ui", { notifications: { warn: vi.fn() } });
  registerSpellPreparation();
});

afterEach(() => vi.unstubAllGlobals());

describe("préparation des sorts au repos long", () => {
  it("sépare les classes, vérifie leurs emplacements et filtre les sorts indisponibles", () => {
    const actor = new Character([spellClass("paladin"), spellClass("wizard", 5), spellClass("sorcerer", 5)], [
      spell("bless", 1, "paladin"), spell("aid", 0, "paladin", { level: 2 }),
      spell("always", 2, "paladin"), spell("cached", 0, "paladin", { cached: true }),
      spell("cantrip", 0, "wizard", { level: 0 }), spell("feature", 2, "wizard", { method: "innate" }),
      spell("fireball", 0, "wizard", { level: 3 }), spell("fly", 0, "sorcerer", { level: 3 }),
      spell("no class", 0)
    ]);
    const groups = restSpellGroups(actor);
    expect(groups.map(group => [group.id, group.spells.map(item => item.id)])).toEqual([
      ["paladin", ["always", "bless"]], ["wizard", ["fireball"]]
    ]);
    expect(restSpellChoice(groups[0], new Set(["bless", "always"]))).toMatchObject({ count: 1, updates: [] });
  });

  it("propose les sorts sans source d’un unique lanceur, en laissant les sorts d'une autre source", () => {
    const otherSource = spell("racial", 0);
    otherSource.system.sourceItem = "race:elf";
    const actor = new Character([spellClass("wizard")], [spell("custom", 0), otherSource]);
    expect(restSpellGroups(actor)[0].spells.map(item => item.id)).toEqual(["custom"]);
  });

  it("exige un remplacement un pour un même quand des places sont libres", () => {
    const actor = new Character([spellClass("ranger")], [
      spell("goodberry", 1, "ranger"), spell("fog cloud", 0, "ranger"), spell("jump", 0, "ranger")
    ]);
    const [group] = restSpellGroups(actor);
    expect(restSpellChoice(group, new Set(["goodberry", "jump"])).error).toBe("Swap");
    expect(restSpellChoice(group, new Set()).error).toBe("Swap");
    expect(restSpellChoice(group, new Set(["jump", "fog cloud"])).error).toBe("Swap");
    expect(restSpellChoice(group, new Set(["jump"]))).toEqual({ count: 1, error: undefined,
      updates: [{ _id: "jump", "system.prepared": 1 }, { _id: "goodberry", "system.prepared": 0 }] });
  });

  it("applique les données de classe, sous-classe et objet, puis laisse le hook les surcharger", async () => {
    const actor = new Character([spellClass("paladin"), spellClass("artificer")], [
      spell("bless", 1, "paladin"), spell("shield", 1, "paladin"),
      spell("cure", 0, "paladin"), spell("heroism", 0, "paladin"), spell("sanctuary", 0, "artificer")
    ]);
    const configured = (id, type, rules) => ({ id, type, getFlag: vi.fn(() => rules) });
    actor.items.push(
      configured("x", "class", { paladin: 0 }),
      configured("y", "subclass", { paladin: 3 }),
      configured("a", "equipment", { paladin: 2, artificer: "any" }),
      configured("z", "feat", { paladin: -1 })
    );
    const groups = restSpellGroups(actor, restSpellLimits(actor));
    expect(groups.map(group => [group.id, group.limit])).toEqual([["paladin", 2], ["artificer", Infinity]]);
    expect(restSpellChoice(groups[0], new Set(["cure", "heroism"]))).toMatchObject({ error: undefined });
    expect(restSpellChoice(groups[0], new Set(["cure"])).error).toBe("SwapMultiple");
    actor.getFlag = vi.fn(() => ({ paladin: 4 }));
    expect(restSpellLimits(actor).get("paladin")).toBe(4);
    Hooks.callAll.mockImplementation((_name, _actor, limits) => limits.set("paladin", 0));
    await longRest(actor);
    expect(Hooks.callAll).toHaveBeenCalledWith("dnd5e-combat.spellPreparationLimits", actor, expect.any(Map));
    expect(wait.mock.calls[0][0].content).toContain('data-class="artificer"');
    expect(wait.mock.calls[0][0].content).not.toContain('data-class="paladin"');
  });

  it("peut inclure une classe de magie de pacte si ses données le demandent", () => {
    const warlock = spellClass("warlock", 5);
    warlock.spellcasting.type = "pact";
    CONFIG.DND5E.spellcasting.pact = { slots: true, key: "pact", calculateSlots: () => ({ 3: 2 }) };
    const actor = new Character([warlock], [
      spell("hex", 1, "warlock", { method: "pact" }),
      spell("fear", 0, "warlock", { method: "pact", level: 3 }),
      spell("banishment", 0, "warlock", { method: "pact", level: 4 })
    ]);
    expect(restSpellGroups(actor)).toEqual([]);
    const [group] = restSpellGroups(actor, new Map([["warlock", 2]]));
    expect(group.spells.map(item => item.id)).toEqual(["hex", "fear"]);
  });

  it("ne lance rien après un repos court ou dans un monde aux règles 2014", async () => {
    const actor = wizard();
    await routes.get("dnd5e.restCompleted")(actor, {}, { type: "short" });
    settings.mockReturnValue("legacy");
    await longRest(actor);
    expect(wait).not.toHaveBeenCalled();
  });

  it("privilégie le propriétaire connecté et rejette la requête d’un joueur sans accès", async () => {
    const actor = wizard();
    const owner = { active: true, owner: true, query: vi.fn().mockResolvedValue(true) };
    game.users.push(owner);
    vi.stubGlobal("fromUuid", vi.fn().mockResolvedValue(actor));
    await longRest(actor);
    const query = "dnd5e-combat.spellPreparationRest";
    expect(owner.query).toHaveBeenCalledWith(query, { actor: actor.uuid }, { timeout: 5000 });
    expect(wait).not.toHaveBeenCalled();
    expect(await CONFIG.queries[query]({ actor: actor.uuid }, { user: { owner: false } })).toBe(false);
    expect(wait).not.toHaveBeenCalled();
    expect(await CONFIG.queries[query]({ actor: actor.uuid }, { user: { isGM: true } })).toBe(true);
    expect(wait).toHaveBeenCalledOnce();
  });

  it("enregistre en un lot, n'écrit rien sur annulation et vérifie le quota avant la sauvegarde", async () => {
    const actor = wizard();
    actor.spellcastingClasses.wizard.system.spellcasting.preparation.max = 1;
    await longRest(actor);
    expect(actor.updateEmbeddedDocuments).not.toHaveBeenCalled();
    wait.mockResolvedValueOnce(new Set(["shield", "sleep"]));
    await longRest(actor);
    expect(actor.updateEmbeddedDocuments).not.toHaveBeenCalled();
    wait.mockResolvedValueOnce(new Set(["sleep"]));
    await longRest(actor);
    expect(actor.updateEmbeddedDocuments).toHaveBeenCalledExactlyOnceWith("Item", [
      { _id: "sleep", "system.prepared": 1 }, { _id: "shield", "system.prepared": 0 }
    ]);
  });

  it("préserve une modification concurrente faite sur la fiche", async () => {
    const actor = wizard();
    wait.mockImplementationOnce(async () => {
      actor.items[0].system.prepared = 2;
      return new Set(["sleep"]);
    });
    await longRest(actor);
    expect(actor.updateEmbeddedDocuments).not.toHaveBeenCalled();
    expect(ui.notifications.warn).toHaveBeenCalled();
  });
});
