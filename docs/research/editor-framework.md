# UI framework and code-editor component for the editor

Research for [#255](https://github.com/Cerclique/wirdigen/issues/255) (map: [#252](https://github.com/Cerclique/wirdigen/issues/252)). Researched 2026-12-11.

**Question:** The editor is a TypeScript app in `editor/`. It has a structured view (a tree of Fields plus forms, covering every construct) and a YAML text view with live Diagnostics and completion, and the two stay in sync. Validation and generation run in the browser through `crates/wirdigen-wasm`. The same build is served as static files and wrapped in a desktop shell. Which UI framework (React, Svelte 5, Solid, Vue, Lit) and which code editor (CodeMirror 6, Monaco) should it use? The comparison covers bundle size, WASM and Vite integration, YAML and JSON-Schema support, accessibility, mobile, maturity, and fit for a small team that mostly writes Rust.

**Short answer:** Use **CodeMirror 6** for the YAML view and **Svelte 5** for the app, with **Zag / Ark UI**'s `tree-view` for the Field tree. Build with **Vite** and load the WASM module produced by wasm-bindgen. CodeMirror wins for four reasons:

- Monaco does not support mobile browsers at all.
- Monaco's own size is in the megabytes, against CodeMirror's modular packages.
- CodeMirror's default keymap passes WCAG's "no keyboard trap" rule.
- A custom lint source and custom completion sources (Wirdigen Diagnostics, Field Path completion in Expressions) are first-class CodeMirror extensions.

The framework choice is less important than the editor choice, because the document state (YAML text, Diagnostics, the round-trip model from #254) lives outside the framework and the framework only draws views. **React + React Aria Components** is a close second. It has the most thoroughly specified accessible Tree and the largest ecosystem, and it is the pick if the team ranks that above a small runtime and plain HTML-like templates. Humans should make that call (see "What remains to decide").

## Provenance

- **Read, not run.** Node.js is not installed on the research machine, so nothing was built and **no bundle size was measured**. Sizes below are either a project's own published figure or a first-party migration report, and they are labelled as such. A Vite spike in `editor/` should measure the real numbers before an ADR quotes any.
- Versions and release dates come from the npm registry (`registry.npmjs.org/<pkg>`), queried 2026-12-11. Repository activity comes from the GitHub API on the same day.
- The repository itself was read for `docs/adr/0008`, `docs/adr/0012` and `crates/wirdigen/src/schema.rs`. The generated schema is **draft-07**.

## 1. Code editor: CodeMirror 6 vs Monaco

| | CodeMirror 6 | Monaco |
|---|---|---|
| Latest | `@codemirror/view` 6.44.3 (2026-12-10), `@codemirror/lang-yaml` 6.1.3 (2026-03-24) | `monaco-editor` 0.58.0 (2026-11-23), still 0.x |
| What it is | Modular packages (`state`, `view`, `language`, `lint`, `autocomplete`, …) built on a public extension API ([codemirror.net](https://codemirror.net/)) | "generated straight from VS Code's sources" ([README](https://github.com/microsoft/monaco-editor/blob/main/README.md)) |
| Size | No official figure. You ship only the packages you import ([guide](https://codemirror.net/docs/guide/)). | Sourcegraph, after trimming: "Monaco itself still amounted to a 2.4 MB download". Swapping to CodeMirror cut their page JS from 6 MB to 3.4 MB ([Sourcegraph, 2022-10-25](https://sourcegraph.com/blog/migrating-monaco-codemirror)). |
| Mobile / touch | "Use the platform's native selection and editing features on phones" ([codemirror.net](https://codemirror.net/)) | FAQ: "Is the editor supported in mobile browsers…?" "No." ([README](https://github.com/microsoft/monaco-editor/blob/main/README.md)) |
| Screen readers | "Works well with screen readers and keyboard-only users" ([codemirror.net](https://codemirror.net/)). Uses a `contenteditable` DOM. | Supported "using a strategy based on paging the text". F8 / Shift+F8 step through markers ([Accessibility Guide](https://github.com/microsoft/monaco-editor/wiki/Monaco-Editor-Accessibility-Guide)). |
| Keyboard trap | Tab is **not** bound by default, on purpose, to meet WCAG "no keyboard trap". Esc then Tab leaves the editor even when Tab is bound ([Tab example](https://codemirror.net/examples/tab/)). | Tab inserts a tab by default. Ctrl+M (Ctrl+Shift+M on macOS) toggles "Tab moves focus" ([Accessibility Guide](https://github.com/microsoft/monaco-editor/wiki/Monaco-Editor-Accessibility-Guide)). |
| YAML | `@codemirror/lang-yaml` (Lezer grammar `@lezer/yaml`), first-party since 2024-01 | Monarch highlighting built in. Language features come from `monaco-yaml`. |
| JSON-Schema features for YAML | `codemirror-json-schema/yaml`: `yamlSchema(schema)` = `yaml()` + `yamlSchemaLinter` + `yamlCompletion` + `yamlSchemaHover` ([src/yaml/bundled.ts](https://github.com/jsonnext/codemirror-json-schema/blob/main/src/yaml/bundled.ts)) | `monaco-yaml` 5.5.1: completion, hover, validation, Prettier formatting, symbols, folding. It runs `yaml-language-server` in a web worker ([README](https://github.com/remcohaszing/monaco-yaml)). |
| Multiple instances | Independent `EditorView`s | Sourcegraph: Monaco's "global reference model" made several differently configured instances "tricky". monaco-yaml: only one configured instance at a time ([README](https://github.com/remcohaszing/monaco-yaml)). |
| Positions | UTF-16 code units ("astral characters count as two units") ([guide](https://codemirror.net/docs/guide/)) | 1-based line/column (UTF-16) |
| Maintenance | One lead maintainer (Marijn Haverbeke), packages released continuously. The `codemirror/dev` GitHub repo was **archived on 2026-04-15** and points to `code.haverbeke.berlin/codemirror/dev`. Issues are filed there now. | Microsoft, 47k stars. Still 0.x, and the AMD build "is deprecated and will be removed" ([README](https://github.com/microsoft/monaco-editor/blob/main/README.md)). |

### The JSON-Schema add-ons, looked at closely

- **`codemirror-json-schema`** 0.8.1 is the one risk on the CodeMirror side. Its last release and last push were both on **2025-04-21**, it has 38 open issues, and it depends on `json-schema-library` ^9 (current is 11.6.16) and on `shiki` (for Markdown in hovers). Its README says it is "only tested with standard schemas" and "results may vary" ([repo](https://github.com/jsonnext/codemirror-json-schema)). It is small enough to vendor or replace: the YAML bundle is about 30 lines wiring four extensions together.
- **`monaco-yaml`** is well maintained (5.5.1, 2026-06-03, 7 open issues) and does more, because it is yaml-language-server (2.0.0, 2026-10-16). Its costs:
  - It needs a bundler and a `?worker` import in Vite.
  - It bundles Prettier.
  - It breaks when two copies of `monaco-editor` end up in the bundle.
  - Only one configured instance can exist at a time.

  ([README](https://github.com/remcohaszing/monaco-yaml))
- **ADR 0008 changes what we need from either add-on.** Wirdigen never validates with the schema, because the Diagnostics from `validate` are the truth. The editor should therefore take **completion and hover** from the schema, and **lint only from Wirdigen's Diagnostics** through the WASM module. Turning schema linting on as well would show the same mistake twice, worded differently, and could disagree with Wirdigen. With monaco-yaml that means `validate: false`. With CodeMirror it means leaving out `yamlSchemaLinter` and writing a `linter()` source that calls `validate`. Because only completion and hover are needed, the stale CodeMirror add-on matters less.
- **Field Path completion inside Expressions** (map: "an Expression stays a text field with Field Path completion") is not in any JSON Schema. It needs a custom completion source in either editor: CodeMirror's `autocomplete` override or language data, or Monaco's `registerCompletionItemProvider`. Both editors support this. In CodeMirror it is the same mechanism as everything else, and the same small component can serve the Expression text inputs in the structured view.

**Verdict: CodeMirror 6.** Monaco's lack of mobile support and its size decide it, given the map's "self-hosted in the browser" goal. CodeMirror's modular lint and completion fit "Diagnostics from WASM, completion from schema plus Field Paths" better than a bundled language server does.

## 2. UI framework

The structured view is the hard part: an accessible tree of Fields plus a form for each construct. So the accessible headless components available in each ecosystem matter more than raw runtime size.

| | Latest (npm) | Major released | Accessible headless libraries with a **Tree** | Notes |
|---|---|---|---|---|
| **React** | 19.3.1 (2026-10-14) | 19.0.0 on 2024-12-05 | **React Aria Components** 1.23.0 (Adobe): `Tree` with selection, async loading, and drag and drop "via mouse, touch, keyboard, and screen reader" ([docs](https://react-aria.adobe.com/Tree)). **Ark UI** (`@ark-ui/react`). | Largest ecosystem. `@uiw/react-codemirror` wraps CodeMirror. Hook rules and re-render semantics are the usual stumbling block for non-JS developers. |
| **Svelte 5** | 5.60.2 (2026-12-04) | 5.0.0 on 2024-10-19 (runes) | **Ark UI** (`@ark-ui/svelte` 5.25.4, Svelte ≥ 5.29) `tree-view`. Bits UI 2.24.1 has **no** tree component (checked its `src/lib/bits` directory). | Compiled. Templates are close to HTML. The compiler emits `a11y_*` warnings "if it catches … inaccessible markup" ([compiler warnings](https://svelte.dev/docs/svelte/compiler-warnings)). Imperative libraries such as CodeMirror mount from an `$effect` or attachment without a wrapper. |
| **Solid** | 2.0.5 (2026-12-06) | **2.0.0 on 2026-11-17**, three weeks before this note | Kobalte 2.1.0 has no tree. `@ark-ui/solid` still declares `solid-js >=1.6.0`, and nothing says it was tested on 2.0. | 2.0 splits out `@solidjs/web` and changes store flush semantics ([releases](https://github.com/solidjs/solid/releases)). The ecosystem is mid-migration, so it is too early to depend on. |
| **Vue** | 3.5.47 (2026-12-03) | 3.5.0 on 2024-09-03. 3.6 (Vapor mode) in RC. | **Reka UI** 2.12.0 (`Tree` in `packages/core/src`). **Ark UI** (`@ark-ui/vue`). | A sound choice, with no clear advantage over Svelte for this team. |
| **Lit** | 3.3.3 (2026-05-14) | — | None comparable among the libraries checked | Web components give framework neutrality, which this single app does not need. Not evaluated further. |

**Zag / Ark UI `tree-view`** "Adheres to the Tree View WAI-ARIA design pattern". It supports arrow keys, Home/End, typeahead, `*` to expand siblings, Shift+Arrow selection, F2 rename, lazy `loadChildren`, `dir` for RTL and localisable `translations`. It is available for React, Solid, Vue and Svelte ([Zag docs](https://zagjs.com/components/react/tree-view)). Zag is a set of framework-neutral state machines (`@zag-js/tree-view` 1.49.2, released 2026-12-10). The tree's accessibility logic therefore does not depend on the framework choice, and it would survive a later framework switch. The docs do not mention drag and drop or screen-reader testing. React Aria's Tree does document keyboard and screen-reader drag and drop, which is React Aria's main advantage.

**Bundle size.** Nothing was measured (see Provenance). Svelte compiles to small per-component code plus a small runtime, and React adds `react-dom`'s client runtime. Either way, the app's total will be dominated by the WASM module (the whole `wirdigen` crate) and by CodeMirror, not by the framework. Self-hosting serves static files, and the desktop shell loads from disk, so tens of kilobytes do not decide this. Measure it in the spike anyway.

**Fit for a small team that mostly writes Rust.** Svelte 5 needs the least framework-specific knowledge:

- State changes with plain assignment to `$state`, and derived values use `$derived`.
- No dependency arrays or memoisation.
- Templates read like HTML.
- The compiler catches a11y mistakes.

React's model is more familiar to contributors and to coding agents implementing `ready-for-agent` issues. It also has the most accessibility depth in React Aria. Either works. Solid 2.0 is too new, and Lit lacks the component ecosystem.

## 3. WASM and Vite

- **wasm-bindgen targets.** `--target web` is "Directly loadable in a web browser". It emits an ES module plus an `init()` that fetches the `.wasm` via `new URL(…, import.meta.url)`, which Vite rewrites as an asset. `--target bundler` (the default) "assumes the Wasm module is itself a native ES module" ([deployment](https://wasm-bindgen.github.io/wasm-bindgen/reference/deployment.html)).
- **Vite 8** (8.4.2, 2026-12-08) imports `.wasm` "directly as an ES module" following the WebAssembly/ES Module Integration proposal, with top-level `await`. It also supports source-phase imports and `?init` ([features](https://vite.dev/guide/features.html)). So `--target bundler` output may now work in Vite without `vite-plugin-wasm` (3.6.0), which older guides required. This needs confirming in a spike. `--target web` is the conservative choice and works under any bundler.
- **Workers.** Vite supports `new Worker(new URL('./w.ts', import.meta.url), { type: 'module' })` and `?worker` ([features](https://vite.dev/guide/features.html)). Running `validate` in a worker keeps typing smooth if validation of large descriptions ever gets slow. Measure first, because a worker adds a message hop and a second copy of the WASM instance.
- **Tooling status.** The `rustwasm` GitHub organisation was sunset in 2025 ([Inside Rust, 2025-07-21](https://blog.rust-lang.org/inside-rust/2025/07/21/sunsetting-the-rustwasm-github-org)). wasm-bindgen and wasm-pack now live under the `wasm-bindgen` GitHub org, and wasm-pack's README says it "is maintained by drager". Both are active (pushed 2026-12-03 and 2026-12-11). The wasm-bindgen CLI alone (`wasm-bindgen --target web`) is enough if the team prefers not to depend on wasm-pack.
- **Framework independence.** None of the five frameworks affects WASM loading. It is a plain ES module the app imports once.

## 4. Gotchas found along the way

1. **Byte offsets vs UTF-16.** `Diagnostic::span()` returns **UTF-8 byte offsets** (ADR 0012). CodeMirror positions are **UTF-16 code units**, and Monaco's columns are UTF-16 too. Any non-ASCII character before a Diagnostic (a comment, a display name, an Info Template) would place underlines in the wrong spot. `wirdigen-wasm` (#258), or the TypeScript glue, must convert spans, for example by exporting UTF-16 offsets or line and UTF-16 column.
2. **Schema lint duplicates Diagnostics.** See §1. Leave schema validation off in the editor, which is consistent with ADR 0008.
3. **Desktop webviews.** A desktop shell built on the system webview (for example WebKitGTK on Linux and WKWebView on macOS) runs WebKit, not Chromium. Neither editor's docs single out these webviews, so the spike should check the chosen editor in the shell picked by #253 as well as in browsers.
4. **CodeMirror's issue tracker moved off GitHub** (`code.haverbeke.berlin`). That is fine for consumers, but upstream bug reports go there now.
5. **`codemirror-json-schema` is unmaintained-looking** (no release since 2025-04-21). Plan to vendor its YAML completion and hover (MIT), or to write a small schema-driven completion source. Wirdigen's draft-07 schema with `allOf`-wrapped `$ref`s (`schema.rs`) should be tried against it early.

## What remains for humans to decide

- **Svelte 5 vs React + React Aria.** Choose the smaller runtime and simpler model, or the most thoroughly specified accessible Tree (including keyboard and screen-reader drag and drop) and the biggest contributor and agent familiarity. The editor choice, Ark/Zag `tree-view`, and the rest of this note hold either way.
- **Whether schema-driven completion comes from JavaScript or from Rust.** The options are: JSON Schema in JavaScript (vendored `codemirror-json-schema`), or a `complete(source, offset)` export from `wirdigen-wasm` that also knows Field Paths, Types and Enums. The second avoids the stale dependency and covers Expressions, but it widens #258 and the library API, which ADR 0012 keeps opaque.
- **`--target web` vs `--target bundler`** with Vite 8's native WASM ESM. Settle it in the first spike.

## Suggested spike (confirms the unverified parts)

1. Vite 8 with Svelte 5 (and, if undecided, a React twin). CodeMirror 6 with `@codemirror/lang-yaml`, `@codemirror/lint` and `@codemirror/autocomplete`. Load the module from `wasm-bindgen --target web` (then try `bundler`).
2. A lint source calling `validate`, with spans converted from bytes to UTF-16. Test it with a description containing `é` and an emoji before an error.
3. `yamlCompletion` and `yamlSchemaHover` from `codemirror-json-schema/yaml` against `wirdigen schema` output.
4. Ark UI `tree-view` over a sample description's Fields. Check it with NVDA or Orca and VoiceOver, keyboard only, and on a phone.
5. Record gzip sizes of the framework, CodeMirror and WASM chunks from `vite build`.
