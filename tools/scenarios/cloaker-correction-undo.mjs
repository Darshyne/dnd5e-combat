/**
 * Cloaker, Attach (`halvesDamageWith`), the GM's corrections and their undo, « Arène des refus », the Cloaker attached to the Mannequin:
 *  1. A correction on the Cloaker alone: 7 and 7; « Undo » gives both their Hit Points back. Again when it drops the Cloaker to 0.
 *  2. A correction on both creatures, in both orders: 10, and 20 + 10; undone, both are back.
 *  3. The Cloaker hits a creature that retaliates: half to it, the same to its target; the action's own undo gives both back.
 * Contraries: detached, a correction and its undo touch the corrected creature only; a creature under Warding Bond corrected: its protector
 * takes the same amount, and the undo gives back the corrected creature only, as before.
 * Put back by the stage: creature deleted, positions, Hit Points, effects, items.
 */
import { part, pause } from "../lib/aiacos-review.mjs";
import { attachedStage } from "../lib/shared-damage.mjs";

const RETORT = "trial-retort-cloaker";

export default {
  name: "Cloaker — a correction on it, or on both, and its undo; the undo of an action that brought a retaliation",
  scene: "Arène des refus",
  levels: ["full"],
  kind: "regression",
  fails: "undone: both have their Hit Points back",

  async run(ctx) {
    const k = await attachedStage(ctx, 1);
    if ( !k ) return;
    const { cloaker, victim, other: mage } = k;
    const items = { 15: await k.trial(mage, 15), 20: await k.trial(mage, 20) }, claw = await k.trial(cloaker, 15);
    /** What the correction window's buttons call. */
    const correct = (damage, targets) => async () => {
      const r = await k.gm(`const uuid = id => canvas.scene.tokens.get(id).uuid;
        return game.modules.get("dnd5e-combat").api.correction.apply({ activity: canvas.scene.tokens.get(args.by).actor.items.get(args.item).system.activities.get("trialAttack00000").uuid,
          targets: args.targets.map(uuid), attack: "hit", damage: "max" });`, { by: mage.id, item: items[damage], targets: targets.map(t => t.id) });
      if ( !r?.ok ) ctx.log(`correction: ${JSON.stringify(r)}`);
      return r;
    };
    const undone = async (r, what) => {
      await k.gm(`return game.modules.get("dnd5e-combat").api.correction.undo(args.m);`, { m: r.used.message });
      await pause(1500);
      back(await k.look(), r, what);
    };
    const back = (now, r, what) => ctx.expect((now.cloaker.hp === r.before.cloaker.hp) && (now.victim.hp === r.before.victim.hp),
      `${what}, undone: both have their Hit Points back (${now.cloaker.hp}/${r.before.cloaker.hp}, ${now.victim.hp}/${r.before.victim.hp})`);
    const took = (r, c, v, what) => ctx.expect((r.cloaker === c) && (r.victim === v), `${what}: ${c} and ${v} (${r.cloaker} and ${r.victim})`);

    await k.attach();
    if ( !ctx.expect((await k.look()).attached, "the Cloaker is attached") ) return;

    await part(ctx, "1: the Cloaker alone", async () => {
      await k.fresh();
      const r = await k.lost(correct(15, [cloaker]));
      took(r, 7, 7, "15 damage corrected on the Cloaker");
      await undone(r, "the Cloaker alone");
    });

    await part(ctx, "2: both, in both orders", async () => {
      for ( const targets of [[cloaker, victim], [victim, cloaker]] ) {
        const what = targets.map(t => t.name).join(", then ");
        await k.fresh();
        const r = await k.lost(correct(20, targets));
        took(r, 10, 30, `20 damage corrected on ${what}`);
        await undone(r, what);
      }
    });

    await part(ctx, "3: a retaliation", async () => {
      const { before } = await ctx.engine("overrideContent", { identifier: RETORT, entry: { triggers: [{ on: "isHit", do: [{ type: "damage", to: "source", formula: "20", damageType: "cold" }] }] } });
      ctx.restore(() => ctx.engine("overrideContent", { identifier: RETORT, entry: before }));
      const worn = await k.gm(`return (await canvas.scene.tokens.get(args.t).actor.createEmbeddedDocuments("Item", [{ name: "Trial: retort", type: "feat", system: { identifier: args.key } }]))[0].id;`, { t: mage.id, key: RETORT });
      try {
        await k.fresh();
        const r = await k.lost(k.shoot(cloaker, claw, [mage]));
        took(r, 10, 10, "20 damage of retaliation on the Cloaker");
        await k.undo(r.used.usageMessageId);
        back(await k.look(), r, "the Cloaker's attack");
      } finally { await k.gm(`await canvas.scene.tokens.get(args.t).actor.items.get(args.i)?.delete(); return true;`, { t: mage.id, i: worn }); }
    });

    await part(ctx, "4: the correction drops the Cloaker", async () => {
      await k.fresh({ cloakerHp: 5 });
      const r = await k.lost(correct(20, [cloaker]));
      took(r, 5, 10, "20 damage corrected on a Cloaker at 5");
      await undone(r, "the Cloaker dropped");
    });

    await part(ctx, "contrary: detached", async () => {
      await k.detach();
      await k.fresh();
      const r = await k.lost(correct(15, [cloaker]));
      took(r, 15, 0, "detached, 15 damage corrected on the Cloaker");
      await undone(r, "detached");
    });

    await part(ctx, "contrary: Warding Bond", async () => {
      const bond = await k.lend(mage, "Compendium.dnd-players-handbook.spells.Item.phbsplWardingBon", { system: { method: "atwill" } });
      await ctx.use({ tokenId: mage.id, itemId: bond, targetTokenIds: [victim.id], consume: false });
      await pause(2500);
      const hp = () => k.gm(`return args.ids.map(id => canvas.scene.tokens.get(id).actor.system.attributes.hp.value);`, { ids: [victim.id, mage.id] });
      await k.fresh();
      const a = await hp();
      const r = await correct(20, [victim])();
      await pause(1800);
      const b = await hp();
      ctx.expect((a[0] - b[0] === 10) && (a[1] - b[1] === 10), `20 corrected on the warded creature: 10, and 10 to its protector (${a[0] - b[0]} and ${a[1] - b[1]})`);
      await k.gm(`return game.modules.get("dnd5e-combat").api.correction.undo(args.m);`, { m: r.message });
      await pause(1500);
      const c = await hp();
      ctx.expect((c[0] === a[0]) && (c[1] === b[1]), `its undo gives back the corrected creature only, as before (${c[0]}/${a[0]}, protector ${c[1]}/${b[1]})`);
    });
    await k.noErrors();
  }
};
