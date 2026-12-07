/**
 * Special ammunition (content key `ammunition`, core/ammunition.mjs): what the round fired by an attack adds to it.
 *  - attack roll (`dnd5e.preRollAttackV2`, on the roller's client): the ammunition's `beforeShot` activity is offered before the
 *    roll (`api.choose`, the DAS UI drawer when present);
 *  - damage roll (`dnd5e.preRollDamageV2`, on the roller's client): physical damage converted (`damageType`), suppressed
 *    (`noDamage`), extra dice added (`extraDamage`);
 *  - once the attack is resolved (`dnd5e-combat.resolution`, active GM): the ammunition's `onHit` activities are used against each
 *    creature hit (`strikeAgainst`: the save and its effects, healing), then the public hook `dnd5e-combat.ammunitionHit` is called,
 *    so that neighbour modules can handle rare rounds the content does not describe; `dnd5e-combat.ammunitionShot` follows once per
 *    attack, hit or miss.
 * Advantage (`advantage`) is read with the other attack modifiers (adapter/triggers.mjs `declaredAttackModifiers`).
 * The round is the one the attack message recorded (`system.ammunitionItem`, rebuilt by dnd5e when the last one was spent).
 */

import { MODULE_ID } from "../constants.mjs";
import { STEPS } from "../core/action.mjs";
import { ammoHitApplies, applyAmmoDamage, ammoExtraDamage } from "../core/ammunition.mjs";
import { strikeAgainst } from "../adapter/areas.mjs";
import { contentOf, identifierOf } from "../adapter/content.mjs";
import { creatureTypeOf } from "../adapter/facts.mjs";
import { firedAmmunition } from "../adapter/ammo.mjs";
import { chooseFor } from "../adapter/choices.mjs";
import { budgetIssues } from "./neighbours.mjs";
import { route } from "./router.mjs";
import { enqueue } from "./queue.mjs";
import { log } from "./shared.mjs";

const seen = new Set();

/** The ammunition item of a damage roll config (an id of the actor's items, or the item), or null. */
function ammoOfRoll(activity, config) {
  const ref = config?.ammunition ?? config?.rolls?.[0]?.options?.ammunition ?? null;
  return (typeof ref === "string") ? (activity.actor?.items?.get(ref) ?? null) : (ref ?? null);
}

/** The single creature type the roller targets, or null (none, or several). */
function targetedType() {
  const types = new Set(Array.from(game.user.targets ?? []).map(t => creatureTypeOf(t.actor)));
  return (types.size === 1) ? [...types][0] : null;
}

function onPreRollDamage(config) {
  const activity = config?.subject;
  if ( (activity?.type !== "attack") || !config.rolls?.length ) return true;
  const ammo = ammoOfRoll(activity, config);
  const rule = ammo ? contentOf(ammo).entry?.ammunition : null;
  if ( !rule ) return true;
  if ( applyAmmoDamage(rule, config.rolls) ) log(`${ammo.name}: damage ${rule.noDamage ? "suppressed" : `turned into ${rule.damageType}`}`);
  for ( const extra of ammoExtraDamage(rule, targetedType()) ) {
    config.rolls.push({ data: activity.getRollData(), parts: [extra.formula],
      options: { type: extra.damageType, types: [extra.damageType], properties: [] } });
    log(`${ammo.name}: +${extra.formula} ${extra.damageType}`);
  }
  return true;
}

/** The round an attack roll will fire (the one its config names, else the weapon's current one) and its rule, or null. */
function roundOfAttack(activity, config) {
  const ref = config?.ammunition ?? config?.rolls?.[0]?.options?.ammunition ?? null;
  const ammo = (typeof ref === "string") ? (activity.actor?.items?.get(ref) ?? null) : (ref ?? null);
  if ( !ammo ) return firedAmmunition(activity);
  return { ammo, rule: contentOf(ammo).entry?.ammunition ?? null };
}

/**
 * `beforeShot`: before the attack roll, on the shooter's client, the player chooses between a plain shot and the ammunition's
 * activity (Phoenix Arrow: command word), in the DAS UI drawer when present. The roll waits (the hook is synchronous) and starts
 * again once the activity has been used — its cost is spent by the turn rules — or at once for a plain shot. Not asked when its
 * cost is spent already, nor for a GM creature without a player.
 */
function onPreRollAttack(config, dialog, message) {
  const activity = config?.subject;
  if ( (activity?.type !== "attack") || (config[MODULE_ID]?.beforeShot !== undefined) ) return true;
  const fired = roundOfAttack(activity, config);
  const own = fired?.rule?.beforeShot ? fired.ammo.system.activities?.get(fired.rule.beforeShot) : null;
  const actor = activity.actor;
  if ( !own || !actor || (game.user.isGM && !actor.hasPlayerOwner) ) return true;
  const cost = own.activation?.type ?? null;
  if ( cost && budgetIssues(actor, cost).length ) return true;
  const ammo = fired.ammo;
  const options = [
    { id: "plain", label: game.i18n.localize("DND5ECOMBAT.Ammunition.FireNormally"), img: ammo.img },
    { id: own.id, label: own.name || ammo.name, img: own.img || ammo.img, ...(cost ? { cost } : {}) }
  ];
  chooseFor(actor, { item: ammo, prompt: game.i18n.format("DND5ECOMBAT.Ammunition.BeforeShot", { name: ammo.name }), options, untimed: true })
    .then(async choice => {
      if ( !choice ) return;
      if ( choice === own.id ) {
        const used = await own.use({}, { configure: false }).catch(err => { console.error(err); return null; });
        if ( !used ) return;
        log(`${ammo.name}: ${own.name || ammo.name} before the shot`);
      }
      const { event, ability, attackMode, mastery, advantage, disadvantage } = config;
      await activity.rollAttack({
        event, ability, attackMode, mastery, advantage, disadvantage, ammunition: ammo.id,
        [MODULE_ID]: { ...(config[MODULE_ID] ?? {}), ammoChosen: true, beforeShot: choice === own.id,
          ...(attackMode ? { modeChosen: true } : {}) }
      }, { configure: dialog?.configure ?? false }, message);
    });
  return false;
}

async function onResolution(resolution) {
  // A shot that misses every target settles as MISSED, not DONE: `ammunitionShot` still has to fire.
  if ( ![STEPS.DONE, STEPS.MISSED].includes(resolution?.step) || !resolution.plan?.attack || seen.has(resolution.id) ) return;
  const hits = (resolution.targets ?? []).filter(t => t.hit === true);
  const message = game.messages.get(resolution.attack?.messageId ?? "");
  const ammo = message?.system?.ammunitionItem ?? null;
  if ( !ammo ) return;
  seen.add(resolution.id);
  const activity = fromUuidSync(resolution.activity ?? "", { strict: false });
  const actor = activity?.actor ?? null;
  const sourceToken = actor?.getActiveTokens(false, true)[0] ?? null;
  const rule = contentOf(ammo).entry?.ammunition ?? null;
  for ( const target of hits ) {
    const targetToken = fromUuidSync(target.token ?? "", { strict: false });
    if ( !targetToken?.actor ) continue;
    const damaged = (target.damage?.applied ?? 0) > 0;
    if ( rule?.onHit && sourceToken && ammoHitApplies(rule, { hit: true, damaged, creatureType: creatureTypeOf(targetToken.actor) }) ) {
      for ( const id of rule.onHit ) {
        const own = ammo.system.activities?.get(id);
        if ( !own ) { log(`${ammo.name}: activity ${id} not found`); continue; }
        log(`${ammo.name}: ${own.name || ammo.name} against ${targetToken.name}`);
        await strikeAgainst(own, sourceToken, targetToken, { flavor: "DND5ECOMBAT.Ammunition.Card" });
      }
    }
    // Public hook `dnd5e-combat.ammunitionHit(context)`, active GM, once per creature hit by an attack that fired an ammunition item:
    // `{ ammunition, identifier, activity, actor, sourceToken, targetToken, critical, damaged, resolution }` — rare rounds (Phoenix,
    // Deathbomb, Banishment…) are handled by neighbour modules. Read-only context; act through Foundry's documents.
    Hooks.callAll(`${MODULE_ID}.ammunitionHit`, { ammunition: ammo, identifier: identifierOf(ammo).id ?? null, activity, actor, sourceToken,
      targetToken, critical: target.critical === true, damaged, resolution });
  }
  const targets = (resolution.targets ?? []).map(t => ({ token: fromUuidSync(t.token ?? "", { strict: false }), hit: t.hit === true,
    critical: t.critical === true, damaged: (t.damage?.applied ?? 0) > 0 })).filter(t => t.token);
  // Public hook `dnd5e-combat.ammunitionShot(context)`, active GM, once per attack that fired an ammunition item, hit or miss, after
  // the `ammunitionHit` calls: `{ ammunition, identifier, activity, actor, sourceToken, targets: [{ token, hit, critical, damaged }],
  // resolution }` — rounds that act on a miss too (Arrow of Expulsion) or after the shot (Phoenix Arrow back in its quiver).
  Hooks.callAll(`${MODULE_ID}.ammunitionShot`, { ammunition: ammo, identifier: identifierOf(ammo).id ?? null, activity, actor,
    sourceToken, targets, resolution });
}

export function registerAmmunition() {
  route("dnd5e.preRollAttackV2", onPreRollAttack, { cancellable: true, label: "special ammunition: activity before the shot" });
  route("dnd5e.preRollDamageV2", onPreRollDamage, { cancellable: true, label: "special ammunition: damage not changed" });
  route(`${MODULE_ID}.resolution`, resolution => enqueue(`ammunition:${resolution?.id}`, () => onResolution(resolution)),
    { executor: true, label: "special ammunition: hit not resolved" });
}
