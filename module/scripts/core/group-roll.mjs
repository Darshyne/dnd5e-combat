/**
 * §242 (issue #18) : jets demandés par le MJ à plusieurs personnages — test de caractéristique, sauvegarde, compétence ou outil,
 * avec un DD (affiché ou caché aux joueurs), l'Avantage ou le Désavantage, un modificateur fixe et un libellé (« Sauter le pont »).
 * Ici, la règle seule : la demande valide, le résultat de chacun, le verdict du test de groupe (PHB 2024 : le groupe réussit si au
 * moins la moitié de ses membres réussit) et ce qu'un joueur a le droit de voir.
 *
 * Pur : aucune dépendance à Foundry.
 */

export const ROLL_TYPES = Object.freeze(["check", "save", "skill", "tool", "initiative", "concentration", "spellAttack", "rangedAttack"]);

/** §397 : la clé d'une demande d'initiative (le jet d'initiative de la fiche, sa caractéristique comprise). */
export const INITIATIVE_KEY = "init";

/**
 * La demande, normalisée ; une erreur (texte anglais, pour la console) si elle ne se joue pas.
 * @param {object} input
 * @param {string} input.type          "check" | "save" | "skill" | "tool"
 * @param {string} input.key           La caractéristique (check, save), la compétence ou l'outil.
 * @param {number|string|null} [input.dc]
 * @param {boolean} [input.hideDc]     Le DD n'est pas montré aux joueurs.
 * @param {boolean} [input.advantage]
 * @param {boolean} [input.disadvantage]
 * @param {number|string} [input.bonus]  Modificateur fixe (entier, positif ou négatif).
 * @param {string} [input.label]
 * @param {boolean} [input.group]      Test de groupe (2024).
 * @param {string|null} [input.ability] Pour une compétence ou un outil : une autre caractéristique que celle par défaut.
 * @param {string|null} [input.combat] §397 : pour l'initiative, le combat dont les combattants reçoivent le résultat.
 * @returns {{request: object|null, error: string|null}}
 */
export function normalizeRequest(input={}) {
  const type = String(input.type ?? "");
  if ( !ROLL_TYPES.includes(type) ) return { request: null, error: `unknown roll type "${type}"` };
  const initiative = type === "initiative";
  const key = initiative ? INITIATIVE_KEY : String(input.key ?? "").trim();
  if ( !key ) return { request: null, error: "no ability, skill or tool given" };
  const dcNumber = Number(input.dc);
  const dc = ((input.dc === null) || (input.dc === undefined) || (input.dc === "") || !Number.isFinite(dcNumber)) ? null
    : Math.max(0, Math.round(dcNumber));
  const bonusNumber = Number(input.bonus);
  const bonus = Number.isFinite(bonusNumber) ? Math.round(bonusNumber) : 0;
  let advantage = !!input.advantage;
  let disadvantage = !!input.disadvantage;
  if ( advantage && disadvantage ) advantage = disadvantage = false;   // les deux s'annulent (PHB 2024)
  const ability = ((type === "skill") || (type === "tool")) && input.ability ? String(input.ability) : null;
  return {
    request: {
      ...(input.showCard === true ? { showCard: true } : {}),
      ...(input.blind ? { blind: true } : {}),
      ...(Array.isArray(input.choices) && input.choices.length > 1 ? { choices: input.choices.flatMap(choice => {
        if ( !choice || !ROLL_TYPES.includes(choice.type) || !choice.key ) return [];
        return [{ type: choice.type, key: String(choice.key), ability: choice.ability ? String(choice.ability) : null }];
      }) } : {}),
      ...(input.group && input.criterion === "mean" && !initiative ? { criterion: "mean" } : {}),
      ...(input.group && input.merge && !initiative ? { merge: true } : {}),
      ...(input.reroll === false ? { reroll: false } : {}),
      type, key, ability, dc, hideDc: (dc !== null) && !!input.hideDc, advantage, disadvantage, bonus,
      label: String(input.label ?? "").trim().slice(0, 120), group: !initiative && !!input.group,
      ...(initiative ? { combat: input.combat ? String(input.combat) : null } : {})
    },
    error: null
  };
}

/** Réussite d'un total contre un DD : true, false, ou null sans DD ni total. */
export function outcomeOf(total, dc) {
  if ( (dc === null) || (dc === undefined) || !Number.isFinite(Number(total)) ) return null;
  return Number(total) >= Number(dc);
}

/**
 * Le point de la demande : chacun (`waiting` ou `rolled`, total, réussite), le compte, et le verdict du groupe.
 * @param {{dc: number|null, group: boolean}} request
 * @param {Array<{total: number|null}>} entries  `total` null : pas encore lancé.
 * @returns {{entries: Array<object>, rolled: number, waiting: number, successes: number, failures: number, done: boolean,
 *   success: boolean|null}}  `success` : le verdict — du groupe (test de groupe), sinon de tous (chacun réussit) ; null sans DD ou
 *   tant que le résultat n'est pas acquis.
 */
export function tally(request, entries) {
  const dc = request?.dc ?? null;
  const out = entries.map(e => {
    const rolled = Number.isFinite(e.total) && (e.total !== null);
    // Issue #32 : une ligne acceptée en succès à un prix (`atCost`) compte comme réussie, son total restant celui du jet.
    return { ...e, status: rolled ? "rolled" : "waiting", success: rolled ? ((e.atCost && (dc !== null)) ? true : outcomeOf(e.total, dc)) : null };
  });
  const rolled = out.filter(e => e.status === "rolled").length;
  const waiting = out.length - rolled;
  const successes = out.filter(e => e.success === true).length;
  const failures = out.filter(e => e.success === false).length;
  const done = (out.length > 0) && (waiting === 0);
  let success = null;
  if ( (dc !== null) && out.length ) {
    if ( request.group ) {
      // « Si au moins la moitié du groupe réussit, le groupe réussit » — acquis dès que la moitié a réussi, ou perdu dès que
      // trop ont échoué pour l'atteindre.
      const needed = Math.ceil(out.length / 2);
      if ( successes >= needed ) success = true;
      else if ( (out.length - failures) < needed ) success = false;
    }
    else if ( failures > 0 ) success = false;
    else if ( done ) success = true;
  }
  const cohorts = [];
  if ( request.group && (request.criterion === "mean" || out.some(e => e.side)) ) {
    for ( const side of (request.merge || !out.some(e => e.side)) ? ["combined"] : ["pc", "npc"] ) {
      const members = out.filter(e => side === "combined" || e.side === side);
      if ( !members.length ) continue;
      const results = members.filter(e => e.status === "rolled");
      const passed = results.filter(e => e.success === true).length;
      const needed = Math.ceil(members.length / 2);
      let verdict = null;
      const sum = results.reduce((total, entry) => total + entry.total, 0);
      if ( request.criterion === "mean" ) {
        if ( dc !== null && results.length === members.length ) verdict = sum >= dc * members.length;
      }
      else if ( dc !== null && passed >= needed ) verdict = true;
      else if ( dc !== null && passed + members.length - results.length < needed ) verdict = false;
      cohorts.push({ side, count: members.length, successes: passed, success: verdict,
        average: results.length ? sum / results.length : null });
    }
    success = cohorts.length === 1 ? cohorts[0].success : null;
  }
  return { entries: out, rolled, waiting, successes, failures, done, success, ...(cohorts.length ? { cohorts } : {}) };
}

/**
 * Ce qu'un client a le droit de voir : le MJ tout ; un joueur, sans le DD caché, ni réussites, ni verdict tant qu'il est caché.
 * @param {object} view     `tally()` complété de la demande (`request`).
 * @param {{gm: boolean}} viewer
 */
export function visibleTo(view, { gm }) {
  if ( gm || !view ) return view;
  if ( view.request?.blind ) {
    return { ...view, request: { ...view.request, dc: view.request.hideDc ? null : view.request.dc },
      entries: view.entries.map(e => ({ uuid: e.uuid, name: e.name, status: e.status, total: null, success: null })),
      cohorts: [], successes: null, failures: null, success: null };
  }
  if ( !view.request?.hideDc ) return view;
  return {
    ...view,
    request: { ...view.request, dc: null },
    entries: view.entries.map(e => ({ ...e, success: null })),
    ...(view.cohorts ? { cohorts: view.cohorts.map(c => ({ ...c, successes: null, success: null })) } : {}),
    successes: null, failures: null, success: null
  };
}
