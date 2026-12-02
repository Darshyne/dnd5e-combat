/**
 * Les sources de lumière portées (SPEC §52, §121) : torches, bougies, lampes et lanternes — allumer, éteindre, durée et
 * combustible, mains libres, source consumée. Extrait d'adapter/lights.mjs.
 */

import { MODULE_ID } from "../constants.mjs";
import { contentOf, entryOfIdentifier, identifierOf } from "./content.mjs";
import { tokenLightChanges, burnSeconds, lightPlan, burnoutPlan, handsOf } from "../core/light.mjs";
import { toGridUnits } from "./lights.mjs";

/* -------------------------------------------- */
/*  Sources de lumière portées (§52, §121)      */
/* -------------------------------------------- */

const CARRIED_FLAG = "carriedLightOf";
/** §121 : sur l'item, le temps qui restait (secondes) quand on l'a éteinte ; absent : neuve (torche) ou remplie (lampe). */
const BURN_FLAG = "burnLeft";
const CAPACITY_FLAG = "burnCapacity";
/** §346 : sur l'effet de lumière, le capuchon baissé. */
const HOOD_FLAG = "hooded";
const PROFILE_FLAG = "carriedLightProfile";

/** La lumière d'une source portée (lampe, lanterne, torche, bougie), ou null. */
export function carriedLightOf(item) {
  const { entry, identifier } = contentOf(item);
  if ( entry?.carriedLight ) return entry.carriedLight;
  const profile = identifier ? entryOfIdentifier(`${identifier}-enchanted`)?.carriedLight : null;
  return profile?.whileEnchanted && lightEnchantmentActivity(item, profile.whileEnchanted) ? profile : null;
}

export function lightEnchantmentActivity(item, profileId) {
  return item?.system?.activities?.find(activity => activity.type === "enchant" && activity.enchant?.self
    && activity.effects.some(effect => effect._id === profileId));
}

/** L'effet qui fait briller le porteur de cette source, ou null (éteinte). */
export const carriedLightEffect = item => (item?.actor?.effects ?? []).find(e => e.getFlag(MODULE_ID, CARRIED_FLAG) === item.uuid) ?? null;

/** Les sources de lumière que porte un acteur. */
export const carriedLightsOf = actor => (actor?.items ?? []).filter(i => carriedLightOf(i));

/** Est-ce l'effet d'une source portée ? Rend l'uuid de la source, ou null. */
export const carriedSourceOf = effect => effect?.getFlag?.(MODULE_ID, CARRIED_FLAG) ?? null;

/** Apparence de la source portée active, sans parcourir le contenu de l'inventaire. */
export function carriedAppearanceOf(actor) {
  for ( const effect of actor?.effects ?? [] ) {
    if ( effect.active && carriedSourceOf(effect) ) {
      const style = effect.getFlag(MODULE_ID, PROFILE_FLAG)?.appearance;
      if ( style ) return style;
    }
  }
  return null;
}

/** Le temps qu'il reste à l'effet allumé (secondes), d'après la durée que le cœur V14 tient à jour ; null sans durée. */
export function remainingOf(effect) {
  const d = effect?.duration;
  if ( !d || !Number.isFinite(d.value) ) return null;
  if ( d.expired ) return 0;
  const start = effect.start?.time ?? effect._source?.start?.time;
  const total = d.seconds ?? (d.units === "seconds" ? d.value : null);
  if ( Number.isFinite(start) && Number.isFinite(total) ) return Math.min(total, Math.max(0, start + total - game.time.worldTime));
  const current = effect.updateDuration?.() ?? d;
  return current.expired ? 0 : Number.isFinite(current.secondsRemaining) ? Math.max(0, current.secondsRemaining) : d.value;
}

/** Le temps qu'il reste à une source : allumée, celui de son effet ; éteinte, celui noté sur l'item ; neuve, une unité entière. */
export function burnLeftOf(item) {
  const lit = carriedLightEffect(item);
  if ( lit ) return remainingOf(lit);
  const rule = carriedLightOf(item);
  const full = burnSeconds(rule?.burn);
  if ( full === null ) return null;
  const stored = item.getFlag(MODULE_ID, BURN_FLAG);
  return Number.isFinite(stored) ? stored : full;
}

/** §121 : sur la source, « c'est l'allumage qui l'a équipée » — l'éteindre la range alors. */
const EQUIPPED_FLAG = "equippedToLight";

/**
 * §121 : ce que la créature tient en main, d'après ce qui est équipé (le HUD de darsh-dnd-ui équipe le jeu d'armes en main) :
 * armes (deux mains pour la propriété « two » de dnd5e, config.mjs:2015), boucliers (`system.type.value` « shield »), sources
 * de lumière allumées. Les armes naturelles et les mains nues ne prennent pas de main. `except` : la source qu'on veut allumer.
 * @returns {Array<{name: string, hands: number}>}
 */
export function heldItems(actor, except=null, replacing=[]) {
  const held = [];
  for ( const item of actor?.items ?? [] ) {
    if ( (item === except) || replacing.includes(item) || !item.system?.equipped ) continue;
    if ( item.type === "weapon" ) {
      if ( (item.system.type?.value === "natural") || (identifierOf(item).id === "unarmed-strike") ) continue;
      held.push({ name: item.name, hands: item.system.properties?.has?.("two") ? 2 : 1 });
    }
    else if ( (item.type === "equipment") && (item.system.type?.value === "shield") ) held.push({ name: item.name, hands: 1 });
    else if ( carriedLightEffect(item) ) held.push({ name: item.name, hands: 1 });
  }
  return held;
}

/** Le combustible que porte l'acteur (une flasque d'Huile, par son identifiant), ou null. */
export function fuelOf(actor, identifier) {
  return (actor?.items ?? []).find(i => (identifierOf(i).id === identifier) && ((i.system.quantity ?? 1) > 0)) ?? null;
}

function fuelChoices(actor, sourceItem, rule, seconds) {
  const fuels = rule.fuels ?? [{ identifier: rule.fuel, seconds }];
  const choices = [];
  for ( const item of actor.items ) {
    if ( item === sourceItem || !(Number(item.system.quantity ?? 1) > 0) ) continue;
    const identifier = identifierOf(item).id;
    const source = item._stats?.compendiumSource ?? item.flags?.dnd5e?.sourceId;
    for ( const fuel of fuels ) {
      if ( Number.isFinite(fuel.seconds) && fuel.seconds > 0 && (fuel.identifier === identifier || (source && fuel.uuid === source))
        && !choices.some(choice => choice.item === item && choice.seconds === fuel.seconds) ) choices.push({ item, seconds: fuel.seconds });
    }
  }
  return choices;
}

async function saveReserve(item, left, profile) {
  await item.setFlag(MODULE_ID, BURN_FLAG, left);
  if ( profile?.fuels ) await item.setFlag(MODULE_ID, CAPACITY_FLAG, burnSeconds(profile.burn));
}

/** Une unité de moins : la quantité baisse, l'item part à la dernière. Rend true s'il a été retiré. */
async function spendOne(item) {
  const quantity = Number(item.system.quantity ?? 1);
  if ( quantity > 1 ) { await item.update({ "system.quantity": quantity - 1 }); return false; }
  await item.delete();
  return true;
}

/** L'état d'une source pour l'interface : allumée ou non, temps restant, combustible. */
export function carriedLightState(item, profile=carriedLightOf(item)) {
  const effect = carriedLightEffect(item);
  const rule = effect?.getFlag(MODULE_ID, PROFILE_FLAG) ?? profile;
  if ( !rule ) return null;
  const fuel = rule.fuel ? fuelOf(item.actor, rule.fuel) : null;
  const stored = item.getFlag(MODULE_ID, BURN_FLAG);
  const full = effect ? burnSeconds(rule.burn) : item.getFlag(MODULE_ID, CAPACITY_FLAG) ?? burnSeconds(rule.burn);
  const left = effect ? remainingOf(effect) : Number.isFinite(stored) ? stored : full;
  return { uuid: item.uuid, name: item.name, img: item.img, lit: !!effect, left, effect: effect?.uuid,
    hood: rule.hooded ? hoodedDown(item) : null, enchanted: !!rule.whileEnchanted,
    canIgnite: !rule.whileEnchanted || !!lightEnchantmentActivity(item, rule.whileEnchanted),
    full, appearance: rule.appearance ?? null,
    fuel: rule.fuel ? { identifier: rule.fuel, name: fuel?.name ?? null, quantity: Number(fuel?.system.quantity ?? 0) } : null };
}

/**
 * Allume (`on: true`) ou éteint la source, sur le client du porteur. Allumer pose un effet au nom et à l'image de l'item, qui porte
 * ses changements `token.light.*` (rayons convertis dans l'unité de la scène) et, §121, la durée qui lui reste : le cœur V14 le
 * marque expiré quand le temps du monde l'atteint (runtime/lights.mjs le consume alors). Une lampe vide prend d'abord une flasque
 * d'huile au porteur. Éteindre note sur l'item le temps restant, que le rallumage reprend.
 * @returns {Promise<{changed: boolean, lit?: boolean, left?: number|null, refilled?: string|null, reason?: string}>}
 */
export async function setCarriedLight(item, on, token=null, profile=carriedLightOf(item), { chooseFuel }={}) {
  let rule = carriedLightEffect(item)?.getFlag(MODULE_ID, PROFILE_FLAG) ?? profile;
  const actor = item?.actor;
  if ( !rule || !actor?.items.has(item.id) ) return { changed: false, reason: "notLight" };
  const lit = carriedLightEffect(item);
  if ( !on ) {
    if ( !lit ) return { changed: false, reason: "alreadyOut" };
    const left = remainingOf(lit);
    if ( Number.isFinite(left) ) await saveReserve(item, left, rule);
    await lit.delete({ animate: false, [MODULE_ID]: { putOut: true } });
    if ( actor.effects.has(lit.id) ) return { changed: false, reason: "stillLit" };
    await stowIfLit(item);
    return { changed: true, lit: false, left };
  }
  if ( lit ) return { changed: false, reason: "alreadyLit" };
  if ( !((item.system.quantity ?? 1) > 0) ) return { changed: false, reason: "notLight" };
  const replacing = rule.whileEnchanted ? [] : replaceableLights(actor, item);
  const wasEquipped = !!item.system.equipped;
  if ( !wasEquipped || replacing.length ) {
    const held = heldItems(actor, item, replacing);
    if ( handsOf(held).free < 1 ) return { changed: false, reason: "noHand", held: held.map(h => h.name) };
  }
  let full = burnSeconds(rule.burn);
  const stored = item.getFlag(MODULE_ID, BURN_FLAG);
  const capacity = item.getFlag(MODULE_ID, CAPACITY_FLAG);
  let fuel = null;
  if ( rule.fuel && (stored === 0) ) {
    const choices = fuelChoices(actor, item, rule, full);
    if ( !choices.length ) return { changed: false, reason: "noFuel", fuel: rule.fuel };
    const chosen = chooseFuel ? await chooseFuel(choices) : choices[0];
    if ( !chosen ) return { changed: false, reason: "cancelled" };
    if ( !actor.items.has(item.id) || carriedLightEffect(item) ) return { changed: false, reason: "unavailable" };
    if ( !choices.includes(chosen) || !actor.items.has(chosen.item.id) || !(Number(chosen.item.system.quantity ?? 1) > 0) ) {
      return { changed: false, reason: "noFuel", fuel: rule.fuel };
    }
    fuel = chosen.item;
    full = chosen.seconds;
  } else if ( stored > 0 && Number.isFinite(capacity) ) full = capacity;
  if ( rule.fuels && Number.isFinite(full) ) rule = { ...rule, burn: { value: full, units: "second" } };
  const plan = lightPlan({ stored, full, fuel: !!rule.fuel, hasFuel: !!fuel });
  if ( !plan.ok ) return { changed: false, reason: plan.reason, fuel: rule.fuel };
  const snapshots = replacing.map(previous => {
    const effect = carriedLightEffect(previous);
    return { previous, left: remainingOf(effect), down: hoodedDown(previous), equipped: previous.system.equipped,
      profile: effect.getFlag(MODULE_ID, PROFILE_FLAG) ?? carriedLightOf(previous),
      autoEquipped: previous.getFlag(MODULE_ID, EQUIPPED_FLAG) };
  });
  let newEffect;
  const displaced = [];
  try {
    newEffect = await createCarriedEffect(item, rule, plan.left, false, token);
    if ( !wasEquipped ) await item.update({ "system.equipped": true, [`flags.${MODULE_ID}.${EQUIPPED_FLAG}`]: true });
    for ( const snapshot of snapshots ) {
      const { previous, profile: oldProfile } = snapshot;
      displaced.push(snapshot);
      const off = await setCarriedLight(previous, false, token, oldProfile);
      if ( !off.changed ) throw new Error("The previous light could not be put out");
      if ( previous.system.equipped ) await previous.update({ "system.equipped": false });
    }
    if ( plan.refill ) {
      if ( !actor.items.has(fuel.id) || !(Number(fuel.system.quantity ?? 1) > 0) ) throw new Error("The selected fuel is no longer available");
      await spendOne(fuel);
    }
    if ( item.getFlag(MODULE_ID, BURN_FLAG) !== undefined ) await item.unsetFlag(MODULE_ID, BURN_FLAG);
  } catch ( error ) {
    if ( newEffect ) await newEffect.delete({ animate: false, [MODULE_ID]: { putOut: true } });
    if ( !wasEquipped ) await stowIfLit(item);
    for ( const { previous, profile: oldProfile, left, down, equipped, autoEquipped } of displaced ) {
      await previous.update({ "system.equipped": equipped });
      if ( autoEquipped ) await previous.setFlag(MODULE_ID, EQUIPPED_FLAG, true);
      if ( !carriedLightEffect(previous) ) await createCarriedEffect(previous, oldProfile, left, down, token);
    }
    throw error;
  }
  return { changed: true, lit: true, left: plan.left, refilled: plan.refill ? fuel.name : null,
    equipped: !wasEquipped, replaced: replacing.map(previous => previous.id) };
}

/** Les sources portées ordinaires qui libèrent leur main à l'allumage d'une autre. */
export function replaceableLights(actor, except=null) {
  return actor.items.filter(item => {
    if ( item === except ) return false;
    const effect = carriedLightEffect(item);
    if ( !effect ) return false;
    const profile = effect.getFlag(MODULE_ID, PROFILE_FLAG) ?? carriedLightOf(item);
    return profile && !profile.whileEnchanted;
  });
}

/** Un profil reste dans son unité de référence jusqu'à la création de la source dans une scène. */
export function carriedLightConfig(profile, down, scene) {
  const radii = down && profile.hooded ? profile.hooded : profile;
  const radius = value => scene?.grid ? toGridUnits(value, profile.units, scene.grid) : value;
  return { bright: radius(radii.bright), dim: radius(radii.dim), angle: profile.angle ?? 360,
    color: profile.color ?? null, animation: profile.animation ?? null, alpha: profile.alpha ?? 0.5 };
}

async function createCarriedEffect(item, profile, left, down, token) {
  const scene = token?.parent ?? item.actor.token?.parent ?? canvas?.scene ?? game.scenes.active;
  const [effect] = await item.actor.createEmbeddedDocuments("ActiveEffect", [{
    name: item.name, img: item.img, origin: item.uuid, type: "base",
    ...(Number.isFinite(left) ? { duration: { value: left, units: "seconds", expiry: null } } : {}),
    system: { changes: tokenLightChanges({ ...carriedLightConfig(profile, down, scene), fullCircle: true }) },
    flags: { [MODULE_ID]: { [CARRIED_FLAG]: item.uuid, [PROFILE_FLAG]: profile, [HOOD_FLAG]: down } }
  }], { animate: false });
  if ( !effect ) throw new Error("The carried light effect was not created");
  return effect;
}

/** §346 : le capuchon de la source allumée est-il baissé ? */
export const hoodedDown = item => !!carriedLightEffect(item)?.getFlag(MODULE_ID, HOOD_FLAG);

/**
 * §346 : baisse (`down: true`) ou lève le capuchon d'une source allumée qui en a un (`carriedLight.hooded`) — l'effet de lumière prend
 * les rayons capuchon baissé, ou reprend les siens. Rien si la source est éteinte (rallumée, elle repart capuchon levé).
 * @returns {Promise<{changed: boolean, down?: boolean, reason?: string}>}
 */
export async function setHood(item, down, token=null) {
  const lit = carriedLightEffect(item);
  const rule = lit?.getFlag(MODULE_ID, PROFILE_FLAG) ?? carriedLightOf(item);
  if ( !rule?.hooded ) return { changed: false, reason: "noHood" };
  if ( !lit ) return { changed: false, reason: "notLit" };
  if ( !!lit.getFlag(MODULE_ID, HOOD_FLAG) === !!down ) return { changed: false, reason: down ? "alreadyDown" : "alreadyUp" };
  const scene = token?.parent ?? item.actor.token?.parent ?? canvas?.scene ?? game.scenes.active;
  const radii = tokenLightChanges(carriedLightConfig(rule, down, scene)).filter(c => /\.(bright|dim)$/.test(c.key));
  const appearance = lit.system.changes.filter(c => !/^token\.light\.(bright|dim)$/.test(c.key));
  await lit.update({ "system.changes": [...radii, ...appearance], [`flags.${MODULE_ID}.${HOOD_FLAG}`]: !!down });
  return { changed: true, down: !!down };
}

/** Source et combustible d'une seule unité allumée, prêts à être déposés. */
export function carriedLightSnapshot(item) {
  const effect = carriedLightEffect(item);
  const profile = effect?.getFlag(MODULE_ID, PROFILE_FLAG) ?? carriedLightOf(item);
  const left = remainingOf(effect);
  if ( !effect?.active || !profile || profile.whileEnchanted || left === 0 || !(item.system.quantity > 0) ) return null;
  const data = item.toObject();
  delete data._id;
  data.system.quantity = 1;
  data.system.equipped = false;
  data.system.container = null;
  delete data.flags?.[MODULE_ID]?.[BURN_FLAG];
  delete data.flags?.[MODULE_ID]?.[CAPACITY_FLAG];
  delete data.flags?.[MODULE_ID]?.[EQUIPPED_FLAG];
  return { item: data, profile, down: hoodedDown(item), left, full: burnSeconds(profile.burn) };
}

/** Retire une unité allumée de l'inventaire après création de sa source au sol. */
export async function releaseCarriedLight(item, token, snapshot) {
  const actor = item.actor;
  const lit = carriedLightEffect(item);
  if ( !actor?.isOwner || !lit ) return false;
  const quantity = Number(item.system.quantity);
  if ( quantity < 1 ) return false;
  await lit.delete({ animate: false, [MODULE_ID]: { putOut: true } });
  if ( actor.effects.has(lit.id) ) return false;
  try {
    if ( quantity === 1 ) await item.delete();
    else {
      const patch = { "system.quantity": quantity - 1, [`flags.${MODULE_ID}.-=${BURN_FLAG}`]: null,
        [`flags.${MODULE_ID}.-=${CAPACITY_FLAG}`]: null };
      if ( item.getFlag(MODULE_ID, EQUIPPED_FLAG) ) {
        patch["system.equipped"] = false;
        patch[`flags.${MODULE_ID}.-=${EQUIPPED_FLAG}`] = null;
      }
      await item.update(patch);
    }
    if ( quantity === 1 ? actor.items.has(item.id) : Number(item.system.quantity) !== quantity - 1 ) {
      throw new Error("The carried light quantity was not updated");
    }
  } catch ( error ) {
    if ( actor.items.has(item.id) ) await createCarriedEffect(item, snapshot.profile, snapshot.left, snapshot.down, token);
    throw error;
  }
  return true;
}

/** Reprend une unité dont le combustible est déjà chargé, sans chercher de flasque. */
export async function receiveCarriedLight(item, token, { profile, down, left, lit=true }) {
  if ( !item.actor?.isOwner ) throw new Error("Cannot receive carried light");
  if ( !lit || left === 0 || handsOf(heldItems(item.actor, item)).free < 1 ) {
    if ( Number.isFinite(left) ) await saveReserve(item, left, profile);
    return false;
  }
  await item.update({ "system.equipped": true, [`flags.${MODULE_ID}.${EQUIPPED_FLAG}`]: true });
  await createCarriedEffect(item, profile, left, down, token);
  return true;
}

/** §121 : éteinte, la source que l'allumage avait équipée retourne dans le sac (la main est libre). */
async function stowIfLit(item) {
  if ( !item?.getFlag?.(MODULE_ID, EQUIPPED_FLAG) ) return;
  await item.update({ "system.equipped": false });
  await item.unsetFlag(MODULE_ID, EQUIPPED_FLAG);
}

/**
 * §121 : la source s'est consumée (son effet est arrivé au bout). MJ actif. L'effet part ; une torche ou une bougie perd l'unité
 * brûlée (la suivante sera neuve), une lampe reste vide. Rend ce qui s'est passé, ou null.
 * @returns {Promise<{item: string, consumed: boolean, gone: boolean, empty: boolean}|null>}
 */
export async function burnOut(effect, { consumeTorches=true }={}) {
  const uuid = carriedSourceOf(effect);
  if ( !uuid ) return null;
  const item = fromUuidSync(uuid, { strict: false });
  // Déjà retiré entre-temps (le moteur retire les effets expirés, runtime/durations) : rien à supprimer.
  if ( effect.parent?.effects?.has(effect.id) ) await effect.delete({ [MODULE_ID]: { putOut: true } }).catch(() => null);
  const rule = effect.getFlag(MODULE_ID, PROFILE_FLAG) ?? carriedLightOf(item);
  if ( !item || !rule ) return null;
  const plan = burnoutPlan({ fuel: !!rule.fuel });
  const name = item.name;
  if ( !plan.consume ) { await item.setFlag(MODULE_ID, BURN_FLAG, 0); await stowIfLit(item); return { item: name, consumed: false, gone: false, empty: true }; }
  if ( !consumeTorches && identifierOf(item).id === "torch" ) {
    await stowIfLit(item);
    if ( item.getFlag(MODULE_ID, BURN_FLAG) !== undefined ) await item.unsetFlag(MODULE_ID, BURN_FLAG);
    return { item: name, consumed: false, gone: false, empty: false };
  }
  const gone = await spendOne(item);
  if ( !gone ) await stowIfLit(item);
  if ( !gone && (item.getFlag(MODULE_ID, BURN_FLAG) !== undefined) ) await item.unsetFlag(MODULE_ID, BURN_FLAG);
  return { item: name, consumed: true, gone, empty: false };
}

/** §121 : l'effet a été retiré à la main (fiche, HUD) avant la fin : le temps restant se note sur la source. MJ actif. */
export async function rememberBurn(effect) {
  const item = fromUuidSync(carriedSourceOf(effect) ?? "", { strict: false });
  const left = remainingOf(effect);
  if ( !item || !Number.isFinite(left) ) return null;
  await saveReserve(item, left, effect.getFlag(MODULE_ID, PROFILE_FLAG));
  await stowIfLit(item);
  return left;
}

/** Une source qui quitte la fiche (lâchée, lancée, donnée, détruite) s'éteint : ses effets lumineux sont retirés. */
export async function dropCarriedLight(item) {
  const actor = item?.parent;
  if ( actor?.documentName !== "Actor" ) return 0;
  const ids = actor.effects.filter(e => e.getFlag(MODULE_ID, CARRIED_FLAG) === item.uuid).map(e => e.id);
  if ( ids.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", ids, { [MODULE_ID]: { putOut: true } });
  return ids.length;
}
