/**
 * The setting `selfAreaShown` (issue #532, PR #555): an area on its user is shown before the use is paid. What the scenarios
 * `self-area-shown`, `self-area-shown-player` and `self-area-shown-levels` share: the cast launched from the page as the bar or the sheet
 * does (the connector's own `use` confirms outright and skips the look), the regions and usage cards it makes, and the table of casts.
 */
import { PROBE, RESET, MODULE_ID, pause, costsOf } from "./spell-cancel-page.mjs";
import { setUp, playerReady, part } from "./aiacos-review.mjs";
import { setSlots } from "./arcana.mjs";
import { lendPhb, lendCounterspell, setCounterDc, answerWindows, knownWindows, cardsSince } from "./smite-counter.mjs";

export const SETTING = "selfAreaShown";
const SLOTS = { spell1: 3, spell3: 3 };
const same = (a, b) => JSON.stringify([...(a ?? [])].sort()) === JSON.stringify([...(b ?? [])].sort());

/** GM side: every region and usage card made from now on, as created (an instantaneous area is gone before it can be read). */
const WATCH = `
for ( const [hook, id] of globalThis.__dasMade?.hooks ?? [] ) Hooks.off(hook, id);
const made = globalThis.__dasMade = { regions: [], cards: [], hooks: [] };
made.hooks.push(["createRegion", Hooks.on("createRegion", r => made.regions.push({ id: r.id, item: r.getFlag("dnd5e", "item") ?? null, levels: [...r.levels],
  restricted: r.restriction.enabled, crosses: !!r.getFlag("dnd5e-combat", "crossLevels"), bottom: r.elevation.bottom, top: r.elevation.top, token: r._source.attachment?.token ?? null }))]);
made.hooks.push(["createChatMessage", Hooks.on("createChatMessage", m => { if ( m.type === "usage" ) made.cards.push({ id: m.id,
  item: m.getAssociatedItem?.()?.id ?? m.flags?.dnd5e?.item?.id ?? null, tick: m.getFlag("dnd5e-combat", "areaTick")?.event ?? null }); })]);
return true;`;

/** A caster: `cast(side, item, steps, options)` launches a use on either client and gives what it showed, cost, made and took. */
export function shownStage(ctx, { gm, sceneId, caster, watch, names, g }) {
  ctx.restore(() => gm(`for ( const [hook, id] of globalThis.__dasMade?.hooks ?? [] ) Hooks.off(hook, id); delete globalThis.__dasMade; return true;`).catch(() => {}));
  const launched = async args => {
    await gm(`globalThis.__dasProbe = { done: false };
      (async () => { ${PROBE} })().then(result => { globalThis.__dasProbe = { done: true, result }; },
        err => { globalThis.__dasProbe = { done: true, result: { error: String(err?.message ?? err).slice(0, 200) } }; });
      return true;`, args);
    for ( const stop = Date.now() + 90000; Date.now() < stop; await pause(1000) ) {
      const state = await gm("return globalThis.__dasProbe ?? null;").catch(() => null);
      if ( state?.done ) return state.result;
    }
    return { error: "the probe did not come back in 90 seconds" };
  };
  const cast = async (side, item, steps, { slot=null, how="bar", settle=2500, answer=null }={}) => {
    await gm(WATCH);
    const since = await ctx.lastMessageId();
    const known = answer ? await knownWindows(ctx) : [];
    const args = { scene: sceneId, token: caster.id, item, how, slot: (how === "bar") ? slot : null, steps, watch: watch.map(t => t.id), settings: {}, settle, panDx: 2 * g };
    let over = false;
    const going = ((side === "gm") ? launched(args) : ctx.asPlayer(PROBE, args)).catch(err => ({ error: String(err?.message ?? err).slice(0, 200) })).finally(() => { over = true; });
    const windows = answer ? await answerWindows(ctx, answer, { known, quietMs: 40000, ms: 60000, until: async () => over }) : [];
    const r = (await going) ?? { error: "no answer" };
    const made = await gm(`const { regions, cards } = globalThis.__dasMade; return { regions, cards };`);
    const costs = r.before ? costsOf(r.before, r.after, { names }) : [];
    const regions = made.regions.filter(x => x.item?.endsWith(`.${item}`));
    const cards = made.cards.filter(x => (x.item === item) && !x.tick);
    ctx.log(`    ${side}, ${how}: ${(r.seen ?? []).join(" > ") || "nothing opened"}; use() ${r.returned ?? "pending"}; ${costs.join("; ") || "nothing spent"}; ${regions.length} area(s), ${cards.length} card(s)${r.look ? `; framed ${JSON.stringify(r.look.lit)}` : ""}${r.left ? `; left open ${r.left}` : ""}${r.error ? `; ERROR ${r.error}` : ""}`);
    if ( windows.length ) ctx.log(`    windows at the GM: ${windows.map(w => `${w.title} [${w.pressed ?? "left"}]`).join(" | ")}`);
    return { ...r, since, windows, costs, regions, cards, ticks: made.cards.filter(x => x.tick) };
  };
  /** Who the cast took: the targets of its resolution. */
  const taken = async r => {
    const id = r.cards[0]?.id ?? r.message;
    const done = id ? await ctx.settle(id, { timeoutMs: 30000 }).catch(err => ({ error: err.message })) : { error: "no usage card" };
    if ( done.error ) ctx.log(`    resolution: ${done.error}`);
    return { names: (done.targets ?? []).map(t => t.name).sort(), hurt: (done.targets ?? []).filter(t => t.damage?.applied > 0).map(t => t.name).sort() };
  };
  return { cast, taken };
}

/** The checks every look shares: drawn on the caster, still, framing `expected`, with nothing spent so far. */
export function expectLook(ctx, label, r, expected, { place, names, caster }) {
  if ( !ctx.expect(!!r.look?.shape, `${label}: the area is shown before the use (${(r.seen ?? []).join(" > ") || r.error})`) ) return false;
  const { shape, still, polygons, lit, during } = r.look;
  ctx.expect((shape.type === "emanation") && (shape.x === place.x) && (shape.y === place.y) && (polygons > 0), `${label}: drawn around the caster (${JSON.stringify(shape)})`);
  ctx.expect(still, `${label}: the mouse does not move it`);
  ctx.expect(same((lit ?? []).filter(n => n !== caster), expected), `${label}: the frames are on ${expected.join(", ")} (${(lit ?? []).join(", ") || "none"})`);
  // Told, not judged: the area never takes its caster (« a 10-foot Emanation »), yet the caster is framed too.
  if ( lit?.includes(caster) ) ctx.log(`    noted: the caster is framed as well (${caster})`);
  const spent = costsOf(r.before, during, { names });
  ctx.expect(!spent.length, `${label}: nothing is spent while it is shown (${spent.join("; ") || "nothing"})`);
  return true;
}

/** Given up: nothing spent, nothing created, no card, nothing left open. */
export function expectNothing(ctx, label, r) {
  ctx.expect(!r.error && !r.stalled && !r.costs.length && !r.regions.length && !r.cards.length && !r.left,
    `${label}: given up, nothing spent, nothing created (${[...r.costs, r.error, r.stalled && `stalled at ${r.stalled}`, r.left].filter(Boolean).join("; ") || "nothing"})`);
}

/** Used: one slot of `slot`, one card, one area. `action`: in combat, the Action too. */
export function expectOnce(ctx, label, r, slot, { action=true }={}) {
  const paid = r.before ? Object.keys(r.before.slots).map(s => r.before.slots[s] - r.after.slots[s]) : [];
  const only = r.before && ((r.before.slots[slot] - r.after.slots[slot]) === 1) && (paid.reduce((a, b) => a + Math.abs(b), 0) === 1);
  ctx.expect(!r.error && !r.stalled && only && (r.cards.length === 1) && (r.regions.length === 1),
    `${label}: one slot, one card, one area (${r.costs.join("; ") || r.error || "nothing"}; ${r.cards.length} card(s), ${r.regions.length} area(s))`);
  if ( action ) ctx.expect((r.after?.budget?.action ?? 0) === ((r.before?.budget?.action ?? 1) - 1), `${label}: one Action (${r.before?.budget?.action} → ${r.after?.budget?.action})`);
}

/** The setting as it was, whatever the scenario did; checked, not only asked. */
export async function settingBack(ctx, value) {
  const { now } = await ctx.engine("setting", { key: SETTING, value });
  ctx.expect(now === value, `the setting is back to ${value}`);
}

/**
 * The table, in the refusal arena: the Mage casts Arms of Hadar (instantaneous, 10 ft) and Spirit Guardians (lasting, 15 ft, follows the
 * caster). The Mannequin is hostile, the Clerc and the Guerrier are not.
 */
export async function runShown(ctx, { side }) {
  const k = await setUp(ctx, ["Mage des refus", "Mannequin des refus", "Clerc des refus", "Guerrier des refus"],
    { settings: { reactionPrompts: "off", zoneChoice: "never" } });
  if ( !k ) return;
  const [mage, dummy, cleric, fighter] = k.tokens;
  const names = { [mage.id]: "Mage", [dummy.id]: "Mannequin", [cleric.id]: "Clerc", [fighter.id]: "Guerrier" };
  const g = k.grid;
  const home = await ctx.position(mage);
  const { before: was } = await ctx.engine("setting", { key: SETTING });
  ctx.restore(() => ctx.engine("setting", { key: SETTING, value: was }));
  const shown = value => ctx.engine("setting", { key: SETTING, value }).then(() => pause(500));   // the player's client hears it
  const put = (t, cols, rows=0) => k.put(t, home.x + (cols * g), home.y + (rows * g));
  await k.gm(`for ( const [id, disposition] of args.sides ) await canvas.scene.tokens.get(id).update({ disposition }); return true;`,
    { sides: [[mage.id, 1], [dummy.id, -1], [cleric.id, 1], [fighter.id, 1]] });
  await setSlots(ctx, mage, SLOTS);
  const hadar = await lendPhb(ctx, mage, "arms-of-hadar");
  const guardians = await lendPhb(ctx, mage, "spirit-guardians");
  const fog = await lendPhb(ctx, mage, "fog-cloud");
  const counter = await lendCounterspell(ctx, dummy);
  await setCounterDc(ctx, dummy, counter, 60);   // the caster's save always fails: the Counterspell always succeeds
  const { cast, taken } = shownStage(ctx, { gm: k.gm, sceneId: k.sceneId, caster: mage, watch: k.tokens, names, g });
  if ( (side === "player") && !(await playerReady(ctx, k.sceneId, mage)) ) return;
  const paused = await k.gm(`const was = game.paused; if ( was ) await game.togglePause(false, { broadcast: true }); return was;`);
  if ( paused ) ctx.restore(() => k.gm(`if ( !game.paused ) await game.togglePause(true, { broadcast: true }); return true;`));

  /** A whole budget for everyone, every slot, no area and no concentration but `keep`, every creature at its place and whole. */
  let fresh = null;
  const ready = async ({ keep=null, fight=false }={}) => {
    if ( fight || !fresh ) {
      if ( ctx.ownCombat ) { await ctx.call("end-combat", { combatId: ctx.ownCombat }).catch(() => {}); ctx.ownCombat = null; }
      if ( !(await k.fight([mage, dummy])) ) throw new Error("the combat is not at the Mage's turn");
      await ctx.quiet("the combat started");
      fresh = await k.gm(`const c = game.combat.combatants.find(x => x.tokenId === args.id); return { budget: c.getFlag("${MODULE_ID}", "turn") ?? null,
        regions: canvas.scene.regions.filter(r => !r.getFlag("dnd5e", "item")).map(r => r.id), tokens: canvas.scene.tokens.map(t => t.id) };`, { id: mage.id });
    }
    await k.gm(RESET, { token: mage.id, keep, regions: fresh.regions, tokens: fresh.tokens, effects: null, slots: SLOTS, budget: fresh.budget, hp: null });
    await put(mage, 0);
    await put(dummy, 2);
    await put(cleric, -2);
    await put(fighter, 0, 5);
    await k.gm(`for ( const id of args.ids ) { const a = canvas.scene.tokens.get(id).actor; await a.update({ "system.attributes.hp.value": a.system.attributes.hp.max }); } return true;`,
      { ids: k.tokens.map(t => t.id) });
    await ctx.quiet("put back before a cast");
  };
  const LOOK = { do: "look", on: "area placement" };
  // A player rolls their own damage: dnd5e's roll window opens on their client.
  const ROLL = { do: "roll", on: "roll window", optional: true, ms: (side === "player") ? 9000 : 1500 };
  const away = { x: home.x + (4.5 * g), y: home.y - (2.5 * g) };
  const click = { do: "click", on: "area placement", at: away };
  const inside = [dummy.name, cleric.name].sort();
  const place = { x: home.x, y: home.y };

  await shown(true);
  await part(ctx, "1. Arms of Hadar (instantaneous), setting on", async () => {
    for ( const [how, steps, label] of [["bar", [LOOK, { do: "escape", on: "area placement" }], "1a. Escape"],
      ["bar", [LOOK, { do: "rightclick", on: "area placement" }], "1b. right click"],
      ["sheet", [{ do: "submit", on: "level window" }, LOOK, { do: "escape", on: "area placement" }], "1c. from the sheet, level chosen, Escape"]] ) {
      await ready();
      const r = await cast(side, hadar, steps, { slot: "spell1", how });
      expectLook(ctx, label, r, inside, { place, names, caster: mage.name });
      expectNothing(ctx, label, r);
    }
    await ready();
    const r = await cast(side, hadar, [LOOK, click, ROLL], { slot: "spell1", settle: 4000 });
    expectLook(ctx, "1d. click", r, inside, { place, names, caster: mage.name });
    expectOnce(ctx, "1d. click", r, "spell1");
    const hit = await taken(r);
    ctx.expect(same(hit.names, inside) && same(hit.hurt, inside), `1d. the creatures framed are those that save and are hurt (${hit.names.join(", ")}; hurt ${hit.hurt.join(", ")})`);
  });

  await part(ctx, "2. Spirit Guardians (lasting, follows the caster), setting on", async () => {
    await ready();
    const near = [cleric.name, dummy.name].sort();
    await k.use(mage, fog, null, [], { area: { shape: "circle", x: home.x + (22 * g), y: home.y - (2 * g), radius: 4 * g } }, { settle: false, wait: 2500 });
    await ready({ keep: fog });
    const held = await k.gm(`return [...canvas.scene.tokens.get(args.id).actor.concentration.effects].map(e => e.name);`, { id: mage.id });
    ctx.expect(held.length === 1, `2. Fog Cloud is held (${held.join(", ") || "nothing"})`);
    let r = await cast(side, guardians, [LOOK, { do: "escape", on: "area placement" }], { slot: "spell3" });
    expectLook(ctx, "2a. Escape", r, near, { place, names, caster: mage.name });
    expectNothing(ctx, "2a. Escape, Fog Cloud kept", r);
    // The Mannequin out of the area at the cast: the caster walks to it afterwards.
    await put(dummy, 5);
    await ctx.quiet("the Mannequin out of the area");
    r = await cast(side, guardians, [LOOK, click], { slot: "spell3", settle: 5000 });
    expectLook(ctx, "2b. click", r, [cleric.name], { place, names, caster: mage.name });
    expectOnce(ctx, "2b. click", r, "spell3");
    ctx.expect((r.after?.concentration.length === 1) && !same(r.after.concentration, held), `2b. one concentration, the new one (${r.after?.concentration.join(", ")})`);
    ctx.expect(!r.ticks.length, `2b. nobody saves when it appears (${r.ticks.length})`);
    await follows(r);
  });

  /** The lasting area follows its caster, and the Mannequin it reaches saves once; the friendly Clerc never does. */
  async function follows(r) {
    const id = r.regions[0]?.id;
    const read = () => k.gm(`const r = canvas.scene.regions.get(args.id); const s = r?.toObject().shapes[0];
      return r ? { token: r._source.attachment?.token ?? null, x: s.base?.x ?? s.x, y: s.base?.y ?? s.y, inside: canvas.scene.tokens.filter(t => r.tokens.has(t)).map(t => t.name).sort() } : null;`, { id });
    const at = await read();
    ctx.expect((at?.token === mage.id) && (at.x === home.x) && (at.y === home.y), `2c. the area stays, attached to the caster (${JSON.stringify(at)})`);
    await k.gm(`globalThis.__dasMade.cards.length = 0; const t = canvas.scene.tokens.get(args.id);
      t.move([{ x: args.x, y: args.y, action: "walk" }]).catch(err => console.error(err)); return true;`, { id: mage.id, x: home.x + (2 * g), y: home.y });
    let ticks = [];
    for ( const stop = Date.now() + 15000; (Date.now() < stop) && !ticks.length; await pause(700) ) ticks = (await k.gm(`return globalThis.__dasMade.cards;`)).filter(c => c.tick === "enter");
    await ctx.quiet("the caster walked");
    const now = await read();
    ctx.expect((now?.x === home.x + (2 * g)) && now.inside.includes(dummy.name), `2c. the caster walks 10 ft, the area follows and holds the Mannequin (${JSON.stringify(now)})`);
    ticks = (await k.gm(`return globalThis.__dasMade.cards;`)).filter(c => c.tick);
    const hit = [];
    for ( const t of ticks ) hit.push(...((await ctx.settle(t.id).catch(() => null))?.targets ?? []).map(x => x.name));
    ctx.expect(same(hit, [dummy.name]), `2c. only the Mannequin saves, once (${hit.join(", ") || "nobody"})`);
  }

  await part(ctx, "3. Counterspell, setting on", async () => {
    await ctx.engine("setting", { key: "reactionPrompts", value: "ask" });
    const take = d => (d.counter ? (d.buttons ?? []).find(b => b.action === "use0") : null);
    await ready({ fight: true });
    let r = await cast(side, hadar, [{ ...LOOK, hold: 3000 }, { do: "escape", on: "area placement" }], { slot: "spell1", answer: take });
    expectNothing(ctx, "3a. shown then given up", r);
    ctx.expect(!r.windows.some(w => w.counter), "3a. nobody is offered Counterspell for a spell not cast yet");
    for ( const [item, slot, name, label] of [[hadar, "spell1", "Arms of Hadar", "3b"], [guardians, "spell3", "Spirit Guardians", "3c"]] ) {
      await ready({ fight: true });
      r = await cast(side, item, [{ ...LOOK, hold: 2000 }, click], { slot, answer: take, settle: 12000 });
      expectLook(ctx, `${label}. ${name}`, r, inside, { place, names, caster: mage.name });
      ctx.expect(r.windows.filter(w => w.counter && w.pressed).length === 1, `${label}. Counterspell is offered once, after the click, and taken (${r.windows.map(w => w.title).join(" | ") || "no window"})`);
      const { gate } = await cardsSince(ctx, r.since);
      ctx.expect(gate?.dissipated === true, `${label}. the spell dissipates (${JSON.stringify(gate)?.slice(0, 200)})`);
      ctx.expect(!!r.before && same(Object.entries(r.before.slots), Object.entries(r.after.slots)), `${label}. its slot is not spent (${r.costs.join("; ")})`);
      ctx.expect(r.after?.budget?.action === 0, `${label}. its Action is (${r.before?.budget?.action} → ${r.after?.budget?.action})`);
      ctx.expect(!r.regions.length && !r.after?.concentration.length && !r.left, `${label}. no area, no concentration, nothing left open (${r.regions.length}; ${r.after?.concentration.join(", ") || "none"}; ${r.left ?? "nothing"})`);
      const hp = await k.gm(`return args.ids.filter(id => { const h = canvas.scene.tokens.get(id).actor.system.attributes.hp; return h.value < h.max; }).map(id => canvas.scene.tokens.get(id).name);`, { ids: [dummy.id, cleric.id] });
      ctx.expect(!hp.length, `${label}. nobody is hurt (${hp.join(", ") || "nobody"})`);
    }
    await ctx.engine("setting", { key: "reactionPrompts", value: "off" });
  });

  await part(ctx, "4. Setting off: the usual behaviour", async () => {
    await shown(false);
    for ( const [item, slot, label] of [[hadar, "spell1", "4a. Arms of Hadar"], [guardians, "spell3", "4b. Spirit Guardians"]] ) {
      await ready({ fight: item === hadar });
      const r = await cast(side, item, [{ ...LOOK, optional: true, ms: 2500 }, ...((item === hadar) ? [ROLL] : [])], { slot, settle: 4000 });
      ctx.expect(!r.look, `${label}: nothing is shown first (${(r.seen ?? []).join(" > ")})`);
      expectOnce(ctx, label, r, slot);
      if ( item === hadar ) { const hit = await taken(r); ctx.expect(same(hit.names, inside), `${label}: the same creatures are taken (${hit.names.join(", ")})`); }
      else ctx.expect((r.regions[0]?.token === mage.id) && !r.ticks.length, `${label}: attached to the caster, nobody saves when it appears`);
    }
  });
  await settingBack(ctx, was);
  await k.noErrors();
}
