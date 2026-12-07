/**
 * BG3-style range: whenever an action has a range (targeting, area placement, hovering an action in the menu or neighboring bar), its
 * outline around the acting token — a circle by default; with `rangeShape` set to “grid”, stepped according to the scene diagonal rule on
 * the scene (square for 1-1-1, octagon for 5-10-5…) or a hexagon on a hex grid. Solid outline: normal range; pale:
 * long range (disadvantage). The setting changes only the drawing: applied range always follows the scene rule.
 * Client settings: `rangeDisplay`, `rangeDisplayOutOfCombat`, `rangeShape`.
 */

import { MODULE_ID } from "../constants.mjs";
import { reachRows, rowsOutline } from "../core/range-shape.mjs";
import { footprintOf } from "../adapter/movement/movement.mjs";
import { committedPosition, combatantFor } from "../adapter/turn/turn.mjs";
import { reachCells } from "../runtime/engine/actions.mjs";

/** Beyond this, long range is not drawn (a 600-ft long arc would cover the whole scene). */
const MAX_LONG_CELLS = 200;

let ring = null;
let shown = null;

const readSetting = (key, fallback) => {
  try { return game.settings.get(MODULE_ID, key); }
  catch { return fallback; }
};

/** The name of the scene diagonal rule (`EQUIDISTANT`, `ALTERNATING_1`…). */
function ruleName(grid) {
  return Object.entries(CONST.GRID_DIAGONALS).find(([, v]) => v === grid.diagonals)?.[0] ?? "EQUIDISTANT";
}

/** The outline `cells` cells from a token: a polygon (square grid) or a circle `{ x, y, radius }`. */
export function rangeShapeOf(token, cells, { circle=readSetting("rangeShape", "circle") !== "grid" }={}) {
  const grid = token.parent.grid;
  if ( grid.isSquare && !circle ) {
    const origin = grid.getTopLeftPoint({ i: 0, j: 0 });
    return { points: rowsOutline(reachRows(footprintOf(token), cells, ruleName(grid)), { w: grid.sizeX, h: grid.sizeY }, origin) };
  }
  const pos = committedPosition(token);
  const w = (pos.width ?? token._source.width ?? 1) * grid.sizeX;
  const h = (pos.height ?? token._source.height ?? 1) * grid.sizeY;
  const x = pos.x + (w / 2);
  const y = pos.y + (h / 2);
  if ( grid.isHexagonal && !circle ) {
    const radius = (cells * grid.size) + (Math.max(w, h) / 2);
    const qOriented = [CONST.GRID_TYPES.HEXODDQ, CONST.GRID_TYPES.HEXEVENQ].includes(grid.type);
    const offset = qOriented ? 0 : (Math.PI / 6);
    const points = Array.from({ length: 6 }, (_, index) => {
      const angle = offset + ((index * Math.PI) / 3);
      return [x + (radius * Math.cos(angle)), y + (radius * Math.sin(angle))];
    }).flat();
    return { points };
  }
  return { x, y, radius: (cells * grid.size) + (Math.max(w, h) / 2) };
}

/** Should the outline be shown for this token (settings, combat)? */
function wanted(token) {
  if ( readSetting("rangeDisplay", true) === false ) return false;
  if ( readSetting("rangeDisplayOutOfCombat", true) !== false ) return true;
  return !!(token?.actor && combatantFor(token.actor));
}

function draw(graphics, shape) {
  if ( shape.points ) graphics.drawPolygon(shape.points);
  else graphics.drawCircle(shape.x, shape.y, shape.radius);
}

/**
 * Shows the range of `activity` around `token` (a TokenDocument). `mode`: the attack mode (“thrown”…). Nothing for a
 * personal, unlimited or special range. Replaces the displayed outline.
 */
export function showRange(token, activity, { mode=null }={}) {
  const doc = token?.document ?? token;
  if ( !canvas?.ready || !doc?.object || (doc.parent !== canvas.scene) || !activity ) return clearRange();
  if ( !wanted(doc) ) return clearRange();
  const reach = reachCells(activity, mode);
  if ( !reach ) return clearRange();
  const key = `${doc.uuid}|${activity.uuid}|${mode ?? ""}|${doc._source.x},${doc._source.y},${doc._source.level ?? ""}|${reach.normal},${reach.long}`;
  if ( ring && !ring.destroyed && (shown?.key === key) ) return;
  clearRange();
  const color = Number(foundry.utils.Color.from(game.user?.color)) || 0xffcc33;
  const g = new PIXI.Graphics();
  g.eventMode = "none";
  if ( (reach.long > reach.normal) && (reach.long <= MAX_LONG_CELLS) ) {
    g.lineStyle(2, color, 0.45);
    draw(g, rangeShapeOf(doc, reach.long));
  }
  g.lineStyle(3, color, 0.9).beginFill(color, 0.07);
  draw(g, rangeShapeOf(doc, reach.normal));
  g.endFill();
  (canvas.controls ?? canvas.stage).addChild(g);
  ring = g;
  shown = { key, token: doc, activity, mode };
}

/** Clears the range outline. */
export function clearRange() {
  if ( ring && !ring.destroyed ) ring.destroy();
  ring = null;
  shown = null;
}

/** The displayed outline (token, activity, mode), or null. */
export const rangeShown = () => shown;

/** The outlined token moved: the outline follows it. */
export function onRangeTokenUpdate(doc, changes) {
  if ( !shown || (shown.token !== doc) ) return;
  if ( !["x", "y", "width", "height", "level"].some(k => k in (changes ?? {})) ) return;
  const { token, activity, mode } = shown;
  showRange(token, activity, { mode });
}
