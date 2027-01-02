/**
 * Monster Manual 2024, Cloaker, Attach (`halvesDamageWith`), player side: the Cloaker is attached to the Mage, a player's character, who
 * strikes it from the player's client. Half to the Cloaker, the same amount to the Mage, once; the line is seen by the player. Contrary:
 * the Cloaker detached, the Mage's blow is whole and costs the Mage nothing. Damage applied by the player's own client shares as well.
 */
import { answerAtPlayer, part, pause, playerReady, playerUse } from "../lib/aiacos-review.mjs";
import { attachedStage } from "../lib/shared-damage.mjs";

export default {
  name: "Cloaker — the attached player character strikes it: half each, seen by the player",
  scene: "Arène des refus",
  levels: ["full"],
  kind: "regression",
  players: true,
  fails: "the Mage's 15 damage: the Cloaker takes 7 and the Mage 7",

  async run(ctx) {
    const k = await attachedStage(ctx, 0);
    if ( !k ) return;
    const { cloaker, victim: mage } = k;
    if ( !(await playerReady(ctx, k.sceneId, mage)) ) return;
    const fifteen = await k.trial(mage, 15);
    /** The player's own gestures: the activity used, then the windows of the attack and of the damage answered by « Normal », if they open. */
    const strike = async () => {
      const started = await k.gm("return Date.now();");
      const going = await playerUse(ctx, mage, fifteen, "trialAttack00000", [cloaker], { wait: 500, nowait: true });
      if ( going?.error ) ctx.log(`player: ${going.error}`);
      const windows = [];
      for ( const stop = Date.now() + 30000; Date.now() < stop; ) {
        const seen = await answerAtPlayer(ctx, "attack|damage|attaque|dégâts", "^\\s*normal", 1000);
        if ( seen ) windows.push(seen);
        const step = await k.gm(`const m = game.messages.contents.slice(-15).reverse().find(m => (m.type === "usage") && m.getFlag("dnd5e-combat", "resolution") && (m.speaker.token === args.t)); return (m && m.timestamp >= args.since) ? m.getFlag("dnd5e-combat", "resolution").step : null;`,
          { t: mage.id, since: started });
        if ( step === "done" ) break;
      }
      ctx.log(`the player's windows: ${JSON.stringify(windows)}`);
      // A miss here is the dice's or the use's, not the rule's: what was rolled is told.
      ctx.log(`rolled: ${JSON.stringify(await k.gm(`return game.messages.contents.filter(m => (m.timestamp >= args.since) && m.rolls.length).map(m => [m.type, m.alias, m.rolls[0].formula, m.rolls[0].total]);`, { since: started }))}`);
    };
    // The player's own dice in the middle (the connector's forced d20 only reach the GM's client): no natural 1 misses.
    const dice = on => ctx.asPlayer(`globalThis.dasRandom ??= CONFIG.Dice.randomUniform; CONFIG.Dice.randomUniform = args.on ? () => 0.5 : globalThis.dasRandom; return true;`, { on });
    ctx.restore(() => dice(false).catch(() => {}));
    await dice(true);
    await k.attach();
    if ( !ctx.expect((await k.look()).attached, "the Cloaker is attached to the Mage") ) return;

    await part(ctx, "the player strikes", async () => {
      await k.fresh();
      const r = await k.lost(strike);
      ctx.expect((r.cloaker === 7) && (r.victim === 7) && (r.lines.length === 1), `the Mage's 15 damage: the Cloaker takes 7 and the Mage 7 (${r.cloaker} and ${r.victim}, ${r.lines.length} line(s))`);
      const seen = await ctx.asPlayer(`const m = game.messages.get(args.id); return { visible: !!m?.visible, hp: canvas.tokens.get(args.t).actor.system.attributes.hp.value };`, { id: r.lines[0]?.id ?? "none", t: mage.id });
      ctx.expect(seen.visible && (seen.hp === r.after.victim.hp), `the player sees the line and the Mage's new Hit Points (${JSON.stringify(seen)})`);
    });

    await part(ctx, "damage applied by the player's client", async () => {
      await k.fresh();
      const r = await k.lost(() => ctx.asPlayer(`await canvas.tokens.get(args.t).actor.applyDamage([{ value: 15, type: "fire" }]); return true;`, { t: cloaker.id }));
      ctx.expect((r.cloaker === 7) && (r.victim === 7) && (r.lines.length === 1), `15 damage applied by the player: 7 and 7, once (${r.cloaker} and ${r.victim}, ${r.lines.length} line(s))`);
    });

    await part(ctx, "contrary: detached", async () => {
      await k.detach();
      await pause(800);
      await k.fresh();
      const r = await k.lost(strike);
      ctx.expect((r.cloaker === 15) && (r.victim === 0) && !r.lines.length, `detached: 15 to the Cloaker, nothing to the Mage (${r.cloaker} and ${r.victim})`);
    });
    await k.noErrors();
  }
};
