/**
 * Damage halved with a bearer (`halvesDamageWith`, core/damage/halved-damage.mjs): the Cloaker attached to its target.
 *
 *  - `dnd5e.calculateDamage` (after Resistances, also called for the preview of a damage card): the damage is halved. Registered before
 *    every other reader of that calculation, so that they all read what is really taken.
 *  - `dnd5e.preApplyDamage`: the amount to share goes out in the same write as the Hit Points, whichever client applies the damage; the
 *    active GM reads it there and applies it to the bearer, as is (an amount, without its Resistances), in its Hit Point order.
 *
 * Nothing is halved nor shared for Hit Points typed by hand (sheet, token bar), for a share itself (no second share), nor for the rest
 * of damage already calculated (runtime/health/ward.mjs, `noHold`).
 */

import { MODULE_ID } from "../../constants.mjs";
import { halvedDamage } from "../../core/damage/halved-damage.mjs";
import { isBarEdit } from "../../core/table/float-text.mjs";
import { contentOf } from "../../adapter/content/content.mjs";
import { comesFromItemEffect, originItemOf } from "../../adapter/engine/facts.mjs";
import { inHpOrder } from "../../adapter/health/hp-order.mjs";
import { route } from "../router.mjs";
import { locEsc, log, notice, say } from "../shared.mjs";

/** The flag written with the Hit Points: `{ id, amount, message }`. */
const FLAG = "halvedDamage";

/** The creature attached to this one, on its scene: `{ item, token, actor }`, or null. */
function bearerOf(actor) {
  const rules = Array.from(actor?.items ?? []).map(item => ({ item, rule: contentOf(item).entry?.halvesDamageWith })).filter(r => r.rule);
  if ( !rules.length ) return null;
  const own = actor.token ?? actor.getActiveTokens?.(false, true)?.[0] ?? null;
  for ( const token of own?.parent?.tokens ?? [] ) {
    if ( !token.actor || (token.actor === actor) ) continue;
    for ( const { item, rule } of rules ) {
      if ( token.actor.effects.some(e => e.active && comesFromItemEffect(e, rule.effect) && (originItemOf(e)?.uuid === item.uuid)) ) return { item, token, actor: token.actor };
    }
  }
  return null;
}

/** Damage this rule leaves alone. A bare number on the bar: dnd5e sets `ignore` for numbers, the engine's own damage has types. */
function leftAlone(options) {
  const ours = options?.[MODULE_ID];
  return !!(ours?.shared || ours?.noHold || ours?.exact || (isBarEdit(options) && (options.ignore === true)));
}

function onCalculateDamage(actor, damages, options) {
  if ( !(damages.amount > 0) || leftAlone(options) || !bearerOf(actor) ) return;
  const halved = halvedDamage(damages, damages.amount);
  if ( !halved ) return;
  damages.forEach((d, i) => { d.value = halved.values[i]; });
  damages.amount = halved.amount;
}

function onPreApplyDamage(actor, amount, updates, options) {
  if ( !(amount > 0) || leftAlone(options) || !bearerOf(actor) ) return;
  // What the damage comes from, for the undo: the GM's correction card, else the damage message.
  const message = options?.[MODULE_ID]?.correction ?? [options?.origin, options?.originatingMessage].find(m => m instanceof ChatMessage)?.id ?? null;
  updates[`flags.${MODULE_ID}.${FLAG}`] = { id: foundry.utils.randomID(), amount, message };
}

/** Active GM: the bearer is read at once, before the end of the effect that the same write may bring (the owner at 0 Hit Points). */
function onUpdateActor(actor, changes) {
  if ( !foundry.utils.getProperty(changes, `flags.${MODULE_ID}.${FLAG}.id`) ) return;
  const { amount, message } = actor.getFlag(MODULE_ID, FLAG) ?? {};
  const bearer = bearerOf(actor);
  if ( !bearer || !Number.isInteger(amount) || !(amount > 0) ) return;
  return share(actor, bearer, amount, message);
}

const hpOf = actor => ({ value: actor.system.attributes.hp.value, temp: actor.system.attributes.hp.temp ?? 0 });
const failuresOf = actor => actor.system.attributes.death?.failure ?? 0;

async function share(actor, { item, token, actor: bearer }, amount, message) {
  if ( !bearer.system.attributes?.hp ) return;
  const taken = await inHpOrder(bearer, async now => {
    const before = hpOf(now), failures = failuresOf(now);
    await now.applyDamage(amount, { [MODULE_ID]: { shared: true } });
    const after = hpOf(now);
    return { before, lost: { value: before.value - after.value, temp: before.temp - after.temp }, failures: Math.max(0, failuresOf(now) - failures) };
  });
  if ( !taken ) return;   // deleted meanwhile
  const source = actor.token?.name ?? actor.name;
  log(`${item.name}: ${token.name} takes ${amount} damage, the same amount as ${source}`);
  notice(token, { key: "PartageDegatsAvis", data: { n: amount } }, "info", { all: true, action: "damageReturned", outcome: "success" });
  await say({ actor }, locEsc("PartageDegats", { name: token.name, item: item.name, n: amount, bearer: source }),
    { shared: { item: contentOf(item).identifier ?? null, from: actor.uuid, to: bearer.uuid, amount, message: message ?? null, ...taken } });
}

/**
 * The shares that the damage of an action gave, for its undo (runtime/engine/engine.mjs), or a GM's correction
 * (runtime/table/correction.mjs): `{ actor, restore, lost, failures }`.
 * @param {ChatMessage} carrier  The message that holds the resolution; its damage message names it (`applied.carrier`). Or the correction card.
 * @param {{message?: string}[]} [log]  The resolution's log: damage it brought outside its own roll (a retaliation) names its message.
 */
export function sharesOf(carrier, log=[]) {
  const ofAction = id => (id === carrier.id) || (!!id && log.some(l => l.message === id)) || (!!id && (game.messages.get(id)?.getFlag(MODULE_ID, "applied")?.carrier === carrier.id));
  return game.messages.contents.map(m => m.getFlag(MODULE_ID, "shared")).filter(s => s?.before && ofAction(s.message))
    .map(s => ({ actor: s.to, restore: s.before, lost: s.lost, failures: s.failures }));
}

export function registerHalvedDamage() {
  route("dnd5e.calculateDamage", onCalculateDamage, { label: "damage halved with a bearer: not halved" });
  route("dnd5e.preApplyDamage", onPreApplyDamage, { label: "damage halved with a bearer: share not noted" });
  route("updateActor", onUpdateActor, { executor: true, label: "damage halved with a bearer: share not applied" });
}
