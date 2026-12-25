/**
 * EXPERIMENTAL (branch experimental/stack-unfold, never released as is) — the unfolded stack, on this client.
 *
 * The pointer rests on several tokens lying on one spot: the pile unfolds upwards like a stack of chips seen at an angle, the bottom
 * one where the pile stands. The chip under the pointer stands out, and the engine's mouse reads its token instead of the one Foundry
 * has under the pointer (`unfoldedToken`, asked by `hoveredToken`, ui/pointer-mouse.mjs): an aim's click, the chance to hit, the click
 * attack, the context menu. A press on a chip never reaches Foundry (`unfoldPress`), which would act on what really lies there.
 *
 * A picture only: copies drawn in `canvas.interface`, over the tokens. No token is moved, hidden nor written, nothing is sent to the
 * other clients. The pile is read by the menu's reader (`tokensAt`, ui/menu-stack.mjs): only what this user sees and may point at,
 * named as the menu names it (`shownName`).
 *
 * Geometry and first settings: core/table/stack-unfold.mjs. Setting: `stackUnfold` (user, off by default). First try: tokens only — a door or what a
 * neighbour module declares on the same spot has no chip yet.
 */

import { MODULE_ID } from "../constants.mjs";
import { orderStack, STACK_MIN } from "../core/table/menu-stack.mjs";
import { UNFOLD_DEFAULTS as U, unfoldChoice, unfoldHolds, unfoldKey, unfoldMoved, unfoldPick, unfoldSlots } from "../core/table/stack-unfold.mjs";
import { route } from "../runtime/router.mjs";
import { shownName } from "../runtime/table/shown-name.mjs";
import { theaterActive } from "../runtime/table/theater-state.mjs";
import { releaseAimChoice } from "./aim-stack.mjs";
import { tokensAt } from "./menu-stack.mjs";
import { menu } from "./pointer-menu.mjs";
import { placing } from "./pointer.mjs";
import { replayHover } from "./pointer-mouse.mjs";
import { accentColor } from "./timers.mjs";

export const UNFOLD_SETTING = "stackUnfold";
/** Room kept under the top of the window, in screen pixels: the scene's navigation bar lies there. */
const TOP_MARGIN_PX = 56;
const EDGE_STEPS = 3;
/** The light the other chips keep while one is picked. */
const DIMMED = Math.round(255 * (1 - U.dim)) * 0x010101;

let registered = false;
/** The open pile: `{ key, tokens (bottom first), slots, chips, layer, label, picked, at, moved, inside, goal, progress, timer }`. */
let pile = null;
let rest = null;
/** The pointer's last place over the board, in client pixels; null elsewhere. */
let last = null;

const on = () => registered && (game.settings.get(MODULE_ID, UNFOLD_SETTING) === true);
const scenePoint = at => canvas.canvasCoordinatesFromClient(at);
const lerp = (a, b, t) => a + ((b - a) * t);

/** Nothing unfolds while the mouse is doing something else: a menu open, an area or a token being placed, another layer's tool. */
const blocked = () => !on() || theaterActive() || !canvas?.ready || !!menu?.isConnected || !!placing || !canvas.tokens.active
  || !!canvas.tokens._movementPlanningContext || !!canvas.tokens._placementContext;

/** The tokens under a point of the scene, the lowest first; empty when there is no pile. */
function pileAt(point) {
  const tokens = tokensAt(point);
  if ( tokens.length < STACK_MIN ) return [];
  return orderStack(tokens.map(t => ({ id: t.document.id, elevation: t.document.elevation, sort: t.document.sort, token: t }))).map(e => e.token).reverse();
}
const keyOf = tokens => unfoldKey(tokens.map(t => t.document.id));

/** The chips' places for these tokens: one column on the bottom one's centre, kept under the top of the window. */
function slotsOf(tokens) {
  const anchor = tokens[0].center;
  const ceiling = scenePoint({ x: 0, y: canvas.app.view.getBoundingClientRect().top + TOP_MARGIN_PX }).y;
  return unfoldSlots(tokens.map(t => ({ id: t.document.id, x: anchor.x, y: anchor.y, w: t.w, h: t.h })),
    { grid: canvas.grid.size, zoom: canvas.stage.scale.x, ceiling });
}

/** A copy of a token's image, as wide as its chip; a plain disc when the image is not loaded. */
function faceOf(token, tint=0xffffff) {
  const valid = token.texture?.valid === true;
  const face = valid ? new PIXI.Sprite(token.texture) : new PIXI.Graphics().beginFill(0x9a9a9a).drawCircle(0, 0, 0.5).endFill();
  face.tint = tint;
  if ( !valid ) return face;
  face.anchor.set(0.5);
  // The image as the token shows it: larger than its square, mirrored.
  const mesh = token.mesh;
  face.dasFit = { x: (mesh ? (mesh.width / token.w) * Math.sign(mesh.scale.x || 1) : 1) / token.texture.orig.width,
    y: (mesh ? (mesh.height / token.h) * Math.sign(mesh.scale.y || 1) : 1) / token.texture.orig.height };
  return face;
}

/** One chip: its edge (dark copies below the face), its face, and the ring of the picked one. */
function chipOf(token, slot) {
  const view = new PIXI.Container();
  const edges = Array.from({ length: EDGE_STEPS }, () => view.addChild(faceOf(token, 0x26221e)));
  const face = view.addChild(faceOf(token));
  const ring = view.addChild(new PIXI.Graphics());
  ring.visible = false;
  // The copy starts from where the token's image is drawn: a flying creature's is already lifted by a neighbour module.
  const from = { x: token.mesh?.x ?? token.center.x, y: token.mesh?.y ?? token.center.y, w: token.w, h: token.h };
  return { token, slot, view, edges, face, ring, from, out: 0 };
}

function build(tokens) {
  const layer = canvas.interface.addChild(new PIXI.Container());
  layer.eventMode = "none";
  layer.zIndex = (canvas.controls?.zIndex ?? 1000) + 2;   // over the tokens' names and bars, the doors' icons and the menu's frame
  canvas.interface.sortChildren();
  const slots = slotsOf(tokens);
  const base = layer.addChild(new PIXI.Graphics());
  if ( U.base ) base.beginFill(0x000000, 0.72).drawEllipse(slots[0].x, slots[0].y, slots[0].w * 0.56, tokens[0].h * 0.56).endFill();
  const chips = tokens.map((token, i) => chipOf(token, slots[i]));
  for ( const chip of chips ) layer.addChild(chip.view);
  const label = layer.addChild(new foundry.canvas.containers.PreciseText("", foundry.canvas.containers.PreciseText.getTextStyle(
    { fill: 0xffffff, stroke: 0x000000, strokeThickness: 4, fontSize: Math.max(16, canvas.grid.size / 5), align: "left" })));
  label.anchor.set(0, 0.5);
  return { layer, slots, chips, base, label, color: accentColor() };
}

/** Sizes one face (a sprite, or the disc drawn on a unit circle). */
function size(face, w, h) {
  face.scale.set(w * (face.dasFit?.x ?? 1), h * (face.dasFit?.y ?? 1));
}

/** Puts every chip where the opening (0 to 1) has it, the picked one out of the column. */
function place(dt) {
  const grid = canvas.grid.size;
  const t = 1 - ((1 - pile.progress) ** 3);
  pile.base.alpha = t;
  for ( const [i, chip] of pile.chips.entries() ) {
    const picked = pile.inside && (i === pile.picked);
    chip.out = Math.clamp(chip.out + ((picked ? dt : -dt) * 1.5), 0, 1);
    const { slot, from } = chip;
    const w = lerp(from.w, slot.w, t), h = lerp(from.h, slot.h, t);
    chip.view.position.set(lerp(from.x, slot.x, t) + (chip.out * U.detach * grid * t), lerp(from.y, slot.y, t));
    size(chip.face, w, h);
    chip.face.tint = (pile.inside && !picked) ? DIMMED : 0xffffff;
    for ( const [k, edge] of chip.edges.entries() ) {
      size(edge, w, h);
      edge.y = U.edge * grid * t * ((EDGE_STEPS - k) / EDGE_STEPS);
    }
    chip.ring.visible = picked;
    if ( picked ) chip.ring.clear().lineStyle({ width: Math.max(2, grid / 32), color: pile.color }).drawEllipse(0, 0, (w / 2) + 2, (h / 2) + 2);
  }
  const chip = pile.inside ? pile.chips[pile.picked] : null;
  pile.label.visible = !!chip && (t > 0.6);
  if ( chip ) pile.label.position.set(chip.view.x + (chip.slot.w / 2) + (grid * 0.12), chip.view.y);
}

/** The name on the picked chip, and how much higher than the bottom of the pile its creature is. */
function labelOf(token, bottom) {
  const up = (token.document.elevation ?? 0) - (bottom.document.elevation ?? 0);
  const name = shownName(token);
  return up ? `${name}  ${up > 0 ? "+" : "−"}${Math.abs(up)} ${canvas.scene.grid.units ?? ""}`.trimEnd() : name;
}

/** What the engine's mouse reads changed (the picked chip, the pointer in or out): its previews follow. */
function changed() {
  if ( pile ) pile.label.text = labelOf(pile.chips[pile.picked].token, pile.tokens[0]);
  replayHover(true);
}

function tick() {
  if ( !pile ) return;
  const gone = pile.layer.destroyed || pile.tokens.some(t => t.destroyed || !t.visible);
  if ( gone || blocked() ) return close();
  const dt = canvas.app.ticker.deltaMS / U.openMs;
  pile.progress = Math.clamp(pile.progress + (pile.goal ? dt : -dt), 0, 1);
  if ( !pile.goal && !pile.progress ) return close();
  place(dt);
}

/** Folds the pile at once. */
function close() {
  if ( !pile ) return;
  const was = pile;
  pile = null;
  clearTimeout(was.timer);
  canvas?.app?.ticker?.remove(tick);
  if ( !was.layer.destroyed ) was.layer.destroy({ children: true });
  changed();
}

/** The pointer has rested: unfolds the pile under it, if there is one. */
function open() {
  rest = null;
  if ( !last || blocked() ) return;
  const point = scenePoint(last);
  const tokens = pileAt(point);
  if ( !tokens.length || (pile && pile.inside) ) return;
  close();
  const hovered = tokens.indexOf(canvas.tokens.hover);
  pile = { ...build(tokens), key: keyOf(tokens), tokens, picked: (hovered >= 0) ? hovered : tokens.length - 1, at: { ...last }, moved: false,
    inside: true, goal: 1, progress: 0, timer: null };
  canvas.app.ticker.add(tick);
  changed();
}

/** The pointer moved: the pile opens after a rest, holds while the pointer is on it, and folds a moment after it left. */
function onMove(event) {
  const board = !!canvas?.ready && (event.target === canvas.app?.view);
  last = board ? { x: event.clientX, y: event.clientY } : null;
  clearTimeout(rest);
  rest = null;
  if ( !pile ) {
    if ( board && !event.buttons && !blocked() ) rest = setTimeout(open, U.restMs);
    return;
  }
  if ( event.buttons ) return close();   // a drag, a ruler, a pan
  const grid = canvas.grid.size;
  const point = board ? scenePoint(last) : null;
  const under = point ? unfoldPick(pile.slots, point, U.edge * grid) : -1;
  const inside = !!point && ((under >= 0) || unfoldHolds(pile.slots, point, { edge: U.edge * grid, pad: U.hold * grid }) || (keyOf(pileAt(point)) === pile.key));
  const was = { inside: pile.inside, picked: pile.picked };
  pile.inside = inside;
  if ( inside ) {
    clearTimeout(pile.timer);
    pile.timer = null;
    pile.goal = 1;
    pile.moved ||= unfoldMoved(pile.at, last, U.slop);
    pile.picked = unfoldChoice({ picked: pile.picked, under, moved: pile.moved, keepTop: U.keepTop });
  }
  else {
    pile.timer ??= setTimeout(() => { if ( pile ) pile.goal = 0; }, U.closeMs);
    if ( board && !blocked() ) rest = setTimeout(open, U.restMs);   // another pile, maybe
  }
  if ( was.picked !== pile.picked ) releaseAimChoice();   // the last gesture wins over a choice made with Tab
  if ( (was.inside !== pile.inside) || (was.picked !== pile.picked) ) changed();
}

/**
 * The keyboard chose a token (Tab over a pile during an aim, ui/aim-stack.mjs): its chip is the picked one until the pointer goes to
 * another chip. A token that has no chip: the pile folds, the key's choice stands alone.
 */
export function unfoldFollow(doc) {
  if ( !pile ) return;
  const index = pile.tokens.findIndex(t => t.document === doc);
  if ( index < 0 ) return close();
  Object.assign(pile, { picked: index, moved: false, at: last ? { ...last } : pile.at });
  pile.label.text = labelOf(pile.tokens[index], pile.tokens[0]);
}

/** The token of the chip under the pointer (its document) while the pile is unfolded and the pointer on it; null otherwise. */
export function unfoldedToken() {
  return (pile && pile.inside && pile.goal) ? pile.tokens[pile.picked].document : null;
}

/**
 * A press on the board. True when it is about a chip of the unfolded pile and must not reach Foundry, which would act on what really
 * lies under the pointer; a plain left click then selects the chip's token when this user may (`attacks(document)`: is that click
 * the engine's click attack instead?). False when the pile is not concerned — or when the chip's token is the very one Foundry has under the
 * pointer: Foundry's own press does the same, the drag included.
 */
export function unfoldPress(event, attacks=() => false) {
  const doc = unfoldedToken();
  if ( !doc || (doc === (canvas.tokens.hover?.document ?? null)) ) return false;
  if ( (event.button === 0) && doc.isOwner && !attacks(doc) ) doc.object?.control({ releaseOthers: !event.shiftKey });
  return true;
}

/** For the bench: the unfolded pile as this client has it, or null. Names as this user reads them, bottom first. */
export function unfoldedNow() {
  if ( !pile ) return null;
  return { ids: pile.tokens.map(t => t.document.id), names: pile.tokens.map(t => shownName(t)), picked: pile.tokens[pile.picked].document.id,
    inside: pile.inside, open: pile.progress, label: pile.label.visible ? pile.label.text : null,
    slots: pile.slots.map(s => ({ ...s })), real: pile.tokens.map(t => ({ x: t.document.x, y: t.document.y, alpha: t.mesh?.alpha ?? null })) };
}

export function registerStackUnfold() {
  game.settings.register(MODULE_ID, UNFOLD_SETTING, {
    name: `DND5ECOMBAT.Reglage.${UNFOLD_SETTING}.Nom`, hint: `DND5ECOMBAT.Reglage.${UNFOLD_SETTING}.Aide`,
    scope: "user", config: true, type: Boolean, default: false   // off until the try is judged: nothing of the engine changes without it
  });
  registered = true;
  route("ready", () => {
    document.addEventListener("pointermove", onMove, { capture: true, passive: true });
  }, { always: true, label: "unfolded stack: listener not attached" });
  // A token of the pile moved, changed or left: the picture would lie.
  const stale = doc => { if ( pile?.tokens.some(t => t.document === doc) ) close(); };
  route("updateToken", stale, { always: true, label: "unfolded stack: not folded" });
  route("deleteToken", stale, { always: true, label: "unfolded stack: not folded" });
  route("canvasTearDown", () => { close(); }, { always: true, label: "unfolded stack: not folded" });
}
