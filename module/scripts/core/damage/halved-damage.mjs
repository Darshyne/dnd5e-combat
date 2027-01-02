/**
 * Content key `halvesDamageWith: { effect }` — while a creature carries this effect of the item (the Cloaker's Attach), the item's owner
 * halves the damage it takes, round down, and that creature takes the same amount. Pure rules; read and played in
 * runtime/damage/halved-damage.mjs.
 */

/** What a damage list may hold that is not damage: never halved, never shared. */
const NOT_DAMAGE = new Set(["healing", "temphp", "maximum"]);

/** The key's errors. Empty = valid. */
export function validateHalvesDamageWith(rule, at, isId) {
  const valid = rule && (typeof rule === "object") && !Array.isArray(rule) && isId(rule.effect) && (Object.keys(rule).length === 1);
  return valid ? [] : [`${at}halvesDamageWith: { effect: effect id }`];
}

/**
 * The damage halved, round down on the whole and not type by type: the values of the parts add up to the half.
 * @param {{type?: string, value: number}[]} parts  As dnd5e calculated them, Resistances included.
 * @param {number} amount                           The total of that calculation.
 * @returns {{amount: number, values: number[]}|null}  null: no damage to halve.
 */
export function halvedDamage(parts, amount) {
  if ( !(amount > 0) ) return null;
  const counts = d => !NOT_DAMAGE.has(d.type) && (d.value > 0);
  const whole = Math.trunc(parts.reduce((sum, d) => sum + (counts(d) ? d.value : 0), 0));
  if ( whole <= 0 ) return null;
  const half = Math.floor(whole / 2);
  const values = parts.map(d => counts(d) ? Math.floor(d.value / 2) : d.value);
  let left = half - parts.reduce((sum, d, i) => sum + (counts(d) ? values[i] : 0), 0);
  for ( let i = 0; (i < parts.length) && (left > 0); i++ ) {
    if ( !counts(parts[i]) || (values[i] === parts[i].value / 2) ) continue;
    values[i]++;
    left--;
  }
  return { amount: Math.max(0, amount - (whole - half)), values };
}

/**
 * What an undo gives back, the shares of the undone damage included. A creature hurt by the action AND by the share gets the Hit Points it had
 * before the first of the two, whichever came first.
 * @param {{actor: string, restore: {value: number, temp: number}, failures?: number}[]} hp  `undoPlan(…).hp`, most recent first.
 * @param {{actor: string, restore: {value: number, temp: number}, failures?: number}[]} shares
 */
export function withShares(hp, shares) {
  const out = hp.map(h => ({ ...h }));
  for ( const s of shares ) {
    const own = out.findLast(h => h.actor === s.actor);   // the one written last
    if ( !own ) { out.push({ actor: s.actor, restore: s.restore, failures: s.failures }); continue; }
    own.restore = { ...own.restore, value: Math.max(own.restore.value, s.restore.value), temp: Math.max(own.restore.temp ?? 0, s.restore.temp ?? 0) };
    if ( s.failures > 0 ) own.failures = (own.failures ?? 0) + s.failures;
  }
  return out;
}
