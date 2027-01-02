/**
 * #455: the automatic roll table's own world settings (hidden: only the table shows them) and what they decide on this client. A
 * player's client reads the Players switch, a GM's the GM switch, at each roll: nothing is stored in a client and nobody has a choice
 * that beats the table. The damage rows are `damageFlow` (runtime/engine/flow.mjs). Rules: core/engine/auto-roll.mjs.
 */
import { MODULE_ID } from "../../constants.mjs";
import { ATTACK_SWITCHES, SAVE_SWITCHES, LUCKY_WINDOW, attackAlone, gmSaveWindow } from "../../core/engine/auto-roll.mjs";
import { luckBeforeFor } from "../../adapter/rolls/luck-before.mjs";
import { rollerFor } from "../../adapter/spells/concentration.mjs";
import { rollInWindow } from "../../adapter/table/dialogs.mjs";
import { automationLevel } from "./levels.mjs";

const read = key => { try { return game.settings.get(MODULE_ID, key) !== false; } catch { return true; /* not declared yet */ } };

/** The two attack switches as the world has them. */
export function attackSwitches() {
  return { players: read(ATTACK_SWITCHES.players), npc: read(ATTACK_SWITCHES.npc) };
}

/** The table's box: the attack window always opens for a character with Lucky and a point left. */
export function luckyWindow() {
  return game.settings.get(MODULE_ID, LUCKY_WINDOW) === true;
}

/** Does this actor's attack roll go without dnd5e's window on this client? */
export function attackGoesAlone(actor) {
  const luckyBox = luckyWindow();
  return attackAlone({ isGM: game.user.isGM, switches: attackSwitches(), luckyBox,
    luckyPoint: luckyBox && !!actor && !!luckBeforeFor(actor, "attack"), level: automationLevel() });
}

/** #363: do the saving throws the GM's client rolls (NPC, character with no player online) go by themselves? */
export function savesAutoNpc() {
  return read(SAVE_SWITCHES.npc);
}

/**
 * #529: a saving throw this client rolls for a creature outside a save request (Topple, Undead Fortitude, a ward's save…). With the GM
 * switch of the saves row off, on a GM's client, and no connected player to roll for the creature: its roll window first (`rollInWindow`:
 * in line, closed at the end of the delay, then rolled without a window); otherwise at once, as before.
 * @param {Actor} actor
 * @param {(configure: boolean) => Promise<object[]|null>|null} roll  As for `rollInWindow`: it builds its arguments anew at each call;
 *   null when no roll is due any more (the creature was healed, or died, while its window waited).
 * @param {object} [options]
 * @param {boolean} [options.alone]  Never a window: a use made by a scenario tool, or a roll somebody waits for with a limit of their own.
 */
export function rollSaveHere(actor, roll, { alone=false }={}) {
  return gmSaveWindow({ ask: game.user.isGM && !savesAutoNpc(), scripted: alone, player: rollerFor(actor) }) ? rollInWindow(actor, roll) : roll(false);
}

export function registerAutoRoll() {
  for ( const key of [...Object.values(ATTACK_SWITCHES), SAVE_SWITCHES.npc] ) {
    game.settings.register(MODULE_ID, key, { scope: "world", config: false, type: Boolean, default: true });
  }
  game.settings.register(MODULE_ID, LUCKY_WINDOW, { scope: "world", config: false, type: Boolean, default: false });
}
