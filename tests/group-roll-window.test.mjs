import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";

vi.mock("../module/scripts/runtime/group-roll.mjs", () => ({ requestGroupRoll: vi.fn() }));
vi.mock("../module/scripts/adapter/group-roll.mjs", () => ({
  requestOf: vi.fn(), viewOf: vi.fn(), toolLabel: key => key, testTitle: request => request.key
}));
vi.mock("../module/scripts/ui/group-roll-tracker.mjs", () => ({ openTracker: vi.fn() }));
vi.mock("../module/scripts/ui/success-at-cost.mjs", () => ({ decorateGroupCard: vi.fn() }));
vi.mock("../module/scripts/runtime/router.mjs", () => ({ route: vi.fn() }));
import { openGroupRoll } from "../module/scripts/ui/group-roll.mjs";
import { requestGroupRoll } from "../module/scripts/runtime/group-roll.mjs";

const user = { id: "online", name: "Online", active: true };
const offline = { id: "offline", name: "Offline", active: false };
const actor = (id, owner) => ({ id, uuid: `Actor.${id}`, name: id, img: "", type: "character",
  system: { abilities: {} }, testUserPermission: u => u.id === owner });
const form = () => ({
  elements: Object.fromEntries(["showCard", "blind", "label", "dc", "criterion", "merge", "reroll", "showDc", "bonus", "group"]
    .map(key => [key, { checked: false, value: "" }])),
  querySelector: () => null
});
beforeEach(() => {
  vi.stubGlobal("Actor", class {});
  vi.stubGlobal("game", { user: { isGM: true }, users: [user, offline],
    actors: [actor("one", user.id), actor("two", user.id), actor("absent", offline.id)],
    i18n: { lang: "en", localize: key => key, format: key => key } });
  vi.stubGlobal("canvas", { tokens: { placeables: [], controlled: [] } });
  vi.stubGlobal("CONFIG", { DND5E: { skills: {}, abilities: {}, tools: {} } });
  vi.stubGlobal("foundry", { utils: { escapeHTML: String }, applications: { instances: new Map(), api: {
    ApplicationV2: class { render = vi.fn(); close = vi.fn(); }
  } } });
  requestGroupRoll.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

describe("GM requested-roll window", () => {
  it("lists offline and off-scene PCs, and selects all PCs of connected owners", async () => {
    const app = openGroupRoll();
    const html = await app._renderHTML();
    for ( const id of ["one", "two", "absent"] ) expect(html).toContain(`data-uuid="Actor.${id}"`);
    expect(html).toContain('data-pick="online"');
    app.element = { querySelector: () => form() };
    app.constructor.DEFAULT_OPTIONS.actions.pick.call(app, {}, { dataset: { pick: "online" } });
    expect([...app.chosen]).toEqual(["Actor.one", "Actor.two"]);
    app.constructor.DEFAULT_OPTIONS.actions.pick.call(app, {}, { dataset: { pick: "pcs" } });
    expect([...app.chosen]).toEqual(["Actor.one", "Actor.two", "Actor.absent"]);
  });

  it("keeps the scroll and does not rerender after selecting a roll", () => {
    const app = openGroupRoll();
    const f = form(), handlers = {};
    const list = { dataset: { list: "rolls" }, scrollTop: 340 };
    const controls = { textContent: "", disabled: false };
    f.querySelectorAll = () => [list];
    f.querySelector = selector => selector.startsWith("[data-action") ? controls : null;
    f.addEventListener = (name, fn) => { handlers[name] = fn; };
    const content = { scrollTop: 45, querySelectorAll: () => [list], querySelector: () => f };
    Object.defineProperty(content, "innerHTML", { set() { list.scrollTop = 0; content.scrollTop = 0; } });
    // This fake form has no search inputs.
    f.querySelectorAll = selector => selector === "[data-filter]" ? [] : [list];
    app._replaceHTML("", content);
    app.render.mockClear();
    handlers.change({ target: { name: "test", dataset: { type: "skill" }, value: "ath", checked: true } });
    expect(app.render).not.toHaveBeenCalled();
    expect(list.scrollTop).toBe(340);
    expect(content.scrollTop).toBe(45);
  });

  it("does not submit a second request while the first is pending", async () => {
    const app = openGroupRoll();
    app.chosen.add("Actor.one");
    app.element = { querySelector: () => form() };
    let finish;
    requestGroupRoll.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const send = app.constructor.DEFAULT_OPTIONS.actions.send;
    const first = send.call(app);
    await send.call(app);
    expect(requestGroupRoll).toHaveBeenCalledOnce();
    finish();
    await first;
  });
});
