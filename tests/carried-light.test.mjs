import { afterEach, describe, it, expect, vi } from "vitest";
import { burnSeconds, lightPlan, burnoutPlan, burnParts, handsOf } from "../module/scripts/core/light.mjs";
import { validateEntry } from "../module/scripts/core/content.mjs";
import { GEAR } from "../module/scripts/content/gear.mjs";
import { burnOut, carriedLightConfig, receiveCarriedLight, remainingOf, setCarriedLight } from "../module/scripts/adapter/carried-lights.mjs";
import { executeNativeLight, lightsApi } from "../module/scripts/runtime/lights.mjs";

afterEach(() => vi.unstubAllGlobals());

describe("§121 : durée et combustible des sources portées", () => {
  it("convertit la durée", () => {
    expect(burnSeconds({ value: 1, units: "hour" })).toBe(3600);
    expect(burnSeconds({ value: 6, units: "hour" })).toBe(21600);
    expect(burnSeconds(undefined)).toBeNull();
  });
  it("torche : neuve, entamée, consumée", () => {
    expect(lightPlan({ stored: undefined, full: 3600 })).toEqual({ ok: true, left: 3600, refill: false });
    expect(lightPlan({ stored: 1200, full: 3600 })).toEqual({ ok: true, left: 1200, refill: false });
    expect(lightPlan({ stored: 0, full: 3600 })).toEqual({ ok: true, left: 3600, refill: false });
  });
  it("lampe : remplie, entamée, vide avec ou sans flasque", () => {
    expect(lightPlan({ stored: undefined, full: 21600, fuel: true })).toEqual({ ok: true, left: 21600, refill: false });
    expect(lightPlan({ stored: 600, full: 21600, fuel: true })).toEqual({ ok: true, left: 600, refill: false });
    expect(lightPlan({ stored: 0, full: 21600, fuel: true, hasFuel: true })).toEqual({ ok: true, left: 21600, refill: true });
    expect(lightPlan({ stored: 0, full: 21600, fuel: true, hasFuel: false })).toEqual({ ok: false, reason: "noFuel" });
  });
  it("sans durée : rien à compter", () => {
    expect(lightPlan({ stored: undefined, full: null })).toEqual({ ok: true, left: null, refill: false });
  });
  it("consumée : la torche part, la lampe se vide", () => {
    expect(burnoutPlan({ fuel: false })).toEqual({ consume: true, stored: undefined });
    expect(burnoutPlan({ fuel: true })).toEqual({ consume: false, stored: 0 });
  });
  it("affiche heures et minutes", () => {
    expect(burnParts(3600)).toEqual({ h: 1, m: 0 });
    expect(burnParts(3599)).toEqual({ h: 1, m: 0 });
    expect(burnParts(19200)).toEqual({ h: 5, m: 20 });
    expect(burnParts(30)).toEqual({ h: 0, m: 1 });
  });
  it("compte les mains occupées", () => {
    expect(handsOf([])).toEqual({ used: 0, free: 2 });
    expect(handsOf([{ name: "Épée longue", hands: 1 }])).toEqual({ used: 1, free: 1 });
    expect(handsOf([{ name: "Épée longue", hands: 1 }, { name: "Bouclier", hands: 1 }])).toEqual({ used: 2, free: 0 });
    expect(handsOf([{ name: "Épée à deux mains", hands: 2 }])).toEqual({ used: 2, free: 0 });
    expect(handsOf([{ name: "Dague", hands: 1 }, { name: "Dague", hands: 1 }, { name: "Arc", hands: 2 }])).toEqual({ used: 4, free: 0 });
  });
  it("le contenu livré est valide (durée, combustible)", () => {
    for ( const id of ["torch", "candle", "lamp", "lantern-hooded", "lantern-bullseye", "bullseye-lantern"] ) {
      expect(validateEntry(GEAR[id]), id).toEqual([]);
      expect(burnSeconds(GEAR[id].carriedLight.burn), id).toBeGreaterThan(0);
    }
    for ( const id of ["lamp", "lantern-hooded", "lantern-bullseye", "bullseye-lantern"] ) expect(GEAR[id].carriedLight.fuel, id).toBe("oil");
    expect(validateEntry({ carriedLight: { bright: 5, dim: 10, units: "ft", burn: { value: 1, units: "day" } } }).length).toBe(1);
    expect(validateEntry({ carriedLight: { bright: 5, dim: 10, units: "ft", fuel: "" } }).length).toBeGreaterThan(0);
  });
});

describe("fournisseur de lumières portées", () => {
  it("appelle une seule fois le fournisseur choisi et lui laisse éteindre sa propre source", async () => {
    let selected = "test-lights";
    let lit = false;
    vi.stubGlobal("game", { settings: { get: () => selected } });
    vi.stubGlobal("Hooks", { callAll: vi.fn() });
    const flags = new Map();
    const actor = { isOwner: true, uuid: "Actor.a", items: new Map(), effects: [] };
    const item = { id: "torch", actor, system: { quantity: 1 }, getFlag: (_scope, key) => flags.get(key),
      setFlag: async (_scope, key, value) => flags.set(key, value), unsetFlag: async (_scope, key) => flags.delete(key) };
    actor.items.set(item.id, item);
    const execute = vi.fn(async (_item, action) => {
      lit = action === "on";
      return { changed: true, lit };
    });
    const unregister = lightsApi.registerProvider({
      id: selected, read: () => ({ lit }), execute
    });
    try {
      expect(await Promise.all([lightsApi.execute(item, "on"), lightsApi.execute(item, "on")])).toEqual([
        { changed: true, lit: true }, { changed: false, reason: "unavailable" }
      ]);
      selected = "core";
      expect(lightsApi.provider(item)).toBe("test-lights");
      expect(await lightsApi.execute(item, "off")).toEqual({ changed: true, lit: false });
      expect(execute.mock.calls.map(([, action]) => action)).toEqual(["on", "off"]);
      expect(Hooks.callAll.mock.calls.map(([hook, event]) => [hook, event.action])).toEqual([
        ["dnd5e-combat.carriedLightChanged", "on"], ["dnd5e-combat.carriedLightChanged", "off"]
      ]);
      expect(lightsApi.provider(item)).toBe("core");
    } finally { unregister(); }
  });
});

it("éteint la source précédente et garde sa réserve lorsqu'une autre source prend sa main", async () => {
  vi.stubGlobal("CONFIG", { DND5E: { movementUnits: {} } });
  vi.stubGlobal("game", { time: { worldTime: 50 } });
  const effects = [];
  effects.has = id => effects.some(effect => effect.id === id);
  const actor = {
    effects, items: [],
    async createEmbeddedDocuments(_type, [source]) {
      const effect = {
        id: source.origin, start: { time: 50 }, duration: source.duration,
        getFlag: (scope, key) => source.flags[scope]?.[key],
        async delete() { effects.splice(effects.indexOf(effect), 1); }
      };
      effects.push(effect);
      return [effect];
    }
  };
  actor.items.has = id => actor.items.some(item => item.id === id);
  function makeItem(id) {
    const flags = new Map();
    const item = {
      id, uuid: `Actor.a.Item.${id}`, actor, system: { quantity: 1, equipped: false },
      getFlag: (_scope, key) => flags.get(key),
      setFlag: async (_scope, key, value) => flags.set(key, value),
      unsetFlag: async (_scope, key) => flags.delete(key),
      async update(patch) {
        item.system.equipped = patch["system.equipped"];
        if ( patch["flags.dnd5e-combat.equippedToLight"] ) flags.set("equippedToLight", true);
      }
    };
    actor.items.push(item);
    return item;
  }
  const torch = makeItem("torch");
  const candle = makeItem("candle");
  const token = { parent: { grid: { units: "ft" } } };
  await setCarriedLight(torch, true, token, GEAR.torch.carriedLight);
  game.time.worldTime = 170;
  expect(await setCarriedLight(candle, true, token, GEAR.candle.carriedLight)).toMatchObject({
    changed: true, replaced: ["torch"]
  });
  expect(torch.getFlag("dnd5e-combat", "burnLeft")).toBe(3480);
  expect(torch.system.equipped).toBe(false);
  expect(candle.system.equipped).toBe(true);
  expect(effects.map(effect => effect.id)).toEqual([candle.uuid]);
});

describe("profils et transfert de lumières portées", () => {
  it("convertit les rayons de référence une fois pour chaque scène", () => {
    vi.stubGlobal("CONFIG", { DND5E: { movementUnits: { ft: { conversion: 1 }, m: { conversion: 10 / 3 } } } });
    const torch = GEAR.torch.carriedLight;
    expect(carriedLightConfig(torch, false, { grid: { units: "m" } })).toMatchObject({
      bright: 6, dim: 12, angle: 360, color: null, animation: torch.animation
    });
    const metric = { bright: 3, dim: 6, units: "m", angle: 53, color: "#b25d19", animation: { type: "pulse" } };
    expect(validateEntry({ carriedLight: metric })).toEqual([]);
    expect(carriedLightConfig(metric, false, { grid: { units: "ft" } })).toMatchObject({
      bright: 10, dim: 20, angle: 53, color: metric.color, animation: metric.animation
    });
    const lantern = GEAR["lantern-hooded"].carriedLight;
    expect(carriedLightConfig(lantern, true, { grid: { units: "ft" } })).toMatchObject({
      bright: 0, dim: 5, angle: 360, color: null, animation: null
    });
  });

  it("lit une durée en secondes selon l'heure du monde, même si le résumé d'effet est ancien", () => {
    vi.stubGlobal("game", { time: { worldTime: 125 } });
    expect(remainingOf({ start: { time: 100 }, duration: { value: 60, units: "seconds", secondsRemaining: 60 } })).toBe(35);
    game.time.worldTime = 160;
    expect(remainingOf({ start: { time: 100 }, duration: { value: 60, units: "seconds" } })).toBe(0);
    expect(remainingOf({ duration: { value: 60, secondsRemaining: 60 },
      updateDuration: () => ({ secondsRemaining: 0 }) })).toBe(0);
  });

  it("retire une unité de torche consumée par défaut et conserve la quantité si l’option est désactivée", async () => {
    const item = { name: "Torche", system: { identifier: "torch", quantity: 2 },
      getFlag: vi.fn(), update: vi.fn() };
    vi.stubGlobal("fromUuidSync", () => item);
    const effect = { getFlag: (_module, key) => ({ carriedLightOf: "Actor.a.Item.b",
      carriedLightProfile: GEAR.torch.carriedLight })[key] };
    expect(await burnOut(effect, { consumeTorches: false })).toMatchObject({ consumed: false, gone: false });
    expect(item.update).not.toHaveBeenCalled();
    expect(await burnOut(effect)).toMatchObject({ consumed: true, gone: false });
    expect(item.update).toHaveBeenCalledWith({ "system.quantity": 1 });
  });

  it("avertit si la lanterne est vide et annonce la recharge et l’extinction dans le chat", async () => {
    const format = (key, data) => `${key} ${data.sourceName ?? data.item} ${data.fuelName ?? ""}`;
    const warn = vi.fn();
    const create = vi.fn(async () => {});
    vi.stubGlobal("game", { time: { worldTime: 50 }, i18n: { format, localize: key => key },
      users: [{ isGM: true, id: "gm" }] });
    vi.stubGlobal("ui", { notifications: { warn } });
    vi.stubGlobal("foundry", { utils: { escapeHTML: value => value } });
    vi.stubGlobal("CONFIG", { DND5E: { movementUnits: {} } });
    vi.stubGlobal("canvas", { scene: { grid: { units: "ft" } } });
    vi.stubGlobal("ChatMessage", { implementation: { create, getSpeaker: () => ({}) } });
    const effects = [];
    effects.has = id => effects.some(effect => effect.id === id);
    const actor = { name: "Séra", isOwner: true, effects, items: [],
      async createEmbeddedDocuments(_type, [source]) {
        const effect = { id: "glow", duration: source.duration, start: { time: 50 },
          getFlag: (scope, key) => source.flags[scope]?.[key],
          async delete() { effects.splice(effects.indexOf(effect), 1); } };
        effects.push(effect);
        return [effect];
      }
    };
    const flags = new Map([["burnLeft", 0]]);
    const item = { id: "lantern", uuid: "Actor.a.Item.lantern", name: "Lanterne", actor,
      system: { identifier: "lantern-hooded", quantity: 1, equipped: true }, getFlag: (_scope, key) => flags.get(key),
      setFlag: async (_scope, key, value) => flags.set(key, value), unsetFlag: async (_scope, key) => flags.delete(key) };
    actor.items.push(item);
    actor.items.has = id => actor.items.some(entry => entry.id === id);
    const profile = { ...GEAR["lantern-hooded"].carriedLight,
      fuels: [{ identifier: "oil", seconds: 21600 }, { identifier: "oil", seconds: 28800 }] };
    expect(await executeNativeLight(item, "on", { profile })).toMatchObject({ changed: false, reason: "noFuel" });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("Lumiere.PasDeCombustible"));
    const oil = { id: "oil", name: "Huile", system: { identifier: "oil", quantity: 1 }, delete: vi.fn() };
    actor.items.push(oil);
    const wait = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce("1");
    foundry.applications = { api: { DialogV2: { wait } } };
    expect(await executeNativeLight(item, "on", { profile })).toMatchObject({ changed: false, reason: "cancelled" });
    expect(oil.delete).not.toHaveBeenCalled();
    expect(await executeNativeLight(item, "on", { profile })).toMatchObject({ changed: true, refilled: "Huile", left: 28800 });
    expect(wait.mock.calls[0][0].content).toContain("06:00");
    expect(wait.mock.calls[0][0].content).toContain("08:00");
    expect(oil.delete).toHaveBeenCalledOnce();
    expect(await executeNativeLight(item, "off", { profile })).toMatchObject({ changed: true, lit: false });
    expect(create.mock.calls.map(([message]) => message.content)).toEqual([
      expect.stringContaining("Chat.Refilled Lanterne Huile"), expect.stringContaining("Chat.Extinguished Lanterne")
    ]);
    expect(await executeNativeLight(item, "on", { profile })).toMatchObject({ changed: true, left: 28800, refilled: null });
    expect(wait).toHaveBeenCalledTimes(2);
  });

  it("reprend une lanterne allumée sans chercher d'huile et la range si les mains sont prises", async () => {
    vi.stubGlobal("CONFIG", { DND5E: { movementUnits: {} } });
    const actor = { isOwner: true, items: [], createEmbeddedDocuments: vi.fn(async () => [{}]) };
    const item = { actor, name: "Lanterne", uuid: "Actor.a.Item.b", update: vi.fn(), setFlag: vi.fn() };
    const token = { parent: { grid: { units: "ft" } } };
    const contents = { profile: GEAR["lantern-hooded"].carriedLight, down: true, left: 140 };
    expect(await receiveCarriedLight(item, token, contents)).toBe(true);
    const [, [effect]] = actor.createEmbeddedDocuments.mock.calls[0];
    expect(effect.duration).toEqual({ value: 140, units: "seconds", expiry: null });
    expect(effect.system.changes).toContainEqual({ key: "token.light.dim", value: "5", type: "upgrade", phase: "initial" });
    expect(effect.flags["dnd5e-combat"].hooded).toBe(true);
    actor.items.push({ type: "weapon", system: { equipped: true, properties: new Set(["two"]) } });
    expect(await receiveCarriedLight(item, token, contents)).toBe(false);
    expect(item.setFlag).toHaveBeenCalledWith("dnd5e-combat", "burnLeft", 140);
    expect(actor.createEmbeddedDocuments).toHaveBeenCalledTimes(1);
  });
});
