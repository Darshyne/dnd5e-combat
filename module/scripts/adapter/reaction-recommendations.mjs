const providers = new Map();
let diagnostic = (entry, err) => console.warn(`dnd5e-combat | ${entry.label}`, err);

export function setRecommendationDiagnostic(fn) { diagnostic = fn; }

/** Register an awaited choice for offered reaction options. Automatic NPC choices require explicit opt-in. Returns unsubscribe. */
export function registerRecommendationProvider({ id, recommend }={}) {
  if ( typeof id !== "string" || !id.trim() || typeof recommend !== "function" ) {
    throw new TypeError("A provider needs a non-empty id and a recommend(context) function");
  }
  if ( providers.has(id) ) throw new Error(`Reaction recommendation provider "${id}" is already registered`);
  const provider = { id, recommend };
  providers.set(id, provider);
  return () => { if ( providers.get(id) === provider ) providers.delete(id); };
}

export async function reactionRecommendation(context) {
  const allowed = new Set([...context.options.map(option => option.id), "none"]);
  for ( const provider of [...providers.values()] ) {
    let timer;
    try {
      const recommendation = await Promise.race([
        Promise.resolve().then(() => provider.recommend(context)),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("Reaction recommendation timed out")), 1500);
        })
      ]);
      if ( providers.get(provider.id) !== provider || recommendation == null ) continue;
      if ( !allowed.has(recommendation.optionId) ) throw new Error("Recommendation is not an offered option ID");
      return Object.freeze({ optionId: recommendation.optionId, automatic: recommendation.automatic === true });
    } catch(err) {
      diagnostic({ hook: "reactionRecommendation", label: `reaction provider "${provider.id}"`, level: "warn" }, err);
    } finally { clearTimeout(timer); }
  }

  return null;
}

export function recommendationOptions(options) {
  return Object.freeze(options.map((option, i) => Object.freeze({
    ...Object.fromEntries(Object.entries(option).filter(([, value]) => value == null || ["string", "number", "boolean"].includes(typeof value))),
    activityUuid: option.activity ?? null, id: `use${i}`
  })));
}
