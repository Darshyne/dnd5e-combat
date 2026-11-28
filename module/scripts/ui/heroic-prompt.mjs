
import { setHeroicPrompt } from "../adapter/heroic.mjs";
import { route } from "../runtime/router.mjs";
import { loc } from "../runtime/shared.mjs";

let dismissCurrent;

/** A new action or roll closes the open pill (the original roll is kept). */
function dismissOpen() {
  dismissCurrent?.();
}

/** Registers the pill with the adapter and its closures with the router. */
export function registerHeroicUI() {
  setHeroicPrompt(heroicPrompt);
  for ( const hook of ["dnd5e.preUseActivity", "dnd5e.preRollD20TestV2", "dnd5e.preRollDamageV2"] ) {
    route(hook, dismissOpen, { label: "Heroic Inspiration: pill not closed" });
  }
}

/** One heroism prompt per client. Esc and new actions keep the original roll. */
export function heroicPrompt(actor, { options }, seconds) {
  dismissCurrent?.();
  if (!options.length) return null;

  const deadline = Date.now() + seconds * 1000;
  const title = loc("Heroique.Nom");
  const pill = document.createElement("div");
  pill.className = "das-at-cost-pill das-heroic-pill";
  pill.setAttribute("role", "group");
  pill.setAttribute("aria-label", title);
  pill.innerHTML = '<svg class="das-at-cost-pill__ring" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15"></circle></svg>'
    + '<i class="fa-solid fa-star das-heroic-pill__icon" aria-hidden="true"></i>';
  const heading = document.createElement("b");
  heading.textContent = title;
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
    const timeout = setTimeout(dismiss, seconds * 1000);
    dismissCurrent = dismiss;

    function finish(id) {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      cancelAnimationFrame(frame);
      events.abort();
      if (dismissCurrent === dismiss) dismissCurrent = undefined;
      dock.remove();
      resolve(id === null ? null : { id });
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
    close.title = loc("Menu.Fermer");
    close.setAttribute("aria-label", close.title);
    const reroll = button(loc("Relance.Oui"), () => {
      if (options.length === 1) return finish(options[0].id);
      const dice = options.map(option => {
        const caption = loc(option.kept ? "Heroique.Garde" : "Heroique.Ecarte");
        const control = button(option.value + " · " + caption, () => finish(option.id));
        control.title = loc("Heroique.RelancerUn", { value: option.value });
        return control;
      });
      reroll.replaceWith(...dice);
      dice[0].focus();
    });
    pill.append(reroll, close);

    document.addEventListener("keydown", event => {
      if (event.key === "Escape") dismiss();
    }, { signal: events.signal });

    function tick() {
      const token = canvas?.ready ? actor.getActiveTokens?.()?.find(t => t.visible && !t.destroyed) : null;
      if (token && canvas.clientCoordinatesFromCanvas) {
        const point = canvas.clientCoordinatesFromCanvas({ x: token.center.x, y: token.y });
        pill.classList.add("floating");
        pill.style.left = Math.round(point.x) + "px";
        pill.style.top = Math.round(point.y) + "px";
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
