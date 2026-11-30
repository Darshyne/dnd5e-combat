/**
 * §282 : l'Inspiration héroïque, ce qui touche dnd5e et le client — qui l'a (`system.attributes.inspiration`, personnages joueurs
 * seulement : « si vous (un personnage joueur) avez l'Inspiration héroïque »), ce que vaut un jet lu sur sa carte, et la question au
 * joueur, filtrée par SON réglage (`heroicInspiration`, client : à chaque jet / seulement sur un échec / jamais).
 *
 * La question part comme les autres choix du combat (adapter/choices.mjs) : au joueur connecté qui possède l'acteur, sinon au MJ. Elle a
 * sa propre requête parce que le filtre se lit chez celui qui répond : le réglage est celui de son client.
 */

import { MODULE_ID } from "../constants.mjs";
import { handleChoiceQuery } from "./choices.mjs";
import { rollerFor } from "./concentration.mjs";
import { queryPlayer, waitLabel } from "./player-wait.mjs";
import { heroicWanted, HEROIC_MODES, liveDice } from "../core/heroic.mjs";
import { d20Keep } from "../core/d20.mjs";

export const HEROIC_QUERY = `${MODULE_ID}.heroic`;
export const HEROIC_SETTING = "heroicInspiration";
export const HEROIC_KIND_SETTINGS = Object.freeze({
  attack: "heroicAttack", save: "heroicSave", check: "heroicCheck",
  initiative: "heroicInitiative", damage: "heroicDamage", healing: "heroicHealing"
});

/** Délai d'attente de la réponse d'un joueur (au-delà de celui de sa fenêtre). */
const HEROIC_TIMEOUT = 25000;

/** A neighbouring module's picker gets this long before the roll is kept (under the query timeout above). */
const PICKER_SECONDS = 20;

let heroicPicker = null;
let heroicPill = null;

/** The built-in discreet prompt, registered by ui/heroic-prompt.mjs independently of extension pickers. */
export function setHeroicPill(fn) {
  heroicPill = fn;
}

/**
 * Registers (or removes with null) on this client the picker `fn(actor, { kind, prompt, failed, options, signal })` that replaces the
 * Heroic Inspiration window (a house module's pill, for instance). `options`: `[{ id, label, caption?, tooltip? }]`, "keep" first; it
 * returns the chosen id, or null to keep the roll. Returns true if registered.
 */
export function setHeroicPicker(fn) {
  heroicPicker = (typeof fn === "function") ? fn : null;
  return !!heroicPicker;
}

/** The registered picker: `{ id }`, null (kept, or timed out), or undefined (none, or it failed: the window takes over). */
async function pickHeroic(actor, { kind=null, prompt=null, failed=null, options=[] }) {
  const fn = heroicPicker ?? (game.settings.get(MODULE_ID, "heroicPresentation") === "pill" ? heroicPill : null);
  if ( !fn || !options.length ) return undefined;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PICKER_SECONDS * 1000);
  try {
    const id = await Promise.race([
      fn(actor, { kind, prompt, failed, options: options.map(o => ({ ...o })), signal: controller.signal, seconds: PICKER_SECONDS }),
      new Promise(resolve => controller.signal.addEventListener("abort", () => resolve(null), { once: true }))
    ]);
    return options.some(o => o.id === id) ? { id } : null;
  } catch ( err ) {
    console.error(`${MODULE_ID} | Heroic Inspiration picker failed, back to the window`, err);
    return undefined;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

/** This client's category override, otherwise the existing default timing (also used for unknown kinds). */
export function heroicMode(kind=null) {
  try {
    const key = HEROIC_KIND_SETTINGS[kind];
    if ( key ) {
      const specific = game.settings.get(MODULE_ID, key);
      if ( HEROIC_MODES.includes(specific) ) return specific;
    }
    const mode = game.settings.get(MODULE_ID, HEROIC_SETTING);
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
 * Chez celui qui répond : ses réglages d'abord (`failed` : true, false, ou null pour une issue inconnue), puis le sélecteur d'une
 * extension, la pastille ou la fenêtre selon sa présentation. Rend `{ id }` (« skip » : le réglage n'en veut pas).
 */
export async function handleHeroicQuery(payload) {
  if ( !heroicWanted(heroicMode(payload?.kind), payload?.failed ?? null) ) return { id: "skip" };
  const actor = fromUuidSync(payload?.actor ?? "", { strict: false }) ?? null;
  const prompt = { actor, kind: payload?.kind ?? null, failed: payload?.failed ?? null, prompt: payload?.prompt ?? null,
    options: (payload?.options ?? []).map(o => ({ ...o })) };
  // Public hook `dnd5e-combat.heroicPrompt(prompt)`, on the answering client before the question: `{ actor, kind, failed, prompt, options }`, `kind` "attack", "save", "check", "initiative", "damage" or "healing". Returning false declines it: the roll is kept.
  if ( Hooks.call(`${MODULE_ID}.heroicPrompt`, prompt) === false ) return { id: "skip" };
  const picked = await pickHeroic(actor, payload ?? {});
  if ( picked !== undefined ) return picked;
  // Reconnaissable sans crier (retours de l'utilisateur, 2026-10-30) : étoile au titre, un filet doré, la règle en une ligne ; les dés à
  // relancer en grosses tuiles (runtime/heroic.mjs). Pas de son à l'ouverture : le retour sonore est celui de la relance.
  const heading = `<p class="dnd5e-combat-heroic-rule">${game.i18n.localize("DND5ECOMBAT.Heroique.Regle")}</p>`;
  // §572 (user's request): every die stays a clickable tile, however many there are (Fireball's 8d6) — never the dropdown.
  return handleChoiceQuery({ ...payload, front: true, tiles: true, heading, icon: "fa-solid fa-star", classes: ["dnd5e-combat-heroic"] });
}

/**
 * Sur le client qui pose la question : au joueur qui possède l'acteur, sinon ici. Une fenêtre fermée sans choisir, un joueur qui ne
 * répond pas : le jet est gardé (l'Inspiration ne se dépense pas sans accord, et le MJ n'est pas consulté à sa place).
 */
export async function askHeroic(actor, payload) {
  const userId = rollerFor(actor);
  if ( !userId || (userId === game.user.id) ) return handleHeroicQuery(payload);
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
