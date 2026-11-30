/**
 * A preview of a spell at a slot level, for an interface that offers upcasting (the bar's level drawer):
 * what dnd5e scales (`Item5e#scaledClone`: damage, formulas in `@item.level`) and what the engine content makes
 * depend on the slot — the target count (§16.33, `targetCount`), projectile count (§16.27, `projectileCount`), duration and
 * concentration (§403, `durationByLevel`).
 */

import { atCastLevel } from "../core/usage.mjs";
import { durationAtLevel, timeUnitOf } from "../core/durations.mjs";
import { contentOf } from "./content.mjs";
import { projectilesOf, projectileCount, targetCount } from "./projectiles.mjs";

/** The label for a tier duration (§403): “8 hours”, or “until dispelled” (`seconds` null). */
function tierLabel(seconds) {
  if ( seconds === null ) return game.i18n.localize(CONFIG.DND5E.timePeriods?.perm ?? "DND5E.TimePerm");
  const { value, unit } = timeUnitOf(seconds);
  return dnd5e.utils?.formatTime?.(value, unit) ?? `${value} ${unit}`;
}

/**
 * The spell for `activity` cast with a slot of level `level`: `{ level, scaling, range, damage, targets, projectiles,
 * duration, concentration }`. `targets`: the number of creatures targeted if the activity targets a count (null otherwise); `projectiles`:
 * the number of projectiles for a spell that fires them (null otherwise); `duration`: the duration label at this level. Null for
 * an activity that is not a spell or a cantrip.
 * @param {object} activity  A spell activity (the one that spends the slot).
 * @param {number} level     The slot level.
 * @returns {object|null}
 */
export function castPreview(activity, level) {
  const item = activity?.item;
  if ( (item?.type !== "spell") ) return null;
  const base = Math.trunc(Number(item.system?.level) || 0);
  if ( base <= 0 ) return null;
  const cast = Math.max(base, Math.trunc(Number(level) || base));
  const scaling = cast - base;
  const scaled = atCastLevel(activity, scaling) ?? activity;
  const labels = scaled.labels ?? {};
  const damage = (labels.damage ?? []).map(d => d?.label).filter(Boolean).join(" + ") || null;
  const hasCount = !!(activity.target?.affects?.count || item.system?.target?.affects?.count);
  const targets = hasCount ? targetCount(activity, { level: cast }) : null;
  const projectiles = projectilesOf(item) ? projectileCount(activity, { level: cast }) : null;
  const concentrates = !!(item.requiresConcentration ?? item.system?.properties?.has?.("concentration"));
  const tier = durationAtLevel(contentOf(item).entry?.durationByLevel, cast);
  return {
    level: cast,
    scaling,
    range: labels.range ?? item.labels?.range ?? null,
    damage,
    targets,
    projectiles,
    duration: tier ? tierLabel(tier.seconds) : (labels.duration ?? item.labels?.duration ?? null),
    concentration: tier ? (concentrates && tier.concentration) : concentrates
  };
}
