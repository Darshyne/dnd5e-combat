/**
 * #464 — a weapon with two attacks, one for the Attack action and one for the Bonus Action (the Soulknife's Psychic Blade: « after you
 * attack with the blade on your turn »): which one a click or a menu entry of that weapon makes. Pure rule.
 */

/**
 * @param {object} args
 * @param {object[]} args.others     The weapon's other attacks: `{ cost, melee, spends, issues }` — `spends`: it uses up something else
 *                                   than its cost (a charge, a limited use), which stays the player's choice; `issues`: its budget refusals.
 * @param {boolean} args.melee       Is the weapon's main attack a melee one? (The other one must be of the same kind.)
 * @param {string[]} args.issues     The main attack's budget refusals (core/turn/turn.mjs, `checkUse`).
 * @param {boolean} args.struck      Has the wielder attacked with this weapon, with the Attack action, this turn?
 * @returns {number}  The index in `others` of the Bonus Action attack to make, or -1: the main attack, as always — its refusal then shows.
 */
export function secondAttack({ others=[], melee=true, issues=[], struck=false }={}) {
  if ( !struck || !issues.includes("noAction") ) return -1;
  return others.findIndex(o => (o.cost === "bonus") && (o.melee === melee) && !o.spends && !o.issues.length);
}
