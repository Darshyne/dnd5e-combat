/**
 * EXPERIMENTAL (branch experimental/stack-unfold) — what is neither a token nor a door in the unfolded stack: a chest, a pile of
 * objects, a trap, a lever… that a neighbour module declares under the pointer for the context menu's portraits (hook `pointTargets`,
 * ui/menu-declared.mjs, spec MNU-130). Each one gets a chip under the creatures standing on it. The engine names none of them.
 *
 * Read as the menu reads them: only what the neighbour pushes for this user and the token in hand, and only what has a menu. A chip
 * is a picture: a press on it asks the neighbour again, and opens the menu of what is still declared there.
 */

import { declaredAt, declaredEntries } from "./menu-declared.mjs";
import { portraitOf } from "./menu-stack.mjs";
import { actingToken } from "./pointer.mjs";

/** The chip of a thing: a dark disc, its image or its icon on it. Sizes on a face one unit wide. */
const DISC = 0x2b2620;
const RIM = 0xb9a57a;
/** The disc is drawn this large, then brought back to one unit: a circle drawn half a pixel wide would come out as a polygon. */
const DISC_PX = 128;
const IMAGE_SPAN = 0.7;
const GLYPH_PX = 96;
const GLYPH_SPAN = 0.5;
/** The ring of a picked thing: it has no border on the board to take its colour from. */
export const THING_RING = 0xffffff;

/**
 * The declared elements under a point of the scene, as chips: `{ id, name, img | icon, elevation, point }`. Empty when no menu would
 * open there for this user: a player with no token in hand, the GM with several selected (MNU-70).
 * @param {{ x: number, y: number }} point
 */
export function thingsAt(point) {
  const me = actingToken();
  if ( !me && (!game.user.isGM || canvas.tokens.controlled.length) ) return [];
  return declaredAt(point, me).filter(target => declaredEntries(target).length)
    .map(target => ({ id: target.id, elevation: target.declared.elevation, point: target.point, ...portraitOf(target) }));
}

/** The menu target of a chip's thing as its module declares it now, for the token in hand now; null when it is no longer there. */
export function thingTarget(thing) {
  const me = actingToken();
  if ( !me && (!game.user.isGM || canvas.tokens.controlled.length) ) return null;
  return declaredAt(thing.point, me).find(target => target.id === thing.id) ?? null;
}

/**
 * The character Font Awesome draws for these classes (`fa-solid fa-box-open`), read from the page's own stylesheet: the first quoted
 * string of the icon's `content` (Font Awesome writes `"<character>" / ""`, the second string being its spoken text).
 */
function glyphOf(icon) {
  const probe = document.createElement("i");
  probe.className = icon;
  probe.style.cssText = "position: absolute; visibility: hidden;";
  document.body.append(probe);
  try { return /^["']([^"']+)["']/.exec(getComputedStyle(probe, "::before").content)?.[1] ?? ""; }
  finally { probe.remove(); }
}

/** Puts an image on a face, fitted in its disc. */
function fit(face, texture) {
  const sprite = face.addChild(new PIXI.Sprite(texture));
  sprite.anchor.set(0.5);
  sprite.scale.set(IMAGE_SPAN / Math.max(texture.orig.width, texture.orig.height, 1));
  sprite.tint = face.dasTint;
}

/**
 * The face of a thing's chip. `plain`: the disc alone, for the chip's edge. An image not loaded yet comes when it is.
 * @param {{ img?: string, icon?: string }} thing
 * @param {number} [tint]
 */
export function thingFace(thing, tint=0xffffff, plain=false) {
  const face = new PIXI.Container();
  face.dasTint = tint;
  const disc = face.addChild(new PIXI.Graphics().beginFill(DISC).lineStyle({ width: DISC_PX * 0.03, color: RIM }).drawCircle(0, 0, DISC_PX / 2).endFill());
  disc.scale.set(1 / DISC_PX);
  // One tint for the whole face, as a token's sprite has: the light the other chips lose while one is picked.
  Object.defineProperty(face, "tint", { set(value) { face.dasTint = value; for ( const child of face.children ) child.tint = value; } });
  face.tint = tint;
  if ( plain ) return face;
  if ( thing.img ) {
    const texture = foundry.canvas.getTexture(thing.img);
    if ( texture?.valid ) fit(face, texture);
    else foundry.canvas.loadTexture(thing.img).then(loaded => { if ( loaded?.valid && !face.destroyed ) fit(face, loaded); });
    return face;
  }
  const glyph = face.addChild(new PIXI.Text(glyphOf(thing.icon), { fontFamily: ["Font Awesome 6 Pro", "Font Awesome 6 Free", "FontAwesome"],
    fontWeight: "900", fontSize: GLYPH_PX, fill: 0xffffff }));
  glyph.anchor.set(0.5);
  glyph.scale.set(GLYPH_SPAN / GLYPH_PX);
  glyph.tint = tint;
  return face;
}
