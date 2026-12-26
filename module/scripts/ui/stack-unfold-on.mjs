/**
 * EXPERIMENTAL (setting `stackUnfold`, off by default) — the unfolded stack's setting, alone in its file: what stands down while it is on
 * (the aim's Tab over a pile, ui/aim-stack.mjs; the menu's portraits, ui/menu-stack.mjs) asks here, without loading the pile itself.
 *
 * Setting: `stackUnfold` (user, off by default). The pile: ui/stack-unfold.mjs.
 */

import { MODULE_ID } from "../constants.mjs";

export const UNFOLD_SETTING = "stackUnfold";

let registered = false;

/** Is the unfolded stack on for this user? */
export const unfoldOn = () => registered && (game.settings.get(MODULE_ID, UNFOLD_SETTING) === true);

export function registerUnfoldSetting() {
  game.settings.register(MODULE_ID, UNFOLD_SETTING, {
    name: `DND5ECOMBAT.Reglage.${UNFOLD_SETTING}.Nom`, hint: `DND5ECOMBAT.Reglage.${UNFOLD_SETTING}.Aide`,
    scope: "user", config: true, type: Boolean, default: false   // off until the try is judged: nothing of the engine changes without it
  });
  registered = true;
}
