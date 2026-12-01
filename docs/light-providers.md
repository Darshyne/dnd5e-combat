# Carried light providers

Listen to `dnd5e-combat.lightProviders` before Foundry's `setup` hook. Its argument is `api.lights`. Call
`registerProvider({ id, label, read, execute, actions? })` on each client. The returned function unregisters
the provider. The world setting **Carried light provider** chooses the provider for newly lit items.
**Automatic** uses DAS Lumière when it registers and the native Core provider otherwise.

- `read(item)` synchronously returns `null` for unsupported items, or
  `{ uuid, name, img, lit, left, full, fuel, hood, effect }`. The two durations are seconds or `null`.
  `hood` is true when lowered, false when raised and null if absent. `effect` is the UUID of an associated
  active effect when the provider uses one.
- `execute(item, action, { token, privateName })` returns `{ changed, lit?, left?, reason? }`. Actions are
  `on`, `off`, `raise` and `lower`. For an off action with `privateName: true`, keep any feedback generic.
  When the original token is hidden, any emitted feedback must stay on the GM side.
- `actions(item, state)` optionally limits the available actions. Core verifies current ownership and
  availability again before invoking the chosen provider. An item lit through a third-party provider
  continues to use that provider until extinguished.
- Consumers can read sources with `api.lights.item(item)` or `api.lights.list(actor)`, list the available
  actions with `api.lights.actions(item)` and run one through `api.lights.execute(item, action, { token })`.
  The existing `api.ui` light methods use the same provider.
