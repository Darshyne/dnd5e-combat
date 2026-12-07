# Public choice API

## Asking a choice

`api.choose(actor, { item?, prompt?, options, untimed?, seconds? })` asks the player of `actor`
(on their client; the GM if nobody answers) to pick one of `options`
(`[{ id, label, img?, cost?, hint? }]`, `cost` shown as a badge). It returns the id, or null.
A neighbouring interface replaces the window with `api.ui.setChoicePicker(fn)`, where
`fn(actor, { title, prompt, options, signal })` returns the id or null; `signal` aborts when
the window timeout passes (the first option is then taken). A failing picker falls back to the
window.
