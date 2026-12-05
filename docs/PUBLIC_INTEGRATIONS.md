# Public integration intents

Client API: `game.modules.get("dnd5e-combat").api`. These APIs know no consuming module.
They do not change world settings, simulate confirmation, set `confirmed`/`forced`/`autoReact`,
or disable DAS rules. Native dnd5e usage dialogs, DAS targeting, legality, reactions, forms,
resource checks, concentration, area placement and damage preferences remain authoritative.

## Awaited native use

```js
const result = await api.actions.execute({
  requestId: crypto.randomUUID(), // mandatory; retain it when recovering from interruptions
  activityUuid: activity.uuid,   // optional when itemUuid is supplied: native item.use chooses normally
  itemUuid: activity.item.uuid,  // optional with activityUuid; if both exist they must agree
  sourceTokenUuid: token.document.uuid,
  targetUuids: targets.map(t => t.document.uuid),
  spellUse: { resource: { key: "pact" } }, // optional; also accepts {slot:"spell3"}
  area: { point: { x: 800, y: 600 } },     // optional, scene pixels
  options: { legendary: true },          // optional, see below
  signal: abortController.signal,         // optional runtime AbortSignal, not JSON
  timeoutMs: 300000                       // optional, default five minutes
});
```

The source must be an owned TokenDocument with an owned actor on the viewed scene.
The activity/item must belong to that exact actor, including a synthetic token actor;
every target must be a native token on that scene. The actual native activity is used,
not a name-based replacement, fabricated document, or simulated attack. Its usage token and
the message speaker are pinned to the requested token, including scaled native copies.
Targets are set using native `Token#setTarget`. Targets remain subject to normal selection,
interception and legality dialogs.

The native slot key is passed as `usageConfig.spell.slot`; a normalized
`spellUse.resource` may carry other descriptive metadata, but only `resource.key` is applied.
No resource metadata grants a free cast. Native preparation/scaling and normal dialogs decide
the actual cast and consumption. A native item call without an activity retains its ordinary
activity choice dialog.

`options` accepts:

* `legendary: boolean`: native `usageConfig["dnd5e-combat"].legendary` metadata.
  This is **not** permission to turn an ordinary weapon into a legendary action.
* `cost: "action" | "bonus" | "reaction"`: the native activation cost, or an action
  intentionally used as a reaction. It cannot invent bonus-action or free-use capabilities.
* `basicChoice: string`: only one of the selected native activity's DAS-declared choices.

The slot and options are intentions, not confirmed legality. Unsupported options fail before
invocation. Opaque caller `context` is not interpreted and cannot bypass rules.

### Results and recovery

```js
{
  status: "completed" | "cancelled" | "failed" | "accepted",
  invocationStarted: boolean,
  ownershipTransferred: boolean,
  completionConfirmed: boolean,
  continuation: "continue" | "halt",
  error: { name, message }, // optional
  evidence: {
    requestId, correlationId, activityUuid, activityUuids,
    sourceTokenUuid, speakerTokenUuid, speakerTokens,
    invocations, suspensions, messageIds, primaryMessageIds, regionIds,
    resolutions: { [carrierMessageId]: "done" | "missed" | /* pending native step */ "" },
    refusals, pending, reason
  }
}
```

`completed` means a positive native primary-use result carrying a message, no outstanding tracked DAS work, and every
observed parent/child resolution is settled (`done` or `missed`). Required region placements
need actual region evidence. `completionConfirmed` is true only then.
A bare null/undefined native result, boolean form helper, or an area that was not created is
**never** proof of completion. Explicit declined targeting/legality/form choices can be
`cancelled`; unknown null outcomes are `accepted` with `continuation:"halt"`, since resource
effects may already have occurred. Failures also halt even when effects happened before an error.
Correlated reaction messages and their regions cannot by themselves prove the primary use completed
or satisfy its required placement. Their native usage tokens are not pinned to the primary caster.

Completion is certified only on the active GM's client. Other clients retain normal native
ownership/dialog behavior but return `accepted` and halt: this patch cannot certify asynchronous
work performed by the remote GM. Request correlation is client-session-local, not a distributed
transaction or a cross-client completion protocol.

Synchronous `preUseActivity` cancellation does not mean cancellation when DAS has taken over:
targeting, legality, gate, ritual, potion and form relaunch promises/holds are awaited.
Each request has a unique correlation; each native invocation has a unique invocation ID.
Projectile suspension lookups cannot accidentally use another request's recently settled gate.
Router asynchronous handlers and correlated child messages/regions/resolutions are tracked.
Resolution messages are correlated by explicit integration flags or native `system.origin`,
not actor/item names or arbitrary delays.

A timeout or abort **after invocation** returns `accepted`, transfers ownership and halts the
caller; it does not close someone else's native dialogs, undo effects, or replay the use.
An abort before invocation is cancelled without calling native use. For an active request:

```js
const snapshot = api.actions.get(requestId); // current accepted snapshot or eventual final result; null if unknown
```

Request IDs and outcomes are retained for this client session. Calling `execute` again with
the same ID returns the original promise/result, even for failed or uncertain outcomes.
After an early accepted timeout, use `get` to inspect eventual completion; do not generate a
fresh ID to retry. Simultaneous independent integration actions are rejected before invocation:
one request owns this client's global native targeting at a time. Ordinary DAS reaction dialogs
and native chained activity relaunches are not blocked.

### Fixed areas

Fixed points use the final native activity dimensions after the user's usage-dialog choices.
Supported: one ranged circle/cylinder/sphere or square/cube, and personal cone/line/cube.
Personal directional shapes aim from the native source footprint toward the supplied point.
Ranged rectangles use the supplied point as their center. Caller-provided dimensions,
arbitrary region data, and multi-template/wall/summon placement are not accepted as fixed intents.
Omit `area` to retain their ordinary native/DAS interactive placement.
There are no `area.origin`, `area.direction`, or explicit `castLevel` inputs. Convert an origin
to `area.point` for ranged shapes; convert a direction to an aim endpoint for personal shapes.
Native slot selection/scaling supplies the cast level; `spellUse.resource.level` is not applied.
Fixed regions use native placement hooks and DAS range/clear-path legality, without the
`enginePlaced` safety exemption. The normal user warning may allow a corrected placement or
an explicitly confirmed exceptional placement; the API never confirms it.

## Movement

```js
const move = await api.actions.move({
  requestId: crypto.randomUUID(), // optional; recommended for recovery
  tokenUuid: token.document.uuid,
  point: { x: 400, y: 200, elevation: 15 }, // token upper-left scene pixels; optional elevation in scene units
  level: "sceneLevelId",                   // optional level ID, not numeric elevation
  signal: abortController.signal,         // optional
  timeoutMs: 300000                       // optional
});
// Same lifecycle fields as execute, plus:
// {moved:boolean, arrived:boolean, before:{x,y,elevation,level,rotation},
//  after:{x,y,elevation,level,rotation}, movementSpent:number}
```

Horizontal intent goes through DAS `approach`: grid snapping, A*, doors, opportunity/ready
checkpoints and the real movement allowance. If its cell is reached, optional vertical intent
uses native `TokenDocument#move`, not raw document-coordinate updates. Its requested distance
is clamped to remaining movement; normal altitude/mode/legality hooks and asynchronous relaunches
are awaited. No forced option is supplied. Elevation is not a free teleport or an instruction
to fabricate flight/climbing capabilities; ordinary DAS mode handling and preferences decide
what actually happens. `after`, `moved`, and `movementSpent` reflect actual persisted token/history
state, not requested displacement. `arrived:false` can accompany a finished, partial/clamped move.
Movement abort asks the DAS walk to stop; after an early accepted return the caller must halt.
`completed` here means the movement operation settled, not that the requested destination was
reached: a no-path/grappled/stopped/exhausted refusal can return `moved:false`, `arrived:false`,
and its cause in `evidence.reason`. Check `arrived` and the actual coordinates.
Omitting `level` does not enforce level preservation: native cell pathfinding defaults to the
displayed canvas level, then the token's level. Pass the current token level ID explicitly when
preservation is intended; native stairs/altitude handling remains authoritative, and `after.level`
reports the actual result rather than restoring a previous level.

Existing APIs remain unchanged:

* `api.approach(TokenDocument, {cells:[{i,j}], level?})`:
  cells are grid row `i`, column `j` of the token's upper-left corner
  (`canvas.grid.getOffset({x,y})`).
  Returns `{arrived:boolean,reason?: "notOwner"|"noCells"|"grappled"|"noPath"|"stopped"|"exhausted"}`.
* Target approach: `{target:TokenDocument,reachCells:number,seeing:boolean}`; may return `tooHigh`.
* `api.path(token,to,{maxCost?,extra?})` returns null or `{arrives,moves,door}`.
* `api.ui.budget(combatant)` returns null outside started combat, otherwise
  `{action,bonus,reaction:boolean,attacks:{used,granted,left},restrictedActions:{haste:number},
  dashed,disengaged,dodging,ownTurn}`.
  `restrictedActions.haste` is the remaining native restricted-action pool, exactly 0 or 1,
  read from the same authoritative budget as all existing fields. It neither spends nor grants
  an action, is separate from `action`/`attacks.left`, and defaults to 0 in legacy budgets.
* `api.ui.movement(token)` returns null outside combat/without movement, otherwise
  `{spent,allowance,left,speed,units,dashed,mode,multiplier}`.
  Distance quantities are scene grid units, not always feet or pixels.

## Basic actions and off-turn uses

`await api.basics.take(actor,"dash"|"disengage"|"dodge",{cost:"action"|"bonus",
sourceTokenUuid?,requestId?})` returns boolean. Default action behavior is unchanged.
A bonus use requires a real bonus-activated activity with DAS-declared matching basic actions,
including a matching choice. It executes that activity through `actions.execute`, preserves
normal choice/resource dialogs, and lets the existing native budget handler consume the bonus
and apply Disengage/Dash/Dodge exactly once. No recognized native declaration: false, no expense.
It never trusts an external capability boolean. Already-spent/absent budget and wrong-turn
requests return false before invocation.
The action fallback does not track a request ID. Disengage now waits after the budget write for
all normally offered Sentinel windows and their chosen native attack resolutions. The windows
remain parallel and require normal user confirmation; selections/settings are unchanged.
Native bonus Disengage's usage-budget handler awaits the same checkpoint, with request correlation.
A query/use failure, missing selected-use message or native resolution-wait timeout rejects the
action fallback rather than returning true. For native bonus use, `actions.execute` captures that
failure and `basics.take` returns false; inspect `actions.get(requestId)` and halt. Effects/budget
may already exist, so do not fall back, retry or roll back merely because confirmation failed.
The existing native attack-resolution wait is twenty seconds; unresolved manual work is not
force-closed or declared complete when that limit is reached.
Bonus false can also mean an invoked activity was cancelled
or uncertain: supply `requestId` and inspect `actions.get(requestId)` before considering any fallback.

Haste has no public override flag or `cost:"haste"` input. The existing native `limitedAction`
effect opens a restricted action; eligible native weapon attacks, Dash, Disengage, Hide or
nonmagical Utilize uses consume it automatically after the ordinary action is spent. It allows
one weapon attack, not another full Multiattack, a spell or Dodge.
`ui.budget.action` does not include this restricted action; read `ui.budget(combatant).restrictedActions.haste`
for its exact remaining pool, and still use `ui.issues(activity)` to query native legality.
Remaining Haste does not grant an ordinary action or override restrictions or the turn.
The itemless `basics.take` action fallback does not supply a basic-action
classification to its preliminary check, so it cannot consume a Haste-only Dash/Disengage.

Legendary/lair uses should select their actual native activities:
legendary `activation.value` determines legendary resource cost and native/DAS once-per-turn
checks still apply; lair activation is outside ordinary action/bonus/reaction budget.
Neither requires an artificial `cost:"free"`. The native legendary metadata may be passed
as `options:{legendary:true}`. Ordinary attack activities cannot be made legendary by flags.

DAS already opens an NPC's parsed/declared Multiattack plan on its **first eligible native use**:
the action is spent once; subsequent native attacks and spell replacements must fit that plan.
Playing the parent Multiattack activity is optional and opens the budget without spending an attack;
do not play it again after the first eligible attack. No public plan-overwrite/budget-reset API is added.
If an external routine differs from DAS's native plan, the normal legality warning remains.
The plan is read from the actor's recognized Multiattack item, using a declared content plan
or parsed description. Each native request contributes item/activity/name/identifier and
applicable spell/attack-kind keys. No parseable plan or no fitting first action use means no
automatic opening. The existing general weapon-attack budget fallback remains unchanged;
the integration API does not guarantee strict validation of every externally overridden routine.
`ui.multiattack(actor)` returns `{left:string[],spent:string[],names:string[]}|null` for the
currently opened native plan (the first two arrays contain item UUIDs).

## Reaction recommendation providers

```js
const unsubscribe = api.reactions.registerRecommendationProvider({
  id: "my-integration",
  async recommend(context) {
    // Choose ONLY an ID from context.options, "none", or abstain with null/undefined.
    return context.options.length ? {optionId:context.options[0].id,reason:"optional explanation"} : null;
  }
});
unsubscribe();
```

Context: `{actor:Actor,actorUuid,sourceToken:TokenDocument|null,sourceTokenUuid,
triggerToken:TokenDocument|null,targetToken:TokenDocument|null,trigger:string,
prompt:{key,data},castLevel:number|null,options:[{id:"use0",activityUuid,activity,name,img,...}]}`.
`sourceToken` is the reacting actor's token; `triggerToken`/`targetToken` is the trigger source
when a target was supplied. Each option includes the primitive metadata of the already-offered
native option, not mutable usage/flags/effect-delete payloads. The context/options are read-only.
Precisely, `triggerToken` and `targetToken` both resolve the reaction query's `target`; this may
be an attacker, protected victim, or null, depending on the window. `sourceToken` is the reacting
actor's native default token (actor.token, otherwise first active token), not a guaranteed
unique linked-token candidate. Option `activity` is a UUID string, not an Activity document;
`activityUuid` aliases it. Optional recommendation `reason` is accepted but not displayed.

Providers run only after ownership/security and the offered-reaction setting checks, before the
normal timed dialog. Registration order wins at the first valid explicit recommendation.
Null/undefined abstains without changing defaults; `{optionId:"none"}` explicitly recommends decline.
By default only dialog defaults change; no use, payment, target, confirmation or cancel
action is automated. An integration may explicitly return `{optionId, automatic:true}`
after its own NPC automation opt-in. This skips only the choice dialog, and only for a
non-player-owned NPC on an owning GM client processing a trusted request. Player-owned
actors, non-NPCs, non-GM clients and untrusted queries still receive the normal dialog.
`{optionId:"none", automatic:true}` declines without using an activity or spending a reaction.
`api.reactions.supportsAutomaticRecommendations === true` advertises this capability.
Selection still goes through the same native activity ownership, targeting, resource,
reaction-spell gates and resolution path. Security/setting checks are repeated after
awaiting the provider. Disabled reactions are never resurrected.
Provider errors, invalid IDs and 1.5-second provider timeouts go to the DAS diagnostic;
the normal dialog retains its original defaults when no valid recommendation exists.
The existing private scenario `auto` path is unchanged and does not consult providers.

## Resolution telemetry

The existing `dnd5e-combat.resolution` observer still publishes all normal resolution fields.
Its public payload additionally has `sourceTokenUuid`, derived from the origin/carrier message's
native speaker (`Scene.<scene>.Token.<token>`), and optional `integration` correlation metadata.
`resolution.source` remains the original actor UUID; do not reinterpret it as a token UUID.
The persisted core resolution schema is unchanged. Use authoritative `sourceTokenUuid` when
distinguishing multiple linked tokens of the same actor.
`resolution.origin` and `resolution.carrier` are message IDs, not token UUIDs; origin is preferred
when present. Missing message/speaker identity yields `sourceTokenUuid:null`. The action evidence's
`speakerTokenUuid` is the requested primary token; `speakerTokens[messageId]` records actual
observed message speakers. Existing actor-based combatant lookup is unchanged: the current
combatant for that actor, otherwise its first combatant, not a new token-specific budget selector.

## Rule hooks

Neighbour modules extend the engine's rules through these hooks, registered with `Hooks.on`.
They are called on the client that judges the roll (the active GM for attacks and saves).
A homebrew condition (DAS Homebrew, a house module) uses them to act without patching the engine.

- `dnd5e-combat.preReactionAvailability(actor)`: return `false` and the creature cannot take
  Reactions (Distracted). It is checked like the `noReactions` effects of Hunger of Hadar.
- `dnd5e-combat.attackTargetRules(context)`: once per target of an attack, before the verdict.
  `context`: `{ token, actor, origin, activity, statuses, acBonus: 0, criticalOnHit: false }`.
  Add to `acBonus` (negative lowers the AC), and set `criticalOnHit = true` so that any hit is
  a Critical Hit whatever the distance (Helpless).
- `dnd5e-combat.attackModifiers(context)`: per attacker and target, when the engine sets the
  attack's Advantage or Disadvantage. `context`: `{ source, target, sourceToken, targetToken,
  activity, advantage: [], disadvantage: [] }`. Push the name of the reason (shown on the roll)
  into `advantage` or `disadvantage` (Exposed: attack rolls against it have Advantage).
- `dnd5e-combat.d20Verdict(context)`: a saving throw against an engine resolution, and every
  line of a group roll with a DC. `context`: `{ kind, actor, natural, dc, roll, ability,
  verdict: null }`, where `natural` is the kept die. Set `verdict` to `true` (success) or `false`
  (failure): the outcome changes, the die and the total do not. Left `null`, the total against
  the DC decides. A `false` verdict skips the help offered after a failed save.
- `dnd5e-combat.ammunitionHit(context)`: active GM, once per creature hit by an attack that fired
  an ammunition item, after the resolution (and after the activities of its `ammunition` content
  key). `context`: `{ ammunition, identifier, activity, actor, sourceToken, targetToken, critical,
  damaged, resolution }`. `ammunition` is the round recorded by the attack message (rebuilt by
  dnd5e when the last one was spent). Rare rounds the content key does not describe (Phoenix,
  Deathbomb Arrow) are handled here; act through Foundry's documents.
- `dnd5e-combat.ammunitionShot(context)`: active GM, once per attack that fired an ammunition item,
  hit or miss, after the `ammunitionHit` calls. `context`: `{ ammunition, identifier, activity,
  actor, sourceToken, targets: [{ token, hit, critical, damaged }], resolution }` — rounds that act
  on a miss too (Arrow of Expulsion) or after the shot (Phoenix Arrow back in its quiver).

## Special ammunition

The content key `ammunition`, set on an ammunition item (DAS Homebrew: the Special ammunition
recipe), describes what an attack fired with it adds:

```json
{ "onHit": ["activityId000000"], "ifDamaged": true, "versus": ["dragon"], "exclude": ["undead"],
  "damageType": "psychic", "noDamage": true, "advantage": "friendly", "beforeShot": "activityId000001",
  "ignoresCover": true, "longRange": true,
  "extraDamage": [{ "formula": "1d6", "damageType": "poison", "versus": ["plant"] }] }
```

- `onHit`: activities of the ammunition used against each creature hit (a save and its effects,
  healing), only if the hit dealt damage (`ifDamaged`), against `versus`, never against `exclude`.
- `damageType` turns the attack's physical damage into this type; `noDamage` cancels it.
- `advantage`: Advantage against a `friendly` or a `wounded` creature.
- `extraDamage`: dice added to the damage roll, optionally only against some creature types.
- `beforeShot`: an activity of the ammunition offered before the attack roll, while its cost is
  available (Phoenix Arrow: command word, Bonus Action). The roll waits for the choice, made in
  the drawer of `api.ui.setChoicePicker` when one is registered; the rerolled attack carries
  `config["dnd5e-combat"].beforeShot` (`true` if the activity was used).
- `ignoresCover`: the attack ignores half and three-quarters cover (`"half"`: half cover only),
  like the item key `attackIgnoresCover`; `longRange`: no Disadvantage at long range (Winged Arrow).

## Asking a choice

`api.choose(actor, { item?, prompt?, options, untimed?, seconds? })` asks the player of `actor`
(on their client; the GM if nobody answers) to pick one of `options`
(`[{ id, label, img?, cost?, hint? }]`, `cost` shown as a badge). It returns the id, or null.
A neighbouring interface replaces the window with `api.ui.setChoicePicker(fn)`, where
`fn(actor, { title, prompt, options, signal })` returns the id or null; `signal` aborts when
the window timeout passes (the first option is then taken). A failing picker falls back to the
window.

## Heroic Inspiration

When a creature with Heroic Inspiration rolls (attack, saving throw, ability check, Initiative,
damage or healing), the engine asks its player whether to spend it on a reroll.

In **DAS Core settings → Combat → Roll aids**, each answering client chooses:

- `heroicInspiration`: the default timing, retaining its existing saved value.
- `heroicAttack`, `heroicSave`, `heroicCheck` (ability, skill and tool checks),
  `heroicInitiative`, `heroicDamage`, `heroicHealing`: use that default (initial value),
  always offer, only on failure, or never. An explicit category overrides the default,
  even if the default is "Never". Unknown outcomes, including Initiative, are still
  offered in failure-only mode; damage/healing use the existing low-die test
  (at least one die at half its maximum or less).
- `heroicPresentation`: classic foreground window (default) or discreet pill above
  the token, at the bottom of the screen if no token is visible. The pill does not
  take focus when it opens; click Reroll, then choose a die if there is more than one.
  Escape, closing it, a new action/roll, or the 20-second deadline keeps the roll
  without spending Inspiration. The engine still waits for the decision before resolving
  the roll. These are presentation preferences, not changes to reroll eligibility.

- `dnd5e-combat.heroicPrompt(prompt)`: on the answering client, before the question.
  `prompt`: `{ actor, kind, failed, prompt, options }`, `kind` one of `"attack"`, `"save"`,
  `"check"`, `"initiative"`, `"damage"`, `"healing"`; `failed` is true, false or null (unknown).
  Return `false` to decline the question: the roll is kept. A house module can narrow which rolls
  are offered.
- `api.ui.setHeroicPicker(fn)`: on this client, replaces the window with
  `fn(actor, { kind, prompt, failed, options, signal })`. `options`: `[{ id, label, caption?,
  tooltip? }]`, `"keep"` first. Return the chosen id, or null to keep the roll; `signal` aborts when
  the answer is no longer awaited. A failing picker falls back to the window.
  A registered picker overrides either built-in presentation. Pass `null` to restore the
  client's selected presentation; modules need not implement their own per-category filtering
  or pill.

## Validation and limits

Focused tests cover suspended native use, child resolution/effect settling, cancellation,
uncertain null/no replay, timeout recovery, source-token pinning, native pact/speaker/options,
fixed-area dimensions/required region evidence, horizontal/vertical movement and provider
ownership/disabled-settings/manual-confirmation controls.
They run without Foundry; real interactive dialogs, cross-client GM execution, animations,
and every individual dnd5e activity subclass still need permitted live-world acceptance testing.
An untracked third-party async side effect is not certified by this API. Unknown/null use
outcomes always halt rather than promise safety or trigger retries.
Reusing an already movable zone follows normal DAS region relocation, not a new native primary
use message: it can settle successfully yet remain `accepted` and halt. Completion of initial
zone creation does not certify future entry/start-turn/end-turn damage or the zone's lifetime.
Child work lacking explicit integration metadata or native message-origin linkage cannot be
certified. A native card-only use can complete without an observed DAS resolution; this does
not promise that future manual damage/effect commands have already been executed.
