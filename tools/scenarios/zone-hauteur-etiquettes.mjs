/**
 * Issue #416, step H1 (draft rows AOE-H05 to AOE-H11 in prive/specs/AREAS-height-view.draft.md): while the "Show area heights" key is
 * held, each area placed from an activity gets a label with how high and how low it reaches. The key itself is a manual step; this
 * scenario reads the label texts the drawing uses (`areaHeightLabels()` of ui/area-heights.mjs, imported in the GM's client).
 * In the "Arène des sorts", far from every token, the Lanceur's areas are created as regions of its spells (the engine gives them
 * their height band, as for an area made by the connector):
 *  1. Fireball (a Sphere, the Lanceur on the ground): "-20 ft to +20 ft at its centre".
 *  2. Burning Hands (a Cone): its point at 2.5 ft, its far end from -5 ft to +10 ft.
 *  3. Moonbeam (a Cylinder 40 ft high): from 0 ft to +40 ft.
 *  4. Fireball created with the `volumes` setting off: no height band, "no height limit".
 *  5. A Moonbeam hidden by the GM: the GM's label says it is hidden.
 *  6. A region drawn by the GM (no activity): no label.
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
    : { type: "circle", x: cx, y: cy, radiusX: size, radiusY: size };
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
return { labels, unchanged: stamp() === before,
  noLimit: game.i18n.localize("DND5ECOMBAT.HauteurZones.NoLimit"), hidden: game.i18n.localize("DND5ECOMBAT.HauteurZones.Hidden") };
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

    const fireball = await ctx.ensureItem(caster, `${SPELLS}phbsplFireball`);
    const hands = await ctx.ensureItem(caster, `${SPELLS}phbsplBurningHan`);
    const moonbeam = await ctx.ensureItem(caster, `${SPELLS}phbsplMoonbeam`);
    const create = async args => { const id = await script(CREATE, { token: caster.id, ...args }); if ( id ) regions.push(id); return id; };

    // Far from the tokens (columns 2–14 and 35): nobody stands in these areas.
    const ball = await create({ item: fireball, col: 22, row: 5 });
    const cone = await create({ item: hands, col: 20, row: 12 });
    const beam = await create({ item: moonbeam, col: 28, row: 5 });
    const hidden = await create({ item: moonbeam, col: 17, row: 17, hidden: true });
    const gm = await create({ col: 33, row: 3 });
    await ctx.engine("setting", { key: "volumes", value: false });
    await pause(300);
    const open = await create({ item: fireball, col: 28, row: 14 });
    await ctx.engine("setting", { key: "volumes", value: true });
    await pause(1500);
    if ( !ctx.expect([ball, cone, beam, hidden, gm, open].every(Boolean), "the six regions are created") ) return;

    let read;
    try { read = await script(READ); }
    catch ( err ) { ctx.expect(false, `the label hook answers (ui/area-heights.mjs: ${err.message ?? err})`); return; }
    const of = id => read?.labels?.find(l => l.id === id)?.lines?.join(" | ") ?? null;
    for ( const [label, id] of [["Fireball", ball], ["Burning Hands", cone], ["Moonbeam", beam], ["hidden Moonbeam", hidden], ["no band", open], ["GM region", gm]] ) {
      ctx.log(`${label}: ${of(id)}`);
    }
    const minus = "[-−]";
    ctx.expect(new RegExp(`${minus}20 ft.*\\+20 ft`).test(of(ball) ?? ""), `1. Fireball: -20 ft to +20 ft at its centre (${of(ball)})`);
    ctx.expect(new RegExp(`\\+2[.,]5 ft.*${minus}5 ft.*\\+10 ft`).test(of(cone) ?? ""), `2. Burning Hands: point at +2.5 ft, far end -5 ft to +10 ft (${of(cone)})`);
    ctx.expect(/(^|[^\d+\-−])0 ft.*\+40 ft/.test(of(beam) ?? ""), `3. Moonbeam: 0 ft to +40 ft (${of(beam)})`);
    ctx.expect(!!of(open)?.includes(read.noLimit), `4. an area with no height band: "${read.noLimit}" (${of(open)})`);
    ctx.expect(!!of(hidden)?.includes(read.hidden), `5. a hidden area, for the GM: "${read.hidden}" (${of(hidden)})`);
    ctx.expect(of(gm) === null, `6. a region drawn by the GM gets no label (${of(gm)})`);
    ctx.expect(read.unchanged === true, "reading the labels changes no region");

    const errors = await ctx.clientErrors();
    ctx.expect(!errors.length, `no error in the GM's console${errors.length ? ` — ${errors.map(e => e.message ?? e.text).join(" | ").slice(0, 300)}` : ""}`);
  }
};
