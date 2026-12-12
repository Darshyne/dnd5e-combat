/**
 * Issue #416, step H1 (draft rows AOE-H05 to AOE-H11 in prive/specs/AREAS-height-view.draft.md): while the "Show area heights" key is
 * held, each area placed from an activity gets a label with how high and how low it reaches. The key itself is a manual step; this
 * scenario reads the label texts the drawing uses (`areaHeightLabels()` of ui/area-heights.mjs, imported in the GM's client).
 * In the "Arène des sorts", far from every token, the Lanceur's areas are created as regions of its spells (the engine gives them
 * their height band, as for an area made by the connector):
 *  1. Fireball (a Sphere, the Lanceur on the ground): "-20 ft to +20 ft at its centre".
 *  2. Burning Hands (a Cone): its point at 2.5 ft, its far end from -5 ft to +10 ft.
 *  3. Moonbeam (a Cylinder as high as its activity says): from 0 ft to that height.
 *  4. Fireball created and read with the `volumes` setting off: no height band, "no height limit".
 *  5. A Moonbeam hidden by the GM: the GM's label says it is hidden.
 *  6. A region drawn by the GM (no activity): no label.
 * Step H3 (draft row AOE-H12), the pointer given to the same hook: the area under it adds its true shape's column there.
 *  8. Fireball, pointer on its centre: -20 ft to +20 ft; 15 ft from its centre: ±13.23 ft (the ball is lower at its edge).
 *  9. Burning Hands, pointer 10 ft along its axis: -2.5 ft to +7.5 ft (its point at 2.5 ft, half as wide as it is far).
 * 10. Moonbeam (no true shape) and a pointer outside every area: no column line, nothing more than step H1.
 * Reading the labels writes nothing. Regions and the `volumes` setting are put back.
 */
import { ARENE_SORTS } from "../lib/stages.mjs";

const SPELLS = "Compendium.dnd-players-handbook.spells.Item.";
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Creates one region of the Lanceur's spell (or a bare GM region without `item`), centred on a square. Returns its id. */
const CREATE = `
const token = canvas.scene.tokens.get(args.token);
const grid = canvas.scene.grid;
const px = grid.size / grid.distance;
const cx = (args.col + 0.5) * grid.size, cy = (args.row + 0.5) * grid.size;
let flags = {}, name = "GM region", shape = { type: "rectangle", x: cx - grid.size, y: cy - grid.size, width: 2 * grid.size, height: 2 * grid.size };
if ( args.item ) {
  const item = token.actor.items.get(args.item);
  const activity = item.system.activities.find(a => a.target?.template?.type);
  const t = activity.target.template;
  name = item.name + " [" + game.user.name + "]";
  flags = { dnd5e: { activity: activity.uuid, item: item.uuid, origin: token.uuid } };
  const size = Number(t.size) * px;
  shape = t.type === "cone"
    ? { type: "cone", x: cx, y: cy, rotation: 0, radius: size, angle: CONFIG.MeasuredTemplate.defaults.angle }
    : { type: "circle", x: cx, y: cy, radius: size };
}
const [region] = await canvas.scene.createEmbeddedDocuments("Region", [{ name, color: game.user.color, shapes: [shape],
  hidden: !!args.hidden, levels: canvas.level ? [canvas.level.id] : [], visibility: CONST.REGION_VISIBILITY.ALWAYS,
  highlightMode: "coverage", flags }]);
return region.id;
`;

/** The labels as the drawing would show them, the localized fixed texts, and whether reading them changed any region. */
const READ = `
const mod = await import(foundry.utils.getRoute("modules/dnd5e-combat/scripts/ui/area-heights.mjs"));
const stamp = () => JSON.stringify(canvas.scene.regions.map(r => [r.id, r._stats?.modifiedTime ?? null]));
const before = stamp();
const labels = mod.areaHeightLabels();
const binding = game.keybindings.actions.get("dnd5e-combat.areaHeights");
const consumed = { down: binding?.onDown?.({}) ?? null, up: binding?.onUp?.({}) ?? null };
const bands = Object.fromEntries(canvas.scene.regions.map(r => [r.id, { bottom: r._source.elevation.bottom, top: r._source.elevation.top }]));
return { labels, bands, consumed, unchanged: stamp() === before,
  noLimit: game.i18n.localize("DND5ECOMBAT.HauteurZones.NoLimit"),
  sphereSuffix: game.i18n.localize("DND5ECOMBAT.HauteurZones.Sphere").split("{top}").pop().trim(), hidden: game.i18n.localize("DND5ECOMBAT.HauteurZones.Hidden") };
`;

/** Step H3: the labels with the pointer on a square's centre moved by (dx, dy) squares; the localized end of the column line. */
const READ_AT = `
const mod = await import(foundry.utils.getRoute("modules/dnd5e-combat/scripts/ui/area-heights.mjs"));
const size = canvas.scene.grid.size;
const at = p => ({ x: (p.col + 0.5 + (p.dx ?? 0)) * size, y: (p.row + 0.5 + (p.dy ?? 0)) * size });
return { points: args.points.map(p => mod.areaHeightLabels(at(p))),
  suffix: game.i18n.localize("DND5ECOMBAT.HauteurZones.Column").split("{top}").pop().trim() };
`;

export default {
  name: "zone-hauteur-etiquettes — while a key is held, each area shows how high and how low it reaches (#416)",
  scene: ARENE_SORTS.name,

  async run(ctx) {
    const { tokens } = await ctx.scene();
    if ( !tokens.some(t => t.name === "Lanceur") ) { ctx.log("Lanceur required (tools/arene-sorts.mjs): not applicable"); return; }
    const caster = await ctx.token("Lanceur");
    const script = (code, args) => ctx.call("run-script", { code, ...(args ? { args } : {}) }).then(r => r?.result);
    const regions = [];
    ctx.restore(async () => { for ( const id of regions.splice(0) ) await ctx.call("delete-scene-object", { type: "Region", objectId: id }).catch(() => {}); });
    const volumes = await ctx.engine("setting", { key: "volumes", value: true });
    ctx.restore(() => ctx.engine("setting", { key: "volumes", value: volumes.before }).catch(() => {}));
    const { data: c0 } = await ctx.call("get-scene-object", { type: "Token", objectId: caster.id });
    ctx.restore(() => ctx.call("move-token", { tokenId: caster.id, x: c0.x, y: c0.y, elevation: c0.elevation ?? 0 }));
    if ( (c0.elevation ?? 0) !== 0 ) await ctx.call("move-token", { tokenId: caster.id, elevation: 0 });

    const fireball = await ctx.ensureItem(caster, `${SPELLS}phbsplFireball00`);
    const hands = await ctx.ensureItem(caster, `${SPELLS}phbsplBurningHan`);
    const moonbeam = await ctx.ensureItem(caster, `${SPELLS}phbsplMoonbeam00`);
    const create = async args => { const id = await script(CREATE, { token: caster.id, ...args }); if ( id ) regions.push(id); return id; };

    // Far from the tokens (columns 2–14 and 35): nobody stands in these areas.
    const ball = await create({ item: fireball, col: 22, row: 5 });
    const cone = await create({ item: hands, col: 20, row: 12 });
    const beam = await create({ item: moonbeam, col: 28, row: 5 });
    const hidden = await create({ item: moonbeam, col: 17, row: 17, hidden: true });
    const gm = await create({ col: 33, row: 3 });
    await pause(1500);
    // The Moonbeam's height is its activity's (the installed data), not a number written here.
    const beamHeight = await script("return canvas.scene.tokens.get(args.token).actor.items.get(args.item).system.activities"
      + ".find(a => a.target?.template?.type).target.template.height;", { token: caster.id, item: moonbeam });
    if ( !ctx.expect([ball, cone, beam, hidden, gm].every(Boolean), "the five regions are created") ) return;

    let read;
    try { read = await script(READ); }
    catch ( err ) { ctx.expect(false, `the label hook answers (ui/area-heights.mjs: ${err.message ?? err})`); return; }
    // Step H3: the same hook, given a pointer (canvas pixels).
    let pointed = null;
    try {
      pointed = await script(READ_AT, { points: [{ col: 22, row: 5 }, { col: 22, row: 5, dx: 3 }, { col: 20, row: 12, dx: 2 },
        { col: 28, row: 5 }, { col: 2, row: 2 }] });
    } catch ( err ) { ctx.log(`the pointer hook failed: ${err.message ?? err}`); }
    // 4. With the `volumes` setting off, an area gets no band and the engine judges it with no height limit: so does its label.
    await ctx.engine("setting", { key: "volumes", value: false });
    await pause(300);
    const open = await create({ item: fireball, col: 28, row: 14 });
    await pause(2000);
    const off = await script(READ);
    await ctx.engine("setting", { key: "volumes", value: true });

    const of = (id, from=read) => from?.labels?.find(l => l.id === id)?.lines?.join(" | ") ?? null;
    for ( const [label, id] of [["Fireball", ball], ["Burning Hands", cone], ["Moonbeam", beam], ["hidden Moonbeam", hidden], ["GM region", gm]] ) {
      ctx.log(`${label}: ${of(id)}`);
    }
    ctx.log(`no band, volumes off: ${of(open, off)}`);
    const minus = "[-−]";
    ctx.expect(new RegExp(`${minus}20 ft.*\\+20 ft`).test(of(ball) ?? ""), `1. Fireball: -20 ft to +20 ft at its centre (${of(ball)})`);
    ctx.expect(new RegExp(`\\+2[.,]5 ft.*${minus}5 ft.*\\+10 ft`).test(of(cone) ?? ""), `2. Burning Hands: point at +2.5 ft, far end -5 ft to +10 ft (${of(cone)})`);
    ctx.expect(new RegExp(`(^|[^\\d+\\-−])0 ft.*\\+${beamHeight} ft`).test(of(beam) ?? ""),
      `3. Moonbeam: 0 ft to +${beamHeight} ft, its activity's height (${of(beam)})`);
    // Foundry may still give the region a floor (its bottom) without a top: the label then says "from …"; never a ball.
    const band = off?.bands?.[open] ?? {};
    const openText = of(open, off) ?? "";
    const expected = ((band.bottom ?? null) === null) && ((band.top ?? null) === null) ? openText.includes(read.noLimit)
      : ((band.top ?? null) === null) ? new RegExp(`${band.bottom} ft`).test(openText) && !openText.includes(read.sphereSuffix) : false;
    ctx.expect(!!open && expected, `4. an area without a height band of its own, volumes off: no ball, the band as stored ${JSON.stringify(band)} (${openText})`);
    ctx.expect(!!of(hidden)?.includes(read.hidden), `5. a hidden area, for the GM: "${read.hidden}" (${of(hidden)})`);
    ctx.expect(of(gm) === null, `6. a region drawn by the GM gets no label (${of(gm)})`);
    ctx.expect(read.unchanged === true, "reading the labels changes no region");
    ctx.expect(read.consumed.down === false && read.consumed.up === false,
      `7. the key is not consumed: the other bindings on H still get it (onDown ${read.consumed.down}, onUp ${read.consumed.up})`);

    // Step H3: the column line, only on the area under the pointer.
    const at = (i, id) => pointed?.points?.[i]?.find(l => l.id === id)?.lines ?? [];
    const columnOf = (i, id) => at(i, id).find(line => !!pointed?.suffix && line.includes(pointed.suffix)) ?? null;
    for ( const [i, label, id] of [[0, "Fireball centre", ball], [1, "Fireball +15 ft", ball], [2, "Burning Hands +10 ft", cone], [3, "Moonbeam", beam]] ) {
      ctx.log(`pointer, ${label}: ${at(i, id).join(" | ")}`);
    }
    const column = (i, id, re, text) => ctx.expect(re.test(columnOf(i, id) ?? ""), `${text} (${columnOf(i, id)})`);
    column(0, ball, new RegExp(`${minus}20 ft.*\\+20 ft`), "8. Fireball, pointer on its centre: -20 ft to +20 ft");
    column(1, ball, new RegExp(`${minus}13[.,]23 ft.*\\+13[.,]23 ft`), "8. Fireball, pointer 15 ft from its centre: -13.23 ft to +13.23 ft");
    column(2, cone, new RegExp(`${minus}2[.,]5 ft.*\\+7[.,]5 ft`), "9. Burning Hands, pointer 10 ft along its axis: -2.5 ft to +7.5 ft");
    ctx.expect(columnOf(0, cone) === null && columnOf(2, ball) === null, "the column is given only for the area under the pointer");
    ctx.expect(!!at(3, beam).length && columnOf(3, beam) === null, `10. Moonbeam, no true shape: no column line (${at(3, beam).join(" | ")})`);
    ctx.expect(!!pointed && pointed.points[4].every(l => !l.lines.some(line => line.includes(pointed.suffix)))
      && pointed.points[4].length === (read?.labels?.length ?? -1), "10. a pointer outside every area: the step H1 labels, no column");

    const errors = await ctx.clientErrors();
    ctx.expect(!errors.length, `no error in the GM's console${errors.length ? ` — ${errors.map(e => e.message ?? e.text).join(" | ").slice(0, 300)}` : ""}`);
  }
};
