/** Asks the owning player before applying an attack, save or ability check. */

import { MODULE_ID } from "../constants.mjs";
import { rerolledD20, keptOf } from "../core/heroic.mjs";
import { HEROIC_QUERY, HEROIC_SETTING, HEROIC_TYPES, HEROIC_SECONDS_SETTING, HEROIC_DEFAULT_SECONDS, HEROIC_MAX_SECONDS,
  askHeroic, d20Facts, hasHeroic, handleHeroicQuery, heroicMode, spendHeroic } from "../adapter/heroic.mjs";
import { route } from "./router.mjs";
import { loc, log, notice, tokenOfActor, waitForDice } from "./shared.mjs";

/** Le résultat de la question posée sur un jet (un `Roll`), pour les dés qui attendent leur tour. */
const pending = new WeakMap();

/** Les dés d'après le jet attendent que l'Inspiration héroïque soit tranchée sur ce test (`Roll`) ; null sinon. */
export function heroicAfter(key) {
  return pending.get(key) ?? null;
}

function remember(key, promise) {
  if ( key ) pending.set(key, promise);
  return promise;
}

/** Le son et le texte d'une relance, pour toute la table. */
function announce(actor, data) {
  const token = tokenOfActor(actor);
  if ( token ) notice(token, { key: "Heroique.Avis", data }, "heroic", { all: true, action: "heroic", outcome: "success" });
}

/**
 * Un jet d20 de la créature, lu sur sa carte : la question, puis la relance du d20 choisi. Rend null (pas d'Inspiration, refus, réglage) ou
 * `{ total, delta, old, kept, critical, fumble }` — le jet après la relance.
 * @param {Actor} actor
 * @param {{roll: Roll, what: string, kind: "attack"|"save"|"check", needed?: number|null, failed?: boolean|null, total?: number}} context
 *   `total` : le total en vigueur s'il diffère de celui du jet ; `failed` : l'issue quand le moteur la juge lui-même (une attaque contre
 *   plusieurs cibles) ; sinon déduite de `needed` (null : inconnue).
 */
export async function offerHeroicD20(actor, { roll, what, kind, needed=null, failed, total }={}) {
  if ( !hasHeroic(actor) || !Object.hasOwn(HEROIC_TYPES, kind) ) return null;
  const facts = d20Facts(roll);
  if ( !facts ) return null;
  if ( Number.isFinite(total) ) facts.total = total;
  const outcome = (failed !== undefined) ? failed : (Number.isFinite(needed) ? (facts.total < needed) : null);
  const two = facts.values.length > 1;
  // Avantage / Désavantage : le d20 qui compte est marqué « gardé », l'autre « écarté » (un seul gardé si les deux sont égaux).
  const keptIndex = two ? facts.values.indexOf(keptOf(facts.values, facts.mode)) : 0;
  const answer = await askHeroic(actor, {
    actor: actor.uuid, kind, failed: outcome,
    options: facts.values.map((value, index) => ({ id: String(index), value, kept: index === keptIndex }))
  });
  const index = Number(answer?.id);
  if ( !answer || !Number.isInteger(index) || !(index in facts.values) ) return null;
  if ( !await spendHeroic(actor) ) return null;
  const reroll = await new Roll("1d20").evaluate();
  const after = rerolledD20(facts, index, reroll.total);
  const message = await reroll.toMessage({ speaker: ChatMessage.implementation.getSpeaker({ actor }),
    flavor: loc("Heroique.CarteD20", { name: actor.name, what, old: facts.values[index], new: reroll.total, before: facts.total, after: after.total }),
    flags: { [MODULE_ID]: { heroic: { kind: "d20", old: facts.values[index], new: reroll.total, total: after.total } } } });
  if ( message ) await waitForDice(message);
  announce(actor, { old: facts.values[index], new: reroll.total });
  log(`${actor.name}: Heroic Inspiration, d20 ${facts.values[index]} → ${reroll.total} (${what} ${facts.total} → ${after.total})`);
  return after;
}

function checkName({ skill, tool, ability }) {
  if ( skill ) return CONFIG.DND5E.skills?.[skill]?.label ?? skill;
  if ( tool ) return CONFIG.DND5E.tools?.[tool]?.label ?? game.i18n.localize("DND5E.ToolCheck");
  return CONFIG.DND5E.abilities?.[ability]?.label ?? ability ?? "";
}

/** Un test lancé par ce client : la question, retenue pour runtime/roll-bonus.mjs. Un jet demandé par le MJ a son propre circuit. */
function onCheckRolled(rolls, { skill=null, tool=null, ability=null, subject }={}) {
  const roll = rolls?.[0];
  if ( !subject?.isOwner || !roll || roll.options?.[MODULE_ID]?.groupRoll || !hasHeroic(subject) ) return;
  const needed = Number.isFinite(roll.options?.target) ? roll.options.target : null;
  return remember(roll, offerHeroicD20(subject, { roll, what: checkName({ skill, tool, ability }), kind: "check", needed }).catch(err => {
    console.warn(`${MODULE_ID} | Heroic Inspiration on a check`, err);
    return null;
  }));
}

/** Le MJ donne ou retire l'Inspiration (menu du moteur, `api.heroic.set`) ; une carte le dit à la table. */
export async function setHeroic(actor, on) {
  if ( (actor?.type !== "character") || (!!actor.system.attributes?.inspiration === !!on) ) return false;
  await actor.update({ "system.attributes.inspiration": !!on });
  await ChatMessage.create({ speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<p>${foundry.utils.escapeHTML(loc(on ? "Heroique.CarteDonnee" : "Heroique.CarteRetiree", { name: actor.name }))}</p>`,
    flags: { [MODULE_ID]: { heroic: { kind: on ? "given" : "removed" } } } });
  return true;
}

export function registerHeroic() {
  game.settings.register(MODULE_ID, HEROIC_SETTING, { scope: "client", config: false, type: String, default: "on" });
  const choices = Object.fromEntries(["off", "failure", "on"].map(mode => [mode, "DND5ECOMBAT.Reglage.heroicPrompt." + mode]));
  const defaultMode = heroicMode();
  for (const key of Object.values(HEROIC_TYPES)) {
    game.settings.register(MODULE_ID, key, {
      name: "DND5ECOMBAT.Reglage." + key + ".Nom",
      scope: "client", config: true, type: String, default: defaultMode, choices
    });
  }
  game.settings.register(MODULE_ID, HEROIC_SECONDS_SETTING, {
    name: "DND5ECOMBAT.Reglage.heroicPromptSeconds.Nom",
    hint: "DND5ECOMBAT.Reglage.heroicPromptSeconds.Aide",
    scope: "client", config: true, type: Number, default: HEROIC_DEFAULT_SECONDS,
    range: { min: 1, max: HEROIC_MAX_SECONDS, step: 1 }
  });
  CONFIG.queries[HEROIC_QUERY] = handleHeroicQuery;   // sur tous les clients : c'est le joueur qui répond
  // dnd5e 6.0 : documents/actor/actor.mjs — `dnd5e.roll${name}` après un test, sur le client qui l'a lancé (`subject` = l'acteur).
  for ( const hook of ["dnd5e.rollAbilityCheck", "dnd5e.rollSkill", "dnd5e.rollToolCheck"] ) {
    route(hook, onCheckRolled, { label: "Heroic Inspiration not offered on a check" });
  }
}
