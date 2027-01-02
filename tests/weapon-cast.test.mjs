import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { castsThroughOwnWeapon, castingWeapons, weaponChargeData } from "../module/scripts/core/spells/weapon-cast.mjs";
import { castsWithOwnWeapon, ownCastingWeapons } from "../module/scripts/adapter/spells/enchant.mjs";
import { outcomeSourcesOf } from "../module/scripts/adapter/engine/usage.mjs";
import { CONTENT } from "../module/scripts/content/index.mjs";

// Issue #520: Booming Blade of `dnd-tashas-cauldron` has two `damage` activities and neither an `enchant` activity nor an attack of its
// own. Its damage for moving was rolled on the designated creature at once and no weapon attack was made. Synthetic examples, without
// Foundry; the activity ids are the module's.

describe("a cantrip cast through the caster's own weapon: the three shapes (#520)", () => {
  const entry = CONTENT["booming-blade"];

  it("the shipped rules this rests on", () => {
    expect(entry.enchantTarget).toBe("ownWeapon");
    expect(entry.oneAttack).toBe(true);
    expect(CONTENT["true-strike"]).toMatchObject({ enchantTarget: "ownWeapon", oneAttack: true });
  });

  it("damage activities only: the third shape", () => {
    expect(castsThroughOwnWeapon({ type: "damage", entry, activityTypes: ["damage", "damage"] })).toBe(true);
  });

  it("the two other shapes are left as they are: an enchant activity, an attack of the spell", () => {
    expect(castsThroughOwnWeapon({ type: "enchant", entry, activityTypes: ["enchant", "attack", "attack"] })).toBe(false);
    expect(castsThroughOwnWeapon({ type: "damage", entry, activityTypes: ["enchant", "damage"] })).toBe(false);
    expect(castsThroughOwnWeapon({ type: "damage", entry, activityTypes: ["attack", "damage"] })).toBe(false);
    expect(castsThroughOwnWeapon({ type: "attack", entry, activityTypes: ["attack"] })).toBe(false);
  });

  it("the contrary: a damage activity of any other item rolls as before", () => {
    expect(castsThroughOwnWeapon({ type: "damage", entry: null, activityTypes: ["damage"] })).toBe(false);
    expect(castsThroughOwnWeapon({ type: "damage", entry: {}, activityTypes: ["damage"] })).toBe(false);
    expect(castsThroughOwnWeapon({ type: "damage", entry: { enchantTarget: "ownWeapon" }, activityTypes: ["damage"] })).toBe(false);
    expect(castsThroughOwnWeapon({ type: "damage", entry: { enchantTarget: "weapon", oneAttack: true }, activityTypes: ["damage"] })).toBe(false);
    expect(castsThroughOwnWeapon({ type: "damage", entry: CONTENT["eldritch-smite"] ?? {}, activityTypes: ["damage"] })).toBe(false);
  });

  it("the weapon of the cast: held, melee, not natural", () => {
    const held = { id: "a", equipped: true, melee: true, natural: false };
    const list = [held, { id: "b", equipped: false, melee: true, natural: false }, { id: "c", equipped: true, melee: false, natural: false },
      { id: "d", equipped: true, melee: true, natural: true }];
    expect(castingWeapons(list)).toEqual([held]);
    expect(castingWeapons(null)).toEqual([]);
  });

  it("the weapon's charge: an applied enchantment of the spell that changes nothing", () => {
    const data = weaponChargeData({ name: "Booming Blade", img: "i.webp", activityUuid: "Actor.a.Item.s.Activity.dnd5eactivity000", messageUuid: "ChatMessage.m" });
    expect(data).toMatchObject({ type: "enchantment", transfer: true, disabled: false, name: "Booming Blade", origin: "Actor.a.Item.s.Activity.dnd5eactivity000",
      system: { origin: { activity: "Actor.a.Item.s.Activity.dnd5eactivity000", message: "ChatMessage.m" } } });
    expect(data.system.changes).toBeUndefined();
    expect(weaponChargeData({ name: "x", img: "y", activityUuid: "z" }).system.origin).toEqual({ activity: "z" });
  });
});

describe("the same, read on an item (#520)", () => {
  const docs = new Map();
  const saved = {};
  beforeAll(() => {
    for ( const key of ["game", "fromUuidSync"] ) saved[key] = globalThis[key];
    globalThis.game = { settings: { get: () => ({}) }, user: { isGM: false }, actors: { get: () => null }, messages: { get: () => null } };
    globalThis.fromUuidSync = uuid => docs.get(uuid) ?? null;
  });
  afterAll(() => {
    for ( const [key, value] of Object.entries(saved) ) globalThis[key] = value;
  });

  const ACTOR = "Actor.aaaaaaaaaaaaaaaa";
  /** The actor's items, as Foundry's collection gives them (`filter` over the values). */
  class Items extends Map { filter(test) { return [...this.values()].filter(test); } }
  const actor = { items: new Items() };
  const spellOf = (id, identifier, types) => {
    const item = { id, name: identifier, type: "spell", documentName: "Item", uuid: `${ACTOR}.Item.${id}`, actor, flags: {}, effects: new Map(),
      system: { identifier } };
    item.system.activities = types.map((type, i) => ({ id: `act${i}AAAAAAAAAAAA`, type, item, actor, uuid: `${item.uuid}.Activity.act${i}AAAAAAAAAAAA` }));
    for ( const a of item.system.activities ) docs.set(a.uuid, a);
    actor.items.set(id, item);
    return item;
  };
  const weaponOf = (id, { equipped=true, kind="martialM", attack="melee", effects=[] }={}) => {
    const item = { id, name: id, img: `${id}.webp`, type: "weapon", documentName: "Item", uuid: `${ACTOR}.Item.${id}`, actor, flags: {},
      effects: new Map(effects.map(e => [e._id, e])), system: { identifier: id, equipped, type: { value: kind } } };
    item.system.activities = [{ id: "atkAAAAAAAAAAAAA", type: "attack", attack: { type: { value: attack } }, item, actor }];
    actor.items.set(id, item);
    return item;
  };

  it("the module's Booming Blade (two damage activities) is cast through the weapon, either activity", () => {
    const spell = spellOf("boomAAAAAAAAAAAA", "booming-blade", ["damage", "damage"]);
    expect(spell.system.activities.map(a => castsWithOwnWeapon(a))).toEqual([true, true]);
  });

  it("the contraries: the enchant shape, the attack shape, another spell's damage", () => {
    expect(spellOf("enchAAAAAAAAAAAA", "booming-blade", ["enchant"]).system.activities.map(a => castsWithOwnWeapon(a))).toEqual([false]);
    expect(spellOf("atkkAAAAAAAAAAAA", "booming-blade", ["attack", "damage"]).system.activities.map(a => castsWithOwnWeapon(a))).toEqual([false, false]);
    expect(spellOf("otheAAAAAAAAAAAA", "magic-missile", ["damage"]).system.activities.map(a => castsWithOwnWeapon(a))).toEqual([false]);
    expect(castsWithOwnWeapon(null)).toBe(false);
  });

  it("the weapons offered: the held melee ones", () => {
    actor.items.clear();
    weaponOf("rapier"); weaponOf("stowed", { equipped: false }); weaponOf("bow", { attack: "ranged" }); weaponOf("claws", { kind: "natural" });
    expect(ownCastingWeapons(actor)).toEqual([{ uuid: `${ACTOR}.Item.rapier`, name: "rapier", img: "rapier.webp", refusal: null }]);
  });

  it("the charged weapon's attack carries the spell's declarations (its hit marks, its extra damage), once", () => {
    actor.items.clear();
    const spell = spellOf("boomAAAAAAAAAAAA", "booming-blade", ["damage", "damage"]);
    const charge = { _id: "chargeAAAAAAAAAA", disabled: false, isAppliedEnchantment: true,
      ...weaponChargeData({ name: spell.name, img: "i.webp", activityUuid: spell.system.activities[0].uuid }) };
    const rapier = weaponOf("rapier", { effects: [charge] });
    expect(outcomeSourcesOf(rapier).map(i => i.name)).toEqual(["rapier", "booming-blade"]);
    expect(outcomeSourcesOf(weaponOf("dagger")).map(i => i.name)).toEqual(["dagger"]);
  });
});
