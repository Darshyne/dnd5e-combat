# Long-rest spell preparation

DAS Core uses the dnd5e 2024 rules by default. Clerics, Druids and Wizards may change any of their prepared spells. Paladins and Rangers may replace one spell. Each participating class uses its own preparation cap and spell-slot progression from dnd5e. The 2024 rules selection in dnd5e controls whether DAS offers the dialog.

To change the default for a character, put a map of class identifiers to limits in an owned Item’s `flags.dnd5e-combat.spellPreparationLimits`. This works for imported class, subclass, feat and equipment Items. You can also put the flag directly on the Actor. For example, the following flag allows a Paladin to replace up to two spells and allows an Artificer with a native spellcasting progression and preparation cap to change any of their prepared spells.

```json
{
  "flags": {
    "dnd5e-combat": {
      "spellPreparationLimits": {
        "paladin": 2,
        "artificer": "any"
      }
    }
  }
}
```

A positive integer permits that many one-for-one replacements. Use `"any"` to allow changes up to the class’s preparation cap, or `0` to skip the class. Identify classes by their dnd5e identifier, such as `paladin`. DAS applies class Items first, subclass Items next and all other owned Items last. Within each group, conflicts are resolved in Item ID order, with the last value applied taking precedence. The Actor flag takes precedence over its Items.

Modules can use a synchronous hook for conditional overrides. It runs on the client resolving the rest or the dialog, after the Item and Actor flags have been read. The map is rebuilt whenever DAS reads the preparation options, including before saving.

```js
Hooks.on("dnd5e-combat.spellPreparationLimits", (actor, limits) => {
  if (actor.getFlag("my-content", "training")) limits.set("paladin", 3);
});
```
