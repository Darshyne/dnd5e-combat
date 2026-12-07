import { MODULE_ID } from "../constants.mjs";
import { spellClassOf } from "./spell-class.mjs";

const REST_LIMITS = new Map([["cleric", Infinity], ["druid", Infinity], ["wizard", Infinity], ["paladin", 1], ["ranger", 1]]);
const LIMITS_FLAG = "spellPreparationLimits";
export const SOURCE_SETTING = "spellPreparationSource";
export const OPTIONS_FLAG = "spellPreparationOptions";
export const LOCK_FLAG = "spellPreparationLocked";
export const preparationSources = ["compendium", "sheet"];
export const classPreparationModes = ["list", "known"];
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
  for ( const cls of Object.values(actor?.spellcastingClasses ?? {}) ) {
    const id = cls.system.identifier;
    const mode = actor.getFlag?.(MODULE_ID, OPTIONS_FLAG)?.[id]?.mode ?? cls.getFlag?.(MODULE_ID, OPTIONS_FLAG)?.mode;
    if ( !limits.has(id) && classPreparationModes.includes(mode) ) {
      limits.set(id, Infinity);
    }
  }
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
export function restSpellGroups(actor, limits=REST_LIMITS, source="sheet") {
  const classes = Object.values(actor.spellcastingClasses ?? {});
  const groups = new Map();
  for ( const cls of classes ) {
    const id = cls.system.identifier;
    const limit = limitValue(limits.get(id));
    const max = cls.system.spellcasting?.preparation?.max;
    if ( !limit || !Number.isFinite(max) || max <= 0 || !cls.spellcasting?.type ) continue;
    const own = cls.getFlag?.(MODULE_ID, OPTIONS_FLAG);
    const overrides = actor.getFlag?.(MODULE_ID, OPTIONS_FLAG)?.[id];
    const options = { ...own, ...overrides };
    const mode = classPreparationModes.includes(options.mode) ? options.mode : id === "wizard" ? "known" : "list";
    const classSource = source === "sheet" ? "sheet" : mode === "known" ? "known" : "compendium";
    const list = typeof options.list === "string" && options.list.includes(":") ? options.list : `class:${id}`;
    const maxLevel = Number.isInteger(options.maxLevel) && options.maxLevel >= 0 && options.maxLevel <= 9
      ? options.maxLevel : maxSpellLevel(actor, cls);
    groups.set(id, { id, name: cls.name, type: cls.spellcasting.type, source: classSource, list,
      limit, max, maxLevel, spells: [], outside: 0 });
  }

  for ( const item of actor.items ) {
    if ( item.type !== "spell" ) continue;
    const { method, level, prepared, sourceItem } = item.system;
    if ( level < 1 ) continue;
    const classId = spellClassOf(item);
    // Un sort ajouté manuellement à une fiche monoclassée peut ne pas avoir de classe renseignée.
    const group = groups.get(classId || (!sourceItem && classes.length === 1 ? classes[0].system.identifier : ""));
    if ( !group || method !== group.type ) continue;
    const locked = prepared === 2 || Boolean(item.getFlag(MODULE_ID, LOCK_FLAG));
    if ( level > group.maxLevel || item.getFlag("dnd5e", "cachedFor") ) {
      if ( !locked && classId && item.system.countsPrepared ) group.outside++;
      continue;
    }
    if ( [0, 1, 2].includes(prepared) ) group.spells.push({
      id: item.id, name: item.name, img: item.img, level, identifier: item.system.identifier,
      prepared: locked ? 2 : prepared,
      uuid: item._stats?.compendiumSource ?? item.getFlag("dnd5e", "sourceId")
    });
  }

  for ( const group of groups.values() ) {
    group.spells.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name, game.i18n.lang));
  }
  return [...groups.values()].filter(group => group.source === "compendium" ? group.maxLevel > 0 : group.spells.length);
}

function choiceError(group, count, added, removed) {
  if ( !added && !removed ) return;
  if ( count > group.max ) return "Limit";
  if ( Number.isFinite(group.limit) && (added !== removed || added > group.limit) ) {
    return group.limit === 1 ? "Swap" : "SwapMultiple";
  }
}

export function restSpellChoice(group, picked) {
  const marked = group.spells.filter(spell => spell.prepared !== 2 && picked.has(spell.id));
  const added = marked.filter(spell => spell.prepared === 0);
  const removed = group.spells.filter(spell => spell.prepared === 1 && !picked.has(spell.id));
  const count = marked.length + group.outside;
  return {
    count, error: choiceError(group, count, added.length, removed.length),
    updates: [
      ...added.map(spell => ({ _id: spell.id, "system.prepared": 1 })),
      ...removed.map(spell => ({ _id: spell.id, "system.prepared": 0 }))
    ]
  };
}

export function compendiumSpellChoice(group, picked) {
  const locked = new Set(group.spells.filter(spell => spell.prepared === 2).map(spell => spell.uuid));
  const candidates = group.spells.filter(spell => spell.prepared !== 2);
  const available = new Set([...picked].filter(uuid => !locked.has(uuid)));
  const removed = [];
  const updates = [];
  let added = 0;
  let unprepared = 0;
  for ( const spell of candidates ) {
    if ( spell.uuid && available.delete(spell.uuid) ) {
      if ( spell.prepared !== 1 ) {
        added++;
        updates.push({ _id: spell.id, "system.prepared": 1 });
      }
    } else {
      removed.push(spell.id);
      if ( spell.prepared === 1 ) unprepared++;
    }
  }
  const count = picked.size - [...locked].filter(uuid => picked.has(uuid)).length + group.outside;
  return { count, error: choiceError(group, count, added + available.size, unprepared),
    create: [...available], remove: removed, updates };
}
