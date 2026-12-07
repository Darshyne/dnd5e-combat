import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../module/scripts/runtime/shared.mjs", () => ({ loc: key => key }));
vi.mock("../module/scripts/runtime/router.mjs", () => ({ route: vi.fn() }));
vi.mock("../module/scripts/adapter/heroic.mjs", () => ({ setHeroicPill: vi.fn() }));
import { route } from "../module/scripts/runtime/router.mjs";
import { heroicPill, registerHeroicUI } from "../module/scripts/ui/heroic-prompt.mjs";

class Element extends EventTarget {
  children = [];
  classes = new Set();
  classList = { add: c => this.classes.add(c), remove: c => this.classes.delete(c) };
  style = { setProperty: vi.fn() };
  constructor(tagName) { super(); this.tagName = tagName; }
  setAttribute() {}
  append(...children) { for ( const child of children ) { child.parent = this; this.children.push(child); } }
  remove() { this.parent.children = this.parent.children.filter(c => c !== this); }
  replaceWith(...children) {
    const at = this.parent.children.indexOf(this);
    for ( const child of children ) child.parent = this.parent;
    this.parent.children.splice(at, 1, ...children);
  }
  click() { this.dispatchEvent(new Event("click")); }
  focus = vi.fn();
}

const dice = [{ id: "keep", label: "Keep" }, { id: "0", label: "3", caption: "d6 fire" }, { id: "1", label: "6", caption: "d6 fire" }];
let controller;
let token;
const open = (options=dice) => heroicPill({ getActiveTokens: () => token ? [token] : [] },
  { options, prompt: "Roll: 9", signal: controller.signal, seconds: 20 });
const pill = () => document.body.children[0].children[0];
const buttons = () => pill().children.filter(c => c.tagName === "button");

beforeEach(() => {
  vi.clearAllMocks();
  controller = new AbortController();
  token = { visible: true, center: { x: 100 }, y: 80 };
  const document = new EventTarget();
  document.body = new Element("body");
  document.createElement = tag => new Element(tag);
  vi.stubGlobal("document", document);
  vi.stubGlobal("canvas", { ready: true, clientCoordinatesFromCanvas: point => point });
  vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
});
afterEach(() => { controller.abort(); vi.unstubAllGlobals(); });

describe("discreet Heroic Inspiration pill", () => {
  it("does not steal focus on opening, then lets the player choose one of several dice", async () => {
    const pending = open();
    const reroll = buttons()[0];
    expect(reroll.focus).not.toHaveBeenCalled();
    reroll.click();
    expect(buttons().map(b => b.textContent)).toEqual(["3 · d6 fire", "6 · d6 fire", ""]);
    expect(buttons()[0].focus).toHaveBeenCalledOnce();
    buttons()[1].click();
    await expect(pending).resolves.toBe("1");
    expect(document.body.children).toEqual([]);
    expect(cancelAnimationFrame).toHaveBeenCalledWith(1);
  });

  it("accepts a single die directly and never selects Keep as a reroll", async () => {
    const pending = open(dice.slice(0, 2));
    buttons()[0].click();
    await expect(pending).resolves.toBe("0");
  });

  it.each(["escape", "close", "abort", "action"])("%s keeps the original roll and removes the UI", async how => {
    registerHeroicUI();
    const pending = open();
    if ( how === "escape" ) {
      const event = new Event("keydown");
      event.key = "Escape";
      document.dispatchEvent(event);
    } else if ( how === "close" ) buttons().at(-1).click();
    else if ( how === "abort" ) controller.abort();
    else route.mock.calls.find(([hook]) => hook === "dnd5e.preUseActivity")[1]();
    await expect(pending).resolves.toBeNull();
    expect(document.body.children).toEqual([]);
  });

  it("replaces a previous offer and falls back to the dock without a visible token", async () => {
    const first = open();
    expect(pill().classes.has("floating")).toBe(true);
    expect(pill().style.left).toBe("100px");
    token = null;
    const second = open();
    await expect(first).resolves.toBeNull();
    expect(document.body.children).toHaveLength(1);
    expect(pill().classes.has("floating")).toBe(false);
    controller.abort();
    await expect(second).resolves.toBeNull();
  });

  it("does not open a stale offer", () => {
    controller.abort();
    expect(open()).toBeNull();
    expect(document.body.children).toEqual([]);
  });
});
