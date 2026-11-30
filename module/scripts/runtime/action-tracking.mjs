import { MODULE_ID } from "../constants.mjs";

const requests = new Map();
const correlations = new Map();
const messages = new Map();
const activeActivities = new Map();
const activities = new WeakMap();
const pins = new WeakMap();
let activeAction = null;
const TERMINAL = new Set(["done", "missed"]);

function stateOf(value) {
  if ( !value || typeof value !== "object" ) return null;
  const associated = activities.get(value);
  if ( associated && !associated.finished ) return associated;
  if ( associated ) activities.delete(value);
  const correlation = value[MODULE_ID]?.integration?.correlationId
    ?? value.flags?.[MODULE_ID]?.integration?.correlationId
    ?? value._source?.flags?.[MODULE_ID]?.integration?.correlationId;
  if ( correlation ) return correlations.get(correlation) ?? null;
  const id = value.carrier ?? value.system?.origin ?? value._source?.system?.origin;
  return messages.get(value.id) ?? messages.get(id) ?? messages.get(value.origin) ?? null;
}

function response(state, status, error=null) {
  const movement = state.movement?.read?.();
  return {
    status, invocationStarted: state.invocations > 0, ownershipTransferred: state.transferred,
    completionConfirmed: status === "completed", continuation: status === "completed" ? "continue" : "halt",
    ...(movement ? {
      moved: ["x", "y", "elevation", "level"].some(key => movement.after[key] !== state.movement.before[key]),
      before: state.movement.before, after: movement.after, movementSpent: movement.spent,
      arrived: state.movement.goal?.() ?? !!state.movement.arrived
    } : {}),
    ...(error ? { error: { name: error.name ?? "Error", message: error.message ?? String(error) } } : {}),
    evidence: {
      requestId: state.requestId, correlationId: state.correlationId,
      activityUuid: state.activityUuid, sourceTokenUuid: state.sourceToken?.uuid ?? null,
      activityUuids: [...state.activityUuids],
      speakerTokenUuid: state.sourceToken?.uuid ?? null,
      invocations: state.invocations, suspensions: state.suspensions,
      messageIds: [...state.messageIds], resolutions: Object.fromEntries(state.resolutions),
      primaryMessageIds: [...state.primaryMessageIds],
      regionIds: [...state.regionIds], speakerTokens: Object.fromEntries(state.speakerTokens),
      refusals: [...state.refusals], pending: state.pending,
      reason: state.reason ?? null
    }
  };
}

function changed(state) {
  clearTimeout(state.settleTimer);
  state.settleTimer = setTimeout(() => {
    if ( state.finished || !state.rootFinished || state.pending ) return;
    if ( [...state.resolutions.values()].some(step => !TERMINAL.has(step)) ) return;
    let status;
    if ( state.error ) status = "failed";
    else if ( state.cancelled && !state.invocations ) status = "cancelled";
    else if ( state.uncertain ) status = "accepted";
    else if ( state.movement || (state.primaryMessageIds.size && (!state.requiredArea || state.primaryRegionIds.size)) ) status = "completed";
    else if ( state.cancelled ) status = "cancelled";
    else status = "accepted";
    if ( status === "accepted" && state.invocations ) state.transferred = true;
    state.finished = true;
    state.result = response(state, status, state.error);
    if ( activeActivities.get(state.activityUuid) === state ) activeActivities.delete(state.activityUuid);
    if ( activeAction === state ) activeAction = null;
    if ( state.movement ) activities.delete(state.sourceToken);
    state.resolve(state.result);
  }, 0);
}

export function holdTrackedUse(config) {
  const state = stateOf(config);
  if ( !state || state.finished ) return () => {};
  state.pending++;
  state.suspensions++;
  state.transferred = true;
  let released = false;
  return () => {
    if ( released ) return;
    released = true;
    state.pending--;
    changed(state);
  };
}

/** Track the original promise, not a swallowed error or a truthy surrogate for a native result. */
export function trackUseTask(config, promise) {
  const state = stateOf(config);
  if ( !state || state.finished ) return promise;
  const release = holdTrackedUse(config);
  Promise.resolve(promise).then(release, err => {
    state.error = err ?? new Error("Activity task failed");
    release();
  });
  return promise;
}

export function cancelTrackedUse(config, reason="cancelled") {
  const state = stateOf(config);
  if ( !state || state.finished ) return;
  state.cancelled = true;
  state.reason = reason;
  changed(state);
}

export function observeTrackedMessage(message) {
  const state = stateOf(message);
  if ( !state || state.finished || !message?.id ) return;
  messages.set(message.id, state);
  state.messageIds.add(message.id);
  const speaker = message.speaker ?? message._source?.speaker;
  if ( speaker?.scene && speaker?.token ) state.speakerTokens.set(message.id, `Scene.${speaker.scene}.Token.${speaker.token}`);
  changed(state);
}

export function observeTrackedResolution(resolution) {
  const state = stateOf(resolution);
  if ( !state || state.finished ) return;
  if ( resolution.carrier ) {
    messages.set(resolution.carrier, state);
    state.resolutions.set(resolution.carrier, resolution.step);
  }
  changed(state);
}

function primaryActivity(activity, state) {
  return activity.uuid === state.activityUuid
    || (activity.actor?.uuid === state.sourceToken?.actor?.uuid && activity.item?.uuid === state.primaryItemUuid);
}

/** Called by the router before any normal DAS handler, including handlers of native scaled copies. */
export function trackedHook(hook, args) {
  if ( hook === "createChatMessage" ) observeTrackedMessage(args[0]);
  if ( hook === `${MODULE_ID}.resolution` ) observeTrackedResolution(args[0]);
  const state = args.map(stateOf).find(Boolean);
  if ( !state || state.finished ) return null;
  if ( hook === "dnd5e.createMeasuredTemplate" ) {
    if ( primaryActivity(args[0], state) ) state.requiredArea = true;
    for ( const data of args[1] ?? [] ) {
      data.flags ??= {};
      data.flags[MODULE_ID] ??= {};
      data.flags[MODULE_ID].integration = { requestId: state.requestId, correlationId: state.correlationId };
    }
  }
  if ( hook === "dnd5e.postCreateMeasuredTemplate" ) {
    for ( const region of args[1] ?? [] ) if ( region?.id ) {
      state.regionIds.add(region.id);
      if ( primaryActivity(args[0], state) ) state.primaryRegionIds.add(region.id);
    }
    changed(state);
  }
  if ( hook === "dnd5e.preUseActivity" ) {
    const [activity, config, , message] = args;
    if ( activity.uuid ) state.activityUuids.add(activity.uuid);
    activities.set(activity, state);
    config[MODULE_ID] ??= {};
    config[MODULE_ID].integration ??= { requestId: state.requestId, correlationId: state.correlationId };
    if ( primaryActivity(activity, state) && config.create?.measuredTemplate ) state.requiredArea = true;
    if ( state.sourceToken && activity.actor?.uuid === state.sourceToken.actor?.uuid ) {
      Object.defineProperty(activity, "getUsageToken", { configurable: true, value: () => state.sourceToken });
    }
    if ( message ) {
      message.data ??= {};
      message.data.flags ??= {};
      message.data.flags[MODULE_ID] ??= {};
      message.data.flags[MODULE_ID].integration = config[MODULE_ID].integration;
    }
  }
  return {
    task: promise => trackUseTask({ [MODULE_ID]: { integration: { correlationId: state.correlationId } } }, promise),
    error: err => { state.error = err; changed(state); },
    refused: label => { state.refusals.push(`${hook}: ${label}`); changed(state); },
    refresh: () => {
      if ( hook !== "dnd5e.preUseActivity" ) return;
      const config = args[1];
      if ( primaryActivity(args[0], state)
        && (config.create?.measuredTemplate || config[MODULE_ID]?.selfArea || config[MODULE_ID]?.pointZone || config[MODULE_ID]?.aimed) ) state.requiredArea = true;
    }
  };
}

/** Preserve the actual native activity instance and pin its usage token only for this invocation. */
export async function trackedNativeUse(activity, config, invoke) {
  const state = stateOf(config) ?? stateOf(activity);
  if ( !state || state.finished ) return invoke();
  if ( state.signal?.aborted ) {
    state.cancelled = true;
    state.reason = "aborted";
    return null;
  }
  config[MODULE_ID] = {
    ...(config[MODULE_ID] ?? {}),
    integration: { ...(config[MODULE_ID]?.integration ?? {}),
      requestId: state.requestId, correlationId: state.correlationId, invocationId: crypto.randomUUID() }
  };
  let pin = pins.get(activity);
  if ( !pin ) {
    pin = { descriptor: Object.getOwnPropertyDescriptor(activity, "getUsageToken"), depth: 0, token: state.sourceToken };
    pins.set(activity, pin);
    if ( state.sourceToken && activity.actor?.uuid === state.sourceToken.actor?.uuid ) Object.defineProperty(activity, "getUsageToken", {
      configurable: true, value: () => state.sourceToken
    });
  }
  pin.depth++;
  state.invocations++;
  state.pending++;
  try {
    const result = await invoke();
    if ( result?.message ) {
      observeTrackedMessage(result.message);
      if ( primaryActivity(activity, state) ) {
        state.primaryMessageIds.add(result.message.id);
      }
    }
    return result;
  } catch(err) {
    state.error = err;
    throw err;
  } finally {
    if ( --pin.depth === 0 ) {
      if ( pin.descriptor ) Object.defineProperty(activity, "getUsageToken", pin.descriptor);
      else delete activity.getUsageToken;
      pins.delete(activity);
    }
    state.pending--;
    changed(state);
  }
}

/**
 * Request IDs are retained for this client session: even a failed or uncertain invocation is never replayed.
 * A timeout/abort after invocation transfers ownership, but does not close normal dialogs or undo effects.
 */
export function executeTracked(request, prepare, invoke) {
  const requestId = request?.requestId;
  if ( typeof requestId !== "string" || !requestId.trim() ) {
    return Promise.resolve({
      status: "failed", invocationStarted: false, ownershipTransferred: false,
      completionConfirmed: false, continuation: "halt",
      error: { name: "TypeError", message: "A non-empty requestId is required" }, evidence: {}
    });
  }
  if ( requests.has(requestId) ) return requests.get(requestId).publicPromise;
  const invalidSignal = request.signal != null && (typeof request.signal.aborted !== "boolean"
    || typeof request.signal.addEventListener !== "function" || typeof request.signal.removeEventListener !== "function");
  const state = {
    requestId, correlationId: globalThis.crypto.randomUUID(), activityUuid: request.activityUuid,
    sourceToken: null, signal: invalidSignal ? null : request.signal, pending: 0, invocations: 0, suspensions: 0,
    transferred: false, rootFinished: false, finished: false, cancelled: false,
    messageIds: new Set(), primaryMessageIds: new Set(), regionIds: new Set(), primaryRegionIds: new Set(),
    speakerTokens: new Map(), activityUuids: new Set(), requiredArea: !!request.area,
    resolutions: new Map(), refusals: [], error: null, result: null
  };
  state.promise = new Promise(resolve => { state.resolve = resolve; });
  requests.set(requestId, state);
  correlations.set(state.correlationId, state);
  const timeout = Number.isFinite(request.timeoutMs) ? Math.max(1, request.timeoutMs) : 300000;
  state.publicPromise = new Promise(resolve => {
    let returned = false;
    const finish = result => {
      if ( returned ) return;
      returned = true;
      clearTimeout(timer);
      state.signal?.removeEventListener?.("abort", abort);
      resolve(result);
    };
    const interrupted = reason => {
      if ( state.finished ) return finish(state.result);
      state.reason = reason;
      if ( !state.invocations ) {
        state.cancelled = true;
        return; // Preparation still owns its prerequisite checks; it must not invoke after interruption.
      }
      state.transferred = true;
      finish(response(state, "accepted"));
    };
    const abort = () => interrupted("aborted");
    const timer = setTimeout(() => interrupted("timeout"), timeout);
    state.signal?.addEventListener?.("abort", abort, { once: true });
    state.promise.then(finish);
  });
  (async () => {
    try {
      if ( invalidSignal ) throw new TypeError("signal must be a runtime AbortSignal");
      if ( state.signal?.aborted ) { state.cancelled = true; state.reason = "aborted"; return; }
      const prepared = await prepare(request, state);
      state.activityUuid = prepared.activity.uuid;
      state.primaryItemUuid = prepared.activity.item?.uuid ?? prepared.activity.uuid;
      state.sourceToken = prepared.sourceToken;
      if ( state.cancelled || state.signal?.aborted ) { state.cancelled = true; return; }
      if ( activeActivities.has(state.activityUuid) ) throw new Error("This activity already has an active integration request");
      if ( !state.movement && activeAction ) throw new Error("Another integration action owns this client's targeting");
      activeActivities.set(state.activityUuid, state);
      if ( !state.movement ) activeAction = state;
      await invoke(prepared, state);
    } catch(err) { state.error = err; }
    finally { state.rootFinished = true; changed(state); }
  })();
  return state.publicPromise;
}

/** Read a request's current ownership/completion evidence or eventual final outcome without invoking it again. */
export function trackedResult(requestId) {
  const state = requests.get(requestId);
  return state ? (state.result ?? response(state, "accepted", state.error)) : null;
}

export function markTrackedUncertain(config, reason) {
  const state = stateOf(config);
  if ( !state ) return;
  state.uncertain = true;
  state.reason = reason;
  changed(state);
}

export function bindTrackedDocument(document, state) {
  activities.set(document, state);
}

export function integrationOf(value) {
  const state = stateOf(value);
  return state && !state.finished ? { requestId: state.requestId, correlationId: state.correlationId } : null;
}
