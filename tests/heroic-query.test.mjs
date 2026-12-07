import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../module/scripts/adapter/choices.mjs", () => ({ handleChoiceQuery: vi.fn(async () => ({ id: "keep" })) }));
vi.mock("../module/scripts/adapter/concentration.mjs", () => ({ rollerFor: vi.fn(() => "player") }));
vi.mock("../module/scripts/adapter/player-wait.mjs", () => ({ queryPlayer: vi.fn(), waitLabel: () => "Heroic" }));
vi.mock("../module/scripts/runtime/router.mjs", () => ({ route: vi.fn() }));
vi.mock("../module/scripts/runtime/shared.mjs", () => ({ loc: key => key, log: vi.fn(), notice: vi.fn(), tokenOfActor: vi.fn(), waitForDice: vi.fn() }));

import { handleChoiceQuery } from "../module/scripts/adapter/choices.mjs";
import { queryPlayer } from "../module/scripts/adapter/player-wait.mjs";
import { handleHeroicQuery, askHeroic, setHeroicPicker, setHeroicPill } from "../module/scripts/adapter/heroic.mjs";
import { registerHeroic } from "../module/scripts/runtime/heroic.mjs";
import { SETTINGS_TABS, placeSettings, groupSettings } from "../module/scripts/core/settings-layout.mjs";

const actor = { uuid: "Actor.hero", name: "Hero" };
const payload = { actor: actor.uuid, kind: "attack", failed: true, options: [{ id: "keep", label: "Keep" }, { id: "0", label: "3" }] };
let settings;

beforeEach(() => {
  vi.clearAllMocks();
  settings = new Map([["heroicInspiration", "on"], ["heroicPresentation", "window"]]);
  vi.stubGlobal("game", { settings: {
    get: (namespace, key) => settings.get(key),
    register: (namespace, key, config) => {
      if ( !settings.has(key) ) settings.set(key, config.default);
    }
  }, user: { id: "gm" }, users: new Map([["player", { id: "player" }]]), i18n: { localize: key => key } });
  vi.stubGlobal("Hooks", { call: vi.fn(() => true) });
  vi.stubGlobal("CONFIG", { queries: {} });
  vi.stubGlobal("fromUuidSync", vi.fn(() => actor));
});

afterEach(() => {
  setHeroicPicker(null);
  setHeroicPill(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("Heroic Inspiration client preferences", () => {
  it("exposes the registered preferences in the player-accessible Combat roll-aids group", () => {
    const configs = new Map();
    vi.spyOn(game.settings, "register").mockImplementation((namespace, key, config) => configs.set(key, config));
    registerHeroic();
    const keys = [...configs.keys()];
    const combat = placeSettings(keys).find(tab => tab.id === "combat");
    const group = groupSettings(combat.keys, SETTINGS_TABS.find(tab => tab.id === "combat").groups).find(g => g.id === "rollAids");
    expect(group.keys).toEqual(expect.arrayContaining(keys));
    for ( const key of keys ) expect(configs.get(key)).toMatchObject({ scope: "client", config: true });
  });

  it("keeps the existing default timing and classic window for inherited categories", async () => {
    settings.set("heroicInspiration", "failure");
    registerHeroic();
    await expect(handleHeroicQuery({ ...payload, failed: false })).resolves.toEqual({ id: "skip" });
    expect(handleChoiceQuery).not.toHaveBeenCalled();
    await expect(handleHeroicQuery(payload)).resolves.toEqual({ id: "keep" });
    expect(handleChoiceQuery).toHaveBeenCalledWith(expect.objectContaining({ front: true, tiles: true }));
  });

  it.each(["attack", "save", "check", "initiative", "damage", "healing"])("filters %s independently of the default", async kind => {
    const key = `heroic${kind[0].toUpperCase()}${kind.slice(1)}`;
    settings.set(key, "off");
    await expect(handleHeroicQuery({ ...payload, kind })).resolves.toEqual({ id: "skip" });
    expect(Hooks.call).not.toHaveBeenCalled();
    settings.set("heroicInspiration", "off");
    settings.set(key, "failure");
    await expect(handleHeroicQuery({ ...payload, kind, failed: false })).resolves.toEqual({ id: "skip" });
    await expect(handleHeroicQuery({ ...payload, kind, failed: null })).resolves.toEqual({ id: "keep" });
    await expect(handleHeroicQuery({ ...payload, kind, failed: true })).resolves.toEqual({ id: "keep" });
    settings.set(key, "on");
    await expect(handleHeroicQuery({ ...payload, kind, failed: false })).resolves.toEqual({ id: "keep" });
  });

  it("uses the default for unknown categories and routes remote offers to the player's client", async () => {
    settings.set("heroicInspiration", "off");
    await expect(handleHeroicQuery({ ...payload, kind: "future" })).resolves.toEqual({ id: "skip" });
    queryPlayer.mockResolvedValue({ id: "0" });
    await expect(askHeroic(actor, payload)).resolves.toEqual({ id: "0" });
    expect(queryPlayer).toHaveBeenCalledWith({ id: "player" }, "dnd5e-combat.heroic", payload, expect.any(Object));
    expect(handleChoiceQuery).not.toHaveBeenCalled();
  });

  it("honours extension vetoes before either presentation", async () => {
    settings.set("heroicPresentation", "pill");
    const pill = vi.fn();
    setHeroicPill(pill);
    Hooks.call.mockReturnValue(false);
    await expect(handleHeroicQuery(payload)).resolves.toEqual({ id: "skip" });
    expect(pill).not.toHaveBeenCalled();
    expect(handleChoiceQuery).not.toHaveBeenCalled();
  });

  it("uses the pill only when selected, and restores it when an extension picker unregisters", async () => {
    const pill = vi.fn(async () => "0");
    const picker = vi.fn(async () => null);
    setHeroicPill(pill);
    await expect(handleHeroicQuery(payload)).resolves.toEqual({ id: "keep" });
    expect(pill).not.toHaveBeenCalled();
    settings.set("heroicPresentation", "pill");
    await expect(handleHeroicQuery(payload)).resolves.toEqual({ id: "0" });
    setHeroicPicker(picker);
    await expect(handleHeroicQuery(payload)).resolves.toBeNull();
    expect(pill).toHaveBeenCalledTimes(1);
    setHeroicPicker(null);
    await expect(handleHeroicQuery(payload)).resolves.toEqual({ id: "0" });
    expect(pill).toHaveBeenCalledTimes(2);
  });

  it("times out without a reroll and aborts the picker to release its UI", async () => {
    vi.useFakeTimers();
    let signal;
    setHeroicPicker((actor, context) => {
      signal = context.signal;
      return new Promise(() => {});
    });
    const pending = handleHeroicQuery(payload);
    await vi.advanceTimersByTimeAsync(20000);
    await expect(pending).resolves.toBeNull();
    expect(signal.aborted).toBe(true);
    expect(handleChoiceQuery).not.toHaveBeenCalled();
  });

  it("reports picker errors and falls back to the classic window", async () => {
    const error = new Error("picker failure");
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    setHeroicPicker(() => { throw error; });
    await expect(handleHeroicQuery(payload)).resolves.toEqual({ id: "keep" });
    expect(logged).toHaveBeenCalledWith(expect.stringContaining("picker failed"), error);
  });
});
