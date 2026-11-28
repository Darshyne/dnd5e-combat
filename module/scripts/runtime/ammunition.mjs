/**
 * Special ammunition (content key `ammunition`, core/ammunition.mjs): what the round fired by an attack adds to it.
 *  - damage roll (`dnd5e.preRollDamageV2`, on the roller's client): physical damage converted (`damageType`), suppressed
 *    (`noDamage`), extra dice added (`extraDamage`);
 *  - once the attack is resolved (`dnd5e-combat.resolution`, active GM): the ammunition's `onHit` activities are used against each
 *    creature hit (`strikeAgainst`: the save and its effects, healing), then the public hook `dnd5e-combat.ammunitionHit` is called,
 *    so that neighbour modules can handle rare rounds the content does not describe.
 * Advantage (`advantage`) is read with the other attack modifiers (adapter/triggers.mjs `declaredAttackModifiers`).
 * The round is the one the attack message recorded (`system.ammunitionItem`, rebuilt by dnd5e when the last one was spent).
 */

import { MODULE_ID } from "../constants.mjs";
import { STEPS } from "../core/action.mjs";
import { ammoHitApplies, applyAmmoDamage, ammoExtraDamage } from "../core/ammunition.mjs";
import { strikeAgainst } from "../adapter/areas.mjs";
import { contentOf, identifierOf } from "../adapter/content.mjs";
import { creatureTypeOf } from "../adapter/facts.mjs";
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

async function onResolution(resolution) {
  if ( (resolution?.step !== STEPS.DONE) || !resolution.plan?.attack || seen.has(resolution.id) ) return;
  const hits = (resolution.targets ?? []).filter(t => t.hit === true);
  const message = game.messages.get(resolution.attack?.messageId ?? "");
  const ammo = hits.length ? (message?.system?.ammunitionItem ?? null) : null;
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
        await strikeAgainst(own, sourceToken, targetToken, { flavor: "DND5ECOMBAT.Munition.Carte" });
      }
    }
    // Public hook `dnd5e-combat.ammunitionHit(context)`, active GM, once per creature hit by an attack that fired an ammunition item:
    // `{ ammunition, identifier, activity, actor, sourceToken, targetToken, critical, damaged, resolution }` — rare rounds (Phoenix,
    // Deathbomb, Banishment…) are handled by neighbour modules. Read-only context; act through Foundry's documents.
    Hooks.callAll(`${MODULE_ID}.ammunitionHit`, { ammunition: ammo, identifier: identifierOf(ammo).id ?? null, activity, actor, sourceToken,
      targetToken, critical: target.critical === true, damaged, resolution });
  }
}

export function registerAmmunition() {
  route("dnd5e.preRollDamageV2", onPreRollDamage, { cancellable: true, label: "special ammunition: damage not changed" });
  route(`${MODULE_ID}.resolution`, resolution => enqueue(`ammunition:${resolution?.id}`, () => onResolution(resolution)),
    { executor: true, label: "special ammunition: hit not resolved" });
}
