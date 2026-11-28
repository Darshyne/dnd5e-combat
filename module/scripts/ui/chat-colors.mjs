import { factionOf, factionSettings } from "../adapter/factions.mjs";
import { PARTY } from "../core/factions.mjs";

const valid = color => /^#[0-9a-f]{6}$/i.test(String(color ?? ""));
const gray = "#888888";

function factionColor(id) {
  const color = factionSettings().factions.find(f => f.id === id)?.color;
  return valid(color) ? color : gray;
}

function chatColorsOf(message, { playerBackground="user" }={}) {
  if ( message.isContentVisible === false ) return null;
  const speaker = message.speaker ?? {};
  const token = game.scenes?.get(speaker.scene)?.tokens.get(speaker.token);
  const actor = token?.actor ?? message.getAssociatedActor?.() ?? message.speakerActor
    ?? globalThis.ChatMessage?.getSpeakerActor?.(speaker);
  if ( actor?.type === "character" || actor?.hasPlayerOwner ) {
    const owns = user => !user.isGM && actor.testUserPermission?.(user, "OWNER");
    const owner = game.users.find(user => user.character?.id === actor.id && owns(user))
      ?? (message.author && owns(message.author) ? message.author : null)
      ?? game.users.find(owns);
    const party = factionColor(PARTY);
    const userColor = valid(owner?.color) ? String(owner.color) : gray;
    return { background: playerBackground === "party" ? party : userColor, border: party };
  }
  if ( actor ) {
    const color = factionColor(factionOf(token ?? { actor }));
    return { background: color, border: color };
  }
  const color = !message.author?.isGM && valid(message.author?.color) ? String(message.author.color) : null;
  return color ? { background: color, border: color } : null;
}

/** The tint of the speaker, never that of the victim nor of the GM rolling for an NPC. */
export function chatColorOf(message, options) {
  return chatColorsOf(message, options)?.background ?? null;
}

export function renderChatColors(message, html, enabled, options) {
  const colors = enabled ? chatColorsOf(message, options) : null;
  html.classList.toggle("das-chat-colored", !!colors);
  if ( colors ) {
    html.style.setProperty("--das-chat-color", colors.background);
    html.style.setProperty("--das-chat-border-color", colors.border);
  } else {
    html.style.removeProperty("--das-chat-color");
    html.style.removeProperty("--das-chat-border-color");
  }
}

export function refreshChatColors(enabled, options) {
  for ( const html of document.querySelectorAll(".chat-message[data-message-id]") ) {
    const message = game.messages.get(html.dataset.messageId);
    if ( message ) renderChatColors(message, html, enabled, options);
  }
}
