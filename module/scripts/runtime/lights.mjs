/**
 * Lumière et ténèbres des sorts en marche (SPEC §16.31) : quand dnd5e pose la zone, crée l'effet ou invoque l'objet, le
 * moteur y met la source que le cœur V14 sait rendre (adapter/lights.mjs). La vision simulée lit les ténèbres par le
 * contenu (adapter/vision.mjs, `blockingRegions`), pas par ces sources.
 */

import { MODULE_ID } from "../constants.mjs";
import { lightUpRegion, followRegion, extinguishRegion, addEffectLight, placeLightObject, lightRuleOf, lightChoiceOf,
  summonSizeOf, lightCaster, lightCasterFor, colorSummonedToken, extinguishLights, carriedLightOf, carriedLightEffect, setCarriedLight, setHood, hoodedDown,
  dropCarriedLight, carriedSourceOf, remainingOf, burnOut, rememberBurn, carriedLightState, carriedLightConfig,
  carriedLightSnapshot, heldItems, lightEnchantmentActivity, receiveCarriedLight, releaseCarriedLight,
  replaceableLights } from "../adapter/lights.mjs";
import { areAdjacent } from "../adapter/conditions.mjs";
import { carriedAppearanceOf } from "../adapter/carried-lights.mjs";
import { readUnitFactors } from "../adapter/units.mjs";
import { burnParts, handsOf } from "../core/light.mjs";
import { concentrationEffectOf } from "../adapter/concentration.mjs";
import { tokenOf } from "../adapter/facts.mjs";
import { invalidateVision } from "../adapter/vision.mjs";
import { veilOnCreate, veilExisting, unveil, isRevealEffect } from "../adapter/reveal.mjs";
import { route } from "./router.mjs";
import { enqueue } from "./queue.mjs";
import { log, loc, notice, viaActiveGM, say, locEsc, esc } from "./shared.mjs";
import { relaunchUse } from "./relaunch.mjs";

export const EXTINGUISH_QUERY = `${MODULE_ID}.extinguish`;

/** Côté MJ actif : éteindre les lumières d'un item, pour un joueur qui possède son lanceur. */
async function handleExtinguish({ item: itemUuid }, { user }={}) {
  const item = await fromUuid(itemUuid);
  if ( !item || (user && !item.actor?.testUserPermission(user, "OWNER")) ) return 0;
  return extinguishLights(item);
}

/** Éteindre les lumières précédentes d'un item : par le MJ actif, qui peut retirer des tokens. */
function extinguishBefore(item) {
  return viaActiveGM(EXTINGUISH_QUERY, handleExtinguish, { item: item.uuid }, { fallback: 0 });
}

/** §16.35 : intention « éteindre » (bouton de la fenêtre de choix) — les lumières de l'item s'éteignent, rien n'est lancé. */
export async function putOutLight(activity) {
  const n = await extinguishBefore(activity.item);
  log(`${activity.item.name}: ${n} light(s) extinguished`);
  return n;
}

/**
 * §16.35 : intention « lancer la lumière » (fenêtre de choix, ui/light.mjs) — `where` : « ground » (l'objet est posé, dans
 * la couleur choisie) ou « self » (le lanceur le tient et brille) ; `color` : couleur de la lumière. Relancer un sort
 * `single` (Lumière) éteint d'abord la précédente. Pas de fenêtre de taille : l'objet est Très petit ; un sort de niveau 1+
 * (Flamme éternelle) garde la fenêtre de dnd5e pour l'emplacement.
 * @param {Activity} activity
 * @param {[object, object, object]} usage   Configurations suspendues (utilisation, fenêtre, message).
 * @param {{where: "ground"|"self", color: string|null}} choice
 */
export async function castLight(activity, [config, dialog, message], { where, color }) {
  const rule = lightChoiceOf(activity);
  if ( !rule ) return null;
  if ( rule.single ) {
    const n = await extinguishBefore(activity.item);
    if ( n ) log(`${activity.item.name}: ${n} previous light(s) extinguished`);
  }
  const summons = { ...(config?.summons ?? {}), creatureSize: summonSizeOf(activity), [MODULE_ID]: { lightColor: color } };
  const use = { ...config, summons, create: { ...(config?.create ?? {}), summons: where === "ground" },
    [MODULE_ID]: { ...(config?.[MODULE_ID] ?? {}), lightChoice: where, lightColor: color } };
  const cantrip = (activity.item.system.level ?? 0) === 0;
  // « Sur moi » : le lanceur brille une fois l'utilisation faite (`dnd5e.postUseActivity`, ci-dessous) — même si la
  // légalité l'a suspendue puis relancée.
  return relaunchUse(activity, use, cantrip ? { ...(dialog ?? {}), configure: false } : dialog, message);
}

/** §121 : un temps restant lisible (« 5 h 20 », « 45 min »). */
export function burnLabel(seconds) {
  if ( !Number.isFinite(seconds) ) return "";
  const { h, m } = burnParts(seconds);
  return h ? loc("Lumiere.DureeH", { h, m: String(m).padStart(2, "0") }) : loc("Lumiere.DureeM", { m });
}

function carriedLightCard(token, actor, key, data, flags) {
  const whisper = game.users.filter(user => user.isGM || (!token?.hidden && actor?.testUserPermission(user, "OWNER"))).map(user => user.id);
  return say(token ? { token } : { actor }, locEsc(`Lumiere.Chat.${key}`, { tokenName: token?.name ?? actor?.name, ...data }), flags, { whisper })
    .catch(error => log(`light chat: ${error}`));
}

function carriedExtinguished(item, token, left) {
  if ( Number.isFinite(left) ) return carriedLightCard(token, item.actor, "Extinguished",
    { sourceName: item.name, remainingMinutes: Math.ceil(left / 60) });
}

async function chooseLightFuel(item, choices) {
  const rows = choices.map(({ item: fuel, seconds }, index) => {
    const { h, m } = burnParts(seconds);
    const time = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    return `<label class="flexrow"><input type="radio" name="fuel" value="${index}">
      <img src="${esc(fuel.img)}" alt="" width="26" height="26" style="flex:none">
      <span>${esc(fuel.name)} ×${Number(fuel.system.quantity ?? 1)}</span><time style="flex:none">${time}</time></label>`;
  });
  const index = await foundry.applications.api.DialogV2.wait({
    classes: ["das-themed"],
    window: { title: loc("Lumiere.Fuel.Choose", { item: item.name }) },
    content: `<div>${rows.join("")}</div>`,
    buttons: [
      { action: "cancel", label: loc("Lumiere.Fuel.LeaveOff"), default: true, callback: () => null },
      { action: "refill", label: loc("Lumiere.Fuel.Use"), callback: (_event, button) => new FormData(button.form).get("fuel") }
    ],
    rejectClose: false
  });
  return index == null ? null : choices[index];
}

/**
 * §121 : allumer ou éteindre une source portée (`on` absent : l'inverse de son état), sur le client du porteur — activité de
 * la source, boîte à amadou, menu de l'inventaire, HUD. Le porteur voit ce qui s'est passé au-dessus de son token.
 * @returns {Promise<{changed: boolean, lit?: boolean, left?: number|null, refilled?: string|null, reason?: string}>}
 */
async function toggleNative(item, on, given, { privateName=false, profile }={}) {
  const result = await setCarriedLight(item, on, given, profile, { chooseFuel: choices => chooseLightFuel(item, choices) });
  const token = tokenOf(item.actor, given);
  if ( result.reason === "noFuel" ) {
    notice(token, loc("Lumiere.PasDeCombustible", { item: item.name }));
    ui.notifications?.warn(loc("Lumiere.PasDeCombustible", { item: item.name }));
  }
  if ( result.reason === "noHand" ) {
    const text = loc("Lumiere.PasDeMain", { item: item.name, held: result.held.join(", ") });
    notice(token, loc("Lumiere.PasDeMainCourt"));
    ui.notifications?.warn(text);
  }
  if ( !result.changed ) return result;
  const left = burnLabel(result.left);
  if ( result.refilled ) notice(token, loc("Lumiere.Recharge", { item: item.name, fuel: result.refilled }), "gain");
  if ( privateName ) lightFeedback(token, "Menu.EffetRetire", {}, "ended");
  else lightFeedback(token, result.lit ? "Lumiere.Allumee" : "Lumiere.Eteinte", { item: item.name, left }, result.lit ? "gain" : "ended");
  if ( result.refilled ) await carriedLightCard(token, item.actor, "Refilled", { sourceName: item.name, fuelName: result.refilled });
  if ( !result.lit ) await carriedExtinguished(item, token, result.left);
  for ( const id of result.replaced ?? [] ) {
    const previous = item.actor.items.get(id);
    if ( previous ) await carriedExtinguished(previous, token, carriedLightState(previous)?.left);
  }
  log(`${item.actor.name}: ${item.name} ${result.lit ? "lit" : "put out"}${Number.isFinite(result.left) ? ` (${Math.round(result.left / 60)} min left)` : ""}${result.refilled ? `, refilled with ${result.refilled}` : ""}`);
  return result;
}

/**
 * §346 : baisse ou lève le capuchon de la source allumée (Lanterne à capuchon), sur le client du porteur. Sans coût d'action, comme
 * l'allumage (l'action Bonus reste à la table).
 */
async function hoodNative(item, down, token) {
  const result = await setHood(item, down, token);
  if ( !result.changed ) return result;
  lightFeedback(tokenOf(item.actor, token), result.down ? "Lumiere.CapuchonBaisse" : "Lumiere.CapuchonLeve",
    { item: item.name }, result.down ? "ended" : "gain");
  log(`${item.actor.name}: ${item.name} hood ${result.down ? "lowered" : "raised"}`);
  return result;
}

export function lightFeedback(token, key, data, kind) {
  if ( !token || (token.hidden && !game.user.isGM) ) return;
  notice(token, { key, data }, kind, { all: true, gmOnly: !!token.hidden,
    sound: `modules/${MODULE_ID}/sounds/float-success.ogg` });
}

const providers = new Map();
const providerChoices = { auto: "DND5ECOMBAT.LightProvider.Auto", core: "DND5ECOMBAT.LightProvider.Core" };
const OWNER_FLAG = "lightProvider";
const unavailable = reason => ({ changed: false, reason });
const coreProvider = { read: carriedLightState, execute: executeNativeLight };

function providerFor(item) {
  const owner = item.getFlag(MODULE_ID, OWNER_FLAG);
  if ( owner ) {
    const handler = providers.get(owner);
    if ( !handler || handler.read(item)?.lit ) return [owner, handler];
  }
  const setting = game.settings.get(MODULE_ID, "lightProvider");
  const id = setting === "auto" ? "dnd5e-lumiere" : setting;
  if ( id !== "dnd5e-lumiere" && carriedLightEffect(item) ) return ["core", coreProvider];
  return providers.has(id) ? [id, providers.get(id)] : ["core", coreProvider];
}

/** Lit une source selon son fournisseur, avec la même forme pour la barre et l'inventaire. */
export function lightOfItem(item) {
  if ( !item?.actor ) return null;
  const [, provider] = providerFor(item);
  return provider?.read(item) ?? null;
}

/** Identifiant du fournisseur responsable d'un objet. */
function lightProviderOf(item) {
  return item?.actor ? providerFor(item)[0] : null;
}

/** Liste les sources d'un acteur par leur identifiant d'objet embarqué. */
export function actorLights(actor) {
  return Array.from(actor?.items ?? [], lightOfItem).filter(Boolean);
}

/** Rend les actions actuellement proposées pour un objet porté. */
export function lightActions(item) {
  const state = lightOfItem(item);
  if ( !state || !(item.system.quantity ?? 1) ) return [];
  const allowed = [state.lit ? "off" : "on"];
  if ( state.lit && typeof state.hood === "boolean" ) allowed.push(state.hood ? "raise" : "lower");
  if ( !state.lit && state.enchanted && !state.canIgnite ) return [];
  const [, provider] = providerFor(item);
  const offered = provider?.actions?.(item, state);
  return offered ? allowed.filter(action => offered.includes(action)) : allowed;
}

/** Exécute une action chez un seul fournisseur après vérification des droits et de l'état. */
export function executeLight(item, action, { token=null, privateName=false }={}) {
  const actor = item?.actor;
  if ( !actor?.isOwner || (token && (token.actor !== actor || (token.hidden && !game.user.isGM))) ) {
    return Promise.resolve(unavailable("notOwner"));
  }
  return enqueue(actor.uuid, async () => {
    if ( !actor.isOwner || actor.items.get(item.id) !== item || !lightActions(item).includes(action) ) return unavailable("unavailable");
    const [id, provider] = providerFor(item);
    const result = await provider.execute(item, action, { token, privateName });
    if ( result?.changed ) {
      if ( action === "on" && id !== "core" && id !== "dnd5e-lumiere" ) await item.setFlag(MODULE_ID, OWNER_FLAG, id);
      else if ( (action === "on" || action === "off") && item.getFlag(MODULE_ID, OWNER_FLAG) ) await item.unsetFlag(MODULE_ID, OWNER_FLAG);
      announceLightChange(item, action, result);
    }
    return result ?? unavailable("unavailable");
  });
}

function announceLightChange(item, action, result) {
  // Sur le client qui a exécuté la commande, après mise à jour de la lumière et de l'équipement.
  Hooks.callAll(`${MODULE_ID}.carriedLightChanged`, { item, action, result });
}

/** Choisit le sens de l'interrupteur d'une source portée. */
export function toggleCarriedLight(item, on=null, token=null, { privateName=false }={}) {
  return executeLight(item, (on ?? !lightOfItem(item)?.lit) ? "on" : "off", { token, privateName });
}

/** Choisit la position du capuchon d'une source portée. */
export function toggleHood(item, down=null, token=null) {
  return executeLight(item, (down ?? !lightOfItem(item)?.hood) ? "lower" : "raise", { token });
}

/** Applique la commande à l'effet natif Foundry, avec un éventuel profil fourni par une extension. */
export async function executeNativeLight(item, action, { token=null, privateName=false, profile }={}) {
  if ( !item?.actor?.isOwner ) return unavailable("notOwner");
  profile ??= carriedLightOf(item);
  if ( action === "raise" || action === "lower" ) return hoodNative(item, action === "lower", token);
  if ( action !== "on" && action !== "off" ) return unavailable("unavailable");
  if ( profile?.whileEnchanted ) {
    const id = profile.whileEnchanted;
    const activity = lightEnchantmentActivity(item, id);
    const effect = item.effects.find(e => !e.disabled && e.getFlag("dnd5e", "enchantmentProfile") === id);
    if ( action === "on" ? !!effect || !activity : !effect ) return unavailable("unavailable");
    if ( action === "off" && activity?.existingEnchantment !== effect ) await effect.delete({ animate: false });
    else if ( !(await activity.use({ enchantmentProfile: id })) ) return unavailable("cancelled");
    const lit = action === "on";
    const key = privateName ? "Menu.EffetRetire" : lit ? "Lumiere.Allumee" : "Lumiere.Eteinte";
    lightFeedback(tokenOf(item.actor, token), key, privateName ? {} : { item: item.name, left: "" }, lit ? "gain" : "ended");
    return { changed: true, lit };
  }
  return toggleNative(item, action === "on", token, { privateName, profile });
}

/** Enregistre un fournisseur par identifiant de module et renvoie une fonction de désinscription. */
function registerProvider({ id, label, read, actions, execute }) {
  if ( !id || id in providerChoices || typeof read !== "function" || typeof execute !== "function" ) {
    throw new Error("Invalid DAS light provider");
  }
  providers.set(id, { read, actions, execute });
  providerChoices[id] = label ?? id;
  return () => { providers.delete(id); delete providerChoices[id]; };
}

export function registerLightProviders() {
  game.settings.register(MODULE_ID, "lightProvider", { scope: "world", config: true, type: String, default: "auto",
    name: "DND5ECOMBAT.LightProvider.Name", hint: "DND5ECOMBAT.LightProvider.Hint", choices: providerChoices });
  game.settings.register(MODULE_ID, "consumeTorches", { scope: "world", config: true, type: Boolean, default: true,
    name: "DND5ECOMBAT.ConsumeTorches.Name", hint: "DND5ECOMBAT.ConsumeTorches.Hint" });
  route("setup", publishProviders, { label: "publish light provider API" });
  route("preDeleteActiveEffect", (effect, options) => {
    if ( privateEffects.has(effect.uuid) ) options.animate = false;
  }, { label: "remove a temporary effect privately", always: true });
  // Hors combat dnd5e supprime l'effet expiré. En combat il peut rester suspendu jusqu'à la fin du tour.
  route("updateActiveEffect", (effect, changes) => {
    if ( !carriedSourceOf(effect) || (changes?.duration?.expired !== true) ) return;
    setTimeout(() => { if ( effect.parent?.effects?.has(effect.id) ) onBurnOut(effect); }, 1000);
  }, { executor: true, label: "light source: not burnt out" });
  route("deleteActiveEffect", async (effect, options) => {
    if ( !carriedSourceOf(effect) || options?.[MODULE_ID]?.putOut ) return;
    const left = remainingOf(effect);
    if ( Number.isFinite(left) && (left <= 0) ) return onBurnOut(effect);
    const kept = await rememberBurn(effect);
    if ( kept !== null ) {
      const actor = effect.parent;
      await carriedLightCard(tokenOf(actor), actor, "Extinguished", { sourceName: effect.name, remainingMinutes: Math.ceil(kept / 60) });
      log(`${actor?.name}: ${effect.name} put out by hand, ${Math.round(kept / 60)} min left`);
    }
  }, { executor: true, label: "light source: remaining time not kept" });
  route("deleteItem", async item => {
    const n = await dropCarriedLight(item);
    if ( n ) log(`${item.parent?.name ?? "?"}: ${item.name} no longer carried, its light goes out`);
  }, { executor: true, label: "light source: not extinguished" });
}

function publishProviders() {
  // Au setup, les modules voisins peuvent enregistrer leur fournisseur avec l'API publiée en argument.
  Hooks.callAll(`${MODULE_ID}.lightProviders`, lightsApi);
}

const privateEffects = new Set();
/** Retire un effet d'un token, avec la commande native pour la concentration et le fournisseur pour une lumière. */
async function removeEffect(token, effect, actor=token?.actor) {
  if ( !actor?.isOwner || (token && (token.actor !== actor || !token.parent?.tokens.has(token.id) || (token.hidden && !game.user.isGM)))
    || !effect?.active || ![...actor.allApplicableEffects()].includes(effect) ) return false;
  const source = carriedSourceOf(effect) ?? actorLights(actor).find(light => light.effect === effect.uuid)?.uuid;
  if ( source ) return !!(await executeLight(actor.items.find(item => item.uuid === source), "off", { token, privateName: true }))?.changed;
  if ( actor.concentration?.effects?.has(effect) ) {
    privateEffects.add(effect.uuid);
    try { await actor.endConcentration(effect); }
    finally { privateEffects.delete(effect.uuid); }
  } else await effect.delete({ animate: false });
  if ( [...actor.allApplicableEffects()].includes(effect) && effect.active ) return false;
  lightFeedback(token, "Menu.EffetRetire", {}, "ended");
  return true;
}

export const lightsApi = Object.freeze({ registerProvider, provider: lightProviderOf, item: lightOfItem, list: actorLights, actions: lightActions,
  execute: executeLight, removeEffect, native: Object.freeze({
    /** Compte les mains réellement libres, en ignorant l'objet que le porteur veut prendre. */
    freeHands: (actor, except=null) => handsOf(heldItems(actor, except, replaceableLights(actor, except))).free,
    /** Renvoie le profil de référence de l'objet connu de Core. */
    profile: carriedLightOf,
    /** Renvoie l'état de la source Foundry avec le profil de référence fourni. */
    read: carriedLightState,
    appearance: carriedAppearanceOf,
    execute: executeNativeLight,
    config: carriedLightConfig,
    snapshot: carriedLightSnapshot,
    release: releaseCarriedLight,
    receive: receiveCarriedLight,
    /** Vérifie la distance de ramassage et le niveau des deux tokens. */
    canReach: (token, source) => (token.parent === source.parent) && (token._source.level === source._source.level)
      && areAdjacent(token, source, readUnitFactors())
  }) });

/**
 * §346 : la lumière d'une arme qui suit un enchantement (`carriedLight.whileEnchanted` : Langue de feu embrasée, flammes du Heaume
 * scintillant) — allumée quand l'enchantement de ce profil arrive sur l'item, éteinte quand il part. MJ actif.
 */
async function followEnchantment(effect) {
  const item = effect?.parent;
  if ( (item?.documentName !== "Item") || !item.actor ) return;
  const profile = effect.getFlag?.("dnd5e", "enchantmentProfile");
  const rule = profile ? carriedLightOf(item) : null;
  if ( !rule?.whileEnchanted || (rule.whileEnchanted !== profile) ) return;
  const on = item.effects.some(e => !e.disabled && (e.getFlag("dnd5e", "enchantmentProfile") === profile));
  const result = await setCarriedLight(item, on);
  if ( result.changed ) log(`${item.actor.name}: ${item.name} ${on ? "sheds light" : "no longer sheds light"} (${effect.name})`);
}

/**
 * §121 : la source s'est consumée — l'effet part, la torche aussi ; le porteur et le MJ l'apprennent. MJ actif. Une seule fois par
 * effet : le cœur le marque expiré (`updateActiveEffect`) et le moteur retire les effets expirés (`deleteActiveEffect` qui suit).
 */
const burning = new Set();
async function onBurnOut(effect) {
  const actor = effect.parent;
  if ( burning.has(effect.uuid) ) return;
  burning.add(effect.uuid);
  setTimeout(() => burning.delete(effect.uuid), 10000);
  const done = await burnOut(effect, { consumeTorches: game.settings.get(MODULE_ID, "consumeTorches") });
  if ( !done ) return;
  const key = done.empty ? "Lumiere.Vide" : done.consumed ? "Lumiere.Consumee" : "Lumiere.Eteinte";
  const data = { item: done.item, name: actor?.name ?? "", left: "" };
  notice(tokenOf(actor), loc(key, data), "ended");
  await carriedLightCard(tokenOf(actor), actor, done.empty ? "Empty" : done.consumed ? "BurnedOut" : "FuelSpent",
    { sourceName: done.item }, { burnOut: { item: done.item, consumed: done.consumed } });
  log(`${actor?.name}: ${done.item} burnt out${done.consumed ? (done.gone ? " (last one, removed)" : " (one fewer)") : done.empty ? " (empty)" : " (kept)"}`);
}

/**
 * §287 : Ténèbres ont dissipé des lumières de sort — chacun le voit au-dessus du token qui brillait, l'entend (son de fin de sort), et
 * la carte de chat le dit. MJ actif.
 */
async function tellDispelled(region, dispelled) {
  const darkness = fromUuidSync(region.getFlag("dnd5e", "item") ?? "", { strict: false });
  const origin = fromUuidSync(region.getFlag("dnd5e", "origin") ?? "", { strict: false });
  for ( const { item, token } of dispelled ) {
    if ( token ) notice(token, item, "effectOff", { all: true, action: "spellEnds", outcome: "success" });
  }
  await say(origin ? { token: origin } : { alias: darkness?.name ?? "" },
    dispelled.map(({ item }) => locEsc("Lumiere.Dissipee", { item, by: darkness?.name ?? "" })),
    { lightDispelled: { by: darkness?.uuid ?? null, items: dispelled.map(d => d.item) } });
}

export function registerLights() {
  // §346 : la lumière d'une arme enchantée suit son enchantement.
  for ( const hook of ["createActiveEffect", "updateActiveEffect", "deleteActiveEffect"] ) {
    route(hook, effect => enqueue(`enchantLight:${effect?.parent?.uuid}`, () => followEnchantment(effect)),
      { executor: true, label: "enchanted weapon: light not updated" });
  }
  // À la file par région : la création et un redessin aussitôt après (l'anneau du Mur de feu, §170) ne posent pas deux fois.
  const queued = (region, task) => enqueue(`light:${region.id}`, task);
  route("createRegion", region => queued(region, async () => {
    const done = await lightUpRegion(region);
    if ( !done ) return;
    const { light, dispelled, lightsDispelled=[] } = done;
    log(`zone: ${light.config.negative ? `darkness (${light.config.dim} ${region.parent.grid.units})`
      : `light ${light.config.bright}/${light.config.dim} ${region.parent.grid.units}`}${dispelled ? `, ${dispelled} ${light.config.negative ? "light spell(s)" : "darkness zone(s)"} dispelled` : ""}`);
    if ( lightsDispelled.length ) await tellDispelled(region, lightsDispelled);
  }), { executor: true, label: "zone light not placed" });

  route("updateRegion", (region, changes) => {
    if ( !("shapes" in changes) && !("elevation" in changes) ) return;
    return queued(region, async () => { if ( await followRegion(region) ) log("zone moved: its light follows"); });
  }, { executor: true, label: "zone light not moved" });

  route("deleteRegion", region => queued(region, async () => {
    const n = await extinguishRegion(region);
    if ( n ) log(`zone removed: ${n} light(s) extinguished`);
  }), { executor: true, label: "zone light not extinguished" });

  // Toute région peut porter des ténèbres : la vision simulée est à refaire quand l'une naît, bouge ou disparaît.
  for ( const hook of ["createRegion", "updateRegion", "deleteRegion"] ) route(hook, () => invalidateVision(), { label: "vision: sources to rebuild" });

  // §16.36 : « ne peut pas bénéficier de l'état Invisible » jusque dans l'affichage — l'invisibilité d'une créature révélée
  // est suspendue, et reprend quand la révélation tombe (adapter/reveal.mjs).
  route("preCreateActiveEffect", effect => {
    if ( veilOnCreate(effect) ) log(`${effect.parent?.name ?? "?"}: ${effect.name} suspended (revealed)`);
  }, { label: "invisibility: not suspended" });
  route("createActiveEffect", async effect => {
    if ( (effect.parent?.documentName !== "Actor") || !isRevealEffect(effect) ) return;
    const n = await veilExisting(effect.parent);
    if ( n ) log(`${effect.parent.name}: revealed by ${effect.name}, invisibility suspended`);
  }, { executor: true, label: "invisibility: not suspended" });
  const lifted = async (effect, gone) => {
    const n = await unveil(effect.parent, gone);
    if ( n ) log(`${effect.parent.name}: no longer revealed, invisibility restored`);
  };
  route("deleteActiveEffect", effect => (effect.parent?.documentName === "Actor") && isRevealEffect(effect) ? lifted(effect, effect) : null,
    { executor: true, label: "invisibility: not restored" });
  route("updateActiveEffect", (effect, changes) => {
    if ( (effect.parent?.documentName !== "Actor") || !("disabled" in changes) || !isRevealEffect(effect) ) return null;
    return changes.disabled ? lifted(effect, effect) : veilExisting(effect.parent);
  }, { executor: true, label: "invisibility: not restored" });

  route("preCreateActiveEffect", effect => {
    if ( addEffectLight(effect) ) log(`${effect.parent?.name ?? "?"}: ${effect.name} makes it shed light`);
  }, { label: "light effect not completed" });

  // Lumière, Flamme éternelle : le PHB leur donne `summon.prompt: false` — dnd5e ne place alors rien au lancement, il faut
  // cliquer « Invoquer » sur la carte (documents/activity/summon.mjs:68). Vu en jeu : « rien ne se passe, juste un message de
  // chat ». L'objet lumineux se pose au lancement. Après la légalité et les portes (dernier inscrit) : jamais rien d'annulé ici.
  route("dnd5e.preUseActivity", (activity, usageConfig) => {
    if ( (activity?.type !== "summon") || (lightRuleOf(activity.item)?.on !== "summon") ) return;
    if ( (usageConfig.create === false) || !activity.canSummon || !canvas?.scene ) return;
    // §16.35 : « sur moi » — rien à poser, le lanceur brille (castLight).
    if ( usageConfig[MODULE_ID]?.lightChoice === "self" ) return;
    usageConfig.create ??= {};
    usageConfig.create.summons = true;
    usageConfig.summons ??= {};
    usageConfig.summons.creatureSize = summonSizeOf(activity) ?? usageConfig.summons.creatureSize;
  }, { cancellable: true, label: "light object: placed on cast" });

  // §16.35 : la couleur choisie passe sur le token de l'objet, sur le client qui l'invoque.
  route("dnd5e.summonToken", (activity, profile, tokenData, options) => {
    if ( colorSummonedToken(activity, tokenData, options) ) log(`${activity.item.name}: light ${tokenData.light?.color}`);
  }, { label: "light object: color not applied" });

  route("dnd5e.postUseActivity", async (activity, usageConfig) => {
    const ours = usageConfig?.[MODULE_ID];
    if ( (ours?.lightChoice !== "self") || !lightChoiceOf(activity) ) return;
    if ( await lightCaster(activity, ours.lightColor ?? null) ) log(`${activity.actor.name} holds ${activity.item.name}: it sheds light`);
  }, { label: "light object: the caster does not shed light" });

  // §287 : Rayon de soleil — le lanceur brille tant que dure sa concentration (sur le client qui lance : son personnage est à lui).
  route("dnd5e.postUseActivity", async (activity, usageConfig, results) => {
    const effect = await lightCasterFor(activity, concentrationEffectOf(results?.message));
    if ( effect ) log(`${activity.actor.name}: ${activity.item.name} shines above them`);
  }, { label: "caster light: not lit" });

  CONFIG.queries[EXTINGUISH_QUERY] = handleExtinguish;

  // §121 : le moteur tient la durée et le combustible — dnd5e ne dépense rien à l'activité de la source (sans quoi la Bougie,
  // « autoDestroy », disparaissait à l'allumage et s'éteignait aussitôt, et la Lampe, sa seule utilisation dépensée, ne s'éteignait plus).
  route("dnd5e.preUseActivity", (activity, usageConfig) => {
    if ( activity?.type !== "utility" ) return;
    const state = lightOfItem(activity.item);
    if ( !state || state.enchanted ) return;
    usageConfig.consume = false;
  }, { label: "light source: dnd5e consumption not skipped" });
  // §52 : une source de lumière portée — son activité utilitaire l'allume, ou l'éteint si elle brûle déjà.
  route("dnd5e.postUseActivity", async activity => {
    const item = activity?.item;
    if ( activity?.type !== "utility" || !item.actor?.isOwner ) return;
    const state = lightOfItem(item);
    if ( !state || state.enchanted ) return;
    await toggleCarriedLight(item);
  }, { label: "light source: not lit" });
  route("createToken", async tokenDoc => {
    const done = await placeLightObject(tokenDoc);
    if ( !done ) return;
    if ( done.extinguished ) log(`light: ${done.extinguished} light(s) from the previous cast extinguished`);
  }, { executor: true, label: "light object not handled" });
}
