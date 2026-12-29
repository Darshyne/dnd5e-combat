import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { timedWait } from "../module/scripts/adapter/table/dialogs.mjs";
import { chooseEscapeSkill } from "../module/scripts/runtime/attack/grapple.mjs";

vi.mock("../module/scripts/adapter/table/dialogs.mjs", async importOriginal => ({
  ...await importOriginal(),
  timedWait: vi.fn()
}));

describe("Grapple escape skill choice", () => {
  const actor = { name: "Escaping creature", system: { skills: { ath: { total: -1 }, acr: { total: 3 } } } };
  const game = {
    user: { isGM: false },
    settings: { get: vi.fn() },
    i18n: { localize: label => label, format: (key, data) => `${key} ${Object.values(data).join(" ")}` }
  };

  beforeEach(() => {
    vi.resetAllMocks();
    game.user.isGM = false;
    game.settings.get.mockReturnValue("best");
    vi.stubGlobal("game", game);
    vi.stubGlobal("CONFIG", { DND5E: { skills: { ath: { label: "Athletics" }, acr: { label: "Acrobatics" } } } });
  });

  afterEach(() => vi.unstubAllGlobals());

  it("lets a player pick the lower bonus even when the GM setting is automatic", async () => {
    timedWait.mockResolvedValue("ath");
    expect(await chooseEscapeSkill(actor, 15)).toBe("ath");
    expect(timedWait).toHaveBeenCalledWith(expect.objectContaining({
      content: expect.stringContaining("15"),
      buttons: [
        { action: "ath", label: "Athletics (-1)", default: false },
        { action: "acr", label: "Acrobatics (+3)", default: true }
      ]
    }), expect.objectContaining({ fallback: "acr" }));
  });

  it("uses the best skill on timeout or close", async () => {
    timedWait.mockImplementationOnce((_, { fallback }) => Promise.resolve(fallback)).mockResolvedValueOnce(null);
    expect(await chooseEscapeSkill(actor, 15)).toBe("acr");
    expect(await chooseEscapeSkill(actor, 15)).toBe("acr");
  });

  it("keeps Athletics as the automatic tie-breaker for a GM-controlled creature", async () => {
    game.user.isGM = true;
    const tied = { ...actor, system: { skills: { ath: { total: 3 }, acr: { total: 3 } } } };
    expect(await chooseEscapeSkill(tied, 15)).toBe("ath");
    expect(timedWait).not.toHaveBeenCalled();
  });

  it("opens the same choice on the GM client when configured to ask", async () => {
    game.user.isGM = true;
    game.settings.get.mockReturnValue("ask");
    timedWait.mockResolvedValue("ath");
    expect(await chooseEscapeSkill(actor, 15)).toBe("ath");
    expect(timedWait).toHaveBeenCalledOnce();
  });
});
