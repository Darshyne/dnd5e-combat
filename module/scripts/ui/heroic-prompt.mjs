import { setHeroicPill } from "../adapter/heroic.mjs";
import { route } from "../runtime/router.mjs";
import { loc } from "../runtime/shared.mjs";

let dismissCurrent;

/** Registers the optional pill; a new action or roll keeps the previous roll. */
export function registerHeroicUI() {
  setHeroicPill(heroicPill);
  for ( const hook of ["dnd5e.preUseActivity", "dnd5e.preRollD20TestV2", "dnd5e.preRollDamageV2"] ) {
    route(hook, () => { dismissCurrent?.(); }, { label: "Heroic Inspiration: pill not closed" });
  }
}

/** Offers a reroll without taking focus; the adapter owns the deadline and aborts when no longer waiting. */
export function heroicPill(actor, { options, prompt, signal, seconds }) {
  dismissCurrent?.();
  const dice = options.filter(option => option.id !== "keep");
  if ( signal.aborted || !dice.length ) return null;

  const deadline = Date.now() + seconds * 1000;
  const pill = document.createElement("div");
  pill.className = "das-at-cost-pill das-heroic-pill";
  pill.setAttribute("role", "group");
  pill.setAttribute("aria-label", loc("Heroique.Nom"));
  pill.title = prompt ?? "";
  pill.innerHTML = '<svg class="das-at-cost-pill__ring" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15"></circle></svg>'
    + '<i class="fa-solid fa-star das-heroic-pill__icon" aria-hidden="true"></i>';
  const heading = document.createElement("b");
  heading.textContent = loc("Heroique.Nom");
  pill.append(heading);
  const dock = document.createElement("div");
  dock.id = "das-heroic-dock";
  dock.append(pill);
  document.body.append(dock);

  return new Promise(resolve => {
    let frame;
    let finished = false;
    const events = new AbortController();
    const dismiss = () => finish(null);
    dismissCurrent = dismiss;

    function finish(id) {
      if ( finished ) return;
      finished = true;
      cancelAnimationFrame(frame);
      events.abort();
      if ( dismissCurrent === dismiss ) dismissCurrent = undefined;
      dock.remove();
      resolve(id);
    }

    function button(label, onClick) {
      const control = document.createElement("button");
      control.type = "button";
      control.textContent = label;
      control.addEventListener("click", onClick, { once: true });
      return control;
    }

    const close = button("", dismiss);
    close.className = "das-heroic-pill__dismiss";
    close.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';
    close.title = loc("Heroique.Garder");
    close.setAttribute("aria-label", close.title);
    const reroll = button(loc("Heroic.Reroll"), () => {
      if ( dice.length === 1 ) return finish(dice[0].id);
      const controls = dice.map(option => {
        const control = button(option.caption ? `${option.label} · ${option.caption}` : option.label, () => finish(option.id));
        if ( option.tooltip ) control.title = option.tooltip;
        return control;
      });
      reroll.replaceWith(...controls);
      controls[0].focus();
    });
    if ( dice.length === 1 && dice[0].tooltip ) reroll.title = dice[0].tooltip;
    pill.append(reroll, close);

    pill.addEventListener("click", event => event.stopPropagation(), { signal: events.signal });
    document.addEventListener("keydown", event => { if ( event.key === "Escape" ) dismiss(); }, { signal: events.signal });
    signal.addEventListener("abort", dismiss, { once: true, signal: events.signal });

    function tick() {
      const token = canvas?.ready ? actor?.getActiveTokens?.()?.find(t => t.visible && !t.destroyed) : null;
      if ( token && canvas.clientCoordinatesFromCanvas ) {
        const point = canvas.clientCoordinatesFromCanvas({ x: token.center.x, y: token.y });
        pill.classList.add("floating");
        pill.style.left = `${Math.round(point.x)}px`;
        pill.style.top = `${Math.round(point.y)}px`;
      } else {
        pill.classList.remove("floating");
        pill.style.left = pill.style.top = "";
      }
      pill.style.setProperty("--left", String(Math.max(0, (deadline - Date.now()) / (seconds * 1000))));
      frame = requestAnimationFrame(tick);
    }
    tick();
  });
}
