import { describe, it, expect } from "vitest";
import { validateEntry } from "../module/scripts/core/content/entry.mjs";
import { sourceKeys } from "../module/scripts/core/content/source-keys.mjs";
import { SOURCE_IDENTIFIERS } from "../module/scripts/content/sources.mjs";
import { CONTENT } from "../module/scripts/content/index.mjs";

// Issue #518: Hand of Harm and Glorious Defense of Tasha's Cauldron of Everything (2014) share their names with two features of the
// Player's Handbook (2024), whose entries name activities the 2014 items do not have.

const FACTS = { "target.nearSelf": true, "target.isSelf": true, "self.seesTarget": true };
const UUID = id => `Compendium.dnd-tashas-cauldron.tcoe-character-options.Item.${id}`;
const NAMESAKES = [
  { source: "tcoemerHarmHand0", identifier: "tce-hand-of-harm", modern: "hand-of-harm", own: "8kT7HYNwBUKvLnjZ", theirs: "3LBCmLni9BQUpgcv" },
  { source: "tcoegloGloriousD", identifier: "tce-glorious-defense", modern: "glorious-defense", own: "3WTJIePN0OEsedx0", theirs: "PN4GTZbhMC6Qn20K" }
];

describe.each(NAMESAKES)("$identifier, told apart by its source", ({ source, identifier, modern, own, theirs }) => {
  it("the 2014 item is bound to its own identifier, on a sheet too", () => {
    const key = sourceKeys({ itemSource: UUID(source), itemId: "aaaaaaaaaaaaaaaa", actorId: "bbbbbbbbbbbbbbbb" }).find(k => k in SOURCE_IDENTIFIERS);
    expect(SOURCE_IDENTIFIERS[key]).toBe(identifier);
  });

  it("each printing's entry is valid and names its own activity only", () => {
    expect(validateEntry(CONTENT[identifier], { facts: FACTS })).toEqual([]);
    const text = JSON.stringify(CONTENT[identifier]), modernText = JSON.stringify(CONTENT[modern]);
    expect(text).toContain(own);
    expect(text).not.toContain(theirs);
    expect(modernText).toContain(theirs);
    expect(modernText).not.toContain(own);
  });

  it("the two printings follow the same rule: only the activity differs", () => {
    expect(JSON.parse(JSON.stringify(CONTENT[identifier]).replaceAll(own, theirs))).toEqual(JSON.parse(JSON.stringify(CONTENT[modern])));
  });
});

// Issue #518, second part: ten more 2014 features of the same module whose 2024 namesake's entry names activities or effects they do
// not have. `own`: the ids of the 2014 item its entry names; `theirs`: those of the 2024 entry. `same`: the rule is the 2024 one, id for id.
const MORE = [
  { source: "tcoemerHealingHa", identifier: "tce-hand-of-healing", modern: "hand-of-healing", own: ["oNjqo48BsqLuKOqC"], theirs: ["iDDZmeoYTIdWukLQ", "ugC7uePiAZLSL55l"] },
  { source: "tcoemerPhysician", identifier: "tce-physicians-touch", modern: "physicians-touch", own: ["KgJ2pGMUI0SKzTjI", "kxAAgx3bNpb9ecqg"], theirs: ["stWL2fvcxsh0HFw2"] },
  { source: "tcoemerUltimateM", identifier: "tce-hand-of-ultimate-mercy", modern: "hand-of-ultimate-mercy", own: ["vELdrGKeAA4UI9iE"], theirs: ["XtgmW9115BzcLiFr"] },
  { source: "tcoecloClockwork", identifier: "tce-clockwork-cavalcade", modern: "clockwork-cavalcade", own: ["5m4wEvyzxq2WsPDc", "ngeoeLSJ6NECIPdT"],
    theirs: ["hcsPW0N4FkiDoaIy", "gVIgwimuEujzofWA"], same: true },
  { source: "tcoeabeWarpingIm", identifier: "tce-warping-implosion", modern: "warping-implosion", own: ["4IrRqlJGqTBU21hY"], theirs: ["vzZYiRx2QTrcZ2gY"] },
  { source: "tcoeabeRevelatio", identifier: "tce-revelation-in-flesh", modern: "revelation-in-flesh", own: ["m0d0L4SFPSGME5AA"], theirs: ["CxuVthyUWdT2ARMn"] },
  { source: "tcoestaCosmicOme", identifier: "tce-cosmic-omen", modern: "cosmic-omen", own: ["PyO9oVSAfunorP8B"], theirs: ["RUVw6UxNL4FIdDrJ", "nu3AqVu9lyqeFwr3"] },
  { source: "tcoerogSteadyAim", identifier: "tce-steady-aim", modern: "steady-aim", own: ["Mk1YukkTELvELr1e"], theirs: ["VGVYnecMRcu0f5Sq"] },
  { source: "tcoeranNaturesVe", identifier: "tce-natures-veil", modern: "natures-veil", own: ["Vj8Gay17nvrQmE7I"], theirs: ["NOSQczI2MCQ5Ha8F"] },
  { source: "tcoeFeatSlasher0", identifier: "tce-slasher", modern: "slasher", own: ["a61zLBFmFr4h8D6O"], theirs: ["JX3Krr0wbWihJ1RP"], same: true }
];
const MORE_FACTS = { "source.nearSelf": true, "self.seesSource": true, "activity.id": true, "source.hasEffect": true };

describe.each(MORE)("$identifier, told apart by its source", ({ source, identifier, modern, own, theirs, same }) => {
  it("the 2014 item is bound to its own identifier, on a sheet too", () => {
    const key = sourceKeys({ itemSource: UUID(source), itemId: "aaaaaaaaaaaaaaaa", actorId: "bbbbbbbbbbbbbbbb" }).find(k => k in SOURCE_IDENTIFIERS);
    expect(SOURCE_IDENTIFIERS[key]).toBe(identifier);
  });

  it("each printing's entry is valid and names its own ids only", () => {
    expect(validateEntry(CONTENT[identifier], { facts: MORE_FACTS })).toEqual([]);
    const text = JSON.stringify(CONTENT[identifier]), modernText = JSON.stringify(CONTENT[modern]);
    for ( const id of own ) { expect(text).toContain(id); expect(modernText).not.toContain(id); }
    for ( const id of theirs ) { expect(modernText).toContain(id); expect(text).not.toContain(id); }
  });

  it.runIf(same)("the two printings follow the same rule: only the ids differ", () => {
    const renamed = own.reduce((t, id, i) => t.replaceAll(id, theirs[i]), JSON.stringify(CONTENT[identifier]));
    expect(JSON.parse(renamed)).toEqual(JSON.parse(JSON.stringify(CONTENT[modern])));
  });
});

describe("the 2014 rules that differ from the 2024 ones (issue #518, second part)", () => {
  it("Nature's Veil ends at the start of the ranger's next turn, the 2024 one at its end", () => {
    expect(CONTENT["tce-natures-veil"].effectEnds).toEqual({ Vj8Gay17nvrQmE7I: "casterTurnStart" });
    expect(Object.values(CONTENT["natures-veil"].effectEnds)).toEqual(["casterTurnEnd"]);
  });

  it("Physician's Touch: the Poisoned condition of Hand of Harm lasts until the end of the monk's next turn", () => {
    expect(CONTENT["tce-physicians-touch"].effectEnds).toEqual({ kxAAgx3bNpb9ecqg: "casterTurnEnd" });
  });

  it("Hand of Ultimate Mercy costs 5 ki points, only where the data still takes 1", () => {
    const [fix] = CONTENT["tce-hand-of-ultimate-mercy"].dataFixes;
    expect(fix.from.map(t => t.value)).toEqual(["1"]);
    expect(fix.value.map(t => t.value)).toEqual(["5"]);
    expect(fix.value[0].target).toBe(fix.from[0].target);
  });

  it("Cosmic Omen spends one use, only where the data spends none", () => {
    expect(CONTENT["tce-cosmic-omen"].dataFixes).toEqual([{ path: "system.activities.PyO9oVSAfunorP8B.consumption.targets", from: [], value: [{ type: "itemUses", value: "1" }] }]);
  });

  it("Steady Aim: the Advantage rides the item's own effect, without a trace", () => {
    expect(CONTENT["tce-steady-aim"].trace).toBeUndefined();
    expect(CONTENT["tce-steady-aim"].triggers[0].if).toEqual({ "source.hasEffect": "tce-steady-aim" });
  });

  it("Revelation in Flesh: the Flying effect gets the walking speed, added and not replaced (the 2014 effect carries no change)", () => {
    expect(CONTENT["tce-revelation-in-flesh"].effectChanges.m0d0L4SFPSGME5AA).toEqual([{ key: "system.attributes.movement.fly", type: "upgrade", value: "@walk" }]);
  });
});
