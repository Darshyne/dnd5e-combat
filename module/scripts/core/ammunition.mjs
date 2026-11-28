/**
 * Special ammunition (content key `ammunition`, on the ammunition item): what the round fired by an attack adds to it. Pure.
 *
 *   ammunition: {
 *     onHit?: [activity ids]        activities of the ammunition used against each creature the attack hits (save, damage,
 *                                   healing, effects), in order — Walloping Arrow: Strength save or Prone
 *     ifDamaged?: true              only when the hit dealt damage (Goading Arrow, Arrow of Slaying)
 *     versus?: [creature types]     only against these types (Arrow of Slaying)
 *     exclude?: [creature types]    never against these types (Healing Arrow: undead, constructs)
 *     damageType?: <damage type>    the attack's physical damage becomes this type (Void Arrow: psychic)
 *     noDamage?: true               the attack deals no damage (Healing Arrow: its `onHit` heals instead)
 *     advantage?: "friendly"|"wounded"  Advantage against a friendly creature (Healing Arrow) or a wounded one (Bloodseeker Arrow)
 *     extraDamage?: [{ formula, damageType, versus? }]  dice added to the damage roll, optionally only against these creature
 *                                   types (Sonar Arrow: +2d10 thunder; Blooming Arrow: +1d6 poison against plants)
 *     beforeShot?: <activity id>    an activity of the ammunition the shooter may use before the attack roll (asked in a drawer;
 *                                   Phoenix Arrow: command word, Bonus Action) — offered only while its cost is available
 *     ignoresCover?: true | "half"  the attack ignores half and three-quarters cover ("half": half cover only) — Winged Arrow,
 *                                   Owlbear-Fletched Arrow (like the item key `attackIgnoresCover`)
 *     longRange?: true              no Disadvantage at long range (Winged Arrow)
 *   }
 *
 * Whatever the content declares, every hit with an ammunition item calls the public hook `dnd5e-combat.ammunitionHit` on the
 * active GM (runtime/ammunition.mjs): rare or complex rounds (Phoenix, Deathbomb…) are handled by neighbour modules.
 */
export const AMMO_ADVANTAGE = Object.freeze(["friendly", "wounded"]);
export const PHYSICAL_TYPES = Object.freeze(["bludgeoning", "piercing", "slashing"]);
export const AMMO_KEYS = Object.freeze(["onHit", "ifDamaged", "versus", "exclude", "damageType", "noDamage", "advantage", "extraDamage", "beforeShot", "ignoresCover", "longRange"]);

const isId = v => (typeof v === "string") && /^[A-Za-z0-9]{16}$/.test(v);
const isText = v => (typeof v === "string") && !!v.trim();
const textList = v => Array.isArray(v) && v.length && v.every(isText);

/**
 * Validation of the `ammunition` key. `creatureTypes`: the allowed creature types.
 * @returns {string[]}  Error messages, prefixed by `at`.
 */
export function validateAmmunition(rule, at="", { creatureTypes=null }={}) {
  const shape = `${at}ammunition: { onHit?: [activity ids], ifDamaged?: true, versus?: [creature types], exclude?: [creature types], `
    + "damageType?, noDamage?: true, advantage?: friendly|wounded, extraDamage?: [{ formula, damageType, versus? }], beforeShot?: activity id, ignoresCover?: true|half, longRange?: true }";
  const types = v => textList(v) && (!creatureTypes || v.every(t => creatureTypes.includes(t)));
  const extra = e => (e !== null) && (typeof e === "object") && isText(e.formula) && isText(e.damageType)
    && (!("versus" in e) || types(e.versus)) && Object.keys(e).every(k => ["formula", "damageType", "versus"].includes(k));
  const ok = (rule !== null) && (typeof rule === "object") && !Array.isArray(rule) && Object.keys(rule).length
    && Object.keys(rule).every(k => AMMO_KEYS.includes(k))
    && (!("onHit" in rule) || (Array.isArray(rule.onHit) && rule.onHit.length && rule.onHit.every(isId)))
    && (!("ifDamaged" in rule) || (rule.ifDamaged === true))
    && (!("noDamage" in rule) || (rule.noDamage === true))
    && (!("versus" in rule) || types(rule.versus))
    && (!("exclude" in rule) || types(rule.exclude))
    && (!("damageType" in rule) || isText(rule.damageType))
    && (!("advantage" in rule) || AMMO_ADVANTAGE.includes(rule.advantage))
    && (!("extraDamage" in rule) || (Array.isArray(rule.extraDamage) && rule.extraDamage.length && rule.extraDamage.every(extra)))
    && (!("beforeShot" in rule) || isId(rule.beforeShot))
    && (!("ignoresCover" in rule) || [true, "half"].includes(rule.ignoresCover))
    && (!("longRange" in rule) || (rule.longRange === true));
  return ok ? [] : [shape];
}

/** Does the ammunition's `onHit` apply to this target? `target`: `{ hit, damaged, creatureType }`. */
export function ammoHitApplies(rule, { hit, damaged=false, creatureType=null }={}) {
  if ( !rule || (hit !== true) ) return false;
  if ( rule.ifDamaged && !damaged ) return false;
  if ( rule.versus?.length && !rule.versus.includes(creatureType) ) return false;
  if ( rule.exclude?.length && rule.exclude.includes(creatureType) ) return false;
  return true;
}

/**
 * The damage rolls of an attack fired with this ammunition: physical damage turned into `damageType`, or every part zeroed
 * (`noDamage`). `rolls`: `[{ parts, options: { type, types } }]`, changed in place.
 * @returns {boolean}  Whether anything changed.
 */
export function applyAmmoDamage(rule, rolls) {
  if ( !rule || !Array.isArray(rolls) ) return false;
  let changed = false;
  for ( const roll of rolls ) {
    const options = roll.options ??= {};
    if ( rule.noDamage ) {
      roll.parts = ["0"];
      changed = true;
      continue;
    }
    if ( !rule.damageType ) continue;
    const types = (options.types?.length ? [...options.types] : [options.type]).filter(Boolean);
    if ( !types.length || !types.every(t => PHYSICAL_TYPES.includes(t)) ) continue;
    options.type = rule.damageType;
    options.types = [rule.damageType];
    changed = true;
  }
  return changed;
}

/** The extra damage parts that apply against a creature of this type (unknown type: only those without `versus`). */
export function ammoExtraDamage(rule, creatureType=null) {
  if ( rule?.noDamage ) return [];
  return (rule?.extraDamage ?? []).filter(e => !e.versus?.length || e.versus.includes(creatureType))
    .map(e => ({ formula: e.formula, damageType: e.damageType }));
}

/** Advantage from the ammunition against this target. `target`: `{ friendly, wounded }`. */
export function ammoAdvantage(rule, { friendly=false, wounded=false }={}) {
  if ( rule?.advantage === "friendly" ) return friendly;
  if ( rule?.advantage === "wounded" ) return wounded;
  return false;
}
