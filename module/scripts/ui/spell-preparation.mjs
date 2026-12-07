import { MODULE_ID } from "../constants.mjs";
import { playerOwnerOf } from "../adapter/contest.mjs";
import { classPreparationModes, compendiumSpellChoice, LOCK_FLAG, OPTIONS_FLAG, preparationSources,
  restSpellChoice, restSpellGroups, restSpellLimits, SOURCE_SETTING } from "../adapter/spell-preparation.mjs";
import { actsFor } from "../core/requests.mjs";
import { route } from "../runtime/router.mjs";
import { esc, loc, log } from "../runtime/shared.mjs";

const QUERY = `${MODULE_ID}.spellPreparationRest`;
const openDialogs = new Set();
const browserSubmissions = new WeakMap();
const text = (key, data) => loc(`SpellPreparation.${key}`, data);

function spellRow(spell) {
  const fixed = spell.prepared === 2;
  const locked = esc(text("Locked"));
  return `<label class="das-preparation-spell" data-tooltip="${esc(spell.name)}">
    <input type="checkbox" value="${esc(spell.id)}" ${spell.prepared ? "checked" : ""} ${fixed ? "disabled" : ""}>
    <img src="${esc(spell.img)}" alt="">
    <span>${esc(spell.name)}</span>
    ${fixed ? `<i class="fa-solid fa-lock" aria-label="${locked}" role="img" data-tooltip="${locked}"></i>` : ""}
  </label>`;
}

function classSection(group) {
  const levels = [...new Set(group.spells.map(spell => spell.level))];
  return `<section class="das-preparation-class" data-class="${esc(group.id)}">
    <header>
      <h3>${esc(group.name)}</h3>
      <output data-count aria-live="polite"></output>
    </header>
    <p>${esc(text(group.limit === 1 ? "One" : Number.isFinite(group.limit) ? "Multiple" : "Any", { limit: group.limit }))}</p>
    <p data-error aria-live="polite" hidden></p>
    ${levels.map(level => `<section>
      <h4>${esc(game.i18n.localize(CONFIG.DND5E.spellLevels[level]))}</h4>
      <div class="das-preparation-grid">${group.spells.filter(spell => spell.level === level).map(spellRow).join("")}</div>
    </section>`).join("")}
  </section>`;
}

const selection = form => new Set(Array.from(form.querySelectorAll("input:checked:not(:disabled)"), input => input.value));
const enabled = () => game.settings.get("dnd5e", "rulesVersion") === "modern";

function notice(error, group) {
  ui.notifications.warn(text(error, { name: group.name, limit: group.limit }));
}

function syncDialog(form, groups) {
  const picked = selection(form);
  let valid = true;
  for ( const group of groups ) {
    const section = form.querySelector(`[data-class="${group.id}"]`);
    const verdict = restSpellChoice(group, picked);
    section.querySelector("[data-count]").textContent = text("Count", { count: verdict.count, max: group.max });
    const error = section.querySelector("[data-error]");
    error.hidden = !verdict.error;
    error.textContent = verdict.error ? text(verdict.error, { limit: group.limit }) : "";
    if ( verdict.error ) valid = false;
  }
  form.querySelector('[data-action="save"]').disabled = !valid;
}

// Si la fiche a changé pendant que la fenêtre était ouverte, ne pas appliquer un choix devenu obsolète.
function samePreparation(before, after) {
  const snapshot = groups => JSON.stringify(groups.map(group => [group.id, group.limit, group.max, group.outside,
    group.source, group.list, group.type, group.maxLevel,
    group.spells.map(spell => [spell.id, spell.level, spell.prepared, spell.identifier, spell.uuid])
      .sort(([a], [b]) => a.localeCompare(b))
  ]));
  return snapshot(before) === snapshot(after);
}

function currentPreparation(actor, groups) {
  const fresh = new Map(eligibleGroups(actor).map(group => [group.id, group]));
  return actor.isOwner && samePreparation(groups, groups.map(group => fresh.get(group.id)).filter(Boolean));
}

async function offerSheet(actor, groups) {
  const picked = await foundry.applications.api.DialogV2.wait({
    classes: ["das-themed", "das-preparation-dialog"],
    window: { title: text("Title", { actor: actor.name }), icon: "fa-solid fa-book-open" },
    position: { width: 660 },
    content: `<div class="das-preparation-list">${groups.map(classSection).join("")}</div>`,
    rejectClose: false,
    buttons: [
      { action: "keep", label: text("Keep"), icon: "fa-solid fa-xmark" },
      { action: "save", label: text("Save"), icon: "fa-solid fa-check", default: true,
        callback: (_event, button) => selection(button.form) }
    ],
    render: (_event, dialog) => {
      const form = dialog.element.querySelector("form");
      const sync = () => syncDialog(form, groups);
      form.addEventListener("change", sync);
      sync();
    }
  });
  if ( !(picked instanceof Set) ) return;
  if ( !currentPreparation(actor, groups) ) return notice("Stale", groups[0]);
  const choices = groups.map(group => restSpellChoice(group, picked));
  const invalid = choices.findIndex(choice => choice.error);
  if ( invalid !== -1 ) return notice(choices[invalid].error, groups[invalid]);
  const updates = choices.flatMap(choice => choice.updates);
  if ( updates.length ) await actor.updateEmbeddedDocuments("Item", updates);
}

function spellAvailable(spell, group, list) {
  return spell?.type === "spell" && spell.system.level >= 1 && spell.system.level <= group.maxLevel
    && list.has(spell.system.identifier);
}

function alignSpells(group, list) {
  const identifiers = list.identifiers;
  const byUuid = new Set();
  const byIdentifier = new Map();
  for ( const item of list.indexes ) {
    if ( !spellAvailable(item, group, identifiers) ) continue;
    byUuid.add(item.uuid);
    const id = item.system.identifier;
    byIdentifier.set(id, byIdentifier.has(id) ? undefined : item.uuid);
  }
  const spells = group.spells.map(spell => {
    if ( spell.uuid && byUuid.has(spell.uuid) ) return spell;
    return { ...spell, uuid: byIdentifier.get(spell.identifier) };
  });
  return { ...group, spells };
}

function browseSpells(group) {
  const locked = new Set(group.spells.filter(spell => spell.prepared === 2 && spell.uuid).map(spell => spell.uuid));
  const capacity = group.max - group.outside;
  const known = group.source === "known";
  class PreparationBrowser extends dnd5e.applications.CompendiumBrowser {
    async _renderResult(entry, documentClass) {
      const row = await super._renderResult(entry, documentClass);
      if ( locked.has(entry.uuid) ) {
        const checkbox = row.querySelector('[name="selected"]');
        checkbox.checked = checkbox.disabled = true;
        checkbox.setAttribute("aria-label", text("Locked"));
        row.classList.add("selected");
      }
      return row;
    }
  }
  const browser = new PreparationBrowser({
    window: { title: text("BrowseTitle", { name: group.name }) },
    hint: text("BrowseHint", { max: capacity }),
    filters: { locked: { documentClass: "Item", types: new Set(["spell"]), exclusive: true,
      additional: { level: { min: 1, max: group.maxLevel }, ...(!known && { spelllist: { [group.list]: 1 } }) },
      ...(known && { arbitrary: [{ k: "uuid", o: "in", v: new Set(group.spells.map(spell => spell.uuid)) }] })
    } },
    selection: { max: capacity }
  });
  for ( const spell of group.spells ) {
    if ( spell.prepared === 1 && spell.uuid ) browser.selected.add(spell.uuid);
  }
  return new Promise((resolve, reject) => {
    let submitted = null;
    // dnd5e's static select() also returns a checked selection when the window was closed without submitting.
    browserSubmissions.set(browser, selected => { submitted = new Set(selected); });
    const cleanup = () => browserSubmissions.delete(browser);
    browser.addEventListener("close", () => { cleanup(); resolve(submitted); }, { once: true });
    Promise.resolve().then(() => browser.render({ force: true })).catch(error => { cleanup(); reject(error); });
  });
}

async function offerCompendium(actor, group, aligned, list) {
  const known = group.source === "known";
  const unmatched = known ? [] : aligned.spells.filter(spell => spell.prepared === 1 && !spell.uuid).map(spell => spell.name);
  const proceed = await foundry.applications.api.DialogV2.wait({
    classes: ["das-themed"],
    window: { title: text("BrowseTitle", { name: group.name }), icon: "fa-solid fa-book-open" },
    content: `<p>${esc(text(known ? "KnownConfirm" : "BrowseConfirm", { name: group.name }))}</p>
      ${unmatched.length ? `<p>${esc(text("NotPreselected", { spells: unmatched.join(", ") }))}</p>` : ""}`,
    rejectClose: false,
    buttons: [
      { action: "keep", label: text("Keep"), default: true },
      { action: "change", label: text("Browse"), callback: () => true }
    ]
  });
  if ( proceed !== true ) return;
  if ( !currentPreparation(actor, [group]) ) return notice("Stale", group);
  const picked = await browseSpells(aligned);
  if ( !picked ) return;
  if ( known ) {
    const visible = new Set(aligned.spells.map(spell => spell.uuid));
    if ( [...picked].some(uuid => !visible.has(uuid)) ) return notice("InvalidSelection", group);
    const ids = new Set(aligned.spells.filter(spell => picked.has(spell.uuid)).map(spell => spell.id));
    const choice = restSpellChoice(group, ids);
    if ( choice.error ) return notice(choice.error, group);
    if ( !currentPreparation(actor, [group]) ) return notice("Stale", group);
    if ( choice.updates.length ) await actor.updateEmbeddedDocuments("Item", choice.updates);
    return;
  }
  const plan = compendiumSpellChoice(aligned, picked);
  if ( plan.error ) return notice(plan.error, group);
  const listIds = list.identifiers;
  const documents = await Promise.all([...picked].map(uuid => fromUuid(uuid)));
  if ( documents.some(item => !item?.uuid?.startsWith("Compendium.") || !spellAvailable(item, group, listIds)) ) {
    return notice("InvalidSelection", group);
  }
  if ( !currentPreparation(actor, [group]) ) return notice("Stale", group);
  const create = documents.filter(item => plan.create.includes(item.uuid)).map(item => {
    const data = item.toObject();
    delete data._id;
    (data._stats ??= {}).compendiumSource = item.uuid;
    Object.assign(data.system, { sourceItem: `class:${group.id}`, method: group.type, prepared: 1 });
    return data;
  });
  if ( create.length ) {
    const created = await actor.createEmbeddedDocuments("Item", create);
    if ( created.length !== create.length ) throw new Error(text("InvalidSelection", { name: group.name }));
  }
  if ( plan.updates.length ) await actor.updateEmbeddedDocuments("Item", plan.updates);
  if ( plan.remove.length ) await actor.deleteEmbeddedDocuments("Item", plan.remove);
}

async function knownSpellsVisible(group) {
  const uuids = new Set(group.spells.map(spell => spell.uuid));
  if ( uuids.has(undefined) || uuids.has(null) || uuids.size !== group.spells.length
    || [...uuids].some(uuid => !uuid.startsWith("Compendium.")) ) return false;
  const entries = await dnd5e.applications.CompendiumBrowser.fetch(CONFIG.Item.documentClass, {
    types: new Set(["spell"]), filters: [{ k: "uuid", o: "in", v: uuids }], sort: false
  });
  return entries.length === uuids.size;
}

async function offerPreparation(actor, groups) {
  if ( openDialogs.has(actor.uuid) ) return;
  openDialogs.add(actor.uuid);
  try {
    const sheet = [];
    for ( const group of groups.filter(editable) ) {
      if ( group.source === "sheet" ) sheet.push(group);
      else if ( group.source === "known" ) {
        if ( group.max <= group.outside || !(await knownSpellsVisible(group)) ) sheet.push(group);
        else await offerCompendium(actor, group, group);
      } else {
        const list = dnd5e.registry.spellLists.forType(group.list);
        if ( !list?.identifiers.size ) notice("MissingList", group);
        else await offerCompendium(actor, group, alignSpells(group, list), list);
      }
    }
    if ( sheet.length ) await offerSheet(actor, sheet);
  } finally {
    openDialogs.delete(actor.uuid);
  }
}

function eligibleGroups(actor) {
  if ( !actor?.isOwner || actor.type !== "character" || !enabled() ) return [];
  const limits = restSpellLimits(actor);
  // #331 : (actor, limits) sur le client du repos ou du choix. Map mutable par classe, après les flags. 0 désactive, Infinity sans limite.
  Hooks.callAll(`${MODULE_ID}.spellPreparationLimits`, actor, limits);
  return restSpellGroups(actor, limits, game.settings.get(MODULE_ID, SOURCE_SETTING));
}

const editable = group => group.source === "compendium" ? group.max > group.outside
  : group.spells.some(spell => spell.prepared !== 2);
const hasEditableSpells = groups => groups.some(editable);

async function handleQuery({ actor: uuid }={}, { user }={}) {
  if ( typeof uuid !== "string" ) return false;
  const actor = await fromUuid(uuid);
  if ( !actsFor(user, actor) ) return false;
  const groups = eligibleGroups(actor);
  if ( !hasEditableSpells(groups) ) return false;
  // La requête confirme l’ouverture. Le joueur peut ensuite prendre le temps de faire son choix.
  offerPreparation(actor, groups).catch(reportError);
  return true;
}

async function onRestCompleted(actor, _result, config) {
  if ( config?.type !== "long" ) return;
  const groups = eligibleGroups(actor);
  if ( !hasEditableSpells(groups) ) return;
  const player = playerOwnerOf(actor);
  if ( player && !player.isSelf ) {
    const delivered = await player.query(QUERY, { actor: actor.uuid }, { timeout: 5000 }).catch(() => false);
    if ( delivered ) return;
    log(`${actor.name}: spell preparation window did not reach ${player.name}`);
  }
  return offerPreparation(actor, groups);
}

function reportError(error) {
  console.error(`${MODULE_ID} | Spell preparation`, error);
  ui.notifications.error(text("Failed"));
}

function addPreparationControl(sheet, controls) {
  const actor = sheet.document;
  if ( !hasEditableSpells(eligibleGroups(actor)) ) return;
  controls.push({
    icon: "fa-solid fa-book-open", label: text("PrepareList"),
    onClick: () => offerPreparation(actor, eligibleGroups(actor)).catch(reportError)
  });
}

function spellContext(item, options) {
  if ( !Array.isArray(options) || !item?.actor || !item.isOwner || item.type !== "spell" || item.system.level < 1
    || ![0, 1, 2].includes(item.system.prepared) || item.getFlag("dnd5e", "cachedFor") ) return;
  const previous = item.getFlag(MODULE_ID, LOCK_FLAG);
  if ( item.system.prepared === 2 && !previous ) return;
  options.push({
    label: text(previous ? "Unlock" : "Lock"), icon: `fa-solid fa-lock${previous ? "-open" : ""}`, group: "action",
    onClick: () => item.update(previous ? {
      [`flags.${MODULE_ID}.-=${LOCK_FLAG}`]: null, "system.prepared": previous.prepared === 1 ? 1 : 0
    } : {
      [`flags.${MODULE_ID}.${LOCK_FLAG}`]: { prepared: item.system.prepared }, "system.prepared": 2
    }).catch(reportError)
  });
}

async function configureClass(item) {
  const current = item.getFlag(MODULE_ID, OPTIONS_FLAG) ?? {};
  const options = await foundry.applications.api.DialogV2.wait({
    classes: ["das-themed"],
    window: { title: text("ClassSettings"), icon: "fa-solid fa-book-open" },
    content: `<label>${esc(text("ClassMode"))} <select name="mode">
      ${["default", ...classPreparationModes].map(mode => `<option value="${mode}"
        ${mode === (current.mode ?? "default") ? "selected" : ""}>${esc(text(mode))}</option>`).join("")}
      </select></label>
      <label>${esc(text("ClassList"))} <input name="list" type="text"
        placeholder="${esc(`class:${item.system.identifier}`)}" value="${esc(current.list ?? "")}"></label>
      <label>${esc(text("MaxLevel"))} <input name="maxLevel" type="number" min="0" max="9" step="1"
        value="${esc(String(current.maxLevel ?? ""))}"></label>`,
    rejectClose: false,
    buttons: [
      { action: "cancel", label: text("Keep") },
      { action: "save", label: text("Save"), default: true, callback: (_event, button) => {
        const values = new FormData(button.form);
        return { mode: values.get("mode"), list: values.get("list").trim(), maxLevel: values.get("maxLevel") };
      } }
    ]
  });
  if ( !options || typeof options !== "object" || !item.isOwner || !game.user.isGM ) return;
  const { mode, list, maxLevel } = options;
  if ( list && !dnd5e.registry.spellLists.forType(list) ) return notice("MissingList", item);
  const level = Number(maxLevel);
  if ( maxLevel !== "" && (!Number.isInteger(level) || level < 0 || level > 9) ) return notice("InvalidSelection", item);
  const update = {
    ...(classPreparationModes.includes(mode) ? { mode } : { "-=mode": null }),
    ...(list ? { list } : { "-=list": null }),
    ...(maxLevel !== "" ? { maxLevel: level } : { "-=maxLevel": null })
  };
  await item.update({ [`flags.${MODULE_ID}.${OPTIONS_FLAG}`]: update });
}

function renderClassSettings(app, element) {
  const item = app.item;
  if ( !game.user.isGM || !item?.isOwner || item.type !== "class" || !app.isEditable
    || element.querySelector("[data-das-preparation-config]") ) return;
  const container = element.querySelector(".window-content");
  if ( !container ) return;
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.dasPreparationConfig = "";
  button.textContent = text("ClassSettings");
  button.addEventListener("click", () => configureClass(item).catch(reportError));
  container.append(button);
}

export function registerSpellPreparation() {
  game.settings.register(MODULE_ID, SOURCE_SETTING, {
    name: "DND5ECOMBAT.SpellPreparation.Source", hint: "DND5ECOMBAT.SpellPreparation.SourceHint",
    scope: "world", config: true, type: String, default: "compendium",
    choices: Object.fromEntries(preparationSources.map(source => [source, `DND5ECOMBAT.SpellPreparation.${source}`]))
  });
  CONFIG.queries[QUERY] = handleQuery;
  route("dnd5e.compendiumBrowserSelection", (browser, selected) => browserSubmissions.get(browser)?.(selected),
    { always: true, label: "Spell preparation selection not received" });
  route("dnd5e.getItemContextOptions", spellContext, { label: "Spell preparation lock not offered" });
  route("getHeaderControlsBaseActorSheet", addPreparationControl, { label: "Spell preparation sheet option not shown" });
  route("renderItemSheet5e", renderClassSettings, { label: "Class preparation options not shown" });
  route("dnd5e.restCompleted", onRestCompleted, { label: "Long Rest spell preparation not offered" });
}
