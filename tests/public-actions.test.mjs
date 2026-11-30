import { describe, it, expect, vi } from "vitest";
import {
  executeTracked, trackedNativeUse, holdTrackedUse, cancelTrackedUse, trackUseTask,
  observeTrackedMessage, observeTrackedResolution, trackedResult, trackedHook
} from "../module/scripts/runtime/action-tracking.mjs";
import { suspendUse, suspendedUse } from "../module/scripts/runtime/suspended-uses.mjs";

const MODULE = "dnd5e-combat";
const deferred = () => {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
};
const tick = () => new Promise(resolve => setTimeout(resolve, 5));

function launch(invoke, extra={}) {
  const request = { requestId: crypto.randomUUID(), activityUuid: "Actor.a.Item.i.Activity.x", timeoutMs: 1000, ...extra };
  const token = { uuid: "Scene.s.Token.t", actor: { uuid: "Actor.a" } };
  const activity = { uuid: request.activityUuid, actor: token.actor, getUsageToken: () => "original" };
  let config;
  const ready = deferred();
  const result = executeTracked(request, async (_, state) => {
    config = { [MODULE]: { integration: { requestId: request.requestId, correlationId: state.correlationId } } };
    return { activity, sourceToken: token };
  }, async (_, state) => {
    ready.resolve({ config, state, activity, token });
    return trackedNativeUse(activity, config, () => invoke(config, state, activity));
  });
  return { request, result, ready: ready.promise, activity };
}

function message(config, id="m") {
  return { id, flags: { [MODULE]: { integration: config[MODULE].integration } }, speaker: { scene: "s", token: "t" } };
}

describe("public awaited activity lifecycle", () => {
  it("awaits synchronous suspension, relaunch, child resolutions and final asynchronous effects", async () => {
    const gate = deferred(), applied = deferred();
    const use = launch(config => {
      suspendUse("activity", gate.promise.then(() => trackedNativeUse(use.activity, config, async () => {
        const root = message(config);
        observeTrackedMessage(root);
        observeTrackedMessage({ id: "child", system: { origin: "m" } });
        observeTrackedResolution({ carrier: "child", origin: "m", step: "awaitingRolls" });
        trackUseTask(config, applied.promise);
        return { message: root };
      })), config);
      return null;
    });
    await use.ready;
    let returned = false;
    use.result.then(() => { returned = true; });
    await tick();
    expect(returned).toBe(false);
    gate.resolve();
    await tick();
    expect(returned).toBe(false);
    observeTrackedResolution({ carrier: "child", origin: "m", step: "done" });
    await tick();
    expect(returned).toBe(false);
    applied.resolve();
    const result = await use.result;
    expect(result).toMatchObject({ status: "completed", invocationStarted: true, ownershipTransferred: true,
      completionConfirmed: true, continuation: "continue", evidence: { messageIds: ["m", "child"], speakerTokenUuid: "Scene.s.Token.t" } });
    expect(use.activity.getUsageToken()).toBe("original");
  });

  it("a closed targeting hold is cancelled, and cannot be replayed with the same request ID", async () => {
    let release, calls = 0;
    const use = launch(config => { calls++; release = holdTrackedUse(config); return null; });
    const { config } = await use.ready;
    await tick();
    cancelTrackedUse(config, "targeting cancelled");
    release();
    expect(await use.result).toMatchObject({ status: "cancelled", continuation: "halt", completionConfirmed: false });
    expect(await executeTracked(use.request, () => { throw new Error("must not prepare again"); }, () => {})).toEqual(await use.result);
    expect(calls).toBe(1);
  });

  it("null with uncertain resource effects is never completed or retried", async () => {
    let effects = 0;
    const use = launch(() => { effects++; return null; });
    expect(await use.result).toMatchObject({ status: "accepted", invocationStarted: true, completionConfirmed: false, continuation: "halt" });
    await executeTracked(use.request, () => {}, () => { effects++; });
    expect(effects).toBe(1);
  });

  it("a correlated reaction cannot prove a null primary use completed or change its source token", async () => {
    const use = launch(async config => {
      const child = { uuid: "Actor.b.Item.r.Activity.y", actor: { uuid: "Actor.b" }, getUsageToken: () => "reactor" };
      await trackedNativeUse(child, config, async () => {
        expect(child.getUsageToken()).toBe("reactor");
        const reacted = message(config, "reacted");
        reacted.speaker.token = "reactor";
        return { message: reacted };
      });
      return null;
    });
    expect(await use.result).toMatchObject({ status: "accepted", completionConfirmed: false,
      evidence: { messageIds: ["reacted"], primaryMessageIds: [], sourceTokenUuid: "Scene.s.Token.t" } });
  });

  it("rejects a malformed signal before invocation and retains that failed request", async () => {
    const invoke = vi.fn();
    const use = launch(invoke, { signal: { aborted: false, addEventListener: true } });
    expect(await use.result).toMatchObject({ status: "failed", invocationStarted: false,
      error: { name: "TypeError", message: "signal must be a runtime AbortSignal" } });
    expect(await executeTracked(use.request, () => {}, invoke)).toEqual(await use.result);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("keeps timed-out ownership and exposes eventual completion without another invocation", async () => {
    const finish = deferred();
    const use = launch(config => finish.promise.then(() => ({ message: message(config, "late") })), { timeoutMs: 15 });
    expect(await use.result).toMatchObject({ status: "accepted", ownershipTransferred: true, completionConfirmed: false, continuation: "halt" });
    const retry = executeTracked(use.request, () => { throw new Error("replay"); }, () => {});
    expect(await retry).toMatchObject({ status: "accepted" });
    finish.resolve();
    await tick();
    expect(trackedResult(use.request.requestId)).toMatchObject({ status: "completed", evidence: { invocations: 1 } });
  });

  it("does not invoke an already-aborted request, and retains asynchronous failures", async () => {
    const controller = new AbortController();
    controller.abort();
    const never = vi.fn();
    expect(await launch(never, { signal: controller.signal }).result).toMatchObject({ status: "cancelled", invocationStarted: false });
    expect(never).not.toHaveBeenCalled();
    const use = launch(config => {
      trackUseTask(config, Promise.reject(new Error("failed child")));
      return { message: message(config, "error") };
    });
    expect(await use.result).toMatchObject({ status: "failed", completionConfirmed: false, continuation: "halt", error: { message: "failed child" } });
  });

  it("isolates request correlations and pins scaled native copies to the requested usage token", async () => {
    const gate = deferred();
    const first = launch(config => {
      const clone = { actor: first.activity.actor, getUsageToken: () => "wrong token" };
      const msg = {};
      trackedHook("dnd5e.preUseActivity", [clone, config, {}, msg]);
      expect(clone.getUsageToken().uuid).toBe("Scene.s.Token.t");
      return gate.promise.then(() => ({ message: message(config, "first") }));
    });
    await first.ready;
    const second = launch(() => { throw new Error("second must not invoke"); });
    expect(await second.result).toMatchObject({ status: "failed", invocationStarted: false });
    gate.resolve();
    const result = await first.result;
    expect(result.status).toBe("completed");
    expect(result.evidence.correlationId).not.toBe((await second.result).evidence.correlationId);
  });

  it("never reads a recently settled projectile gate from a different request or invocation", async () => {
    const config = id => ({ [MODULE]: { integration: { correlationId: "request", invocationId: id } } });
    const prior = config("prior"), current = config("current");
    const settled = suspendUse("same-activity", Promise.resolve({ message: { id: "old" } }), prior);
    await settled;
    expect(suspendedUse("same-activity", current)).toBeNull();
    expect(suspendedUse("same-activity", prior)).toBe(settled);
    expect(suspendedUse("same-activity", { [MODULE]: { integration: { correlationId: "other", invocationId: "prior" } } })).toBeNull();
  });
});
