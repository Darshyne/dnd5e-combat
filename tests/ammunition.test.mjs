import { describe, it, expect } from "vitest";
import { ammoHitApplies, applyAmmoDamage, ammoAdvantage, ammoExtraDamage, validateAmmunition } from "../module/scripts/core/ammunition.mjs";
import { validateEntry } from "../module/scripts/core/content.mjs";
import { buildEntry } from "../module/scripts/core/recipes.mjs";

describe("special ammunition", () => {
  it("applies its onHit only to a hit that meets its conditions", () => {
    expect(ammoHitApplies({ onHit: ["wallopingImpact0"] }, { hit: true })).toBe(true);
    expect(ammoHitApplies({ onHit: ["wallopingImpact0"] }, { hit: false })).toBe(false);
    expect(ammoHitApplies({ ifDamaged: true }, { hit: true, damaged: false })).toBe(false);
    expect(ammoHitApplies({ versus: ["dragon"] }, { hit: true, creatureType: "humanoid" })).toBe(false);
    expect(ammoHitApplies({ versus: ["dragon"] }, { hit: true, creatureType: "dragon" })).toBe(true);
    expect(ammoHitApplies({ exclude: ["undead", "construct"] }, { hit: true, creatureType: "undead" })).toBe(false);
  });

  it("converts only physical damage, or suppresses all of it", () => {
    const rolls = [{ parts: ["1d8"], options: { type: "piercing", types: ["piercing"] } }, { parts: ["1d6"], options: { type: "fire" } }];
    expect(applyAmmoDamage({ damageType: "psychic" }, rolls)).toBe(true);
    expect(rolls.map(r => r.options.type)).toEqual(["psychic", "fire"]);
    const none = [{ parts: ["1d8 + 3"], options: { type: "piercing" } }];
    applyAmmoDamage({ noDamage: true }, none);
    expect(none[0].parts).toEqual(["0"]);
  });

  it("adds extra dice against the right creatures, never with noDamage", () => {
    const rule = { extraDamage: [{ formula: "2d10", damageType: "thunder" }, { formula: "1d6", damageType: "poison", versus: ["plant"] }] };
    expect(ammoExtraDamage(rule, "humanoid").map(e => e.formula)).toEqual(["2d10"]);
    expect(ammoExtraDamage(rule, "plant").map(e => e.formula)).toEqual(["2d10", "1d6"]);
    expect(ammoExtraDamage({ ...rule, noDamage: true }, "plant")).toEqual([]);
  });

  it("grants Advantage against a friendly or a wounded creature", () => {
    expect(ammoAdvantage({ advantage: "friendly" }, { friendly: true })).toBe(true);
    expect(ammoAdvantage({ advantage: "wounded" }, { friendly: true, wounded: false })).toBe(false);
  });

  it("validates the content key", () => {
    expect(validateAmmunition({ onHit: ["wallopingImpact0"], versus: ["dragon"] }, "", { creatureTypes: ["dragon"] })).toEqual([]);
    expect(validateAmmunition({ onHit: ["short"] })).toHaveLength(1);
    expect(validateAmmunition({ advantage: "always" })).toHaveLength(1);
    expect(validateAmmunition({ versus: ["dragons"] }, "", { creatureTypes: ["dragon"] })).toHaveLength(1);
    expect(validateEntry({ ammunition: { noDamage: true, onHit: ["healingArrow0000"], advantage: "friendly", exclude: ["undead"] } }).errors ?? [])
      .toEqual([]);
  });

  it("is built by the specialAmmunition recipe", () => {
    const { entry, errors } = buildEntry([{ type: "specialAmmunition", values: { activity: "healingArrow0000", noDamage: true,
      advantage: "friendly", exclude: ["undead", "construct"], extraFormula: "1d6", extraType: "poison", extraVersus: ["plant"] } }]);
    expect(errors).toEqual([]);
    expect(entry.ammunition).toEqual({ onHit: ["healingArrow0000"], exclude: ["undead", "construct"], noDamage: true, advantage: "friendly",
      extraDamage: [{ formula: "1d6", damageType: "poison", versus: ["plant"] }] });
    expect(buildEntry([{ type: "specialAmmunition", values: {} }]).errors).toHaveLength(1);
    expect(buildEntry([{ type: "specialAmmunition", values: { extraFormula: "1d6" } }]).errors).toHaveLength(1);
  });

  it("offers an activity before the shot (beforeShot)", () => {
    expect(validateAmmunition({ beforeShot: "phoenixCommand00", damageType: "fire" })).toEqual([]);
    expect(validateAmmunition({ beforeShot: "short" })).toHaveLength(1);
    const { entry, errors } = buildEntry([{ type: "specialAmmunition", values: { damageType: "fire", beforeShot: "phoenixCommand00" } }]);
    expect(errors).toEqual([]);
    expect(entry.ammunition).toEqual({ damageType: "fire", beforeShot: "phoenixCommand00" });
  });

  it("ignores cover and long range (Winged Arrow)", () => {
    expect(validateAmmunition({ ignoresCover: true, longRange: true })).toEqual([]);
    expect(validateAmmunition({ ignoresCover: "half" })).toEqual([]);
    expect(validateAmmunition({ ignoresCover: "all" })).toHaveLength(1);
    expect(validateAmmunition({ longRange: false })).toHaveLength(1);
    const { entry, errors } = buildEntry([{ type: "specialAmmunition", values: { ignoresCover: "anyCover", longRange: true } }]);
    expect(errors).toEqual([]);
    expect(entry.ammunition).toEqual({ ignoresCover: true, longRange: true });
  });
});
