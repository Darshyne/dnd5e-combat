/**
 * Core#452: what a reaction that raises the AC (`use` step with `acBonus`: Shield) would change to the hit that opened its window.
 */
import { currentAc } from "../../adapter/engine/reactions.mjs";
import { coverAcBonus } from "../../core/attack/cover.mjs";
import { missesAc } from "../../core/attack/attack.mjs";

/**
 * Adds `stops` (true: the hit will miss) to the options that raise the AC; the others are left as they are. The AC is read as it will be
 * once the reaction is taken (`askHitReactions`): the sheet's, the cover of the verdict, the bonus. dnd5e adds no bonus to an AC that is
 * overridden on the sheet: the reaction then stops nothing.
 * @param {object[]} options
 * @param {object} resolution
 * @param {object} target      The target's entry in the resolution.
 * @param {Actor} actor
 * @returns {Promise<object[]>}
 */
export async function withAcVerdict(options, resolution, target, actor) {
  if ( !options.some(o => o.acBonus) || !resolution.attack?.roll ) return options;
  const sheet = await currentAc(target.token, { sheet: target.cover?.manual === true });
  const base = (sheet === null) ? null : sheet + (coverAcBonus(target.cover) ?? 0);
  const overridden = Number.isFinite(actor.system?.attributes?.ac?.override);
  return options.map(o => o.acBonus
    ? { ...o, stops: missesAc(resolution.attack.roll, (base === null) ? null : base + (overridden ? 0 : o.acBonus)) } : o);
}
