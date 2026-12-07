import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ planPath: vi.fn(), previewPath: vi.fn(), showAttackLine: vi.fn() }));
vi.mock("../module/scripts/adapter/movement.mjs", async original => ({
  ...(await original()), cellUnder: (_token, { x }) => ({ i: 0, j: x }),
  planPath: state.planPath, previewPath: state.previewPath
}));
vi.mock("../module/scripts/runtime/actions.mjs", async original => ({
  ...(await original()), currentTeleport: () => null, hostileTo: () => true,
  basicAttack: () => ({ activity: { type: "attack" } }), approaches: () => true,
  contactAction: () => false, contactRefusal: () => null, planeRefusal: () => null,
  reachCells: () => ({ normal: 1, long: 1 }), gapCells: () => 3,
  tooHighFor: () => false, movementCap: () => 30, rangedApproachPlan: () => null
}));
vi.mock("../module/scripts/ui/attack-line.mjs", async original => ({
  ...(await original()), showAttackLine: state.showAttackLine
}));
vi.mock("../module/scripts/ui/hitchance.mjs", async original => ({
  ...(await original()), showHitChance: vi.fn(), hideHitChance: vi.fn()
}));
vi.mock("../module/scripts/ui/pointer.mjs", async original => ({
  ...(await original()), setReticleRefused: vi.fn(), targetTypeRefusal: () => null
}));

let onPointerMove, clearPreview;
beforeAll(async () => {
  const same = fn => fn;
  vi.stubGlobal("foundry", { utils: { debounce: same, throttle: same } });
  ({ onPointerMove, clearPreview } = await import("../module/scripts/ui/pointer-mouse.mjs"));
});
afterEach(() => {
  clearPreview();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("movement preview while targeting", () => {
  it("draws the token's path and the attack line, using the preview setting for the current context", () => {
    const token = { id: "attacker", isOwner: true, object: {} };
    const target = { id: "target" };
    const board = {};
    const combat = { started: true };
    const settings = { clickToAttack: "always", pathPreview: true, pathPreviewOutOfCombat: false };
    vi.stubGlobal("game", { combat, user: { isGM: false }, settings: { get: (_ns, key) => settings[key] } });
    vi.stubGlobal("canvas", { ready: true, app: { view: board }, canvasCoordinatesFromClient: p => p,
      tokens: { active: true, controlled: [{ document: token }], hover: { document: target } } });
    vi.stubGlobal("ui", {});
    vi.stubGlobal("document", { body: { dataset: {} } });
    const plan = { arrives: true, waypoints: [{ x: 5, y: 0 }] };
    state.planPath.mockReturnValue(plan);

    onPointerMove({ target: board, clientX: 1 });
    expect(state.previewPath).toHaveBeenLastCalledWith(token, plan);
    expect(state.showAttackLine).toHaveBeenLastCalledWith(token, target, expect.anything(),
      expect.objectContaining({ posA: expect.objectContaining({ x: 5 }) }));

    combat.started = false;
    onPointerMove({ target: board, clientX: 2 });
    expect(state.previewPath).toHaveBeenLastCalledWith(token, null);
    expect(state.showAttackLine).toHaveBeenCalledTimes(2);

    settings.pathPreviewOutOfCombat = true;
    onPointerMove({ target: board, clientX: 3 });
    expect(state.previewPath).toHaveBeenLastCalledWith(token, plan);
  });
});
