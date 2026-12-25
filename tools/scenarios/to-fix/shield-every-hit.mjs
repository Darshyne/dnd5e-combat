/**
 * Core#452 — Shield (PHB 2024): "when you are hit by an attack roll". Its reaction window opens on EVERY hit, also on one the +5 AC does not
 * turn into a miss (the bonus still holds until the caster's next turn). §138 only opened it when +5 could stop the hit.
 * Arena, out of combat: the Zombi strikes the Magicien, whose AC is set flat for the scenario and who holds Shield and level 1 slots; the
 * d20 is forced, the window is a real one (no player is connected: it opens at the GM).
 *  1. a hit that +5 stops: the window opens (control: already true before the fix);
 *  2. a hit that +5 does not stop: the window opens too; refused, the hit stands, no slot and no effect;
 *  3. the same hit, Shield taken: the hit still stands, one slot is spent, the AC is 5 higher afterwards;
 *  4. a natural 20: the window opens too.
 * Played 2026-12-25 on 0.308.0 (before the fix): 1 holds, 2, 3 and 4 fail (no window). Still to write with the fix, once the term sheet is
 * agreed: the window's text, no slot, Reaction spent, already under Shield, cover, a Critical Hit on a 19.
 */
const MODULE_ID = "dnd5e-combat";
const SHIELD = "Compendium.dnd5e.spells24.Item.phbsplShield0000";
const AC = 10;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

export default {
  name: "shield-every-hit — Shield is offered on every hit, stopped by +5 or not (#452)",

  async run(ctx) {
    const { tokens } = await ctx.scene();
    if ( !["Magicien", "Zombi"].every(n => tokens.some(t => t.name === n)) ) { ctx.log("Magicien or Zombi missing: not applicable"); return; }
    const mage = await ctx.token("Magicien");
    const zombi = await ctx.token("Zombi");
    const script = async (code, args={}) => (await ctx.call("run-script", { code, args, waitMs: 15000 }))?.result;

    // The table: windows asked to everyone, long enough to be read; nothing left over from another scenario.
    for ( const [key, value] of [["reactionPrompts", "ask"], ["combatWindowSeconds", 15], ["combatWindowUnlimited", false]] ) {
      const now = (await ctx.engine("setting", { key }))?.now;
      ctx.restore(() => ctx.engine("setting", { key, value: now }).catch(() => {}));
      await ctx.engine("setting", { key, value });
    }
    const hp = await ctx.hp(mage);
    const home = await ctx.position(zombi);
    ctx.restore(() => ctx.setHp(mage, hp));
    ctx.restore(() => ctx.call("move-token", { tokenId: zombi.id, x: home.x, y: home.y, elevation: home.elevation }).catch(() => {}));
    const at = await ctx.position(mage);
    await ctx.call("move-token", { tokenId: zombi.id, x: at.x + await ctx.gridSize(), y: at.y, elevation: at.elevation });

    await ctx.ensureItem(mage, SHIELD);
    const before = await script(`const s = canvas.tokens.get(args.t).actor._source.system;
      return { ac: { calc: s.attributes.ac.calc ?? null, flat: s.attributes.ac.flat ?? null }, slot: { value: s.spells.spell1.value ?? 0, override: s.spells.spell1.override ?? null } };`, { t: mage.id });
    const write = (ac, slot) => script(`await canvas.tokens.get(args.t).actor.update({ "system.attributes.ac.calc": args.ac.calc, "system.attributes.ac.flat": args.ac.flat,
      "system.spells.spell1.override": args.slot.override, "system.spells.spell1.value": args.slot.value }); return true;`, { t: mage.id, ac, slot });
    ctx.restore(() => write(before.ac, before.slot).catch(() => {}));
    await write({ calc: "flat", flat: AC }, { value: 4, override: 4 });
    const removeShield = async () => { for ( const e of await ctx.effectsFrom(mage, "shield") ) {
      await script(`await canvas.tokens.get(args.t).actor.effects.get(args.e)?.delete(); return true;`, { t: mage.id, e: e.id }); } };
    ctx.restore(removeShield);
    await removeShield();

    const read = () => script(`const a = canvas.tokens.get(args.t).actor; return { ac: a.system.attributes.ac.value, slots: a.system.spells.spell1.value };`, { t: mage.id });
    const weapon = await script(`const i = canvas.tokens.get(args.t).actor.items.find(i => i.system.activities?.some(a => (a.type === "attack") && (a.attack?.type?.value === "melee")));
      const a = i?.system.activities.find(a => a.type === "attack"); return i ? { id: i.id, name: i.name, bonus: Number(a.labels?.toHit?.replace(/\\s/g, "")) || 0 } : null;`, { t: zombi.id });
    if ( !ctx.expect(!!weapon, `the Zombi has a melee attack (${JSON.stringify(weapon)})`) ) return;
    const start = await read();
    if ( !ctx.expect((start.ac === AC) && (start.slots === 4), `the Magicien: AC ${start.ac}, ${start.slots} level 1 slots`) ) return;
    ctx.restore(() => script(`CONFIG.Dice.randomUniform = foundry.dice.MersenneTwister.random; return true;`).catch(() => {}));

    // The window's title carries the ACTOR's name, which may differ from the token's: recognised by its buttons.
    const isShieldWindow = w => (w.buttons ?? []).some(b => b.action === "none")
      && (w.buttons ?? []).some(b => /shield|bouclier/i.test(b.label ?? ""));
    /** The Zombi strikes with this d20; the reaction window (or null) is answered with `button`. */
    const strike = async (face, button) => {
      await ctx.setHp(mage, 60);
      await ctx.engine("rigD20", { face, count: 1 });
      const using = ctx.use({ tokenId: zombi.id, itemId: weapon.id, activityType: "attack", consume: false, targetTokenIds: [mage.id],
        usageConfig: { [MODULE_ID]: { autoReact: "ask" } } });
      let shown = null;
      for ( const stop = Date.now() + 9000; !shown && (Date.now() < stop); ) {
        const r = await ctx.call("list-dialogs", { dialogsOnly: true, details: true, waitMs: 600 }).catch(() => null);
        shown = (r?.windows ?? []).find(isShieldWindow) ?? null;
      }
      const yes = shown?.buttons.find(b => /shield|bouclier/i.test(b.label ?? ""))?.action;
      if ( shown ) await ctx.call("answer-dialog", { id: shown.id, button: (button === "yes") ? yes : "none" });
      const used = await using;
      const r = await ctx.settle(used.usageMessageId, { timeoutMs: 45000 }).catch(() => null);
      await pause(1200);
      ctx.log(`d20 ${face}: canReact ${r?.targets?.[0]?.canReact}, window ${shown ? "open" : "none"}`);
      return { shown, target: r?.targets?.[0] ?? null, total: r?.attack?.roll?.total ?? null, ...(await read()) };
    };
    const said = s => `window ${s.shown ? "open" : "ABSENT"}, total ${s.total}, hit ${s.target?.hit}, AC ${s.ac}, slots ${s.slots}`;

    // 1. A hit that +5 stops.
    const stopped = await strike(AC + 2 - weapon.bonus, "none");
    ctx.expect(stopped.total === AC + 2, `control: the d20 is forced (total ${stopped.total}, expected ${AC + 2})`);
    ctx.expect(!!stopped.shown, `a hit that +5 stops: Shield is offered (${said(stopped)})`);

    // 2. A hit that +5 does not stop, refused.
    const face = Math.min(19, AC + 7 - weapon.bonus);
    const refused = await strike(face, "none");
    ctx.expect(refused.total >= AC + 5, `control: total ${refused.total}, +5 does not stop it (AC ${AC})`);
    ctx.expect(!!refused.shown, `a hit that +5 does not stop: Shield is offered too (${said(refused)})`);
    ctx.expect(refused.target?.hit === true && refused.slots === 4 && refused.ac === AC, `refused: the hit stands, nothing spent (${said(refused)})`);

    // 3. The same hit, Shield taken: the hit stands, the AC holds afterwards.
    const taken = await strike(face, "yes");
    ctx.expect(!!taken.shown && taken.target?.hit === true && taken.slots === 3 && taken.ac === AC + 5, `taken: still hit, one slot spent, AC +5 afterwards (${said(taken)})`);
    await removeShield();
    await write({ calc: "flat", flat: AC }, { value: 4, override: 4 });

    // 4. A natural 20.
    const natural = await strike(20, "none");
    ctx.expect(natural.target?.critical === true, `control: a natural 20 is a Critical Hit (${said(natural)})`);
    ctx.expect(!!natural.shown, `a natural 20: Shield is offered too (${said(natural)})`);

    const errors = await ctx.clientErrors();
    ctx.expect(!errors.length, `no error in the GM console${errors.length ? ` — ${errors.map(e => e.message ?? e.text).join(" | ").slice(0, 300)}` : ""}`);
  }
};
