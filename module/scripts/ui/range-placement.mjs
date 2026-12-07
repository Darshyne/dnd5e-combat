/**
 * Approach to the range of an area-origin point (§190): the path ends on a caster cell from which the shape is in range and
 * clear. Candidate cells and the path are recalculated during placement, then validated on confirmation.
 */

import { clearPathTo } from "../adapter/attack/cover.mjs";
import { cellUnder, planPath, sizeOf } from "../adapter/movement/movement.mjs";
import { committedPosition } from "../adapter/turn/turn.mjs";
import { rangedAreaOf, rangedCenter, rangedTooFar } from "../adapter/areas/self-area.mjs";
import { movementCap } from "../runtime/engine/actions.mjs";

const MAX_CANDIDATES = 40000;
let previewKey = null;
let cachedPreview = null;

/** A placement starts or ends: invalidates the hover-cached path. */
export function clearRangePlacementPreview() {
  previewKey = null;
  cachedPreview = null;
}

/** A plan toward positions from which all shapes are in range and clear. */
export function rangePlacementPlan(area, shapes) {
  const token = area?.token;
  const grid = token?.parent?.grid;
  if ( !token?.object || !Array.isArray(shapes) || !shapes.length || !grid?.isSquare ) return null;
  if ( !shapes.some(shape => rangedTooFar(area, shape)) ) return null;

  const pos = committedPosition(token);
  const size = sizeOf(token);
  const first = rangedCenter(shapes[0]);
  const cell = cellUnder(token, first);
  const body = ((pos.width || 1) * grid.distance) / 2;
  const slack = Math.max(...shapes.map(shape => shape.type === "rectangle"
    ? (shape.width / 2) * (grid.distance / grid.size) : 0));
  const reach = Math.ceil((area.range + body + slack) / grid.distance) + 2;
  const span = Math.ceil(Math.max(...shapes.map(shape => {
    const center = rangedCenter(shape);
    return Math.max(Math.abs(center.x - first.x), Math.abs(center.y - first.y)) / Math.min(grid.sizeX, grid.sizeY);
  })));
  const radius = reach + span;
  if ( ((radius * 2) + 1) ** 2 > MAX_CANDIDATES ) return null;

  const cells = [];
  for ( let i = cell.i - radius; i <= cell.i + radius; i++ ) {
    for ( let j = cell.j - radius; j <= cell.j + radius; j++ ) {
      const topLeft = grid.getTopLeftPoint({ i, j });
      const candidate = { ...pos, x: topLeft.x, y: topLeft.y };
      if ( shapes.some(shape => rangedTooFar(area, shape, null, candidate)
        || (clearPathTo(token, rangedCenter(shape), null, candidate) === false)) ) continue;
      cells.push({ i, j });
    }
  }
  if ( !cells.length ) return null;
  const plan = planPath(token, { cells, level: pos.level }, { maxCost: movementCap(token), throughDoors: true });
  return plan ? { token, plan, area, cells, level: pos.level, far: true } : null;
}

/** The path to the active preview shape, or null if it is already in range. */
export function previewRangePlacement(activity, shapes) {
  const area = rangedAreaOf(activity);
  if ( !area || !shapes?.length ) return null;
  const centers = shapes.map(shape => rangedCenter(shape)).map(point => `${Math.round(point.x)}:${Math.round(point.y)}`).join("|");
  const pos = committedPosition(area.token);
  const key = `${area.token.uuid}|${pos.x},${pos.y},${pos.level ?? ""}|${centers}`;
  if ( key === previewKey ) return cachedPreview;
  previewKey = key;
  cachedPreview = rangePlacementPlan(area, shapes) ?? { token: area.token, plan: null, area, far: shapes.some(shape => rangedTooFar(area, shape)) };
  return cachedPreview;
}
