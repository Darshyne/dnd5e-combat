/**
 * Issue #416, step H1: the text of an area's height label, shown while the "Show area heights" key is held (ui/area-heights.mjs).
 * Pure: every height comes in the scene's units, already read by the caller from what the engine holds (the region's band, the true
 * ball, the true Cone), and is shown counted from `base`, the floor of the level on screen — as Foundry shows token elevations.
 * Each label is a list of lines `{ key, data }`; the caller localizes them (`HauteurZones.<key>`) and formats the numbers.
 */

/** Rounded to the hundredth, as the core rounds its measurement labels. */
const round = v => Math.round(v * 100) / 100;
const finite = v => Number.isFinite(v);

/**
 * The line for a height band `{ bottom, top }` (±Infinity or null when open): both ends, one end, or none.
 * @param {{bottom?: number|null, top?: number|null}} band
 * @param {number} [base=0]
 * @returns {{key: string, data: object}}
 */
export function bandLine({ bottom=null, top=null }={}, base=0) {
  const b = finite(bottom) ? round(bottom - base) : null;
  const t = finite(top) ? round(top - base) : null;
  if ( (b !== null) && (t !== null) ) return { key: "Band", data: { bottom: b, top: t } };
  if ( b !== null ) return { key: "From", data: { bottom: b } };
  if ( t !== null ) return { key: "UpTo", data: { top: t } };
  return { key: "NoLimit", data: {} };
}

/**
 * A true ball's line: its bottom and top hold only at its centre (AOE-48: lower at its edge).
 * @param {{centre: number, radius: number}} ball  Height of the centre and radius, scene units.
 * @param {number} [base=0]
 */
export function sphereLine({ centre, radius }, base=0) {
  return { key: "Sphere", data: { bottom: round(centre - radius - base), top: round(centre + radius - base) } };
}

/**
 * A level true Cone's line: the height of its point, and the band it reaches at its far end — its length times the tangent of half its
 * opening, above and below the point (AOE-45, AOE-166). Near the point it reaches almost nothing: no single "top" is given.
 * @param {{point: number, length: number, angle: number}} cone  Point height and length (scene units), full opening (degrees).
 * @param {number} [base=0]
 */
export function coneLine({ point, length, angle }, base=0) {
  const half = length * Math.tan((angle * Math.PI) / 360);
  return { key: "Cone", data: { point: round(point - base), bottom: round(point - half - base), top: round(point + half - base) } };
}

/**
 * The whole label of an area: its name, its height line (the true shape when the engine has one, else the band), and, for the GM, a
 * hidden area's mark.
 * @param {object} area
 * @param {string} area.name
 * @param {{bottom?: number|null, top?: number|null}} [area.band]
 * @param {{centre: number, radius: number}|null} [area.sphere]
 * @param {{point: number, length: number, angle: number}|null} [area.cone]
 * @param {boolean} [area.hidden=false]
 * @param {number} [base=0]
 * @returns {{name: string, lines: {key: string, data: object}[]}}
 */
export function heightLabel({ name, band=null, sphere=null, cone=null, hidden=false }, base=0) {
  let line;
  if ( sphere && finite(sphere.centre) && (sphere.radius > 0) ) line = sphereLine(sphere, base);
  else if ( cone && finite(cone.point) && (cone.length > 0) && (cone.angle > 0) ) line = coneLine(cone, base);
  else line = bandLine(band ?? {}, base);
  const lines = [line];
  if ( hidden ) lines.push({ key: "Hidden", data: {} });
  return { name: name ?? "", lines };
}

/**
 * Which areas get a label on this client: only those placed from an activity (never the GM's own regions), drawn for this user, on the
 * level shown; a player also needs the label's point in sight (Foundry masks an area's drawing outside a player's vision), and never
 * gets a hidden one. Plain records, so the rule is testable without Foundry.
 * @param {{fromActivity: boolean, drawn: boolean, hidden: boolean, inSight: boolean}} area
 * @param {boolean} isGM
 */
export function labelShown({ fromActivity, drawn, hidden, inSight }, isGM) {
  if ( !fromActivity || !drawn ) return false;
  if ( isGM ) return true;
  return !hidden && inSight;
}
