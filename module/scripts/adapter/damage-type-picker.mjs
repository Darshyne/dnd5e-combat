/**
 * The damage-type choice (Chromatic Orb, Dragon Breath, Divine Spark, pact weapon, Psychic Blades…: anything that
 * `damageTypeChoices` offers): a neighboring module can replace the engine dialog with its own picker on this client
 * (`api.ui.setDamageTypePicker`, the DAS UI drawer). The picker receives the window timeout as an `AbortSignal`.
 */

let picker = null;

/**
 * Register (or remove with null) the picker `fn(activity, { types, fallback, signal })`: it returns the chosen type, or null to
 * cancel (the first type, as when a dialog is left unanswered). Returns true if registered.
 */
export function setDamageTypePicker(fn) {
  picker = (typeof fn === "function") ? fn : null;
  return !!picker;
}

export const hasDamageTypePicker = () => !!picker;

/**
 * Ask the registered picker for the type. Returns the chosen type (among `types`), null if it cancels or the timeout passes (the signal
 * warns it), or undefined with no picker or on failure (the engine dialog takes over). `cancellable` (at use):
 * false if the player cancels — the use stops.
 * @param {Activity} activity
 * @param {string[]} types
 * @param {{seconds?: number|null, cancellable?: boolean}} [options]   Window timeout; null: no timeout.
 * @returns {Promise<string|null|false|undefined>}
 */
export async function pickDamageType(activity, types, { seconds=null, cancellable=false }={}) {
  const fn = picker;
  if ( !fn ) return undefined;
  const controller = new AbortController();
  const timer = seconds ? setTimeout(() => controller.abort(), seconds * 1000) : null;
  try {
    const choice = await Promise.race([
      fn(activity, { types: [...types], fallback: types[0], signal: controller.signal, cancellable }),
      new Promise(resolve => controller.signal.addEventListener("abort", () => resolve(null), { once: true }))
    ]);
    if ( types.includes(choice) ) return choice;
    return (cancellable && !controller.signal.aborted) ? false : null;
  } catch ( err ) {
    console.error("dnd5e-combat | damage type picker failed, back to the window", err);
    return undefined;
  } finally {
    if ( timer ) clearTimeout(timer);
  }
}
