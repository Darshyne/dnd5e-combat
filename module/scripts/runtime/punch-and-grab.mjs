import { MODULE_ID } from "../constants.mjs";
import { STEPS } from "../core/action.mjs";
import { handsOf } from "../core/light.mjs";
import { strikeAgainst } from "../adapter/areas.mjs";
import { grappleShoveOf } from "../adapter/basics.mjs";
import { isObjectToken } from "../adapter/bodies.mjs";
import { askChoice } from "../adapter/choices.mjs";
import { identifierOf } from "../adapter/content.mjs";
import { isDeadActor } from "../adapter/death.mjs";
import { grappleEffectsOf, grapplerOf, victimsOf } from "../adapter/grapple.mjs";
import { castingHands } from "../adapter/hands.mjs";
import { samePlane } from "../adapter/plane.mjs";
import { combatantFor, currentTurnKey, isOwnTurn } from "../adapter/turn.mjs";
import { applicableEffectsOf, effectKey, effectOfProfile } from "../adapter/usage.mjs";
import { contactRefusal, rangeStatus } from "./actions.mjs";
import { speakerTokenUuid } from "./engine.mjs";
import { enqueue } from "./queue.mjs";
import { route } from "./router.mjs";
import { loc } from "./shared.mjs";

const USED_FLAG = "punchAndGrabTurn";
const text = (part, data) => loc(`Grapple.PunchAndGrab.${part}`, data);

function hasFreeHand(source) {
  return handsOf(castingHands(source.actor)).free > victimsOf(source).length;
}

function canGrab(source, target, save) {
  if ( !target?.actor || (target === source) || (target.parent !== source.parent) || isObjectToken(target)
    || isDeadActor(target.actor) || !samePlane(source, target) || contactRefusal(source, target, save) ) return false;
  const range = rangeStatus(source, target, save);
  return !range?.out && !range?.blind && !grappleEffectsOf(target.actor).some(effect => grapplerOf(effect) === source.actor);
}

/** Wait for the final hit verdict and normal damage resolution before offering the additional grapple. */
export function offerPunchAndGrab(resolution, event) {
  if ( (event?.type !== "applied") || (resolution?.step !== STEPS.DONE) || !resolution.plan?.attack || !resolution.damageRoll ) return;
  const usage = game.messages.get(resolution.origin);
  const spent = usage?.getFlag(MODULE_ID, "spent");
  if ( !spent?.unarmedAttackTurn || spent.offhand ) return;
  const source = fromUuidSync(speakerTokenUuid(usage) ?? "", { strict: false });
  if ( !source?.actor ) return;

  return enqueue(`punchAndGrab:${source.actor.uuid}`, async () => {
    const actor = source.actor;
    const combatant = combatantFor(actor);
    const turn = spent.unarmedAttackTurn;
    if ( !combatant || (combatant.id !== spent.combatant) || !isOwnTurn(combatant) || (currentTurnKey() !== turn)
      || (combatant.getFlag(MODULE_ID, USED_FLAG) === turn) || !hasFreeHand(source) ) return;
    if ( !actor.items.some(item => (item.type === "feat") && (identifierOf(item).id === "grappler")) ) return;
    const save = grappleShoveOf(actor);
    const effect = applicableEffectsOf(save).find(profile => effectOfProfile(profile, save?.item)?.statuses?.has("grappled"));
    if ( !effect ) return;

    const targets = resolution.targets.filter(t => t.hit === true)
      .map(t => fromUuidSync(t.token, { strict: false })).filter(t => canGrab(source, t, save));
    if ( !targets.length ) return;
    const answer = await askChoice(actor, {
      actor: actor.uuid, item: text("Title"), prompt: text("Prompt"),
      options: [...targets.map((target, i) => ({ id: String(i), label: text("Target", { name: target.name }) })),
        { id: "skip", label: text("Skip") }]
    });
    const target = targets[answer?.id];
    if ( !target || (currentTurnKey() !== turn) || !hasFreeHand(source) || !canGrab(source, target, save) ) return;

    const previous = combatant.getFlag(MODULE_ID, USED_FLAG);
    await combatant.setFlag(MODULE_ID, USED_FLAG, turn);
    try {
      await strikeAgainst(save, source, target, { event: "punchAndGrab", choice: effectKey(effect), flavor: "DND5ECOMBAT.Grapple.PunchAndGrab.Card" });
    } catch (error) {
      if ( previous === undefined ) await combatant.unsetFlag(MODULE_ID, USED_FLAG);
      else await combatant.setFlag(MODULE_ID, USED_FLAG, previous);
      throw error;
    }
  });
}

export function registerPunchAndGrab() {
  route(`${MODULE_ID}.resolution`, offerPunchAndGrab, { executor: true, label: "Punch and Grab not offered" });
}
