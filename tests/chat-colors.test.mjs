import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { refreshFactionTable } from "../module/scripts/adapter/factions.mjs";
import { useFactionTable } from "../module/scripts/core/factions.mjs";
import { chatColorOf, renderChatColors, refreshChatColors } from "../module/scripts/ui/chat-colors.mjs";

describe("chat speaker faction and owning-player colors", () => {
  let gm, player, actor, message;
  const fakeCard = () => {
    const classes = new Set(), properties = new Map();
    return {
      classes, properties,
      html: {
        classList: { toggle: (key, on) => on ? classes.add(key) : classes.delete(key) },
        style: { setProperty: (key, value) => properties.set(key, value), removeProperty: key => properties.delete(key) }
      }
    };
  };
  beforeEach(() => {
    gm = { id: "gm", isGM: true, color: "#ff0000" };
    player = { id: "player", isGM: false, color: "#12abcd", character: { id: "hero" } };
    actor = {
      id: "npc", type: "npc", hasPlayerOwner: false,
      getFlag: () => "undead", testUserPermission: user => user.id === player.id
    };
    message = { author: gm, getAssociatedActor: () => actor };
    vi.stubGlobal("game", {
      users: [gm, player], scenes: new Map(),
      settings: { get: (module, key) => key === "factionRules" ? true : {
        factions: [{ id: "party", color: "#123456" }, { id: "undead", color: "#aa44ff" }], relations: {}
      } }
    });
    refreshFactionTable(null);
  });
  afterEach(() => {
    useFactionTable(null);
    vi.unstubAllGlobals();
  });

  it("an NPC card uses the NPC faction, not the GM color", () => {
    expect(chatColorOf(message)).toBe("#aa44ff");
  });
  it("a player character uses its assigned owner's color when the GM rolls", () => {
    actor.id = "hero";
    actor.type = "character";
    expect(chatColorOf(message)).toBe("#12abcd");
  });
  it("an unassigned player-owned character still uses an owning player's color", () => {
    actor.type = "character";
    expect(chatColorOf(message)).toBe("#12abcd");
  });
  it("an exact speaking token's faction overrides the associated actor's faction", () => {
    message.speaker = { scene: "scene", token: "token" };
    game.scenes.set("scene", { tokens: new Map([["token", { actor, getFlag: () => "party" }]]) });
    expect(chatColorOf(message)).toBe("#123456");
  });
  it("an NPC without a faction is gray, even when a player authored the message", () => {
    actor.getFlag = () => "none";
    message.author = player;
    expect(chatColorOf(message)).toBe("#888888");
  });
  it("does not read actors or disclose faction colors for hidden content", () => {
    message.isContentVisible = false;
    message.getAssociatedActor = vi.fn();
    expect(chatColorOf(message)).toBeNull();
    expect(message.getAssociatedActor).not.toHaveBeenCalled();
  });
  it("refreshes after the owner changes color and rejects invalid user colors", () => {
    actor.type = "character";
    player.color = "#654321";
    expect(chatColorOf(message)).toBe("#654321");
    player.color = "red; display:none";
    expect(chatColorOf(message)).toBe("#888888");
  });
  it("actorless system messages are not colored, normal player speech can be", () => {
    message.getAssociatedActor = () => null;
    expect(chatColorOf(message)).toBeNull();
    message.author = player;
    expect(chatColorOf(message)).toBe("#12abcd");
  });
  it("a PC keeps its owner's background but uses the configured party border despite its explicit faction", () => {
    actor.type = "character";
    const { html, properties } = fakeCard();
    renderChatColors(message, html, true);
    expect(properties.get("--das-chat-color")).toBe("#12abcd");
    expect(properties.get("--das-chat-border-color")).toBe("#123456");
  });
  it("an NPC uses its own faction for both the background and the left stripe", () => {
    const { html, properties } = fakeCard();
    renderChatColors(message, html, true, { playerBackground: "party" });
    expect(properties.get("--das-chat-color")).toBe("#aa44ff");
    expect(properties.get("--das-chat-border-color")).toBe("#aa44ff");
  });
  it("the party-background option changes only a PC's background, not its party border", () => {
    actor.type = "character";
    const { html, properties } = fakeCard();
    renderChatColors(message, html, true, { playerBackground: "party" });
    expect(properties.get("--das-chat-color")).toBe("#123456");
    expect(properties.get("--das-chat-border-color")).toBe("#123456");
    renderChatColors(message, html, true, { playerBackground: "user" });
    expect(properties.get("--das-chat-color")).toBe("#12abcd");
    expect(properties.get("--das-chat-border-color")).toBe("#123456");
  });
  it("rerendering after disabling the preference removes the old tint and border color", () => {
    const { html, classes, properties } = fakeCard();
    renderChatColors(message, html, true);
    expect(properties.get("--das-chat-color")).toBe("#aa44ff");
    renderChatColors(message, html, false);
    expect(properties.has("--das-chat-color")).toBe(false);
    expect(properties.has("--das-chat-border-color")).toBe(false);
    expect(classes.has("das-chat-colored")).toBe(false);
  });
  it("changing the background preference recolors existing PC cards without rebuilding the chat log", () => {
    const pc = { ...actor, type: "character" };
    const pcMessage = { ...message, getAssociatedActor: () => pc };
    const pcCard = fakeCard(), npcCard = fakeCard();
    pcCard.html.dataset = { messageId: "pc" };
    npcCard.html.dataset = { messageId: "npc" };
    game.messages = new Map([["pc", pcMessage], ["npc", message]]);
    vi.stubGlobal("document", { querySelectorAll: () => [pcCard.html, npcCard.html] });
    renderChatColors(pcMessage, pcCard.html, true);
    renderChatColors(message, npcCard.html, true);

    refreshChatColors(true, { playerBackground: "party" });

    expect(pcCard.properties.get("--das-chat-color")).toBe("#123456");
    expect(pcCard.properties.get("--das-chat-border-color")).toBe("#123456");
    expect(npcCard.properties.get("--das-chat-color")).toBe("#aa44ff");
    expect(npcCard.properties.get("--das-chat-border-color")).toBe("#aa44ff");
  });
  it("disabling colors clears existing cards immediately", () => {
    const card = fakeCard();
    card.html.dataset = { messageId: "npc" };
    game.messages = new Map([["npc", message]]);
    vi.stubGlobal("document", { querySelectorAll: () => [card.html] });
    renderChatColors(message, card.html, true);

    refreshChatColors(false);

    expect(card.properties.size).toBe(0);
    expect(card.classes.has("das-chat-colored")).toBe(false);
  });
});
