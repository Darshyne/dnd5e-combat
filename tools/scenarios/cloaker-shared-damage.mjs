/**
 * Monster Manual 2024, Cloaker, Attach (`halvesDamageWith`): while attached, the Cloaker halves the damage it takes, round down, and its
 * target takes the same amount. GM side, « Arène des refus »: the Cloaker of the pack attaches to the Mannequin by its own attack; the Mage
 * strikes with fixed damage.
 *  1. 15 damage: 7 and 7, one public line. 2. Resistance first (20 slashing: 10, then 5 and 5); the target's own Resistance is not applied.
 *  3. Temporary Hit Points, each their own. 4. Both concentrating: each save on what was lost. 5. An area on both, and its undo.
 *  6. The target strikes the Cloaker. 7. Undo gives both back, once. 8. Hit Points changed by hand: no share. 9. The killing blow: the
 *  target still takes its half, then the attachment ends. 10. Detached: whole damage, no share. Contrary: before attaching.
 * Put back by the stage: creature deleted, positions, Hit Points, effects.
 */
import { part, pause } from "../lib/aiacos-review.mjs";
import { attachedStage } from "../lib/shared-damage.mjs";

export default {
  name: "Cloaker — attached, it takes half the damage and its target the same amount (GM)",
  scene: "Arène des refus",
  levels: ["full"],
  kind: "regression",
  fails: "15 damage: the Cloaker takes 7 and its target 7",

  async run(ctx) {
    const k = await attachedStage(ctx, 1);
    if ( !k ) return;
    const { cloaker, victim, other: mage } = k;
    const fifteen = await k.trial(mage, 15), sixty = await k.trial(mage, 60), twenty = await k.trial(mage, 20), own = await k.trial(victim, 15);
    const both = (r, c, v, what, lines=1) => ctx.expect((r.cloaker === c) && (r.victim === v) && (r.lines.length === lines),
      `${what} (${r.cloaker} and ${r.victim}, ${r.lines.length} line(s))`);

    await k.fresh();
    both(await k.lost(k.shoot(mage, fifteen, [cloaker])), 15, 0, "not attached yet: the Cloaker takes all 15, its future target nothing", 0);
    await k.attach();
    const s = await k.look();
    if ( !ctx.expect(s.attached && s.blinded, `the Cloaker attaches: effect ${s.attached}, Blinded ${s.blinded}`) ) return;

    await part(ctx, "1: a blow", async () => {
      await k.fresh();
      const r = await k.lost(k.shoot(mage, fifteen, [cloaker]));
      both(r, 7, 7, "15 damage: the Cloaker takes 7 and its target 7");
      ctx.expect(!!r.lines[0] && !r.lines[0].whisper && r.lines[0].text.includes(victim.name) && r.lines[0].text.includes(cloaker.name) && /7/.test(r.lines[0].text),
        `the line is public and names both creatures and the amount (${r.lines[0]?.text ?? "none"})`);
    });

    await part(ctx, "2: Resistance", async () => {
      await k.fresh();
      const resist = on => k.gm(`for ( const id of args.ids ) await canvas.scene.tokens.get(id).actor.update({ "system.traits.dr.value": args.on ? ["slashing"] : [] }); return true;`, { ids: [cloaker.id, victim.id], on });
      const was = await k.gm(`return [...canvas.scene.tokens.get(args.v).actor._source.system.traits.dr.value];`, { v: victim.id });
      await resist(true);
      const r = await k.lost(k.shoot(mage, twenty, [cloaker]));
      await resist(false);
      await k.gm(`await canvas.scene.tokens.get(args.v).actor.update({ "system.traits.dr.value": args.was }); return true;`, { v: victim.id, was });
      both(r, 5, 5, "20 slashing, both resistant: 5 and 5");
    });

    await part(ctx, "3: Temporary Hit Points", async () => {
      await k.fresh({ cloakerTemp: 4, victimTemp: 3 });
      const r = await k.lost(k.shoot(mage, fifteen, [cloaker]));
      both(r, 7, 7, "15 damage with Temporary Hit Points: 7 and 7");
      ctx.expect((r.after.cloaker.temp === 0) && (r.after.victim.temp === 0) && (r.before.cloaker.hp - r.after.cloaker.hp === 3) && (r.before.victim.hp - r.after.victim.hp === 4),
        `each spends its own first (${JSON.stringify(r.after)})`);
    });

    await part(ctx, "4: both concentrating", async () => {
      await k.fresh();
      await k.gm(`const proto = CONFIG.Actor.documentClass.prototype, asked = globalThis.dasAsked = { list: [], was: proto.challengeConcentration };
        proto.challengeConcentration = function(o={}) { asked.list.push({ id: this.token?.id ?? this.getActiveTokens(false, true)[0]?.id, dc: o.dc }); return asked.was.call(this, o); };
        for ( const id of args.ids ) { const a = canvas.scene.tokens.get(id).actor;
          const [i] = await a.createEmbeddedDocuments("Item", [{ name: "Trial: held", type: "feat", flags: { dasTrial: { held: true } }, system: { activities: { trialHeld0000000: { _id: "trialHeld0000000", type: "utility", duration: { units: "minute", value: "1", concentration: true, override: true } } } } }]);
          await a.beginConcentrating(i.system.activities.get("trialHeld0000000")); }
        return true;`, { ids: [cloaker.id, victim.id] });
      try {
        const r = await k.lost(k.shoot(mage, sixty, [cloaker]));
        both(r, 30, 30, "60 damage: 30 and 30");
        const asked = await k.gm(`return globalThis.dasAsked.list;`);
        const of = t => asked.filter(a => a.id === t.id).map(a => a.dc).join(",");
        ctx.expect((of(cloaker) === "15") && (of(victim) === "15"), `one Concentration save each, DC 15 (Cloaker ${of(cloaker) || "none"}, target ${of(victim) || "none"})`);
      } finally {
        await k.gm(`CONFIG.Actor.documentClass.prototype.challengeConcentration = globalThis.dasAsked.was; delete globalThis.dasAsked;
          for ( const id of args.ids ) { const a = canvas.scene.tokens.get(id).actor; if ( a.concentration.effects.size ) await a.endConcentration();
            const held = a.items.filter(i => i.flags.dasTrial?.held).map(i => i.id); if ( held.length ) await a.deleteEmbeddedDocuments("Item", held); } return true;`, { ids: [cloaker.id, victim.id] });
        await ctx.quiet("the trial concentrations ended");
      }
    });

    await part(ctx, "5: an area on both", async () => {
      for ( const targets of [[cloaker, victim], [victim, cloaker]] ) {
        await k.fresh();
        const r = await k.lost(k.shoot(mage, twenty, targets, "trialSave0000000"));
        both(r, 10, 30, `20 damage to both (${targets.map(t => t.name).join(", then ")}): 10, and 20 + 10`);
        await k.undo(r.used.usageMessageId);
        const back = await k.look();
        ctx.expect((back.cloaker.hp === r.before.cloaker.hp) && (back.victim.hp === r.before.victim.hp), `undone: both have their Hit Points back (${back.cloaker.hp}/${r.before.cloaker.hp}, ${back.victim.hp}/${r.before.victim.hp})`);
      }
    });

    await part(ctx, "6: the target strikes the Cloaker", async () => {
      await k.fresh();
      both(await k.lost(k.shoot(victim, own, [cloaker])), 7, 7, "the target's own 15 damage: 7 and 7");
    });

    await part(ctx, "7: undo", async () => {
      await k.fresh();
      const r = await k.lost(k.shoot(mage, fifteen, [cloaker]));
      const again = await k.lost(k.shoot(mage, twenty, [cloaker]));
      await k.undo(again.used.usageMessageId);
      let back = await k.look();
      ctx.expect((back.cloaker.hp === again.before.cloaker.hp) && (back.victim.hp === again.before.victim.hp), `the second blow undone: only its damage comes back (${back.cloaker.hp}, ${back.victim.hp})`);
      await k.undo(r.used.usageMessageId);
      await k.undo(r.used.usageMessageId);
      back = await k.look();
      ctx.expect((back.cloaker.hp === r.before.cloaker.hp) && (back.victim.hp === r.before.victim.hp), `the first one undone, twice: back to the start (${back.cloaker.hp}, ${back.victim.hp})`);
    });

    await part(ctx, "8: Hit Points changed by hand", async () => {
      await k.fresh();
      both(await k.lost(() => ctx.setHp(cloaker, 80)), 11, 0, "typed on the sheet: the Cloaker loses 11, its target nothing", 0);
      both(await k.lost(() => k.gm(`await canvas.scene.tokens.get(args.t).actor.modifyTokenAttribute("attributes.hp", -10, true, true); return true;`, { t: cloaker.id })), 10, 0,
        "typed on the token's bar: the Cloaker loses 10, its target nothing", 0);
      both(await k.lost(() => ctx.engine("heal", { tokenId: cloaker.id, amount: 9 })), -9, 0, "healed by 9: whole, and its target gets nothing", 0);
    });

    await part(ctx, "9: the killing blow", async () => {
      await k.fresh({ cloakerHp: 5 });
      const r = await k.lost(k.shoot(mage, sixty, [cloaker]));
      both(r, 5, 30, "60 damage on a Cloaker at 5: it falls, its target takes 30");
      await pause(1500);
      const s = await k.look();
      ctx.expect(!s.attached && !s.blinded, `the attachment ends with it (effect ${s.attached}, Blinded ${s.blinded})`);
    });

    await part(ctx, "10: detached", async () => {
      await k.fresh();
      await k.attach();
      ctx.expect((await k.look()).attached, "attached again");
      await k.detach();
      await pause(800);
      both(await k.lost(k.shoot(mage, fifteen, [cloaker])), 15, 0, "detached: the Cloaker takes all 15, the creature nothing", 0);
    });
    await k.noErrors();
  }
};
