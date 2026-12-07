# Heroic Inspiration preferences and extensions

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
