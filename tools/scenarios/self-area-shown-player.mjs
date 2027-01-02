/**
 * Setting `selfAreaShown` (issue #532, PR #555), on the player's client, each cast launched and ended with real pointer and key events:
 *  1. Arms of Hadar (instantaneous): shown around the caster with its creatures framed; Escape, a right click, from the bar or the sheet:
 *     nothing spent; a click: one slot, one card, one area, and the creatures framed are those taken.
 *  2. Spirit Guardians (lasting): given up, the concentration already held is kept; used, the area stays, follows its caster, and the
 *     enemy it reaches saves once.
 *  3. Counterspell that succeeds: never offered while the area is only shown; after the click the spell is lost with its Action, not its slot,
 *     and no area appears.
 *  4. Setting off: nothing shown, the same spells used as before.
 * The table: tools/lib/self-area-shown.mjs. The setting, slots, places, Hit Points and lent spells are put back.
 */
import { runShown } from "../lib/self-area-shown.mjs";

export default {
  name: "selfAreaShown, player — an area on its user is shown first: given up it costs nothing, used it costs once",
  scene: "Arène des refus",
  levels: ["full"],
  kind: "regression",
  players: true,

  run: ctx => runShown(ctx, { side: "player" })
};
