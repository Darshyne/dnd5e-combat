import { describe, it, expect, vi, afterEach } from "vitest";

const { setDamageTypePicker, hasDamageTypePicker, pickDamageType } = await import("../module/scripts/adapter/damage-type-picker.mjs");

const orb = { item: { name: "Orbe chromatique" } };
const types = ["acid", "cold", "fire"];

afterEach(() => { setDamageTypePicker(null); vi.useRealTimers(); });

describe("damage type picker (api.ui.setDamageTypePicker)", () => {
  it("nothing registered: the engine dialog", async () => {
    expect(hasDamageTypePicker()).toBe(false);
    await expect(pickDamageType(orb, types)).resolves.toBeUndefined();
  });

  it("returns the chosen type, with types and the first as default", async () => {
    const picker = vi.fn(async () => "fire");
    setDamageTypePicker(picker);
    await expect(pickDamageType(orb, types)).resolves.toBe("fire");
    expect(picker).toHaveBeenCalledWith(orb, expect.objectContaining({ types, fallback: "acid" }));
  });

  it("cancel or unknown type: null (the first)", async () => {
    setDamageTypePicker(async () => null);
    await expect(pickDamageType(orb, types)).resolves.toBeNull();
    setDamageTypePicker(async () => "psychic");
    await expect(pickDamageType(orb, types)).resolves.toBeNull();
  });

  it("timeout elapsed: null, and the picker is warned", async () => {
    vi.useFakeTimers();
    let signal = null;
    setDamageTypePicker((a, o) => { signal = o.signal; return new Promise(() => {}); });
    const pending = pickDamageType(orb, types, { seconds: 5 });
    await vi.advanceTimersByTimeAsync(5000);
    await expect(pending).resolves.toBeNull();
    expect(signal.aborted).toBe(true);
  });

  it("a picker error returns control to the dialog", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    setDamageTypePicker(async () => { throw new Error("boom"); });
    await expect(pickDamageType(orb, types)).resolves.toBeUndefined();
  });

  it("at use (cancellable): cancel returns false and the timeout stays null", async () => {
    setDamageTypePicker(async () => null);
    await expect(pickDamageType(orb, types, { cancellable: true })).resolves.toBe(false);
    vi.useFakeTimers();
    setDamageTypePicker(() => new Promise(() => {}));
    const pending = pickDamageType(orb, types, { seconds: 5, cancellable: true });
    await vi.advanceTimersByTimeAsync(5000);
    await expect(pending).resolves.toBeNull();
  });
});
