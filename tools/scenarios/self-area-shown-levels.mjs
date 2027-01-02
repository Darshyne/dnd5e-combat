/**
 * Setting `selfAreaShown` (issue #532, PR #555) on a scene with several levels (Restored Keep), the GM then the player who owns the
 * Magicien. He stands at the edge of a Second Floor balcony (20 ft), the First Floor courtyard open beside him:
 *  1. Arms of Hadar (instantaneous, 10 ft): the Clerc beside him on the balcony, the Occultiste flying 10 ft up under the balcony floor,
 *     the Zombi flying 15 ft up over the courtyard. Shown then given up: nothing spent. Used: one slot, one area, and the creatures framed
 *     are those taken. An area attached to its caster never spreads onto another level (#380, step 9a), with or without the setting: the
 *     Zombi, 5 ft below beside him, is neither framed nor taken.
 *  2. Spirit Guardians (lasting): shown, used, attached to him, on his level only.
 *  3. Setting off: the same two casts make the same areas, on the same levels, and take the same creatures.
 * Places, levels, Hit Points, slots, the view, the pause and the setting are put back.
 */
import { pause } from "../lib/spell-cancel-page.mjs";
import { setSlots } from "../lib/arcana.mjs";
import { lendPhb } from "../lib/smite-counter.mjs";
import { SETTING, shownStage, expectLook, expectNothing, expectOnce, settingBack } from "../lib/self-area-shown.mjs";

/** A Second Floor square with floor behind it and the open courtyard in front, no wall around. */
const SCAN = `
const scene = canvas.scene, g = scene.grid.size, d = scene.dimensions;
const upper = scene.levels.find(l => l.elevation.base === 20), lower = scene.levels.find(l => l.elevation.base === 0);
if ( !upper || !lower ) return null;
const floors = scene.getSurfaces({ type: "move", level: upper.id }).filter(s => (s.elevation >= upper.elevation.bottom) && (s.elevation < upper.elevation.top));
const floored = p => floors.some(s => s.region?.polygonTree?.testPoint(p));
const blocked = (a, b, level) => !!CONFIG.Canvas.polygonBackends.move.testCollision(a, b, { type: "move", mode: "any", level });
for ( let i = 1; i < Math.floor(d.sceneHeight / g) - 1; i++ ) for ( let j = 4; j < Math.floor(d.sceneWidth / g) - 4; j++ ) {
  const p = { x: d.sceneX + ((j + 0.5) * g), y: d.sceneY + ((i + 0.5) * g) };
  for ( const dir of [1, -1] ) {
    const at = k => ({ x: p.x + (dir * k * g), y: p.y });
    if ( ![0, -1, -2].every(k => floored(at(k))) || [1, 2, 3].some(k => floored(at(k))) ) continue;
    if ( blocked(at(-2), at(3), upper) || blocked(at(1), at(3), lower) ) continue;
    return { p, dir, g, upper: upper.id, lower: lower.id };
  }
}
return null;`;

export default {
  name: "selfAreaShown on several levels — the area shown, its frames and the area created agree from a balcony, GM and player",
  scene: "keep",
  levels: ["full"],
  kind: "regression",
  players: true,

  async run(ctx) {
    const gm = async (code, args={}) => (await ctx.call("run-script", { code, args }))?.result;
    const { sceneId } = await ctx.scene();
    const [mage, cleric, zombi, warlock] = await Promise.all(["Magicien", "Clerc", "Zombi", "Occultiste"].map(n => ctx.token(n)));
    const all = [mage, cleric, zombi, warlock];
    const spot = await gm(SCAN);
    if ( !ctx.expect(!!spot, "a balcony over the courtyard is found in Restored Keep") ) return;
    const { p, dir, g, upper, lower } = spot;
    const names = Object.fromEntries(all.map(t => [t.id, t.name]));

    const view0 = await gm(`return canvas.level?.id ?? null;`);
    ctx.restore(() => gm(`await canvas.scene.view({ level: args.id }); return true;`, { id: view0 }));
    const regions0 = await gm(`return canvas.scene.regions.map(r => r.id);`);
    const clean = async () => {
      await gm(`const a = canvas.scene.tokens.get(args.id).actor; if ( a.concentration.effects.size ) await a.endConcentration(); return true;`, { id: mage.id });
      await ctx.quiet("the concentration ended, its area gone");   // both would delete the same region
      await gm(`const left = canvas.scene.regions.filter(r => !args.kept.includes(r.id)).map(r => r.id);
      if ( left.length ) await canvas.scene.deleteEmbeddedDocuments("Region", left); return true;`, { kept: regions0 });
    };
    for ( const t of all ) {
      const home = { x: t.x, y: t.y, elevation: t.elevation ?? 0, levelId: t.level };
      const hp = await gm(`const h = canvas.scene.tokens.get(args.id).actor.system._source.attributes.hp; return { value: h.value, tempmax: h.tempmax ?? 0 };`, { id: t.id });
      ctx.restore(() => ctx.call("move-token", { tokenId: t.id, ...home, action: "displace" }).catch(() => {}));
      ctx.restore(() => gm(`await canvas.scene.tokens.get(args.id).actor.update({ "system.attributes.hp": args.hp }); return true;`, { id: t.id, hp }));
      // Alive through every cast: a temporary maximum (dnd5e holds Hit Points at their maximum).
      await gm(`const a = canvas.scene.tokens.get(args.id).actor; await a.update({ "system.attributes.hp.tempmax": 200 });
        await a.update({ "system.attributes.hp.value": a.system.attributes.hp.effectiveMax ?? a.system.attributes.hp.max }); return true;`, { id: t.id });
    }
    ctx.restore(clean);
    const paused = await gm(`const was = game.paused; if ( was ) await game.togglePause(false, { broadcast: true }); return was;`);
    if ( paused ) ctx.restore(() => gm(`if ( !game.paused ) await game.togglePause(true, { broadcast: true }); return true;`));
    const was = {};
    for ( const [key, value] of Object.entries({ [SETTING]: true, zoneChoice: "never", reactionPrompts: "off", climbSystem: false, volumes: true }) ) {
      was[key] = (await ctx.engine("setting", { key, value })).before;
      ctx.restore(() => ctx.engine("setting", { key, value: was[key] }).catch(() => {}));
    }

    const at = k => ({ x: p.x + (dir * k * g) - (g / 2), y: p.y - (g / 2) });
    const place = at(0);
    for ( const [t, k, levelId, elevation] of [[mage, 0, upper, 20], [cleric, -1, upper, 20], [zombi, 1, lower, 15], [warlock, -2, lower, 10]] ) {
      const r = await ctx.call("move-token", { tokenId: t.id, ...at(k), levelId, elevation, action: "displace" });
      if ( !ctx.expect(!!r.moved, `${t.name} is placed (${r.warning ?? "ok"})`) ) return;
    }
    await gm(`await canvas.scene.view({ level: args.id }); return true;`, { id: upper });
    await ctx.quiet("the creatures are placed");
    const slots = { spell1: 3, spell3: 3 };
    await setSlots(ctx, mage, slots);
    const hadar = await lendPhb(ctx, mage, "arms-of-hadar");
    const guardians = await lendPhb(ctx, mage, "spirit-guardians");
    const { cast, taken } = shownStage(ctx, { gm, sceneId, caster: mage, watch: all, names, g });
    const before = async () => {
      await clean();
      await gm(`await canvas.scene.tokens.get(args.id).actor.update({ "system.spells.spell1.value": args.slots.spell1, "system.spells.spell3.value": args.slots.spell3 }); return true;`, { id: mage.id, slots });
      await ctx.quiet("put back before a cast");
    };
    const LOOK = { do: "look", on: "area placement" };
    const click = { do: "click", on: "area placement", at: { x: p.x + (dir * 3 * g), y: p.y } };
    // A player rolls their own damage: dnd5e's roll window opens on their client.
    const roll = side => ({ do: "roll", on: "roll window", optional: true, ms: (side === "player") ? 9000 : 1500 });
    const expected = [cleric.name];
    const area = r => { const { levels, restricted, crosses, bottom, top, token } = r.regions[0] ?? {}; return JSON.stringify({ levels: [...(levels ?? [])].sort(), restricted, crosses, bottom, top, token }); };

    const seen = {};
    for ( const side of ["gm", "player"] ) {
      const who = (side === "gm") ? "GM" : "player";
      if ( side === "player" ) {
        const mine = await ctx.asPlayer(`await game.scenes.get(args.scene).view({ level: args.level });
          for ( let i = 0; (i < 150) && !(canvas.ready && !canvas.loading && (canvas.level?.id === args.level) && canvas.tokens.get(args.t)?.mesh); i++ ) await new Promise(r => setTimeout(r, 100));
          return { level: canvas.level?.id, drawn: !!canvas.tokens.get(args.t)?.mesh, owner: !!canvas.tokens.get(args.t)?.actor?.isOwner };`, { scene: sceneId, level: upper, t: mage.id });
        if ( !ctx.expect(mine.owner && mine.drawn && (mine.level === upper), `the player sees their Magicien on the Second Floor (${JSON.stringify(mine)})`) ) return;
      }
      await ctx.engine("setting", { key: SETTING, value: true });
      await pause(500);
      await before();
      let r = await cast(side, hadar, [LOOK, { do: "escape", on: "area placement" }], { slot: "spell1" });
      expectLook(ctx, `${who} 1a. shown`, r, expected, { place, names, caster: mage.name });
      ctx.expect(JSON.stringify(r.look?.levels) === JSON.stringify([upper]), `${who} 1a. drawn on the caster's level (${r.look?.levels})`);
      expectNothing(ctx, `${who} 1a. Escape`, r);
      await before();
      r = await cast(side, hadar, [LOOK, click, roll(side)], { slot: "spell1", settle: 4000 });
      expectOnce(ctx, `${who} 1b. Arms of Hadar used`, r, "spell1", { action: false });
      let hit = await taken(r);
      ctx.expect(JSON.stringify(hit.names) === JSON.stringify(expected), `${who} 1b. it takes exactly the creature framed: the Clerc on the balcony (${hit.names.join(", ")})`);
      seen[side] = { instant: area(r), hit: hit.names.join() };
      await before();
      r = await cast(side, guardians, [LOOK, click], { slot: "spell3", settle: 5000 });
      ctx.expect(!!r.look?.shape, `${who} 2. Spirit Guardians is shown`);
      expectOnce(ctx, `${who} 2. Spirit Guardians used`, r, "spell3", { action: false });
      ctx.expect((r.regions[0]?.token === mage.id) && (JSON.stringify(r.regions[0]?.levels) === JSON.stringify([upper])), `${who} 2. attached to the caster, on his level only (${area(r)})`);
      seen[side].lasting = area(r);

      await ctx.engine("setting", { key: SETTING, value: false });
      await pause(500);
      await before();
      r = await cast(side, hadar, [{ ...LOOK, optional: true, ms: 2500 }, roll(side)], { slot: "spell1", settle: 4000 });
      hit = await taken(r);
      ctx.expect(!r.look && (area(r) === seen[side].instant) && (hit.names.join() === seen[side].hit), `${who} 3. setting off: nothing shown, same area, same creatures (${area(r)} against ${seen[side].instant}; ${hit.names.join(", ")})`);
      await before();
      r = await cast(side, guardians, [{ ...LOOK, optional: true, ms: 2500 }], { slot: "spell3", settle: 5000 });
      ctx.expect(!r.look && (area(r) === seen[side].lasting), `${who} 3. setting off: the same lasting area (${area(r)} against ${seen[side].lasting})`);
    }
    await settingBack(ctx, was[SETTING]);
    const errors = await ctx.clientErrors();
    ctx.expect(!errors.length, `no error in the GM's console${errors.length ? ` — ${errors.map(e => e.message ?? e.text).join(" | ").slice(0, 300)}` : ""}`);
  }
};
