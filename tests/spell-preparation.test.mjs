import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { compendiumSpellChoice, restSpellChoice, restSpellGroups, restSpellLimits } from "../module/scripts/adapter/spell-preparation.mjs";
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
  createEmbeddedDocuments = vi.fn(async (_type, data) => data);
  deleteEmbeddedDocuments = vi.fn();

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
  settings.mockReset().mockImplementation(scope => scope === "dnd5e" ? "modern" : "sheet");
  vi.stubGlobal("Hooks", { callAll: vi.fn() });
  vi.stubGlobal("game", { users: [], settings: { get: settings, register: vi.fn() },
    i18n: { lang: "en", localize: key => key, format: key => key } });
  vi.stubGlobal("foundry", {
    applications: { api: { DialogV2: { wait } } },
    utils: { escapeHTML: value => value.replaceAll("<", "&lt;") }
  });
  vi.stubGlobal("CONFIG", { Item: { documentClass: {} }, queries: {}, DND5E: { spellLevels: { 1: "Level 1" }, spellcasting: {
    spell: { slots: true, key: "spell", calculateSlots: level => level >= 5 ? { 1: 4, 2: 3, 3: 2 } : { 1: 2 } }
  } } });
  vi.stubGlobal("ui", { notifications: { warn: vi.fn() } });
  registerSpellPreparation();
});

afterEach(() => vi.unstubAllGlobals());

const uuid = id => `Compendium.test.spells.Item.${id}`;

function compendium(spells, onRender) {
  const entries = spells.map(id => ({
    uuid: uuid(id), type: "spell", system: { identifier: id, level: 1 },
    toObject() { return { _id: id, type: this.type, system: { ...this.system } }; }
  }));
  class Browser extends EventTarget {
    static fetch = vi.fn().mockResolvedValue(entries);
    selected = new Set();
    constructor(options) {
      super();
      this.options = options;
    }
    render() { return onRender(this); }
    async _renderResult() {
      const checkbox = { setAttribute: vi.fn() };
      return { querySelector: () => checkbox, classList: { add: vi.fn() } };
    }
  }
  const list = { identifiers: new Set(spells), indexes: entries };
  vi.stubGlobal("dnd5e", { applications: { CompendiumBrowser: Browser }, registry: { spellLists: {
    forType: vi.fn(() => list)
  } } });
  vi.stubGlobal("fromUuid", vi.fn(async value => entries.find(entry => entry.uuid === value)));
  settings.mockImplementation(scope => scope === "dnd5e" ? "modern" : "compendium");
  return Browser;
}

function submit(browser, spells) {
  routes.get("dnd5e.compendiumBrowserSelection")(browser, new Set(spells.map(uuid)));
  browser.dispatchEvent(new Event("close"));
}

function grantSource(item, source) {
  item._stats = { compendiumSource: uuid(source) };
  return item;
}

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

  it("ouvre le compendium après confirmation, présélectionne les sorts et échange sans supprimer les sorts verrouillés", async () => {
    const actor = new Character([spellClass("paladin"), spellClass("sorcerer")], [
      grantSource(spell("bless", 1, "paladin"), "bless"),
      grantSource(spell("always", 2, "paladin"), "always"),
      spell("shield", 1, "sorcerer")
    ]);
    const render = vi.fn(async browser => {
      expect(browser.selected).toEqual(new Set([uuid("bless")]));
      expect(browser.options.filters.locked.additional).toEqual({
        level: { min: 1, max: 1 }, spelllist: { "class:paladin": 1 }
      });
      expect(browser.options.selection.max).toBe(3);
      const lockedRow = await browser._renderResult({ uuid: uuid("always") }, "Item");
      expect(lockedRow.querySelector().checked).toBe(true);
      expect(lockedRow.querySelector().disabled).toBe(true);
      submit(browser, ["cure"]);
    });
    compendium(["bless", "always", "cure", "heroism"], render);
    await longRest(actor);
    expect(render).not.toHaveBeenCalled();
    wait.mockResolvedValueOnce(true);
    await longRest(actor);
    expect(actor.createEmbeddedDocuments).toHaveBeenCalledWith("Item", [{
      _stats: { compendiumSource: uuid("cure") }, type: "spell",
      system: { identifier: "cure", level: 1, sourceItem: "class:paladin", method: "spell", prepared: 1 }
    }]);
    expect(actor.deleteEmbeddedDocuments).toHaveBeenCalledExactlyOnceWith("Item", ["bless"]);
  });

  it("ne fait aucun changement en fermant le navigateur et refuse plus d'un échange pour un paladin", async () => {
    const actor = new Character([spellClass("paladin")], [
      grantSource(spell("bless", 1, "paladin"), "bless"),
      grantSource(spell("shield", 1, "paladin"), "shield")
    ]);
    const render = vi.fn(browser => browser.dispatchEvent(new Event("close")));
    compendium(["bless", "shield", "cure", "heroism"], render);
    wait.mockResolvedValue(true);
    await longRest(actor);
    expect(actor.deleteEmbeddedDocuments).not.toHaveBeenCalled();
    render.mockImplementationOnce(browser => submit(browser, ["cure", "heroism"]));
    await longRest(actor);
    expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
    expect(ui.notifications.warn).toHaveBeenCalled();
    const [group] = restSpellGroups(actor);
    expect(compendiumSpellChoice(group, new Set([uuid("shield"), uuid("cure")])).remove).toEqual(["bless"]);
  });

  it("limite le magicien aux UUID de son grimoire et ne modifie que leur état préparé", async () => {
    const actor = wizard();
    actor.items.forEach(item => grantSource(item, item.id));
    compendium(["shield", "sleep"], browser => {
      expect(browser.options.filters.locked.arbitrary).toEqual([
        { k: "uuid", o: "in", v: new Set([uuid("shield"), uuid("sleep")]) }
      ]);
      submit(browser, ["sleep"]);
    });
    wait.mockResolvedValueOnce(true);
    await longRest(actor);
    expect(actor.updateEmbeddedDocuments).toHaveBeenCalledExactlyOnceWith("Item", [
      { _id: "sleep", "system.prepared": 1 }, { _id: "shield", "system.prepared": 0 }
    ]);
    expect(actor.createEmbeddedDocuments).not.toHaveBeenCalled();
    expect(actor.deleteEmbeddedDocuments).not.toHaveBeenCalled();
  });

  it("garde la préparation sur la fiche si un sort du grimoire n'est pas accessible au navigateur", async () => {
    const actor = wizard();
    actor.items.forEach(item => grantSource(item, item.id));
    const render = vi.fn();
    compendium(["shield"], render);
    wait.mockResolvedValueOnce(new Set(["sleep"]));
    await longRest(actor);
    expect(render).not.toHaveBeenCalled();
    expect(actor.updateEmbeddedDocuments).toHaveBeenCalledWith("Item", expect.arrayContaining([
      { _id: "sleep", "system.prepared": 1 }
    ]));
  });

  it("permet à une classe personnalisée de choisir ses sorts appris et à l'acteur de surcharger son mode", () => {
    const cls = spellClass("custom", 5);
    cls.getFlag = (_namespace, key) => key === "spellPreparationOptions" && { mode: "known", maxLevel: 1 };
    const actor = new Character([cls], [spell("shield", 1, "custom")]);
    expect(restSpellGroups(actor, restSpellLimits(actor), "compendium")).toMatchObject([
      { id: "custom", source: "known", maxLevel: 1, limit: Infinity }
    ]);
    actor.getFlag = (_namespace, key) => key === "spellPreparationOptions"
      && { custom: { mode: "list", list: "class:wizard", maxLevel: 2 } };
    expect(restSpellGroups(actor, restSpellLimits(actor), "compendium")).toMatchObject([
      { id: "custom", source: "compendium", list: "class:wizard", maxLevel: 2 }
    ]);
    expect(restSpellGroups(actor, restSpellLimits(actor), "sheet")[0].source).toBe("sheet");
  });

  it("verrouille le sort dans le menu contextuel sans perdre son état à restaurer", async () => {
    const actor = wizard();
    const item = actor.items[0];
    item.actor = actor;
    item.isOwner = true;
    item.update = vi.fn().mockResolvedValue(item);
    const menu = routes.get("dnd5e.getItemContextOptions");
    const options = [];
    menu(item, options);
    await options[0].onClick();
    expect(item.update).toHaveBeenLastCalledWith({
      "flags.dnd5e-combat.spellPreparationLocked": { prepared: 1 }, "system.prepared": 2
    });
    item.system.prepared = 2;
    item.getFlag = (_namespace, key) => key === "spellPreparationLocked" ? { prepared: 1 } : undefined;
    options.length = 0;
    menu(item, options);
    await options[0].onClick();
    expect(item.update).toHaveBeenLastCalledWith({
      "flags.dnd5e-combat.-=spellPreparationLocked": null, "system.prepared": 1
    });
  });

  it("ouvre la préparation depuis le menu de la fiche pour le propriétaire uniquement", async () => {
    const actor = wizard();
    const menu = routes.get("getHeaderControlsBaseActorSheet");
    const controls = [];
    actor.isOwner = false;
    menu({ document: actor }, controls);
    expect(controls).toHaveLength(0);
    actor.isOwner = true;
    menu({ document: actor }, controls);
    expect(controls).toHaveLength(1);
    await controls[0].onClick();
    expect(wait.mock.calls[0][0].content).toContain('data-class="wizard"');
  });
});
