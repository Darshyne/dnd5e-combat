/**
 * #464 — the attack a click or a menu entry of a weapon makes at this point of the turn: its first attack, or, once the Attack action is
 * used up with this same weapon, the one it has for the Bonus Action (rule: core/turn/second-attack.mjs). Read only: what is refused, and
 * what it costs, stays with the legality check of the use itself (runtime/turn/turn.mjs).
 */
import { secondAttack } from "../../core/turn/second-attack.mjs";
import { combatantFor, readBudget, isOwnTurn, costFor } from "../../adapter/turn/turn.mjs";
import { useIssues } from "./turn.mjs";

const isMelee = activity => activity.attack?.type?.value !== "ranged";

/** Does this activity use up something of its own (a charge, a limited use)? */
const spends = activity => (activity.consumption?.targets?.length > 0) || !!activity.uses?.max;

/** @param {Activity} main  The weapon's first attack. @returns {Activity}  The attack to make now. */
export function attackForTurn(main) {
  const others = (main?.item?.system?.activities?.filter(a => (a.type === "attack") && (a !== main)) ?? []);
  if ( !others.length || (costFor(main) !== "action") ) return main;
  const combatant = combatantFor(main.actor);
  if ( !combatant || !isOwnTurn(combatant) || !(readBudget(combatant).struckWith ?? []).includes(main.item.id) ) return main;
  const bonus = others.filter(a => costFor(a) === "bonus");
  if ( !bonus.length ) return main;
  const at = secondAttack({ struck: true, melee: isMelee(main), issues: useIssues(main).budgetKeys,
    others: bonus.map(a => ({ cost: "bonus", melee: isMelee(a), spends: spends(a), issues: useIssues(a).budgetKeys })) });
  return bonus[at] ?? main;
}
