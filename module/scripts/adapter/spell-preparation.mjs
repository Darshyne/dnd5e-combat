import { MODULE_ID } from "../constants.mjs";
import { spellClassOf } from "./spell-class.mjs";

const REST_LIMITS = new Map([["cleric", Infinity], ["druid", Infinity], ["wizard", Infinity], ["paladin", 1], ["ranger", 1]]);
const LIMITS_FLAG = "spellPreparationLimits";
const CLASS_ID = /^[a-z0-9][a-z0-9_-]*$/i;
const limitValue = value => {
  if ( value === "any" || value === Infinity ) return Infinity;
  if ( value === "off" ) return 0;
  if ( typeof value === "string" && /^\d+$/.test(value) ) value = Number(value);
  return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
};

function setLimit(limits, id, value) {
  const limit = limitValue(value);
  if ( !CLASS_ID.test(id) || limit === undefined ) return false;
  limits.set(id.toLowerCase(), limit);
  return true;
}

/** Les règles de base peuvent être surchargées par les objets possédés et la fiche du personnage. */
export function restSpellLimits(actor) {
  const limits = new Map(REST_LIMITS);
  const items = (actor?.items ?? []).map(item => ({ item, rules: item.getFlag?.(MODULE_ID, LIMITS_FLAG) }))
    .filter(({ rules }) => rules);
  const priority = { class: 0, subclass: 1 };
  items.sort(({ item: a }, { item: b }) => ((priority[a.type] ?? 2) - (priority[b.type] ?? 2)) || a.id.localeCompare(b.id));
  const sources = [...items.map(({ rules }) => rules), actor?.getFlag?.(MODULE_ID, LIMITS_FLAG)];
  for ( const rules of sources ) {
    if ( !rules || typeof rules !== "object" || Array.isArray(rules) ) continue;
    for ( const [id, limit] of Object.entries(rules) ) setLimit(limits, id, limit);
  }
  return limits;
}

/** Calcule les emplacements de cette classe seule, comme dans la table de classe de dnd5e. */
function maxSpellLevel(actor, cls) {
  const type = cls.spellcasting.type;
  const model = CONFIG.DND5E.spellcasting[type];
  if ( !model?.slots ) return 0;
  const progression = { [model.key]: 0 };
  actor.constructor.computeClassProgression(progression, cls, { actor });
  const slots = model.calculateSlots(progression[model.key]);
  return Math.max(0, ...Object.keys(slots).filter(level => slots[level] > 0).map(Number));
}

/** Un groupe par classe, avec son propre quota et sa propre progression. */
export function restSpellGroups(actor, limits=REST_LIMITS) {
  const classes = Object.values(actor.spellcastingClasses ?? {});
  const groups = new Map();
  for ( const cls of classes ) {
    const id = cls.system.identifier;
    const limit = limitValue(limits.get(id));
    const max = cls.system.spellcasting?.preparation?.max;
    if ( !limit || !Number.isFinite(max) || max <= 0 ) continue;
    groups.set(id, { id, name: cls.name, type: cls.spellcasting.type, limit, max, maxLevel: maxSpellLevel(actor, cls), spells: [], outside: 0 });
  }

  for ( const item of actor.items ) {
    if ( item.type !== "spell" ) continue;
    const { method, level, prepared, sourceItem } = item.system;
    if ( level < 1 ) continue;
    const classId = spellClassOf(item);
    // Un sort ajouté manuellement à une fiche monoclassée peut ne pas avoir de classe renseignée.
    const group = groups.get(classId || (!sourceItem && classes.length === 1 ? classes[0].system.identifier : ""));
    if ( !group || method !== group.type ) continue;
    if ( level > group.maxLevel || item.getFlag("dnd5e", "cachedFor") ) {
      if ( classId && item.system.countsPrepared ) group.outside++;
      continue;
    }
    if ( [0, 1, 2].includes(prepared) ) group.spells.push({ id: item.id, name: item.name, img: item.img, level, prepared });
  }

  for ( const group of groups.values() ) {
    group.spells.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name, game.i18n.lang));
  }
  return [...groups.values()].filter(group => group.spells.length);
}

export function restSpellChoice(group, picked) {
  const marked = group.spells.filter(spell => spell.prepared !== 2 && picked.has(spell.id));
  const added = marked.filter(spell => spell.prepared === 0);
  const removed = group.spells.filter(spell => spell.prepared === 1 && !picked.has(spell.id));
  const count = marked.length + group.outside;
  const changed = added.length || removed.length;
  let error;
  if ( changed && count > group.max ) error = "Limit";
  else if ( changed && Number.isFinite(group.limit) && (added.length !== removed.length || added.length > group.limit) ) {
    error = group.limit === 1 ? "Swap" : "SwapMultiple";
  }
  return {
    count, error,
    updates: [
      ...added.map(spell => ({ _id: spell.id, "system.prepared": 1 })),
      ...removed.map(spell => ({ _id: spell.id, "system.prepared": 0 }))
    ]
  };
}
