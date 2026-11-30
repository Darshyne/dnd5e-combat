/**
 * Issue #176: copies DAS settings between worlds: the table's (`world`, the GM) or a computer's own (`client`, anyone). Pure part
 * (no Foundry): build the exported file and compare it
 * with the current settings. The settings window (ui/settings.mjs) reads and writes the file, then stages accepted values.
 */

export const SETTINGS_EXPORT_FORMAT = "das-settings";
export const SETTINGS_EXPORT_VERSION = 1;
export const SETTINGS_EXPORT_SCOPES = Object.freeze(["world", "client"]);

const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Only values that differ from their default are written; on import, a listed module's missing settings return to their default.
 * @param {{ namespace: string, version?: string, settings: Map<string, { value: unknown, default: unknown }> }[]} modules
 * @param {{ scope: "world"|"client", world?: string, system?: string, systemVersion?: string, foundry?: string, exportedAt?: string }} [meta]
 */
export function buildSettingsExport(modules, meta={}, equals=sameJson) {
  return {
    format: SETTINGS_EXPORT_FORMAT, formatVersion: SETTINGS_EXPORT_VERSION, ...meta,
    modules: Object.fromEntries(modules.map(m => [m.namespace, { version: m.version ?? null,
      settings: Object.fromEntries([...m.settings].filter(([, s]) => !equals(s.value, s.default)).map(([key, s]) => [key, s.value])) }]))
  };
}

/** Whether a value fits a setting's kind, choices and bounds. Unknown kinds are accepted (JSON already restricts the value). */
export function validSettingValue(spec, value) {
  if ( value === undefined ) return false;
  if ( spec.choices ) return Object.keys(spec.choices).includes(String(value));
  if ( spec.kind === "Boolean" ) return typeof value === "boolean";
  if ( spec.kind === "Number" ) {
    if ( (typeof value !== "number") || !Number.isFinite(value) ) return false;
    return !spec.range || ((value >= spec.range.min) && (value <= spec.range.max));
  }
  if ( (spec.kind === "String") || (spec.kind === "Color") ) return typeof value === "string";
  return true;
}

/**
 * Compares an exported file with the current settings of the file's scope (`data.scope`, checked by the caller's `scope`).
 * @param {unknown} data  the parsed file
 * @param {Map<string, Map<string, { kind?: string, choices?: object, range?: { min: number, max: number }, value: unknown,
 *   default: unknown }>>} current  the window's settings of that scope by module, then key
 * @param {(a: unknown, b: unknown) => boolean} [equals]
 * @returns {{ ok: false, error: "format"|"scope" } | { ok: true, changes: object[], unchanged: number, unknown: string[], invalid: string[],
 *   modules: string[], missingModules: string[] }}  a change has `reset: true` when it restores a default
 */
export function planSettingsImport(data, current, equals=sameJson, scope=data?.scope) {
  if ( (data?.format !== SETTINGS_EXPORT_FORMAT) || (data.formatVersion !== SETTINGS_EXPORT_VERSION)
    || !SETTINGS_EXPORT_SCOPES.includes(data.scope)
    || !data.modules || (typeof data.modules !== "object") || Array.isArray(data.modules) ) return { ok: false, error: "format" };
  if ( data.scope !== scope ) return { ok: false, error: "scope" };
  const plan = { ok: true, changes: [], unchanged: 0, unknown: [], invalid: [], modules: [], missingModules: [] };
  for ( const [namespace, entry] of Object.entries(data.modules) ) {
    const settings = current.get(namespace);
    if ( !settings ) {
      plan.missingModules.push(namespace);
      continue;
    }
    plan.modules.push(namespace);
    const values = entry?.settings;
    if ( !values || (typeof values !== "object") || Array.isArray(values) ) {
      plan.invalid.push(namespace);
      continue;
    }
    for ( const [key, value] of Object.entries(values) ) {
      const id = `${namespace}.${key}`;
      const spec = settings.get(key);
      if ( !spec ) plan.unknown.push(id);
      else if ( !validSettingValue(spec, value) ) plan.invalid.push(id);
      else if ( equals(spec.value, value) ) plan.unchanged += 1;
      else plan.changes.push({ id, namespace, key, from: spec.value, to: value });
    }
    for ( const [key, spec] of settings ) {
      if ( Object.hasOwn(values, key) ) continue;
      if ( equals(spec.value, spec.default) ) plan.unchanged += 1;
      else plan.changes.push({ id: `${namespace}.${key}`, namespace, key, from: spec.value, to: spec.default, reset: true });
    }
  }
  return plan;
}
