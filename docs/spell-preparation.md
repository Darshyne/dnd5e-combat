# Long-rest spell preparation

DAS Core uses the dnd5e 2024 rules by default. Clerics, Druids and Wizards may change any of their prepared spells. Paladins and Rangers may replace one spell. Each participating class uses its own preparation cap and spell-slot progression from dnd5e. The 2024 rules selection in dnd5e controls whether DAS offers the dialog.

The GM's **Long Rest spell preparation source** setting defaults to the Compendium. After confirming that they want to make changes, players use the native dnd5e browser, locked to the class list and levels 1 through that class's highest available spell slot. DAS preselects current spells it can match. Saving replaces only that class's eligible, unlocked spells. Other classes' spells, cantrips and spells granted by other sources are not replaced. For Wizards, the browser is restricted to their existing spellbook and saving only changes preparation. If the browser cannot show their full spellbook, DAS uses the sheet picker instead. Changing the world setting to **Character sheet** uses the sheet picker by default.

The GM can override which spells a class prepares on the class item's sheet: **Class spell list** (`mode: "list"`) or **Learned spells** (`mode: "known"`). These are independent of the world's choice of picker. A custom class can opt in by selecting either mode. The class may also specify a registered dnd5e spell list identifier (such as `class:paladin`) and a maximum spell level from 0 to 9, where 0 allows no leveled spells. The class item stores these choices in `flags.dnd5e-combat.spellPreparationOptions`. The Actor can override individual options with the same flag as a map by class ID, for example `{ "paladin": { "maxLevel": 3 } }`.

The character sheet's header menu also offers **Prepare the spell list** to its owner. This opens the same picker without triggering a rest. The spell's right-click menu offers **Always Prepare** to lock a spell, or lets you unlock it and restore its previous state. Locked spells and spells that are already always prepared do not use a preparation slot and are never removed by this feature.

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
