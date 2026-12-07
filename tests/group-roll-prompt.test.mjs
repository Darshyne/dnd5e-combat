import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";

vi.mock("../module/scripts/adapter/dialogs.mjs", () => ({
  inLine: { after: fn => fn() }, closeRollDialogAfter: () => () => {}
}));
vi.mock("../module/scripts/adapter/awaiting.mjs", () => ({ markAwaiting: () => () => {} }));
vi.mock("../module/scripts/runtime/heroic.mjs", () => ({ offerHeroicD20: vi.fn() }));
vi.mock("../module/scripts/runtime/skill-aid.mjs", () => ({ requestSkillAid: vi.fn() }));
vi.mock("../module/scripts/runtime/levels.mjs", () => ({ levelAtLeast: () => false }));
vi.mock("../module/scripts/runtime/router.mjs", () => ({ route: vi.fn() }));
vi.mock("../module/scripts/adapter/group-roll.mjs", () => ({
  GROUP_FLAG: "groupRoll", GROUP_HANDLER: "groupRoll", CLOSED_FLAG: "closed",
  isClosed: () => false, requestOf: message => message.request, viewOf: vi.fn(), canRoll: () => true,
  testTitle: request => request.key, keyLabel: request => request.key, systemModeOf: () => ({}),
  abilityOf: request => request.ability ?? (request.key === "ath" ? "str" : "dex"),
  breakdownOf: (_actor, request) => [
    { kind: "ability", value: 2 },
    { kind: "proficiency", value: request.key === "ath" ? 6 : 1, multiplier: request.key === "ath" ? 2 : 0.5 }
  ],
  rollMethodOf: actor => actor.roll,
  rollArguments: request => [{ key: request.key }, {}]
}));

import { promptGroupRoll } from "../module/scripts/runtime/group-roll.mjs";

let actor, message, wait, received;
beforeEach(() => {
  actor = { uuid: "Actor.hero", name: "Hero", roll: vi.fn().mockResolvedValue([{}]) };
  message = { id: "request", request: { type: "skill", key: "ath",
    choices: [{ type: "skill", key: "ath" }, { type: "skill", key: "acr" }] }, system: { targets: [] } };
  wait = vi.fn();
  received = [];
  vi.stubGlobal("game", { user: { isGM: false }, settings: { get: () => 0 },
    messages: { get: () => message, contents: [] }, i18n: { localize: key => key, format: key => key } });
  vi.stubGlobal("foundry", { applications: { api: { DialogV2: { wait } } }, utils: { escapeHTML: String } });
  vi.stubGlobal("CONFIG", { DND5E: { proficiencyLevels: { 2: "Expertise", 0.5: "Half" },
    abilities: { str: { label: "Strength" }, dex: { label: "Dexterity" } } } });
  vi.stubGlobal("ChatMessage", class {});
  vi.stubGlobal("Hooks", { callAll: (_hook, prompt) => {
    received.push(prompt);
    prompt.result = Promise.all([prompt.roll(), prompt.roll()]);
  } });
});
afterEach(() => vi.unstubAllGlobals());

describe("requested roll choices", () => {
  it("waits for one button choice, shares duplicate prompts and rolls only once", async () => {
    let choose;
    wait.mockImplementation(() => new Promise(resolve => { choose = resolve; }));
    const first = promptGroupRoll(message, actor);
    const second = promptGroupRoll(message, actor);
    await vi.waitFor(() => expect(wait).toHaveBeenCalledOnce());
    expect(actor.roll).not.toHaveBeenCalled();
    expect(received).toHaveLength(0);
    const dialog = wait.mock.calls[0][0];
    expect(dialog.content).not.toContain("<select");
    expect(dialog.buttons[0].label).toBe("ath (Strength)");
    expect(dialog.buttons[1].label).toBe("acr (Dexterity)");
    const buttons = dialog.buttons.map(() => ({
      children: [], replaceChildren(...children) { this.children = children; }, append(child) { this.children.push(child); }
    }));
    dialog.render(null, { element: {
      ownerDocument: { createElement: tag => ({ tag, textContent: "" }) },
      querySelector: selector => buttons[Number(selector.match(/"(\d+)"/)[1])]
    } });
    expect(buttons[0].children).toEqual([
      { tag: "span", textContent: "ath (Strength)" }, { tag: "strong", textContent: "+8" },
      { tag: "small", textContent: "Expertise" }
    ]);
    expect(buttons[1].children.at(-1)).toEqual({ tag: "small", textContent: "Half" });
    choose(dialog.buttons[1].callback());
    expect(await Promise.all([first, second])).toEqual(["rolled", "rolled"]);
    expect(actor.roll).toHaveBeenCalledOnce();
    expect(actor.roll.mock.calls[0][0].key).toBe("acr");
    expect(received[0].request.choices).toBeUndefined();
  });

  it("does not roll or open the roll window when the choice is cancelled", async () => {
    wait.mockResolvedValue(null);
    expect(await promptGroupRoll(message, actor)).toBe("cancelled");
    expect(actor.roll).not.toHaveBeenCalled();
    expect(received).toHaveLength(0);
  });
});
