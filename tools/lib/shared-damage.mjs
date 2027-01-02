/**
 * Shared steps of the scenarios of `halvesDamageWith` (the Monster Manual's Cloaker, Attach): the creature imported from its pack beside its
 * target, trial attacks with fixed damage, and what each creature lost, read on the GM's client.
 */
import { creatureStage } from "./creature-teleport.mjs";
import { pause } from "./aiacos-review.mjs";

export const MONSTERS = "dnd-monster-manual.actors";
export const CLOAKER = "mmCloaker0000000";
export const ATTACHED = "m1rBdxxAM8FGk5gI";

/** One trial item with an attack that always deals `damage`, and a save no one makes with the same damage. */
const TRIAL = String.raw`
const a = canvas.scene.tokens.get(args.t).actor;
const parts = [{ custom: { enabled: true, formula: String(args.damage) }, types: ["slashing"] }];
const [item] = await a.createEmbeddedDocuments("Item", [{ name: "Trial: " + args.damage + " damage", type: "feat", system: { activities: {
  trialAttack00000: { _id: "trialAttack00000", type: "attack", attack: { bonus: "60", flat: true, type: { value: "ranged", classification: "spell" } }, damage: { includeBase: false, parts },
    range: { units: "ft", value: "120", override: true }, target: { affects: { type: "creature", count: "1" }, override: true } },
  trialSave0000000: { _id: "trialSave0000000", type: "save", save: { ability: ["dex"], dc: { calculation: "", formula: "60" } }, damage: { onSave: "none", parts },
    range: { units: "ft", value: "120", override: true }, target: { affects: { type: "creature", count: "4" }, override: true } } } } }]);
return item.id;`;

/**
 * The arena with a Cloaker beside `victimIndex` (0: the Mage, a player's; 1: the Mannequin), both with room in their Hit Points.
 * @returns {Promise<object|null>}  null when the arena or the creature is missing.
 */
export async function attachedStage(ctx, victimIndex) {
  const k = await creatureStage(ctx);
  if ( !k ) return null;
  const victim = k.tokens[victimIndex], other = k.tokens[1 - victimIndex];
  const tempmax = await k.gm(`return args.ids.map(id => canvas.scene.tokens.get(id).actor._source.system.attributes.hp.tempmax ?? 0);`, { ids: k.tokens.map(t => t.id) });
  ctx.restore(() => k.gm(`for ( const [i, id] of args.ids.entries() ) await canvas.scene.tokens.get(id).actor.update({ "system.attributes.hp.tempmax": args.tempmax[i] }); return true;`,
    { ids: k.tokens.map(t => t.id), tempmax }));
  const made = await k.bring(MONSTERS, CLOAKER, { cols: 8, rows: 0, features: ["xmm-cloaker-attach"], disposition: -1 });
  // Attach is a weapon in the pack, `bring` looks for features.
  if ( made?.token ) made.item = await k.gm(`const { identifierOf } = await import("/modules/dnd5e-combat/scripts/adapter/content/content.mjs");
    return canvas.scene.tokens.get(args.t).actor.items.find(i => identifierOf(i).id === "xmm-cloaker-attach")?.id ?? null;`, { t: made.token });
  if ( !ctx.expect(!!made?.item, `the Cloaker is imported with its Attach (${JSON.stringify(made)})`) ) return null;
  const cloaker = { id: made.token, name: made.name, actorId: made.actor };
  await k.at(victim, made, 2, 0);
  const trials = [];
  const trial = async (t, damage) => { const id = await k.gm(TRIAL, { t: t.id, damage }); trials.push([t.id, id]); return id; };
  ctx.restore(() => k.gm(`for ( const [t, i] of args.trials ) await canvas.scene.tokens.get(t)?.actor.items.get(i)?.delete(); return true;`, { trials }));

  /** Hit Points, Temporary Hit Points, attachment, and the lines of the share said in the chat since `since`. */
  const look = () => k.gm(`const of = id => { const a = canvas.scene.tokens.get(id)?.actor, hp = a?.system.attributes.hp; return a ? { hp: hp.value, temp: hp.temp ?? 0, failures: a.system.attributes.death?.failure ?? 0 } : null; };
    const v = canvas.scene.tokens.get(args.victim).actor;
    return { cloaker: of(args.cloaker), victim: of(args.victim), attached: v.effects.some(e => [e._stats.duplicateSource, e._stats.compendiumSource].some(u => u?.endsWith("." + args.effect))),
      blinded: v.statuses.has("blinded"), lines: game.messages.contents.filter(m => m.getFlag("dnd5e-combat", "shared")?.to === v.uuid).map(m => ({ id: m.id, text: m.content, amount: m.getFlag("dnd5e-combat", "shared").amount, whisper: m.whisper.length })) };`,
  { cloaker: cloaker.id, victim: victim.id, effect: ATTACHED });
  /** Full Hit Points again (91 and 100 more than its maximum for the victim), Temporary Hit Points as asked. */
  const fresh = async ({ cloakerHp=91, cloakerTemp=0, victimTemp=0 }={}) => {
    await k.gm(`const c = canvas.scene.tokens.get(args.cloaker).actor, v = canvas.scene.tokens.get(args.victim).actor;
      await c.update({ "system.attributes.hp.value": args.cloakerHp, "system.attributes.hp.temp": args.cloakerTemp });
      await v.update({ "system.attributes.hp.tempmax": 100 });
      await v.update({ "system.attributes.hp.value": v.system.attributes.hp.effectiveMax ?? (v.system.attributes.hp.max + 100), "system.attributes.hp.temp": args.victimTemp });
      await new Promise(r => setTimeout(r, 1500));   // back above 0, the engine takes Dead off itself
      for ( const a of [c, v] ) for ( const s of ["dead", "unconscious", "prone"] ) if ( a.statuses.has(s) ) await a.toggleStatusEffect(s, { active: false }).catch(() => null);
      return true;`, { cloaker: cloaker.id, victim: victim.id, cloakerHp, cloakerTemp, victimTemp });
    await pause(900);
  };
  /** One use on the GM's client, its targets designated, until its resolution is over (the stage's own `use` goes through the bar). */
  const strike = async (t, itemId, activityId, targets) => {
    const u = await ctx.use({ tokenId: t.id, itemId, activityId, targetTokenIds: targets.map(x => x.id), consume: false }).catch(err => ({ error: err.message }));
    const r = u.usageMessageId ? await ctx.settle(u.usageMessageId, { timeoutMs: 20000 }).catch(err => ({ unsettled: err.message })) : null;
    return { ...u, r };
  };
  /** The Attach attack itself, its d20 high. */
  const told = u => { const t = u?.r?.targets?.[0]; if ( u?.error || !t || t.hit === false || u.r.unsettled ) ctx.log(`use: ${JSON.stringify({ error: u?.error, message: u?.usageMessageId, step: u?.r?.step, unsettled: u?.r?.unsettled, target: t }).slice(0, 500)}`); return u; };
  const attach = async (target=victim) => {
    await k.rig(18, 18);
    const u = await strike(cloaker, made.item, "il0R60nmuwzk4EEU", [target]).then(told);
    await k.unrig();
    await pause(1200);
    return u;
  };
  const detach = () => k.gm(`const v = canvas.scene.tokens.get(args.v).actor;
    const ids = v.effects.filter(e => [e._stats.duplicateSource, e._stats.compendiumSource].some(u => u?.endsWith("." + args.effect))).map(e => e.id);
    if ( ids.length ) await v.deleteEmbeddedDocuments("ActiveEffect", ids); return ids.length;`, { v: victim.id, effect: ATTACHED });
  /** What `act` took from each, and the lines it wrote. */
  const lost = async act => {
    const a = await look();
    const used = await act();
    await pause(1800);
    const b = await look();
    const gone = (x, y) => (x.hp + x.temp) - (y.hp + y.temp);
    const r = { cloaker: gone(a.cloaker, b.cloaker), victim: gone(a.victim, b.victim), lines: b.lines.filter(l => !a.lines.some(o => o.id === l.id)), attached: b.attached, used, before: a, after: b };
    ctx.log(`lost: Cloaker ${r.cloaker}, ${victim.name} ${r.victim}; ${r.lines.length} line(s)${r.lines.length ? ` « ${r.lines.map(l => l.text.replace(/<[^>]+>/g, "")).join(" / ")} »` : ""}`);
    return r;
  };
  const shoot = (t, item, targets, activity="trialAttack00000") => async () => {
    if ( activity === "trialAttack00000" ) await k.rig(12, 12);
    const u = await strike(t, item, activity, targets).then(told);
    await k.unrig();
    return u;
  };
  const undo = async id => {
    await k.gm(`const { undo } = await import("/modules/dnd5e-combat/scripts/runtime/engine/engine.mjs"); await undo(game.messages.get(args.m)); return true;`, { m: id });
    await pause(1500);
  };
  return { ...k, cloaker, made, victim, other, trial, look, fresh, attach, detach, lost, shoot, undo };
}
