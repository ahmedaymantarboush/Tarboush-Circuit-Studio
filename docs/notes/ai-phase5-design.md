# Phase 5 AI: provider interface and key storage

Status: implemented on branch `p5/ai-provider` (off `p5/ai-safety`). Secure-store behaviour on Windows and macOS is **unverified**: it is tested only with a fake `safeStorage`, and no real Electron run was possible.

No external documentation is cited here. The OpenAI-compatible request shape (`POST {base}/chat/completions`, `response_format: {type: "json_object"}`, `choices[0].message.content`, `finish_reason: "length"`) is implemented from general knowledge and is exercised only against a fake fetch. It still needs a check against a real local server (Ollama or LM Studio) by Ahmed.

## Provider interface (`src/services/ai/provider.ts`)
`AiProvider { id, generate({system, contents, temperature, model, signal}) -> {reply, raw}, listModels? }`.
`runTurn` takes `input.provider`; without one it uses the settings (`provider` set) or the old behaviour (key means Gemini, no key means the web-session fallback), so existing tests and users are unaffected.

| id | file | key | notes |
|---|---|---|---|
| gemini | gemini.ts | required (browser) / in OS keychain (desktop) | strict, flat, then no-schema negotiation unchanged |
| openai-compat | providers/openaiCompat.ts | optional | works with local servers, free; output contract added to the prompt |
| web-session | webSession.ts | none | unofficial fallback, unchanged |
| fake | providers/fake.ts | none | scripted replies, records calls, errors when the script runs out |

`createProvider` returns `null` when nothing usable is configured, so no request is attempted. No paid service is selected by default.

## Keys (desktop)
- `desktop/aiIpc.cjs`, channels: `ai:status`, `ai:saveKey`, `ai:clearKey`, `ai:request`, `ai:cancel`. No channel returns a key.
- Keys are encrypted with `safeStorage` through the same `createTokenStore` as the GitHub token (now with `blobName` and `validate` options), one file per provider: `ai-key-<provider>.bin`. Without OS encryption the key is session-only and nothing is written.
- `ai:request` is a proxy. The page sends provider, URL, method, body and a request id. Main checks the URL, adds the key header itself, and returns `{status, body}`. Client headers are not accepted at all.
  - Gemini: only `https://generativelanguage.googleapis.com/v1beta/...`, no credentials in URL, no `..`.
  - OpenAI-compatible: https anywhere, or http on `127.0.0.1`, `localhost`, `[::1]`; the request URL must sit under the given base URL.
  - GET or POST only, body at most 2 MB, reply at most 8 MB, 180 s timeout, redirects refused, key scrubbed from replies and errors, cancel by request id.
  - Every call must come from the app's own main frame (`isAppFrame`).
- OpenAI-compatible keys are bound to the origin they were saved for (the saved base URL, origin plus path, is stored inside the encrypted blob with the key; the page's own baseUrl is ignored when a key is saved). A request whose address has a different origin is refused before anything is sent, so a compromised page cannot redirect a saved key to another host. Changing the address means saving the key again.
- The CSP is unchanged: requests go through main, not the renderer.
- Renderer: on desktop `apiKey` is never kept in settings or localStorage; an old plain-text key is moved into the keychain once. In a plain browser the key stays in localStorage and the settings say so.

## Tests
`aiProviders.test.ts` (agent loop with the fake provider: read, edit, repair loop, blind-edit discard, failure; request shapes; desktop transport), `aiKeyProxy.test.ts` (allowlist, key injection, no key in replies, caps, cancel, blob names, packaging).

## Not done in this slice
Truncated-file guard, all-or-nothing apply, repair-loop round budget, MAX_TOKENS retry, prompt-injection delimiting, history compaction.


## Hardening after QA
Private, link-local and metadata IP literals (and .local/.internal names) are refused over https. Replies are read as a stream and cut off at 8 MB instead of buffering with res.text(). Pin tests cover userinfo, hostname/port look-alikes, other loopback ports and content-length.

Origin and key are stored separated by a newline (it cannot occur in a URL or a key). A blob without a bound address is treated as not saved. Also refused over https: `localhost.` with a trailing dot, `*.localhost`, and 100.64.0.0/10 (carrier-grade NAT). **Not covered:** DNS rebinding, where a public-looking name resolves to a private IP. Closing that needs a resolve-and-check step in main.

## Agent loop (branch p5/ai-agent-loop)
Repairs now have their own budget (2) and no longer share the file-read round limit, so a turn with several read rounds can still be repaired. For a file shown to the model clipped at 120,000 characters, a `write_file`, and any `replace_lines` or `splice` that reaches past the last complete line the model saw, are dropped with an explanation (they would delete unseen text). Find-based edits and line edits inside the visible part are still allowed. Find-based edits are not checked against the clipped part. The file-read cap is 5 rounds, pinned by a test. Still open: MAX_TOKENS retry, all-or-nothing apply, prompt-injection delimiting, history compaction.

## Prompt-injection delimiting (branch p5/ai-inject)
Project data and file contents are wrapped in blocks with a random per-request id (PROJECT_DATA_id, FILE_DATA_id). Project name, labels, paths, custom part names and fault text are flattened to one line, so they cannot start a fake section or forge the closing marker. This lowers the risk; it does not remove it, because the model may still follow text inside data. The real protection is that nothing is applied without the user approving the proposal. Full diff display of proposals in the UI is not done yet.

Clipped-file guard, complete rules: for a file shown clipped, these are dropped: write_file; replace_lines or splice that start or reach past the last complete line the model saw (a splice deleteLength must also end inside it); delete, and any edit with replaceAll, whose find text also occurs in the hidden tail. Over-strict on purpose: if the first line alone is longer than the clip, replace_lines is refused (find-based edits, prepend and append still work). Find-based single edits are not checked against the hidden tail.

All find-based kinds (replace, delete, insert_after, insert_before) on a clipped file: the places the edit would touch are resolved with the same rule the edit uses (first match, or nearest to the line hint, or all with replaceAll) and every one must end inside the complete lines the model saw. A match straddling the clip boundary, or inside the partly shown last line, is dropped. An empty find fails at apply as before.
## All-or-nothing apply (branch p5/ai-atomic)
`applyOperations` has an `atomic` option and an `applied` flag: with `atomic`, any failure returns the project unchanged while results still list what failed. The panel previews best-effort (so the user sees every diff and each failure) but disables Apply while any selected change fails. The user can uncheck the failing change or ask the AI to fix it. Behaviour change: before, failed changes were skipped and the rest applied.

All-or-nothing, as built: the panel and the editor preview both call applyOperations with `atomic: true`, so a failing selected change leaves the preview unchanged and lists the failure. Apply is disabled while a selected change fails, the click does nothing, and `applyAiProject` in App.tsx refuses any project that is not marked complete. The user can uncheck the failing change or ask the AI to fix it.

## Robustness (branch p5/ai-robust)
A reply cut off by the token limit (Gemini MAX_TOKENS, OpenAI-compatible finish_reason length) is flagged with `cutOff`. The agent loop retries once per turn, adding an instruction to reply smaller (fewer operations, targeted edits); a second cut-off is reported as it is. Gemini schema negotiation (strict, flat, none) is now stored per provider instance instead of in a module variable, so two providers or two keys no longer affect each other. The module-level state remains only for legacy callers and tests.

## Diff display (branch p5/ai-diffopen)
DiffView never truncated changed lines. The gap was that each file started collapsed. Now a proposal touching 3 or fewer files shows its diffs open, and a larger one starts collapsed with a hint beside Apply: "N files changed, none opened", which clears once any diff is opened. Apply is not blocked by it.
## Custom part pins (branch p5/ai-pins)
update_component_definition now refuses to drop a pin that a placed part still has a wire on (error names the pins and wires). Behaviours that are not strictly checked (servo, stepper, relay, dht, ultrasonic, lcd1602, oled, tft, neopixel, keypad and others in the catalog; generic buses and user-logic behaviours excluded) now give a warning, not an error, when a custom part lacks the pin ids that at least half of the catalog parts with that behaviour use. Pinouts the model invents are still unverifiable.

## Pin warning edge tests (p5/ai-pins2)

Tests only, no code change: the soft pin-id warning fires when exactly one usual pin is missing, and also on `update_component_definition`. Checked by temporarily requiring two missing pins, which failed the new tests.

## History compaction (p5/ai-history3)

Every request used to send the whole saved chat (up to 200 messages). `compactHistory` in `history.ts` now bounds it: each earlier message is cut to 2,000 characters, then the oldest turns are dropped until the rest fits 20,000 characters. The history still starts with a user turn and alternates roles, and the first kept turn says how many earlier messages were left out. The new request and the project context are added after this step, so they are always sent. The saved chat on disk is unchanged. Limits are character counts, not tokens, and were chosen by judgement, not measured against a provider.

The newest turn is never dropped whole: if it alone is over budget its oldest messages go first. A turn that would come first but is not a user turn gets a user note in front of it. The note ("N earlier message(s) left out") is added whenever anything was dropped, and counts each message.

## End-to-end dry run and prompt audit (p5/ai-e2e)

A scripted fake provider runs ask, preview, apply, undo on a real sample project (aiEndToEnd.test.ts). The undo stack in that test is a copy of the one in App.tsx, so it shows the AI result is undo-safe, not that the Undo button is wired. The system prompt now states: all-or-nothing apply, clipped long files, shortened chat history, and that a wired pin cannot be removed from a part definition.

Known gap, fixed in p5/ai-undoparts: custom part definitions live in app state, outside the undo history. `partsUndo.ts` remembers which parts went with each project object, and App's undo/redo restore them.

## Plain error messages (p5/ai-errors)

`friendlyAiError` (errors.ts) is used by the AI panel for every failed request. It turns browser network failures, timeouts, empty messages, and 429, 403 and 5xx replies into one sentence with an action. Messages that already carry advice are left as they were. Tested on the function; the panel wiring is one line and is not rendered in a test.

## Follow-ups (p5/ai-followups)

The prompt now describes the repair loop exactly: the studio test-applies operations, hands failures back at most 2 times (MAX_REPAIRS) asking for the COMPLETE list, then shows what still fails. friendlyAiError treats a TypeError as a network failure only when its message matches the fetch patterns; other TypeErrors say "Something went wrong in the app" with details. More tests for partsForStep and the history note count.

## Arabic and right-to-left panel (p5/ai-rtl)

All panel text now lives in `aiStrings.ts` (English source, plain Arabic translation, English fallback for other languages) and the panel takes `lang` from the app (`uiLang`). Paths, URLs, keys and diffs stay left-to-right; the chat column pads its end side; arrows flip in RTL. Tests check the two tables have the same keys and that the Arabic panel (chat and settings) shows no leftover English words apart from product names. Not translated yet: the per-change summaries and warnings from `changes.ts`, the notices the agent loop adds when it drops a change, and error text that comes from the AI server. Layout was not checked in a real 320 px browser.

## Arabic result lines and loop notices

The model keeps reading English summaries and errors. Only the display is translated: `src/services/ai/localize.ts` maps each studio line (change summaries, common failures, the pin-id warning) to Arabic with a rule table, and the proposal card applies it when the UI language is Arabic. A line with no rule is shown in English. The three agent-loop notices (clipped file, blind rewrite dropped, too many steps) now come from `aiStrings.ts` and follow `lang`. A test runs every change type through the real `applyOperations` so a new summary without a rule fails.

Canonical text vs display: a chat bubble keeps the English notice in `text` (this is what the model is shown on the next turn) and the Arabic in `display`, which only the panel draws. `turnToBubbles` builds both. A two-turn test checks that the second provider call has no Arabic.

Undo and redo of AI parts, in the whole App: `aiAppUndo.test.tsx` renders the real App, sends a message through the AI panel (only `fetch` is faked, returning a Gemini-shaped reply that creates a custom part), clicks Apply, then the real Undo and Redo buttons, and checks the saved custom parts each time. It fails if either undo or redo stops restoring parts.

## Injection hardening, round 2

- `oneLine` also replaces `<<<` and `>>>`, so no project text can look like a data-block marker.
- Component props go through `propsText`: at most 12 keys, each value cut to 60 characters, 400 characters in total.
- The repair message ("could not be applied") flattens and caps each studio line and says the lines are data. Earlier chat messages and proposal paths replayed to the model lose marker look-alikes and line breaks in paths. The system prompt says earlier assistant text that came from project data is still data.
- The proposal card shows how many files changed and flags files where the proposal ADDS network code (WiFi, HTTP, sockets, URLs) or file-access or code-running calls (SD, SPIFFS, fopen, os.system, eval, exec). It looks at added and changed lines and at new matched strings, never at totals, so removing one risky line cannot hide a new one; unchanged risky lines stay quiet. It is a pointer to what to read first, not a scanner: the user still reads the diff.
- Not solved here: a model that obeys text in a file can still propose a harmful change. The defence is the all-or-nothing check, the diff and the user's approval.
- Props are cut before any cleanup runs: nested values are shown as {object} or [list of N] and never walked or stringified.
- The risk scan is bounded: blank runs are collapsed, each line is scanned in 4,000-character pieces with overlap, a file over 1,000,000 characters is flagged instead of scanned, and the patterns avoid leading wildcards. Tests run 200,000-character hostile lines.

- Risk scan whitespace: before splitting into pieces, every run of blanks of any kind (space, tab, vt, ff, cr, nbsp, unicode spaces, zero-width) becomes one space, so the length or kind of a gap cannot hide a call. Network patterns also cover mqtt names with underscores, more URL schemes, `requests .get(`, http.client, wget and curl.

- Risk scan, calls split over lines (fetch then (url) on the next line, open( then the path) are joined back before scanning, in one linear pass. Importing a network module (socket, requests, urllib, http, ssl, paho...) or a file module (os, io, pathlib, glob...) is a flag by itself, so an alias or from-import cannot hide the later call. Known gap: dynamic names (getattr, string-built calls) are not detected; the diff review is the backstop.
- Blank lines between the pieces of a split call do not break the join. The import flag also matches a module after other names in the same import (import sys, socket as s; up to 8 names), and socketserver/socks, shutil and subprocess.
- Chat bubbles break very long unbroken words (overflow-wrap anywhere). The settings "load models" error goes through friendlyAiError, so a network failure shows the plain sentence in the chosen language, not the raw browser error.
- Error codes: errors we raise ourselves (not set up, no key, blocked, empty reply, cut off, key/quota/model-not-found hints for Gemini and the model server) carry a code on GeminiError. friendlyAiError shows them from the EN/AR table; the English message stays for the model and logs. Provider texts (Google, the model server) are passed through as they are. The desktop session-only key warning is translated by its warningCode. Desktop IPC errors have no codes yet (desktop/aiIpc.cjs), so they still show in English.
- Provider reasons (block reason, finish reason) are cleaned once at ingress (key and token shapes removed, 200 chars max); the English message and the code detail are built from that one value.
