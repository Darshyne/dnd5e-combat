/**
 * The shape of a range on a square grid: cells within `r` cells of a footprint, counted as the engine counts a gap
 * (`gapCells`: 1 when adjacent, scene diagonal rule). Without Foundry: `ui/range-ring.mjs` draws it.
 */

/**
 * The distance in cells of an offset (`dx`, `dy` ≥ 0, in cells) according to the diagonal rule (name of a `CONST.GRID_DIAGONALS` key),
 * arrondie comme `gapCells`.
 */
export function diagonalMetric(rule) {
  const raw = {
    EQUIDISTANT: (dx, dy) => Math.max(dx, dy),
    EXACT: (dx, dy) => Math.hypot(dx, dy),
    APPROXIMATE: (dx, dy) => Math.max(dx, dy) + (0.5 * Math.min(dx, dy)),
    RECTILINEAR: (dx, dy) => dx + dy,
    ILLEGAL: (dx, dy) => dx + dy,
    ALTERNATING_1: (dx, dy) => Math.max(dx, dy) + Math.floor(Math.min(dx, dy) / 2),
    ALTERNATING_2: (dx, dy) => Math.max(dx, dy) + Math.ceil(Math.min(dx, dy) / 2)
  }[rule] ?? ((dx, dy) => Math.max(dx, dy));
  return (dx, dy) => Math.max(0, Math.round(raw(dx, dy) - 1e-6));
}

/**
 * Grid-cell lines within a footprint's range (`{i, j, w, h}`, `i` the row): `[{ i, j0, j1 }]`, from top to bottom, each row a
 * column interval. `r`: range in cells (1 = adjacent).
 */
export function reachRows(footprint, r, rule) {
  const metric = diagonalMetric(rule);
  const { i, j, w, h } = footprint;
  const rows = [];
  for ( let di = -r; di <= (h - 1) + r; di++ ) {
    const dy = (di < 0) ? -di : Math.max(0, di - (h - 1));
    if ( metric(0, dy) > r ) continue;
    let dx = 0;
    while ( metric(dx + 1, dy) <= r ) dx++;
    rows.push({ i: i + di, j0: j - dx, j1: j + (w - 1) + dx });
  }
  return rows;
}

/**
 * The stepped outline of these rows (`reachRows`), in pixels: `[x0, y0, x1, y1, …]`. `cell`: `{ w, h }`, the size of a cell;
 * `origin`: `{ x, y }`, the corner of cell (0, 0).
 */
export function rowsOutline(rows, cell, origin={ x: 0, y: 0 }) {
  if ( !rows.length ) return [];
  const x = jj => origin.x + (jj * cell.w);
  const y = ii => origin.y + (ii * cell.h);
  const points = [x(rows[0].j0), y(rows[0].i), x(rows[0].j1 + 1), y(rows[0].i)];
  for ( let index = 0; index < rows.length; index++ ) {
    const row = rows[index];
    points.push(x(row.j1 + 1), y(row.i + 1));
    const next = rows[index + 1];
    if ( next ) points.push(x(next.j1 + 1), y(row.i + 1));
  }
  const last = rows.at(-1);
  points.push(x(last.j0), y(last.i + 1));
  for ( let index = rows.length - 1; index >= 0; index-- ) {
    const row = rows[index];
    points.push(x(row.j0), y(row.i));
    const previous = rows[index - 1];
    if ( previous ) points.push(x(previous.j0), y(row.i));
  }
  return points;
}
