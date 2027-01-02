/**
 * #520: a cantrip cast through one attack with the caster's own weapon (content `enchantTarget: "ownWeapon"` and `oneAttack`) comes
 * in three shapes. Two are in the item itself: an `enchant` activity on the weapon (True Strike; the weapon's attack is offered as soon
 * as the enchantment is placed, ui/pointer-offers.mjs), or an `attack` activity of the spell. The third has neither, only `damage`
 * activities (Booming Blade and Green-Flame Blade of `dnd-tashas-cauldron`: the damage for moving or for the second creature, the extra
 * damage on a hit). Used as written, such an activity rolled its dice on the designated creature at once and no attack was made.
 * It is cast like the first shape instead: the weapon is chosen, it carries a bare enchantment of the spell for its one attack
 * (adapter/spells/enchant.mjs, `chargeWeapon`), and the activity's own damage is not rolled (adapter/engine/usage.mjs) — the entry's
 * declarations deal it when the rule says so.
 */

/** Is this the use of a damage activity of such a cantrip, whose item has no activity to carry the attack? */
export function castsThroughOwnWeapon({ type, entry, activityTypes=[] }={}) {
  return (type === "damage") && (entry?.enchantTarget === "ownWeapon") && (entry?.oneAttack === true)
    && !activityTypes.some(t => (t === "enchant") || (t === "attack"));
}

/**
 * The weapons such a cast can be made with: held, with a melee attack, and not a natural weapon ("the weapon used in the spell's
 * casting", a material component).
 * @param {{ equipped: boolean, natural: boolean, melee: boolean }[]} weapons
 */
export function castingWeapons(weapons) {
  return (weapons ?? []).filter(w => w.equipped && w.melee && !w.natural);
}

/** The bare enchantment the weapon carries until its attack: the spell's name and image, its activity as origin, nothing changed. */
export function weaponChargeData({ name, img, activityUuid, messageUuid=null }) {
  return { type: "enchantment", name, img, origin: activityUuid, disabled: false, transfer: true,
    duration: { value: 1, units: "turns", expiry: "turnStart" },
    system: { origin: { activity: activityUuid, ...(messageUuid ? { message: messageUuid } : {}) } } };
}
