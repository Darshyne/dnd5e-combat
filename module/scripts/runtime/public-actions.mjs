import { MODULE_ID } from "../constants.mjs";
import { executeTracked, trackedResult, trackUseTask, bindTrackedDocument, trackedNativeUse, markTrackedUncertain } from "./action-tracking.mjs";
import { relaunchUse } from "./relaunch.mjs";
import { route } from "./router.mjs";
import { aimedAreaOf, aimedShapeData, rangedAreaOf, placeIntentArea } from "../adapter/self-area.mjs";
import { basicChoiceOf } from "../adapter/basics.mjs";
import { approach, movementCap } from "./actions.mjs";
import { historyCosts } from "../adapter/turn.mjs";
import { stopWalking } from "../adapter/movement.mjs";
import { setReactionUseTracker } from "../adapter/reactions.mjs";

const COSTS = new Set(["action", "bonus", "reaction"]);

async function prepare(request) {
  if ( game.modules?.get(MODULE_ID)?.api?.reason ) throw new Error("DAS is in standby");
  const sourceToken = await fromUuid(request.sourceTokenUuid ?? "");
  if ( sourceToken?.documentName !== "Token" || !sourceToken.isOwner || !sourceToken.actor?.isOwner ) {
    throw new Error("An owned source TokenDocument is required");
  }
  const item = request.itemUuid ? await fromUuid(request.itemUuid) : null;
  const activity = request.activityUuid ? await fromUuid(request.activityUuid) : null;
  const document = activity ?? item;
  if ( !document || typeof document.use !== "function" ) throw new Error("A native activityUuid or usable itemUuid is required");
  if ( document.actor?.uuid !== sourceToken.actor.uuid ) throw new Error("The activity/item does not belong to the source token actor");
  if ( activity && item && activity.item?.uuid !== item.uuid ) throw new Error("activityUuid and itemUuid disagree");
  if ( !canvas?.ready || sourceToken.parent !== canvas.scene ) throw new Error("The source token must be on the viewed scene");
  if ( request.targetUuids !== undefined && !Array.isArray(request.targetUuids) ) throw new TypeError("targetUuids must be an array");
  const targets = await Promise.all((request.targetUuids ?? []).map(uuid => fromUuid(uuid)));
  if ( targets.some(token => token?.documentName !== "Token" || token.parent !== sourceToken.parent || !token.object) ) {
    throw new Error("Targets must be native tokens on the source scene");
  }
  const options = { ...(request.options ?? {}) };
  if ( options.cost !== undefined && !COSTS.has(options.cost) ) throw new TypeError("Invalid action cost");
  if ( options.cost && options.cost !== activity?.activation?.type
    && !(options.cost === "reaction" && activity?.activation?.type === "action") ) {
    throw new Error("A cost override cannot grant a new bonus-action or free-use capability");
  }
  if ( Object.keys(options).some(key => !["legendary", "cost", "basicChoice"].includes(key)) ) throw new TypeError("Unsupported action option");
  if ( options.basicChoice !== undefined && !basicChoiceOf(activity)?.includes(options.basicChoice) ) {
    throw new TypeError("basicChoice must be one of this native activity's declared choices");
  }
  if ( options.legendary !== undefined && typeof options.legendary !== "boolean" ) throw new TypeError("legendary must be boolean");
  const slot = request.spellUse?.resource?.key ?? request.spellUse?.slot;
  if ( request.spellUse && !Object.hasOwn(sourceToken.actor.system.spells ?? {}, slot) ) {
    throw new TypeError("spellUse must contain a native spell slot key, e.g. spell3 or pact");
  }
  if ( request.area ) {
    const point = request.area.point;
    if ( !point || !Number.isFinite(point.x) || !Number.isFinite(point.y)
      || Object.keys(request.area).some(key => key !== "point") ) throw new TypeError("area must be {point:{x,y}} in scene pixels");
    // Native preparation/scaling decides the actual dimensions; callers cannot provide their own region or bypass its rules.
    if ( activity ) {
      const original = Object.getOwnPropertyDescriptor(activity, "getUsageToken");
      try {
        Object.defineProperty(activity, "getUsageToken", { configurable: true, value: () => sourceToken });
        const ranged = rangedAreaOf(activity);
        if ( !aimedAreaOf(activity) && (!ranged || ranged.count !== 1) ) throw new Error("Fixed area intent is not supported for this activity");
      } finally {
        if ( original ) Object.defineProperty(activity, "getUsageToken", original);
        else delete activity.getUsageToken;
      }
    } else throw new Error("Fixed area intent requires activityUuid");
  }
  return { activity: document, sourceToken, targets, options, slot };
}

async function invoke({ activity, sourceToken, targets, options, slot }, state) {
  const integration = { requestId: state.requestId, correlationId: state.correlationId };
  const request = state.request;
  if ( request.area ) integration.area = { point: { x: request.area.point.x, y: request.area.point.y } };
  const config = {
    [MODULE_ID]: { integration, ...options },
    ...(slot ? { spell: { slot } } : {})
  };
  if ( game.users && game.users.activeGM?.id !== game.user?.id ) {
    markTrackedUncertain(config, "Completion of cross-client GM work is not certified on this client");
  }
  // Native targeting and the normal legality dialog still read the user's targets. Never set confirmed/forced/autoReact.
  for ( const token of [...game.user.targets] ) token.setTarget(false);
  for ( const target of targets ) target.object.setTarget(true, { releaseOthers: false });
  const speaker = { actor: sourceToken.actor.id, token: sourceToken.id, scene: sourceToken.parent.id };
  const message = { data: { speaker, flags: { [MODULE_ID]: { integration } } } };
  await relaunchUse(activity, config, {}, message);
}

/** Await a native owned activity/item intent, including DAS suspensions; uncertain effects always halt without replay. */
export function executeAction(request) {
    return executeTracked(request, async (input, state) => {
      state.request = input;
      return prepare(input);
    }, invoke);
}

/** Route an owned token to a grid point and optional native elevation, returning actual persisted movement and cost. */
export function moveAction(request) {
    const input = { ...request, requestId: request?.requestId ?? crypto.randomUUID(),
      activityUuid: request?.tokenUuid, sourceTokenUuid: request?.tokenUuid };
    return executeTracked(input, async (move, state) => {
      const token = await fromUuid(move.tokenUuid ?? "");
      if ( token?.documentName !== "Token" || !token.isOwner || !token.actor?.isOwner
        || !canvas?.ready || token.parent !== canvas.scene ) throw new Error("An owned token on the viewed scene is required");
      const point = move.point;
      if ( !point || !Number.isFinite(point.x) || !Number.isFinite(point.y)
        || (point.elevation !== undefined && !Number.isFinite(point.elevation)) ) throw new TypeError("point needs finite x/y and optional elevation");
      const snapshot = () => {
        const { x, y, elevation, level, rotation } = token._source;
        return { x, y, elevation: elevation ?? 0, level: level ?? null, rotation };
      };
      const spent = historyCosts(token).spent;
      state.movement = { before: snapshot(), arrived: false,
        read: () => ({ after: snapshot(), spent: Math.max(0, historyCosts(token).spent - spent) }),
        goal: () => {
          const actual = canvas.grid.getOffset({ x: token._source.x, y: token._source.y });
          const desired = canvas.grid.getOffset({ x: point.x, y: point.y });
          return actual.i === desired.i && actual.j === desired.j && (!move.level || token._source.level === move.level)
            && (point.elevation === undefined || Math.abs((token._source.elevation ?? 0) - point.elevation) <= 1e-6);
        } };
      return { activity: token, sourceToken: token, point, level: move.level ?? null };
    }, async ({ sourceToken: token, point, level }, state) => {
      bindTrackedDocument(token, state);
      state.invocations++;
      const abort = () => stopWalking(token);
      state.signal?.addEventListener?.("abort", abort, { once: true });
      try {
        const cell = canvas.grid.getOffset({ x: point.x, y: point.y });
        const horizontal = await approach(token, { cells: [cell], level });
        if ( !horizontal.arrived || state.signal?.aborted ) {
          state.reason = horizontal.reason ?? "aborted";
          return;
        }
        if ( point.elevation !== undefined && Math.abs((token._source.elevation ?? 0) - point.elevation) > 1e-6 ) {
          const history = historyCosts(token);
          const left = Math.max(0, movementCap(token) - history.spent - history.excluded);
          const here = token._source.elevation ?? 0;
          const delta = Math.sign(point.elevation - here) * Math.min(Math.abs(point.elevation - here), left);
          await trackUseTask(token, token.move([{ x: token._source.x, y: token._source.y, elevation: here + delta,
            action: token.movementAction, snapped: true }]));
        }
        state.movement.arrived = point.elevation === undefined
          || Math.abs((token._source.elevation ?? 0) - point.elevation) <= 1e-6;
      } finally { state.signal?.removeEventListener?.("abort", abort); }
    });
}

export const actionsApi = { execute: executeAction, get: trackedResult, move: moveAction };

function onPreUse(activity, config, dialog) {
  const intent = config[MODULE_ID]?.integration?.area;
  if ( !intent ) return;
  const aimed = aimedAreaOf(activity);
  const ranged = rangedAreaOf(activity);
  if ( !aimed && (!ranged || ranged.count !== 1) ) throw new Error("Prepared activity cannot place the requested fixed area");
  config.create = { ...(config.create ?? {}), measuredTemplate: false };
  if ( dialog ) {
    dialog.options ??= {};
    dialog.options.display = { ...(dialog.options.display ?? {}), create: false };
  }
}

function onPostUse(activity, config, results) {
  const intent = config[MODULE_ID]?.integration?.area;
  if ( !intent || !results ) return;
  const aimed = aimedAreaOf(activity);
  const ranged = rangedAreaOf(activity);
  const shape = aimed ? aimedShapeData(activity, aimed, intent.point)
    : ranged?.shape === "circle" ? { type: "circle", ...intent.point, radius: ranged.side }
      : ranged ? { type: "rectangle", x: intent.point.x - ranged.side / 2, y: intent.point.y - ranged.side / 2,
        width: ranged.side, height: ranged.side, rotation: 0 } : null;
  if ( !shape ) throw new Error("Used activity cannot place the requested fixed area");
  return trackUseTask(config, placeIntentArea(activity, shape));
}

export function registerPublicActions() {
  setReactionUseTracker(trackedNativeUse);
  // These listeners also correlate messages/regions on clients where individual features are disabled.
  route("createChatMessage", () => {}, { always: true, label: "integration: message correlation" });
  route(`${MODULE_ID}.resolution`, () => {}, { always: true, label: "integration: resolution correlation" });
  route("dnd5e.postCreateMeasuredTemplate", () => {}, { always: true, label: "integration: region correlation" });
  route("dnd5e.preUseActivity", onPreUse, { label: "integration: fixed area intent" });
  route("dnd5e.postUseActivity", onPostUse, { label: "integration: fixed area placement" });
}
