# Special ammunition for Homebrew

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

## Resolution hooks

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
