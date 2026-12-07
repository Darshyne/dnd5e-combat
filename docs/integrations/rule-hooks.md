# Public rule hooks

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
- `dnd5e-combat.criticalThresholds(request)`: set `request.high` and `request.low` before the d20 roll. Both must be integers between 1 and 20, with low below high.
- `dnd5e-combat.criticalRoll(context)`: observes a critical success or failure posted by this client. The context includes the actor, activity, message, roll, outcome and natural die result.
