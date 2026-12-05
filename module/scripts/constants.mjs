export const MODULE_ID = "dnd5e-combat";
/**
 * Hook non annulable émis sur chaque client après ses traitements de changement de tour : `(combat, combatant, { resumed })`.
 * Si `resumed` vaut `true`, ne pas rejouer les effets de début de tour du combattant entrant.
 */
export const TURN_START_HOOK = `${MODULE_ID}.turnStart`;
export const MIN_SYSTEM_VERSION = "6.0.0";

/**
 * Update options for a hit point change the engine writes directly (not through dnd5e's `applyDamage`): every client reads them on
 * `updateActor` and keeps the floating number even when the GM's manual changes are silent (ui/feedback.mjs, `floatHpGmSilent`).
 */
export function hpByEngine(options={}) {
  return { ...options, [MODULE_ID]: { ...(options[MODULE_ID] ?? {}), hpByEngine: true } };
}
