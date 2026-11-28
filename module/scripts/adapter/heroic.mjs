/** Resolves Heroic Inspiration preferences and prompts on the owning player’s client. */

import { MODULE_ID } from "../constants.mjs";
import { rollerFor } from "./concentration.mjs";
import { queryPlayer, waitLabel } from "./player-wait.mjs";
import { HEROIC_MODES, liveDice } from "../core/heroic.mjs";
import { d20Keep } from "../core/d20.mjs";

export const HEROIC_QUERY = `${MODULE_ID}.heroic`;
export const HEROIC_SETTING = "heroicInspiration";
export const HEROIC_SECONDS_SETTING = "heroicPromptSeconds";
export const HEROIC_DEFAULT_SECONDS = 10;
export const HEROIC_MAX_SECONDS = 60;

/** Délai d'attente de la réponse d'un joueur (au-delà de celui de sa fenêtre). */
const HEROIC_TIMEOUT = (HEROIC_MAX_SECONDS + 5) * 1000;

export const HEROIC_TYPES = Object.freeze({ attack: "heroicAttack", save: "heroicSave", check: "heroicCheck" });

/** The pill placed by ui/heroic-prompt.mjs (the adapter does not import the interface). */
let prompt = null;

/** The interface registers its pill: `(actor, payload, seconds) => Promise<{ id } | null>`. */
export function setHeroicPrompt(fn) {
  prompt = (typeof fn === "function") ? fn : null;
}

/** Le réglage de ce client : « on », « failure » ou « off » (« on » s'il n'est pas lisible). */
export function heroicMode(kind) {
  try {
    const mode = game.settings.get(MODULE_ID, HEROIC_TYPES[kind] ?? HEROIC_SETTING);
    return HEROIC_MODES.includes(mode) ? mode : "on";
  }
  catch { return "on"; }
}

/** Le personnage joueur a-t-il l'Inspiration héroïque ? */
export function hasHeroic(actor) {
  return (actor?.type === "character") && !!actor.system?.attributes?.inspiration;
}

/**
 * Ce qu'un jet d20 dit de ses d20 : les valeurs lancées (pas celles qu'une relance de dnd5e a remplacées, Chanceux du Halfelin), le mode
 * (Avantage : « kh », Désavantage : « kl »), le total et les seuils de critique du dé. null sans d20.
 */
export function d20Facts(roll) {
  const die = roll?.dice?.find?.(d => d.faces === 20);
  if ( !die || !Number.isFinite(roll.total) ) return null;
  const values = die.results.filter(r => !r.rerolled).map(r => r.result);
  if ( !values.length ) return null;
  // §435 : dnd5e écrit `adv` / `dis` sur le d20, pas `kh` / `kl` — un Désavantage était lu comme un Avantage (le mauvais d20 gardé).
  const keep = d20Keep(die.modifiers, die.options?.advantageMode);
  const mode = (values.length < 2) ? null : (keep === "kl") ? "disadvantage" : "advantage";
  return { values, mode, total: roll.total,
    criticalSuccess: Number(die.options?.criticalSuccess) || 20, criticalFailure: Number(die.options?.criticalFailure) || 1 };
}

/**
 * Les dés d'un jet de dégâts ou de soin, un par résultat lancé : son jet, son terme, sa place, ses faces, sa valeur, son type, ses
 * modificateurs (Style Armes à deux mains : « min3 ») et ses propriétés (pour retrouver sa part dans l'agrégat du moteur).
 */
export function damageDice(rolls) {
  const dice = [];
  rolls.forEach((roll, r) => {
    // §435 : les dés du jet que l'Attaquant sauvage écarte (`{2d6,2d6}kh`) ne sont pas proposés — leur relance ne changerait rien.
    for ( const { term, result: res, index } of liveDice(roll.terms) ) {
      dice.push({ roll: r, result: index, faces: term.faces, value: res.result, type: roll.options?.type ?? null,
        properties: [...(roll.options?.properties ?? [])], modifiers: (term.modifiers ?? []).filter(m => /^(min|max)\d+$/.test(m)) });
    }
  });
  return dice;
}

/**
 * Chez celui qui répond : son réglage d'abord (`failed` : le jet est raté — true, false, ou null quand l'issue n'est pas connue),
 * then the pill. Returns `{ id }` (“skip”: the setting does not request it).
 */
export async function handleHeroicQuery(payload, { user=null }={}) {
  if (!payload?.kind || !Object.hasOwn(HEROIC_TYPES, payload.kind)) return { id: "skip" };
  const mode = heroicMode(payload.kind);
  if (mode === "off" || (mode === "failure" && payload.failed !== true)) return { id: "skip" };
  const actor = await fromUuid(payload.actor);
  if (!actor?.isOwner || game.user.isGM || !hasHeroic(actor)
    || (user && !user.isGM && !actor.testUserPermission(user, "OWNER"))
    || !Array.isArray(payload.options)) return { id: "skip" };
  const configured = game.settings.get(MODULE_ID, HEROIC_SECONDS_SETTING);
  const seconds = Number.isInteger(configured) && configured >= 1 && configured <= HEROIC_MAX_SECONDS
    ? configured : HEROIC_DEFAULT_SECONDS;
  return prompt ? prompt(actor, payload, seconds) : { id: "skip" };
}

/**
 * With no connected owner player, the roll is kept and Inspiration remains available.
 */
export async function askHeroic(actor, payload) {
  const userId = rollerFor(actor);
  if ( !userId ) return null;
  if ( userId === game.user.id ) return handleHeroicQuery(payload);
  try { return await queryPlayer(game.users.get(userId), HEROIC_QUERY, payload, { timeout: HEROIC_TIMEOUT, actor, label: waitLabel("Heroique") }); }
  catch(err) {
    console.warn(`${MODULE_ID} | Heroic Inspiration for ${actor.name}: no answer from the player`, err);
    return null;
  }
}

/** Dépense l'Inspiration (false si elle n'y est plus : dépensée ailleurs entre-temps). */
export async function spendHeroic(actor) {
  if ( !hasHeroic(actor) ) return false;
  await actor.update({ "system.attributes.inspiration": false });
  return true;
}
