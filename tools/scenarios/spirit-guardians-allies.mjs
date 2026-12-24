/**
 * Spirit Guardians, Player's Handbook 3.0.0: who gets the halved Speed (reported bug). The spell says the caster designates creatures
 * that are unaffected; the engine spares the caster's allies for the replayed save, but the halved Speed is laid by dnd5e's own region
 * behavior (`dnd5e.applyActiveEffect`, from the utility activity « Cast Spell », `tevaatMC9LZxVPLS`).
 * Scene « Arène des sorts »: the Lanceur casts through the engine as a click does (dnd5e lays the attached Emanation); at the cast the
 * Allié (friendly) and the Cible (hostile) stand within 15 ft, the Héros (friendly) is outside. Setting « creatures of your choice »
 * areas on its default, `mixed` (the runner pins `never`, which would hide the question).
 *  1. the laid region's behaviors (type, dispositions, effects) and the tokens' dispositions;
 *  2. the Cible has the halved Speed;
 *  3. the Allié does not, its Speed is unchanged;
 *  4. whether the Lanceur gets it (recorded, and expected not to);
 *  5. a window asks the caster who is unaffected (`mixed`, then a second cast on `always`);
 *  6. the Héros walks in after the cast: no effect, Speed unchanged.
 * Everything is read on the live documents of the GM client. Puts back: regions, effects, the lent spell, positions, Hit Points, setting.
 */
import { ARENE_SORTS } from "../lib/stages.mjs";
import { watchWindows } from "../lib/faerun-f3.mjs";

const SPELL = "Compendium.dnd-players-handbook.spells.Item.phbsplSpiritGuar";
const CAST = "tevaatMC9LZxVPLS";
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

export default {
  name: "Spirit Guardians 3.0.0 — the halved Speed spares the caster's allies",
  scene: ARENE_SORTS.name,

  async run(ctx) {
    const names = ["Lanceur", "Allié", "Cible", "Héros"];
    const { tokens } = await ctx.scene();
    if ( !names.every(n => tokens.some(t => t.name === n)) ) { ctx.log(`${names.join(", ")} required (tools/arene-sorts.mjs): not applicable`); return; }
    const [caster, ally, foe, late] = await Promise.all(names.map(n => ctx.token(n)));
    const all = [caster, ally, foe, late];
    const grid = ARENE_SORTS.grid;
    const script = async (code, args={}) => (await ctx.call("run-script", { code, args, waitMs: 15000 }))?.result;

    const homes = new Map();
    for ( const t of all ) homes.set(t.id, { pos: await ctx.position(t), hp: await ctx.hp(t) });
    const before = await script(`return { regions: canvas.scene.regions.map(r => r.id),
      effects: Object.fromEntries(args.ids.map(id => [id, canvas.scene.tokens.get(id).actor.effects.map(e => e.id)])) };`, { ids: all.map(t => t.id) });
    let lent = null;
    // Concentration first (its end removes the region and the effects dnd5e laid), then whatever is left.
    const clear = async () => {
      const wipe = only => script(`let n = 0;
        for ( const [id, kept] of Object.entries(args.effects) ) {
          const actor = canvas.scene.tokens.get(id)?.actor;
          const ids = actor?.effects.filter(e => !kept.includes(e.id) && (!args.only || e.statuses.has(args.only))).map(e => e.id) ?? [];
          if ( ids.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", ids);
          n += ids.length;
        }
        return n;`, { effects: before.effects, only });
      await wipe("concentrating");
      await pause(1500);
      await script(`const ids = canvas.scene.regions.filter(r => !args.regions.includes(r.id)).map(r => r.id);
        if ( ids.length ) await canvas.scene.deleteEmbeddedDocuments("Region", ids); return ids.length;`, { regions: before.regions });
      await pause(1000);
      await wipe(null);
    };
    const move = async (t, x, y, elevation=0) => { await ctx.call("move-token", { tokenId: t.id, x, y, elevation }); await pause(1500); };
    const choice = await ctx.engine("setting", { key: "zoneChoice", value: "mixed" });
    ctx.restore(async () => {
      await clear();
      if ( lent ) await ctx.call("remove-embedded-item", { documentType: "Actor", id: caster.actorId, itemId: lent }).catch(() => {});
      for ( const t of all ) {
        const { pos, hp } = homes.get(t.id);
        await ctx.call("move-token", { tokenId: t.id, x: pos.x, y: pos.y, elevation: pos.elevation }).catch(() => {});
        await ctx.setHp(t, hp);
      }
      await ctx.engine("setting", { key: "zoneChoice", value: choice?.before ?? "never" });
      await pause(800);
    });

    /** Disposition, walking Speed, and the effects a token has gained since the start of the scenario. */
    const read = t => script(`const token = canvas.scene.tokens.get(args.id);
      return { disposition: token.disposition, walk: token.actor.system.attributes.movement.walk,
        gained: token.actor.effects.filter(e => !args.kept.includes(e.id)).map(e => ({ name: e.name, origin: e.origin ?? null,
          behavior: e.system?.origin?.behavior ?? null, source: e._stats?.compendiumSource ?? e._stats?.duplicateSource ?? null,
          changes: Array.from(e.system?.changes ?? e.changes ?? []).map(c => c.key + " " + c.type + " " + c.value) })) };`,
    { id: t.id, kept: before.effects[t.id] });
    const slowedBy = (state, region) => state.gained.filter(e => [e.origin, e.behavior].some(u => region?.behaviors.some(b => b.uuid === u)));
    const show = (t, was, now) => ctx.log(`${t.name}: disposition ${now.disposition}, Speed ${was.walk} → ${now.walk}, gained ${JSON.stringify(now.gained)}`);
    /** Casts as a click does, watching the windows; the engine's own are left on their default answer. */
    const cast = async () => {
      const watch = watchWindows(ctx, (record, buttons) => (buttons.some(b => b.action === "ok") ? "ok" : null));
      await pause(1000);   // the watch's first pass only notes the windows already open
      let used;
      try { used = await ctx.engine("use", { tokenId: caster.id, itemId: lent, activityId: CAST }); await pause(5000); }
      finally { await watch.stop(); }
      const region = await script(`const r = canvas.scene.regions.get(args.id);
        if ( !r ) return null;
        return { id: r.id, attached: r.attachment?.token?.id ?? r.attachment?.token ?? null, shapes: r.shapes.map(s => s.type),
          inside: Array.from(r.tokens).map(t => t.name), area: r.flags["dnd5e-combat"]?.area ?? null,
          behaviors: r.behaviors.map(b => ({ uuid: b.uuid, type: b.type, disabled: b.disabled, dispositions: Array.from(b.system.dispositions ?? []),
            sizes: Array.from(b.system.sizes ?? []), types: Array.from(b.system.types ?? []), effects: Array.from(b.system.effects ?? []) })) };`,
      { id: used?.regions?.[0]?.id ?? "" });
      return { used, region, windows: watch.seen };
    };

    // ---- Setting up: the Allié and the Cible 2 squares (10 ft) from the Lanceur, the Héros 8 squares away ----
    const c = homes.get(caster.id).pos;
    await move(ally, c.x, c.y + 2 * grid);
    await move(foe, c.x + 2 * grid, c.y);
    await move(late, c.x + 8 * grid, c.y + 2 * grid);
    const { data } = await ctx.call("get-compendium-entry", { uuid: SPELL });
    const { _id, folder, ownership, _stats, ...itemData } = data;
    itemData.system.method = "atwill";
    itemData.flags = { ...(itemData.flags ?? {}), dnd5e: { ...(itemData.flags?.dnd5e ?? {}), sourceId: SPELL } };
    lent = (await ctx.call("upsert-actor-item", { actorId: caster.actorId, itemData, match: { path: "flags.dnd5e.sourceId", value: SPELL } })).id;
    const activity = await script(`const a = canvas.scene.tokens.get(args.id).actor.items.get(args.item)?.system.activities.get(args.activity);
      return a ? { name: a.name, type: a.type, affects: a.target.affects.toObject?.() ?? { ...a.target.affects }, behaviors: a.toObject().behaviors ?? null } : null;`,
    { id: caster.id, item: lent, activity: CAST });
    if ( !activity ) { ctx.log(`no activity ${CAST} (form before 3.0.0): not applicable`); return; }
    ctx.log(`activity: ${JSON.stringify(activity)}`);
    const start = new Map();
    for ( const t of all ) start.set(t.id, await read(t));

    // ---- The cast, default setting ----
    const first = await cast();
    const { region } = first;
    ctx.log(`region: ${JSON.stringify(region)}`);
    ctx.log(`windows at the cast (mixed): ${JSON.stringify(first.windows)}; dnd5e usage dialog: ${JSON.stringify(first.used?.dialog ?? null)}`);
    const now = new Map();
    for ( const t of all ) { now.set(t.id, await read(t)); show(t, start.get(t.id), now.get(t.id)); }
    const slowed = t => slowedBy(now.get(t.id), region).length > 0;

    // 1.
    ctx.expect(!!region?.behaviors.some(b => b.type === "dnd5e.applyActiveEffect"), `1. the region carries dnd5e's behavior (${region?.behaviors.map(b => `${b.type}, dispositions [${b.dispositions.join(", ")}]`).join(" ; ") || "none"})`);
    ctx.expect((now.get(ally.id).disposition === now.get(caster.id).disposition) && (now.get(foe.id).disposition === -now.get(caster.id).disposition),
      `1. dispositions: Lanceur ${now.get(caster.id).disposition}, Allié ${now.get(ally.id).disposition}, Cible ${now.get(foe.id).disposition}, Héros ${now.get(late.id).disposition}`);
    ctx.expect(["Allié", "Cible"].every(n => region?.inside.includes(n)) && !region?.inside.includes("Héros"), `1. inside the region at the cast: ${region?.inside.join(", ")}`);
    // 2.
    ctx.expect(slowed(foe) && (now.get(foe.id).walk === start.get(foe.id).walk / 2), `2. the enemy is slowed (effect ${slowed(foe)}, Speed ${start.get(foe.id).walk} → ${now.get(foe.id).walk})`);
    // 3.
    ctx.expect(!slowed(ally), `3. the ally does not have the effect (effect ${slowed(ally)})`);
    ctx.expect(now.get(ally.id).walk === start.get(ally.id).walk, `3. the ally's Speed is unchanged (${start.get(ally.id).walk} → ${now.get(ally.id).walk})`);
    // 4.
    ctx.expect(!slowed(caster) && (now.get(caster.id).walk === start.get(caster.id).walk),
      `4. the caster is not slowed (effect ${slowed(caster)}, Speed ${start.get(caster.id).walk} → ${now.get(caster.id).walk})`);
    // 5. (first half)
    ctx.expect(first.windows.length > 0, `5. mixed: the caster is asked who is unaffected (windows: ${first.windows.map(w => w.title).join(" | ") || "none"})`);

    // 6.
    ctx.expect(slowedBy(now.get(late.id), region).length === 0, "6. the Héros, outside at the cast, is not slowed");
    await move(late, c.x + 2 * grid, c.y + 2 * grid);
    await pause(2500);
    const entered = await read(late);
    show(late, start.get(late.id), entered);
    const inside = await script(`return Array.from(canvas.scene.regions.get(args.id)?.tokens ?? []).map(t => t.name);`, { id: region?.id ?? "" });
    ctx.expect(inside.includes("Héros"), `6. the Héros walked in (inside now: ${inside.join(", ")})`);
    ctx.expect(!slowedBy(entered, region).length && (entered.walk === start.get(late.id).walk),
      `6. the ally who walks in is not slowed (effect ${slowedBy(entered, region).length > 0}, Speed ${start.get(late.id).walk} → ${entered.walk})`);

    // ---- 5. (second half): the same cast, the question asked « always » ----
    await clear();
    const cleared = await read(ally);
    ctx.log(`after the first cast is removed: Allié Speed ${cleared.walk}, gained ${JSON.stringify(cleared.gained)}`);
    await ctx.engine("setting", { key: "zoneChoice", value: "always" });
    const second = await cast();
    ctx.log(`windows at the cast (always): ${JSON.stringify(second.windows)}; area state ${JSON.stringify(second.region?.area ?? null)}`);
    ctx.expect(second.windows.length > 0, `5. always: the caster is asked who is unaffected (windows: ${second.windows.map(w => w.title).join(" | ") || "none"})`);
  }
};
