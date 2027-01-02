/**
 * §16.41: choosing the weapon to enchant among those of the targeted creature (Elemental Weapon) — one portrait per weapon, those
 * the enchantment refuses (already magical…) greyed out with their reason. The interface asks; runtime/spells/enchant.mjs casts.
 */

import { enchantableWeapons, ownCastingWeapons } from "../adapter/spells/enchant.mjs";
import { isAttunement } from "../adapter/characters/attunement.mjs";
import { loc, esc } from "../runtime/shared.mjs";
import { weaponCard, pickCard } from "./cards.mjs";

/** Returns the uuid of the chosen weapon, or null. */
export async function askEnchantWeapon(activity, actor) {
  const weapons = enchantableWeapons(activity, actor);
  const cards = weapons.map(weaponCard).join("");
  return pickCard({ title: `${activity.item.name} — ${actor?.name ?? ""}`, icon: "fa-solid fa-khanda", width: 480,
    content: weapons.length ? `<div class="dnd5e-combat-forms">${cards}</div>` : `<p>${esc(loc("Enchant.Aucune", { name: actor?.name ?? "" }))}</p>`,
    label: loc("Enchant.Choisir") });
}

/**
 * #520: the held melee weapon a cantrip is cast through (Booming Blade of Tasha's module, whose item has no `enchant` activity) — asked
 * only when the caster holds several. Returns its uuid, or null (none held, window closed).
 */
export async function askCastingWeapon(activity) {
  const weapons = ownCastingWeapons(activity.actor);
  if ( weapons.length === 1 ) return weapons[0].uuid;
  return pickCard({ title: activity.item.name, icon: "fa-solid fa-khanda", width: 480,
    content: weapons.length ? `<div class="dnd5e-combat-forms">${weapons.map(weaponCard).join("")}</div>`
      : `<p>${esc(loc("Enchant.Aucune", { name: activity.actor?.name ?? "" }))}</p>`,
    label: loc("Enchant.Choisir") });
}

/**
 * #172: the use card of an attunement that enchants the feature itself (`attunedStrike`) invites to drop an item on it; dropped on the
 * Unarmed Strike, the copy of Elemental Strike rolled a second damage die. The area goes, the rest of the card stays.
 */
export function withoutDropZone(message, html) {
  const area = html.querySelector?.("enchantment-application");
  if ( area && isAttunement(message.getAssociatedItem?.()) ) area.remove();
}
