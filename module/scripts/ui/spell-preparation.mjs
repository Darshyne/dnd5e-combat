import { MODULE_ID } from "../constants.mjs";
import { playerOwnerOf } from "../adapter/contest.mjs";
import { restSpellChoice, restSpellGroups, restSpellLimits } from "../adapter/spell-preparation.mjs";
import { actsFor } from "../core/requests.mjs";
import { route } from "../runtime/router.mjs";
import { esc, loc, log } from "../runtime/shared.mjs";

const QUERY = `${MODULE_ID}.spellPreparationRest`;
const openDialogs = new Set();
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
    group.spells.map(spell => [spell.id, spell.level, spell.prepared]).sort(([a], [b]) => a.localeCompare(b))
  ]));
  return snapshot(before) === snapshot(after);
}

async function offerPreparation(actor, groups) {
  if ( openDialogs.has(actor.uuid) ) return;
  openDialogs.add(actor.uuid);
  try {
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
    if ( !(picked instanceof Set) || !actor.isOwner ) return;
    if ( !samePreparation(groups, eligibleGroups(actor)) ) {
      ui.notifications.warn(text("Stale"));
      return;
    }
    const choices = groups.map(group => restSpellChoice(group, picked));
    if ( choices.some(choice => choice.error) ) return;
    const updates = choices.flatMap(choice => choice.updates);
    if ( updates.length ) await actor.updateEmbeddedDocuments("Item", updates);
  } finally {
    openDialogs.delete(actor.uuid);
  }
}

function eligibleGroups(actor) {
  if ( !actor?.isOwner || actor.type !== "character" || !enabled() ) return [];
  const limits = restSpellLimits(actor);
  // #331 : (actor, limits) sur le client du repos ou du choix. Map mutable par classe, après les flags. 0 désactive, Infinity sans limite.
  Hooks.callAll(`${MODULE_ID}.spellPreparationLimits`, actor, limits);
  return restSpellGroups(actor, limits);
}

const hasEditableSpells = groups => groups.some(group => group.spells.some(spell => spell.prepared !== 2));

async function handleQuery({ actor: uuid }={}, { user }={}) {
  if ( typeof uuid !== "string" ) return false;
  const actor = await fromUuid(uuid);
  if ( !actsFor(user, actor) ) return false;
  const groups = eligibleGroups(actor);
  if ( !hasEditableSpells(groups) ) return false;
  // La requête confirme l’ouverture. Le joueur peut ensuite prendre le temps de faire son choix.
  offerPreparation(actor, groups).catch(err => console.error(`${MODULE_ID} | Spell preparation`, err));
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

export function registerSpellPreparation() {
  CONFIG.queries[QUERY] = handleQuery;
  route("dnd5e.restCompleted", onRestCompleted, { label: "Long Rest spell preparation not offered" });
}
