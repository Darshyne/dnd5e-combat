import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";

const actor = { uuid: "Actor.archer", name: "Archer" };
const options = [{ id: "plain", label: "Plain shot" }, { id: "phoenixCommand00", label: "Command word", cost: "bonus" }];

beforeEach(() => {
  globalThis.fromUuid = async () => actor;
  globalThis.game ??= {};
  game.i18n = { format: (k, d) => `${k}:${d.item}`, localize: k => k };
});

const { setChoicePicker, handleChoiceQuery } = await import("../module/scripts/adapter/choices.mjs");

afterEach(() => { setChoicePicker(null); vi.restoreAllMocks(); });

describe("choice picker (api.ui.setChoicePicker)", () => {
  it("a drawer question goes to the registered picker", async () => {
    const picker = vi.fn(async () => "phoenixCommand00");
    expect(setChoicePicker(picker)).toBe(true);
    await expect(handleChoiceQuery({ actor: actor.uuid, item: "Phoenix", prompt: "Before", options, untimed: true, drawer: true }))
      .resolves.toEqual({ id: "phoenixCommand00" });
    expect(picker).toHaveBeenCalledWith(actor, expect.objectContaining({ prompt: "Before", options }));
  });

  it("cancel or unknown id: null", async () => {
    setChoicePicker(async () => null);
    await expect(handleChoiceQuery({ actor: actor.uuid, item: "Phoenix", options, untimed: true, drawer: true })).resolves.toBeNull();
    setChoicePicker(async () => "other");
    await expect(handleChoiceQuery({ actor: actor.uuid, item: "Phoenix", options, untimed: true, drawer: true })).resolves.toBeNull();
  });

  it("timeout elapsed: the first option, and the picker is warned", async () => {
    vi.useFakeTimers();
    let signal = null;
    setChoicePicker((a, o) => { signal = o.signal; return new Promise(() => {}); });
    const pending = handleChoiceQuery({ actor: actor.uuid, item: "Phoenix", options, seconds: 5, drawer: true });
    await vi.advanceTimersByTimeAsync(5000);
    await expect(pending).resolves.toEqual({ id: "plain" });
    expect(signal.aborted).toBe(true);
    vi.useRealTimers();
  });
});
