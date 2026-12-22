# Wirdigen editor specification

> **Status: complete.** Every part below is decided.

This document describes the Wirdigen editor: an application for writing Protocol Descriptions, usable in the browser and as a desktop app. It is the destination of the [Wirdigen editor](https://github.com/Cerclique/wirdigen/issues/252) map and the input for breaking the editor into implementation tickets.

It decides nothing new. Every rule here comes from a closed ticket of that map or from an ADR in [`docs/adr/`](adr/), which holds the reasoning and the rejected options. Where the two seem to disagree, the ADR is right and this document has a bug. Domain terms (Protocol Description, Field, Type, Diagnostic, Field Path, …) are defined in [`GLOSSARY.md`](GLOSSARY.md); the editor's own words are listed in §2.

## Contents

1. [Scope](#1-scope)
2. [Editor vocabulary](#2-editor-vocabulary)
3. [Architecture](#3-architecture)
4. [`wirdigen-wasm`](#4-wirdigen-wasm)
5. [Text state and patches](#5-text-state-and-patches)
6. [Structured view](#6-structured-view)
7. [Editing in every lens](#7-editing-in-every-lens)
8. [Text that does not parse or validate](#8-text-that-does-not-parse-or-validate)
9. [Rename](#9-rename)
10. [Completion, hover and go to definition](#10-completion-hover-and-go-to-definition)
11. [Quick fixes](#11-quick-fixes)
12. [Files, Drafts and export](#12-files-drafts-and-export)
13. [Accessibility and keyboard](#13-accessibility-and-keyboard)
14. [Web build: hosting and release](#14-web-build-hosting-and-release)
15. [Desktop app](#15-desktop-app)
16. [Testing and CI](#16-testing-and-ci)
17. [Versioning and compatibility](#17-versioning-and-compatibility)
18. [User documentation](#18-user-documentation)
19. [Out of scope](#19-out-of-scope)
20. [Left to implementation](#20-left-to-implementation)
21. [Decision index](#21-decision-index)

## 1. Scope

The editor makes writing a Protocol Description easier, for people who don't know YAML or the format as much as for those who do. It shows one document two ways, kept in sync:

- a **structured view**, which covers every construct of the format: Fields, Switches and Cases, Bitfields, Arrays, Types, Enums, Framing, Handoffs and Info Templates. Expressions stay text inputs with live Diagnostics;
- a **YAML view** of the same text.

The canonical `*.wirdigen.yaml` file is the only source of truth: the editor opens and saves the same files the CLI reads, and keeps nothing about a description anywhere else (node positions in the graph, §7.5, and Drafts, §12.3, are editor state, never part of the file).

It ships in two forms with the same features:

- the **web build**: static files, validated and generated in the browser through the library compiled to WASM. Descriptions never leave the user's machine. There is no backend. It is self-hosted; there is no public instance (§14);
- the **desktop app**: the same web build in a Tauri v2 shell, for Linux and Windows only. It differs only in file access (§12, §15).

The editor gates `1.0.0` and is released in lockstep with the library and the CLI. Its UI is outside ADR 0001's semver contract (§17).

## 2. Editor vocabulary

These words name the editor's parts. They are not domain terms and are not in the glossary.

- **Lens**: one of the four ways the structured view shows the document (§6.1).
- **Node**: one thing the structured view shows and selects: the Packet, a Field, a Sub-Field, a Case, a Type or an Enum. (*Element* is the glossary's word for one reading of an Array; the editor does not use it for nodes.)
- **Skeleton**: the tree of nodes and their source ranges, built in TypeScript from the `yaml` package's Document (§5.3).
- **Construct table**: the small hand-written TypeScript table that decides a node's kind from the keys it has (§5.3).
- **Facts**: span-tied information from `annotate` that decorates the skeleton: kinds, bit widths and offsets, resolved references, completion candidates (§4.3). Facts are **fresh** when `analyze` returned them for the current text, **stale** otherwise.
- **Structural command**: one of the edits every lens sends (insert, move, delete, …), applied as one text patch (§7.1).
- **House style**: how the editor writes the YAML it adds (§5.5).
- **Draft**: the editor's own recovery copy of a document's unsaved text (§12.3).

## 3. Architecture

*ADR 0021, ADR 0023, ADR 0024, ADR 0026.*

### 3.1 Repository and stack

- The editor lives in this repository: the UI in a top-level `editor/` folder, the WASM wrapper in `crates/wirdigen-wasm`. Both are built and released from the same tags as the library and the CLI (ADR 0021).
- The UI is **TypeScript** with **React**, built with **Vite**. **React Aria Components** is the only component library, styled with the editor's own CSS (no Radix, shadcn/ui, MUI). **React Flow** draws the node graph. **CodeMirror 6** is the YAML view (ADR 0024).
- The `yaml` npm package reads the text, pinned exactly (§5.6).

### 3.2 Data flow

```
                ┌──────────── one CodeMirror transaction per edit ────────────┐
                ▼                                                             │
 CodeMirror text (the state) ──► yaml.parseDocument ──► skeleton ──► lenses ──┤ structural commands,
        │                                                  ▲          (four)  │ Rename, quick fixes
        │ debounced                                        │ join by span      │
        ▼                                                  │                   │
 Web Worker: wirdigen-wasm analyze(name, text) ──► { diagnostics, facts } ────┘
```

- The **CodeMirror text is the state** (ADR 0026). Every change, typed or structural, is a CodeMirror transaction; the skeleton is re-parsed from the text after each one. The editor never saves through `Document.toString()`.
- `analyze` runs in a Web Worker after a debounced edit. Its Diagnostics are the only ones shown; its facts are joined to skeleton nodes by span.
- **The skeleton wins.** A node exists and sits where it does because the `yaml` Document says so. Facts only decorate: a fact that lands on no node is dropped, and a node with no fact shows no width or wire. Wasm Diagnostics win over anything the `yaml` package accepts that ADR 0005 rejects.

## 4. `wirdigen-wasm`

*ADR 0023.*

### 4.1 The crate

- `crates/wirdigen-wasm` is **private**: `publish = false` on crates.io and not published to npm. It is an internal workspace package of `editor/`, built from source at the same tag. Its exports and JSON belong to the editor, are outside ADR 0001 and may change in any release.
- It enables the `unstable-editor` feature of `wirdigen` and pins `wirdigen = "=x.y.z"`.
- Tools that need a stable machine interface use the CLI's `--message-format json` (ADR 0013). Publishing to npm later would be a minor addition.

### 4.2 `unstable-editor` and `annotate`

- `wirdigen` gets an **`unstable-editor`** Cargo feature, off by default, documented as outside ADR 0001. It adds a `#[doc(hidden)]` module with `annotate(&Source) -> Vec<Fact>` in plain Rust types. With default features the public API is what ADR 0012 has.
- `annotate` takes arbitrary text, not just the open file (Rename runs it on patched text, §9).
- **Best effort after deserialization.** `annotate` gives facts whenever the description deserializes, even with Expression or semantic errors, for whatever resolved. Before that it gives none. The library's earlier stages keep the resolved model that today exists only on the way to `ValidDescription`.
- No TypeScript copy of the resolvers or of bit sizing. Each of the three resolvers (ADR 0016) gets a candidate-listing function next to it for completion (§10).
- serde stays out of `wirdigen` (ADR 0012): `Fact` types are mapped into the wasm crate's own structs.

### 4.3 Exports

| Export | Returns | Notes |
|---|---|---|
| `analyze(name, text)` | `{ diagnostics, facts }` | The only call made per edit, in a Web Worker. The stages run once, so Diagnostics and facts describe the same text. |
| `generate(name, text)` | `{ ok: true, lua } \| { ok: false, diagnostics }` | Validates again internally, so no `ValidDescription` handle or `free()` reaches JS. Warnings are not repeated. |
| `jsonSchema()` | `string` | The JSON Schema of ADR 0008. |
| `version()` | `string` | Shown in the About panel (§14.1). |
| `diagnosticNames()` | `string[]` | For the `unknown-allow` quick fix (§11). |

There is no `render` (the editor draws its own Diagnostics) and no `complete` (§10). A test-only export forces a panic (§4.6).

### 4.4 Shapes

- **Spans are UTF-16.** `wirdigen-wasm` converts every byte range (Diagnostics, notes, facts) into UTF-16 code units `{ from, to }`, the positions CodeMirror and the `yaml` package use, building one offset table per call. JS never sees a byte offset.
- **Diagnostic**: `{ name, severity, message, from, to, notes: [{ message, from?, to? }] }`, in source order, already filtered by `allow:`, `severity` either `error` or `warning`. No `rendered`, line/column or `denied`: smaller than the CLI's record, which stays the stable contract.
- **Facts**: `null` until the text deserializes, otherwise three arrays, one per consumer:
  - `nodes: [{ from, to, kind, bits?, offset? }]`, one per Packet, Field, Sub-Field, Case, Type and Enum. A node is **identified by the span of its whole YAML mapping**, the same range the skeleton has. `offset` is relative to the enclosing Packet, Type or Bitfield. `bits` and `offset` are left out when variable or unknown. A Type's nodes appear once, at its declaration.
  - `refs: [{ from, to, via, target }]`, for every Field Path, Type name and Enum name in the text. `via` is `expression`, `info`, `framing`, `type` or `enum`. `target` is the target's mapping span, or `null` when unresolved (the graph's red stub).
  - `scopes: [{ from, to, candidates: [{ insert, path, target, fromEachUse }] }]`, the Field Paths reachable from each Expression, Info Template placeholder and Framing length span (§10).
- **Types generated from Rust.** Output structs derive `serde::Serialize` and `tsify`; wasm-bindgen emits a typed `.d.ts`; values cross as JS objects through `serde-wasm-bindgen`. If crossing as objects proves slow, switching to a JSON string is a local change.

### 4.5 Drift guards

- A test checks that the skeleton's kinds match the kinds `annotate` reports on every example and test description.
- A test checks that every completion candidate a resolver lists resolves with that same resolver.
- A test on a description with é, 日本 and 🦈 checks that every span covers the same text in JS.
- The generated `.d.ts` is committed; CI fails if it differs (§16.3).

### 4.6 Panics

A library panic is a bug (ADR 0017) and becomes a trap in wasm. The call rejects with a typed `InternalError { message, version }`, the message captured by `console_error_panic_hook`. The editor throws the Worker's instance away and starts a fresh one, and never touches the text. A banner says Wirdigen hit an internal error and offers **Report**, prefilled with the version and panic message but never the description. Facts and Diagnostics count as stale until the next successful `analyze`.

## 5. Text state and patches

*ADR 0026.*

### 5.1 Patch model

- Each structured action is **one CodeMirror transaction** that replaces the edited node's `range` with that node alone, stringified. Everything outside the range stays byte-identical. One action is one undo step.
- Changing a value in an existing node replaces only that scalar.
- A move between two Structures is one transaction with two changes (cut, then splice).

### 5.2 Parsing

The `yaml` package re-parses the full text after each change (about 0.5 ms on a 63-line example, about 77 ms on 200 KiB). It parses half-typed input without throwing. Its errors and warnings never reach the user as Diagnostics (§8.2).

### 5.3 Skeleton

- The skeleton is the tree of nodes and their ranges, built from the `yaml` Document the editor patches. The outline, form and grid keep working on text that does not validate or only half-parses. `wirdigen-wasm` sends no outline.
- A node's **kind** comes from the construct table, from the keys it has (`switch`, `fields`, `bits`, `padding`, …). Its kind is never guessed (§8.3).
- The **JSON Schema** (ADR 0008) supplies per-key hover docs, `enum` values, name patterns and allowed keys. The schema keeps its flat Field shape; a `oneOf` per kind would make yaml-language-server's errors worse for VS Code and SchemaStore users.

### 5.4 Comment ownership

The editor's own rule on the text, not the `yaml` package's attachment:

- A node owns the comment lines directly above it, with no blank line between, and the comment at the end of its own line or lines. They move and delete with the node, and Undo brings them back.
- A comment set off by a blank line, or at the end of a list or mapping, belongs to the section around it and stays put when a neighbour moves or is removed.
- A moved node takes its blank line above with it, if it had one, and leaves no whitespace-only line behind.

### 5.5 House style for new text

- A **leaf Field** (no nested Fields, Cases or Bits) is a one-line flow mapping, keys in the schema's order: `name`, `type`, then the rest.
- A **container Field** (`switch`/`cases`, `fields`, `bits`) is a block. So are Types, Enums and top-level keys.
- **Flow becomes block** when a leaf passes 100 columns or gains a container key. It never turns back into flow by itself. A block leaf written by hand stays a block.
- **Indentation**: the siblings' indent, else the nearest parent's step, else 2 spaces. List items are indented under their key (`fields:\n  - …`) unless the siblings are flush.
- **Scalars**: Expressions, `info` templates and `description`s are double-quoted; names and keywords stay plain. A number keeps the form the user typed (`0x01` stays hex). A value the editor makes up, such as the next Case key, copies the form of its siblings.

### 5.6 Line endings, encoding and the `yaml` pin

- On open, the first line break decides LF or CRLF (a mixed file gets its majority ending). CodeMirror works in LF; the editor saves with the detected ending. No Diagnostic about line endings.
- Files are strict UTF-8; a BOM is kept but is not part of the CodeMirror text (§12.8).
- `yaml` is pinned exactly (`"yaml": "2.9.1"`, lockfile committed). Dependabot proposes upgrades in the grouped style; an upgrade merges only if the byte-identical patch suite passes (§16.2).

## 6. Structured view

### 6.1 Four lenses

One editor over one document with four lenses. They share **one selection**, all of them edit, and they are switched like tabs.

- **Outline + form** (default): a collapsible tree of everything (Packet, Types, Enums), with a form for the selected node.
- **Spreadsheet grid**: one row per Field, one column per setting, cells edited in place. Nesting (bits, Cases, Types) is shown by indentation and section rows; cells a Field can't take are hatched. Pasting tab-separated rows into a Name cell inserts Fields.
- **Packet diagram**: an RFC-style 32-bit ruler with byte offsets. Each fixed Field is a block as wide as its bits, a Bitfield is split into its bits, and a Conditional Field is hatched. Variable-length Fields take a full row; a Type is drawn inline in a frame marked as shared; a Switch shows a tab per Case. Edits happen in a popover.
- **Node graph**: each Structure (Packet, Type, Case) is a node. Wires show what the YAML only implies: Type and Case links, Enum links, and dashed Expression references (`size`, `if`, `switch`, padding) to the Field they read, with a broken reference ending at a red stub. Edits happen in a dock.

Widths, offsets and wires come from facts (§4.4). A file that has never deserialized since it was opened has none, so the diagram and graph show an empty state, "needs a description that loads".

### 6.2 Beside the YAML view

- The YAML view sits **side by side** by default, switchable to tabs or a bottom drawer. At narrow widths side by side falls back to tabs.
- Selection stays in sync both ways: selecting in a lens highlights the owning YAML lines; clicking a YAML line selects its node. Sync never moves focus (§13.3).

### 6.3 Diagnostics

Each Diagnostic is shown on the node it names in every lens (row badge, red block or row, red wire, red cell), with its message under the matching setting in the form, popover or dock, and in a **Problems list** under the YAML view. Quick fixes appear on it (§11.3).

## 7. Editing in every lens

### 7.1 Structural commands

Every lens sends the same small set: insert at a position in a Structure, move, delete, duplicate, add/remove/reorder a Case, add/remove a Sub-Field, add/remove a Type or Enum. A lens only decides how a command is triggered. Each command is one transaction (§5.1); a moved node keeps the comments it owns.

### 7.2 No drag-only actions

Dragging is only ever a shortcut (WCAG 2.5.7). Every node in every lens has the same **action menu**, opened from a "⋯" button, a right-click or Shift+F10: *Insert before / after…* (with a picker of kinds), *Move up / down*, *Move to…*, *Duplicate*, *Delete*, plus *Quick fixes* when there are any (§11.3). Clicking a palette chip inserts that kind after the selection. Alt+↑↓, Delete and + work in every lens (§13.8).

### 7.3 Grid

Inserts, moves and deletes Fields, Padding, Sub-Fields (rows under a Bitfield), Cases (section rows under a Switch, the key in an editable cell) and the Fields in a Type's section. Changing a row's *kind* cell makes it a container, turning the row into a section. Enum values, Framing, Handoffs, Registration, the protocol header and the Info Template are edited in the form under the grid.

### 7.4 Packet diagram

Inserts, moves and deletes Fields, Padding and Sub-Fields. The Case tabs add, re-key, reorder and delete Cases. A Type drawn inline (the shared frame) is read-only there: it can be selected, and *Edit Type* opens the Type on its own, so one edit can't silently change every use. Enums, Framing and Handoffs aren't drawn; they are edited in the popover or the form.

### 7.5 Node graph

Inserts, moves and deletes rows inside a node, and creates and deletes Type and Case nodes; everything else is edited in the dock. Wires are read-only: a reference changes by editing the Field's `type`, Subject or Expression, never by drawing a wire. Layout is automatic. A node placed by hand is remembered in browser (or desktop) storage, keyed by file, never written to the YAML; *Reset layout* clears those positions.

### 7.6 Deletes and moves

- **Deletes always go through**, with no confirmation, even when something references the deleted Field, Type or Enum. The broken references show as Diagnostics, and a toast says "N references now broken · Undo".
- **Moves between Structures** (the top-level layout, a Case, an inline group, a Type's body) are allowed. A move is refused only where that kind can't live: a Sub-Field only in a Bitfield, and nothing else inside one. *Move to…* lists only Structures that accept the node. A move doesn't rewrite Field Paths (that is Rename's job).

### 7.7 New nodes

New nodes start in their kind's smallest valid shape, in house style:

| Kind | Starts as |
|---|---|
| Field | `{ name: field_N, type: uint8 }` (N unique in its Structure), Name box focused |
| Bitfield | one 8-bit Sub-Field |
| Switch | the nearest earlier integer Field as its Subject, one `default` Case |
| Array | `count: 1` |
| Padding | 8 bits |
| Type, Enum | one Field, one value |

Where no valid shape exists (no earlier integer Field for a Subject), the node gets a placeholder and shows a Diagnostic.

### 7.8 Clipboard and selection

- Copy, cut and paste work in every lens. The clipboard holds the node's YAML text with the comments it owns. Paste inserts after the selection, re-indented by the house rules; a name already taken in that Structure gets a `_2` suffix. Tab-separated paste into the grid stays a special case.
- **One selection only** in this version; the commands can take a list later.

## 8. Text that does not parse or validate

### 8.1 Three states

| State | When | Lenses |
|---|---|---|
| **A** | the `yaml` package reports `errors` | best-effort skeleton, **read-only**; selection sync, navigation and Diagnostics still work. A banner points at the first wasm `error` Diagnostic, with a jump to it. Editing returns once `doc.errors` is empty; `yaml` warnings never lock anything. |
| **B** | the text parses, `analyze` returns `facts: null` | editable, with stale facts (§8.4) |
| **C** | the description deserializes, with semantic Diagnostics | fresh, partial facts drawn normally; unresolved references are red stubs |

If wasm reports no error while `yaml` still has errors, the parsers disagree: the banner says "the structured view can't read this YAML" and points at `yaml`'s first error offset, and the text goes into a test corpus as a disagreement to investigate.

### 8.2 One voice

Only wasm Diagnostics are ever displayed, in the YAML gutter and on nodes, so the editor uses the CLI's names and messages. The `yaml` package's errors only drive state A's lock. Schema lint is off.

### 8.3 What the skeleton can't classify

- The skeleton never resolves aliases or merge keys. An alias or merge key is an opaque "unsupported YAML" leaf with its Diagnostic and *Show in YAML*. Anchors and tags don't affect structure; their Diagnostic sits on the node carrying them.
- A mapping the construct table can't classify (no `type:`, `fields: 3`, `swtich:`) is an **"Unrecognised element"** in place, labelled with its `name:` if present, carrying its Diagnostic. Its form shows the recognised keys plus *Show in YAML*. Move, delete, copy and insert before or after still work, since they need only its range.

### 8.4 Stale facts

- When `analyze` returns `facts: null`, the editor keeps the last non-null facts and maps every span through each edit (`ChangeSet.mapPos`), dropping any fact whose span an edit touched or deleted. The rest are drawn **dimmed**, marked "facts from the last loadable version".
- The same mapping, undimmed, covers the gap while a debounced `analyze` is pending.
- **Reads may use stale facts**: go to definition, reference hover, graph wires, diagram widths (dimmed). Key, value and schema completion reads only the skeleton and the schema, so it is unaffected.
- **Writes need fresh facts**: Rename, quick fixes that read facts, inserting a Field Path completion. They wait for an in-flight `analyze` up to a short timeout; if the latest result is `facts: null` they are disabled with "Needs a description that loads. Fix the errors first." F2 on a Field then falls back to a plain edit of its name. Text-only quick fixes still work (§11.2).

## 9. Rename

1. **A refactor.** Rename rewrites the name and every Field Path segment that resolves to it (Expressions, Info Templates, Framing's length) in one transaction. It is offered in every lens and as F2 in the YAML view (on a name or a path segment). Typing over a `name:` in the YAML view stays a plain edit; the paths it breaks show as Diagnostics.
2. **References come from `annotate`** (`refs`, §4.4). There is no TypeScript resolver (ADR 0016). Rename needs fresh facts (§8.4); otherwise it is disabled with a tooltip saying why.
3. **Check after, refuse if anything changes.** The editor builds the patched text in memory and runs `annotate` on it. Every path that resolved before must reach the same target (matched through the patch), and there must be no new Diagnostic. Otherwise nothing is written and the conflicts are listed with their locations: a path inside a Type that names another Field at another use, capture by a nearer name, duplicate names. No partial or per-use rename.
4. **Filter Names.** The Rename dialog shows old → new Filter Names live as the name is typed (every Filter Name below the Field, at every use of its Type), plus the number of paths it will rewrite. Information only, never blocking. No record of published Filter Names, no aliases.
5. **The form's Name box is the Rename**, applied on Enter or blur, with the Filter Name list in a popover. If the check refuses, the box keeps the typed text in an error state, lists the conflicts and offers to revert. The grid's Name cell behaves the same (§13.7).
6. **Types and Enums** use the same Rename through `annotate`'s links and the same check, without a Filter Name list. The protocol's own `name:` is excluded: it is protocol identity (ADR 0014) and stays a plain edit.

## 10. Completion, hover and go to definition

1. **Keys, values and schema hover** come from the editor's own small TypeScript module, not a vendored `codemirror-json-schema`. The skeleton maps the cursor to a node, the construct table gives its kind, and the module looks up that node's definition in the JSON Schema using only `properties`, `enum`, `$ref`, `description` and `pattern`. It offers allowed keys not yet set, `enum` values, and `description` as hover. The forms use the same lookup for their hover docs and dropdowns.
2. **Type and Enum names** come from the skeleton.
3. **Field Paths** come from the `scopes` fact (§4.4), filtered in TypeScript by the typed prefix. The **shortest path** that resolves to the target from the cursor is inserted; the popup's detail column shows the full path. Info Templates and Framing have one form each. **Inside a Type**, an Expression's candidates are the Type's own Fields plus the outside paths that resolve at every current use (the intersection), marked "from each use". A Type with no uses offers only its own Fields.
4. **References** get hover and go to definition from `refs`. Hover shows the target's full path, kind and bit width; an unresolved path shows its Diagnostic. F12 or Ctrl/Cmd-click moves the cursor, and the shared selection, to the target.
5. While facts are stale, Field Path completion is off and hover and go to definition use dimmed stale facts (§8.4).

## 11. Quick fixes

The editor writes every quick fix in TypeScript, keyed on the stable Diagnostic names; the library offers none. `wirdigen`'s `Diagnostic` gets no suggestion field. A fix is a guarded, complete repair: it corrects how the description is written, never what the protocol is.

### 11.1 Rules

1. **Guard, as Rename.** The editor runs `analyze` on the patched text; a fix is offered only if its Diagnostic is gone and no new one appears. A fix that fails the guard is left out, never greyed out. Menus are computed when they open, so each candidate's guard runs then.
2. **No fix changes the wire layout**: none reorders, inserts or deletes a Field read from the packet.
3. **No fix deletes a subtree** (`fields:`, `cases:`, `bits:`, an inline `values:` table, an `expect:` list).
4. **Fixes that read facts need fresh facts.** Text-only fixes (from the text, skeleton and JSON Schema) also work while `facts` is `null`.
5. **One fix is one transaction.** Labels state the exact change (old → new); no diff preview, no "fix all".

### 11.2 Which Diagnostics get which fix

| Fix | Diagnostics | Needs facts |
|---|---|---|
| "Allow `<name>` in this description": adds it to top-level `allow:`, creating the list if needed; listed after any specific fix | every **warning** (never an error) | no |
| "Change `x` to `y`": up to 3 candidates, edit distance ≤ 2, ordered by distance then name | `unknown-key` (keys the schema allows at that node, minus those present), `unknown-type` (skeleton Types plus built-ins), `unknown-enum` (skeleton Enums), `unknown-allow` (`diagnosticNames()`) | no |
| the same, inserting the shortest resolving path | `unknown-field` (candidates from `scopes`) | yes |
| "Rename to `<normalised>`", through Rename with its Filter Name dialog | `invalid-field-name`, `invalid-type-name` | yes |
| the same, as a plain text replacement | `invalid-protocol-name` | no |
| (all three renames) no fix when the normalised name is empty or taken | | |
| Grow the trailing padding, or append one | `mismatched-bit-widths`, only when the bits fall short; never changes the integer type | no |
| "Delete `<name>`": the node and the comments it owns, and `types:`/`enums:` when it was the last | `unused-type`, `unused-enum` | no |
| "Keep `<key>:`, remove …", one per key | `conflicting-length`, `conflicting-repeat`, `conflicting-field-kind` (only fixes removing scalar keys) | no |
| "Remove `<key>:`", scalar values only | `unexpected-length`, `invalid-endian` (on a Field of a Type or a `switch` Field), `incompatible-display` (`expect:`, `dissector:`, `unit:`, `values: <Enum>`, `display:`, `encoding:`), and the keys a `switch` Field reports under other names | no |
| "Change to `<value>`": the schema's `enum` for the key, by distance, filtered by the guard, at most 5 | `incompatible-display` on `display:`/`encoding:`, `invalid-endian`, `invalid-repeat`, `invalid-prefix` | no |
| "Replace with a copy of `&anchor`" (re-indented) | `yaml-alias` | no |
| "Expand `<<: *x`", inlining only keys not already set | `merge-key` | no |
| "Remove `&x`", once no alias names it | `yaml-anchor` | no |
| "Remove `!tag`", only for core tags matching the untagged reading | `yaml-tag` | no |
| "Write `10` (decimal)" and "Write `8` (C octal)" (only when every digit is 0–7), keeping `_` separators | `leading-zero-literal` | no |
| "Write `a < b && b < c`" (only when the middle operand is a single Field Path or literal), then "Write `(a < b) < c`"; longer chains get the `&&` form only | `chained-comparison` | no |
| "Remove the quotes", when the schema expects an integer or bool and the unquoted scalar reads as one | `wrong-value-type` | no |

**No quick fix** for any other Diagnostic; those need a decision about the protocol or are free-form: `missing-length`, `missing-field-kind`, `missing-key`, `tcp-without-framing`, `duplicate-key`, `duplicate-field-name`, `overlapping-*`, `conflicting-filter-name`, `conflicting-mappings`, `forward-reference`, `conditional-reference`, `non-numeric-reference`, `recursive-type`, `unreachable-*`, `protocol-name-taken`, `expression-syntax`, `yaml-syntax`, `multiple-documents`, `*-too-deep` and the remaining `invalid-*`. Warnings among them still get the "allow" fix.

Where the format has a matching **insert chip** (`size`/`prefix`/`terminator`, `framing`, the missing key), the Diagnostic shows that chip instead: it inserts the smallest valid shape and puts the cursor in the value, as an ordinary edit with no guard.

### 11.3 Where fixes appear

- On the Diagnostic wherever it is drawn: CodeMirror lint `actions` in the YAML view, and the message on the node in every lens. Fixes are ⚡ buttons, then any chips.
- `Ctrl+.` / `Cmd+.` opens the fixes for the Diagnostics at the selection or cursor.
- The action menu opens with a *Quick fixes* group when the node has any.

## 12. Files, Drafts and export

### 12.1 One document per window

A Protocol Description is one self-contained file: no in-app tabs, no folder view. More files means more browser tabs or desktop windows, each with its own undo, selection and Draft.

### 12.2 Open and save

| | Open | Save | Save As |
|---|---|---|---|
| Desktop | native dialog, command line, drop | in place | native dialog |
| Chromium | File System Access picker (handle kept), drop | in place | save picker |
| Firefox, Safari | `<input type="file">`, drop | **Download** (relabelled) | Download |

The desktop's native dialogs add each picked file to Tauri's fs scope, so nothing else on disk is reachable.

### 12.3 Drafts and explicit save

- A **Draft** is written about 1 s after each edit (debounced) to IndexedDB in the browser or Tauri's app data directory on the desktop. The `*.wirdigen.yaml` is written only on Save; there is no autosave to the real file.
- Reopening a file (matched by handle or path) with a pending Draft offers *"Unsaved changes from <time> — Restore / Discard"*. A Draft is deleted once saved or discarded.
- The start screen lists *Unsaved drafts* (untitled documents, or files no longer found) with Restore and Discard; they never expire on their own.
- The browser build calls `navigator.storage.persist()` on first launch and shows a one-time notice if refused.

### 12.4 Closing and changes on disk

- **Close with unsaved changes always asks.** The desktop catches Tauri's close-requested event (*Save / Don't Save / Cancel*); the browser shows the generic `beforeunload` dialog. The Draft survives either way. The title and Save control carry a dirty marker (•).
- **Changed on disk** (desktop and Chromium): the desktop watches the path; Chromium compares the handle's `lastModified` on window focus and before each save. With no local edits the editor reloads silently, as one undoable transaction. With local edits a banner offers *"changed on disk — Reload (discard your edits) / Keep mine"*. Saving over a newer file always asks *"Overwrite changes made on disk?"*.

### 12.5 New and examples

**New** opens the smallest valid description (`name:`, one Structure, one Field), so it shows no error Diagnostic. **Open example** offers `kvstore`, `telemetry` and `tracker`, bundled from `examples/` at build time. Both open untitled, so Save acts as Save As; untitled documents get Drafts too. New and Save As suggest `<name>.wirdigen.yaml`.

### 12.6 Export Dissector

- The first export asks where to save, defaulting to the YAML's folder and the CLI's naming (`foo.wirdigen.yaml` → `foo.lua`; any other name has its last extension replaced). The target is remembered outside the YAML (a path in the app data directory, or a handle in IndexedDB), so later exports don't ask. Firefox and Safari download every time.
- Export is disabled while the document has error Diagnostics. It calls `generate` (§4.3).

### 12.7 Saving with errors

Error Diagnostics or a YAML syntax error trigger *"<name> has N errors. Save anyway? — Save / Cancel"* (Save the default) on Save, Save As and Download. Warnings never trigger it. Once confirmed, later saves of that document in that window go through until it is valid again. No "don't ask again" preference.

### 12.8 Encoding and names

A file that isn't valid UTF-8 is refused with a message, never decoded lossily. A BOM is kept on save if the file had one and never added; it is not part of the CodeMirror text, so spans match what `analyze` sees. Any file name opens.

### 12.9 Entry points and recent files

- The desktop opens a path on the command line (`wirdigen-editor foo.wirdigen.yaml`) or a file dropped on the window. Opening a file already open in another window focuses that window. OS file association is in §15.4.
- **Recent files**: the last 10, on the start screen and under File; paths on the desktop, IndexedDB handles in Chromium (permission re-asked on the first reopen of a session); none in Firefox or Safari.
- Browser tabs coordinate over a `BroadcastChannel` and `isSameEntry`, so a file already open in another tab is focused there or reported as *"Already open in another tab"*.

### 12.10 What differs between the builds

File access only: save in place, watching, recent paths, command-line and native-dialog entry points, single-instance focusing. Chromium matches the desktop app except for the command-line entry; Firefox and Safari fall back to upload and Download, with Drafts as their only recovery.

## 13. Accessibility and keyboard

### 13.1 Level

The outline + form, the grid and the YAML view meet **WCAG 2.2 AA** in full. The packet diagram and node graph are fully keyboard-operable and expose their nodes; a screen-reader user is pointed to the outline as the equivalent way to see and edit the same structure, since every command exists in every lens (§7).

### 13.2 Regions

F6 / Shift+F6 cycles toolbar → lens → form/popover/dock → YAML view → Problems list. Each region is a labelled ARIA landmark. Each lens is one Tab stop with arrow keys inside (roving focus); Tab moves between widgets inside a region. In CodeMirror Tab indents; Escape then Tab leaves it (WCAG 2.1.2).

### 13.3 Focus

- Selection sync never moves focus: the other side selects and scrolls.
- Switching lenses focuses the selected node in the new lens.
- Enter on a Diagnostic in the Problems list moves focus to its node in the active lens, or to its span in the YAML view.
- Deleting the selection moves it to the next sibling, else the previous, else the parent; focus follows within the lens.

### 13.4 Diagnostics for screen readers

- Accessible names end with the count ("length, uint16, 1 error"); form inputs get `aria-invalid` and `aria-describedby` pointing at the message.
- **One polite live region**: after an edit through a lens or the form, once `analyze` settles, it announces the change for the edited node, plus the file total when the total changes. Typing in the YAML view announces nothing (Problems list, Ctrl+Shift+M and F8 there).
- Commands announce their outcome ("Inserted field_3 after length", "Moved up"). The "N references now broken · Undo" toast stays until dismissed or focus moves (WCAG 2.2.1).
- A refused Rename and the read-only banner are announced once, assertively.

### 13.5 Packet diagram

← → previous/next node in wire order, ↑ ↓ the block above/below on the ruler, Home/End first/last. Enter opens the popover, Escape returns to the block. Case tabs follow the ARIA tabs pattern. Enter on the shared Type frame offers *Edit Type*.

### 13.6 Node graph

React Flow's arrow-key node moving is off. Arrows move focus to the nearest node in that direction; Enter goes into the node's rows (↑ ↓, Escape back). On a row with a reference, Ctrl+Enter (or *Go to referenced* in the action menu) moves focus to the target and Alt+← returns; the same works in the outline. Positioning a node by hand has no keyboard equivalent: it is cosmetic and never saved to the YAML, so WCAG 2.5.7 doesn't require one.

### 13.7 Grid

Enter or typing edits a cell; Escape cancels, Enter commits, Tab commits and moves right. Arrows move between cells; Ctrl+Home/End go to the first/last. Editing the Name cell *is* the Rename (§9). F2 on any cell renames the row's Field, so F2 means Rename in every lens.

### 13.8 Shortcuts

- Single-key shortcuts (`+`, Delete) fire only while a lens node has focus, never in a text input, an edited cell or the YAML view (WCAG 2.1.4). No remapping in this version.
- Each action menu entry and tooltip shows its shortcut.
- A **Keyboard shortcuts panel** (Ctrl+/ and the Help menu) lists every shortcut, one section per view (Global, Outline + form, Grid, Packet diagram, Node graph, YAML view, Problems list), opens on the section of the view that has focus, and can be searched. It is generated from the keymap table the editor binds, so it can't drift; the user documentation reuses that table.
- In the web build the page cancels Alt+← while focus is inside the editor, and an end-to-end test checks it never navigates away; *Go back* is also in the action menu.
- Ctrl maps to Cmd on Mac (the web build in Safari).

### 13.9 Visual

- Never colour alone: Diagnostics carry an icon plus a count or text; hatching comes with a pattern and a label or tooltip; broken wires end in a stub with a marker glyph.
- Contrast 4.5:1 for text, 3:1 for icons, borders and focus rings, in light and dark themes.
- A visible 2px focus ring, never hidden by the toast, the banner or panel edges (WCAG 2.4.11).
- Targets at least 24×24 px (WCAG 2.5.8); tiny diagram blocks fall under the equivalent-control exception, since the outline is on the same page.
- Works at 200% zoom; at narrow widths side by side falls back to tabs; the grid, diagram and graph scroll in two dimensions (exempt under WCAG 1.4.10).
- `forced-colors` is honoured; `prefers-reduced-motion` turns off graph layout animation and smooth scrolling.

### 13.10 How it is checked

- axe-core in component tests and `@axe-core/playwright` in end-to-end tests, in light, dark and forced colours; any violation fails the build, with no allowlist (§16).
- Keyboard-only end-to-end scenarios per lens, asserting focus and live-region text: F6 cycling; insert, move and delete through the action menu; F2 Rename; a quick fix with Ctrl+.; follow a reference and come back; leave CodeMirror with Escape then Tab; Alt+← doesn't navigate away; the shortcuts panel opens on the right section.
- A written screen-reader checklist in the repository, run before each release: NVDA + Firefox and the desktop app on Windows, Orca on the Linux desktop app, VoiceOver + Safari for the web build. Failures are fixed or listed in the accessibility statement.

No external audit; a VPAT is out of scope. The keyboard rules, the shortcut table, the outline-as-equivalent rule and an accessibility statement are part of the user documentation (§18).

## 14. Web build: hosting and release

### 14.1 Release artifacts

- `release.yml` builds the editor's static `dist/` **once** per tag and ships it two ways, byte-identical:
  - `wirdigen-editor-<version>.zip` on the GitHub Release, with a SHA-256 checksum and build provenance like the binaries (the Release stays a draft until it is attached);
  - the image **`ghcr.io/cerclique/wirdigen-editor`**, whose job copies that same `dist/` (no second Node build).
- Image tags: a release `vX.Y.Z` publishes `X.Y.Z`, `X.Y`, `X` and `latest`; a pre-release publishes only its full tag. Every push to `main` publishes `edge`, built with a "development version" banner.
- `verify` fails the release unless the tag, the Cargo manifest and `editor/package.json`'s `version` agree. The About panel shows the editor version and `wirdigen-wasm`'s `version()`, and flags a mismatch.

### 14.2 The image

- `nginxinc/nginx-unprivileged` on Alpine, pinned by digest, listening on `8080`, with our own `nginx.conf` for MIME and cache rules. `Dockerfile` and `nginx.conf` live in `editor/docker/` (the top-level `docker/` holds the CI Wireshark images).
- Runs under any UID and with a read-only root filesystem plus a tmpfs on `/tmp`. No TLS and no compression inside (the reverse proxy's job). No configuration: no environment variables, no runtime templating; it serves `/`.
- `linux/amd64` and `linux/arm64` via Buildx, with build provenance and SBOM. A public GHCR package linked to the repository. Dependabot gets a `docker` entry for `editor/docker/`. PRs build the image without pushing.

### 14.3 Static files and serving

- Vite relative base (`./`): the same files work at the root or any subpath behind a reverse proxy, with no rebuild. HTTP(S) only; `file://` is not supported.
- Plain static hosting: no SharedArrayBuffer or WASM threads (no COOP/COEP), no rewrites, no backend. `application/wasm` is recommended, not required.
- Every asset, `.wasm` included, has a content-hashed name under `assets/`; only `index.html` is unhashed. The image serves `assets/` as `public, max-age=31536000, immutable` and `index.html` as `no-cache`; the self-hosting docs recommend the same.
- No service worker, no PWA, no offline mode. No CLI `serve` or `editor` command, and no editor files in the CLI binary.

### 14.4 Links and deployments

- Links to the book (Diagnostics index anchors, hover help, Help menu) are absolute links to the public book on Pages: `/` from release builds, `/dev/` from `edge`. No bundled book.
- There is **no public instance**. The maintainer's own deployment is an example, not part of this spec; its configuration lives outside this repository. This repository's self-hosting docs show a generic `docker run`, a Compose example and a reverse-proxy subpath example.

## 15. Desktop app

*ADR 0025.*

### 15.1 Shell and platforms

- **Tauri v2**, final. If WebKitGTK problems show up (WebKit bug 259441, DMABUF blank windows or crashes on resize, `application/wasm` over Tauri's custom protocol), they are bugs to work around or report upstream, not a reason to switch shells. The WebKitGTK spike was not run.
- **Linux and Windows only.** No macOS desktop build; Mac users use the browser editor.
- The desktop app ships the web build's exact bytes.

### 15.2 Identity

These are hard to change later:

- Identifier `io.github.cerclique.wirdigen.editor` (names the data folder holding Drafts, recent files and settings).
- Product name **Wirdigen Editor**; binary and Linux package **`wirdigen-editor`** (no clash with the CLI's `wirdigen`).
- A **pinned MSI `upgradeCode`** GUID, generated once and committed.

### 15.3 Formats and signing

| | Formats | Architectures | Signing |
|---|---|---|---|
| Windows | NSIS `.exe`, MSI | x86_64 | SignPath Foundation; unsigned until the project is approved |
| Linux | `.deb`, `.rpm`, AppImage | x86_64, arm64 | none; sha256 and provenance only |

- Every bundle gets a sha256 and a build-provenance attestation, like the CLI archives.
- Pre-release tags ship everything **except MSI**: Windows Installer versions are numeric and ignore a fourth field, so `1.0.0-rc.1` can't map to something `1.0.0` upgrades.
- Linux is built on `ubuntu-22.04` and `ubuntu-22.04-arm` (native, since `linuxdeploy` can't cross-build): a glibc 2.35 floor (Ubuntu 22.04+, Debian 12+, current Fedora). Raised when GitHub retires those runners; documented, not promised.

### 15.4 File association

- `.deb`/`.rpm`: a shared-mime-info type `application/x-wirdigen+yaml` for `*.wirdigen.yaml` (the longer glob beats plain YAML) with the editor as its default handler.
- NSIS/MSI: Windows sees only the last extension, so the editor joins `.yaml`'s **Open with** list without becoming the default.
- AppImage: nothing registered.
- Opening goes through the command-line path that focuses the window already holding the file (§12.9).

### 15.5 Updates

- AppImage, NSIS and MSI update through the **Tauri updater**. `latest.json` carries `linux-x86_64-appimage`, `linux-aarch64-appimage`, `windows-x86_64-nsis` and `windows-x86_64-msi`, so each install keeps its format. It is read from `releases/latest/download/latest.json`, so only final releases are offered.
- `.deb`/`.rpm` get the same prompt with **Download** (a link to the Release) instead of Install.
- The app checks **at every launch**, with a setting to turn it off; **Help → Check for updates** always works. It **never installs without asking**: the prompt shows the version and links to its changelog section; *Install and restart* goes through the usual close prompt (§12.4); *Later* waits for the next launch.
- The updater private key lives as a CI secret with an offline backup: losing it ends updates for every install.

### 15.6 Release workflow

- A **`desktop` matrix job** in `release.yml` on `windows-latest`, `ubuntu-22.04` and `ubuntu-22.04-arm`, needing the job that builds `dist/`.
  - Windows: `tauri build` (NSIS + MSI) → SignPath signs the app `.exe` and both installers (skipped until approved) → `tauri signer sign` makes the updater `.sig` over the final bytes.
  - Linux: `tauri build` (`.deb`, `.rpm`, AppImage and its `.sig`).
  - Every bundle: sha256 and provenance, uploaded to the draft Release.
- A **`latest.json` job** after the whole matrix assembles the manifest from the `.sig` files and uploads it before `release` publishes.
- Lockstep: a failed desktop job blocks publishing.

## 16. Testing and CI

### 16.1 Levels

All against the real `wirdigen-wasm` build, never a mock.

| Level | Tool | Covers |
|---|---|---|
| Unit | Vitest, Node | skeleton builder, construct table, JSON Schema lookup, Rename's guard, quick fixes, structural commands |
| Patch suite | Vitest, Node | byte-identical text patches (§16.2) |
| Component | Vitest browser mode, Chromium | each lens; axe-core in light, dark and forced colours |
| End-to-end | Playwright on the built `dist/` | Chromium, Firefox (the upload/Download path) and WebKit (the WebKitGTK stand-in); `@axe-core/playwright`; the keyboard-only scenarios of §13.10 |

### 16.2 Byte-identical patch suite

- **Golden fixtures**: a directory per case with `before.yaml`, a command (JSON) and the expected `after.yaml`, compared byte for byte. Cases cover CRLF, BOM, comments, flow and block styles and the 100-column flow → block switch.
- **Corpus sweep**: every built-in protocol and example gets a no-op edit, an insert and a delete; untouched bytes must survive and the result must parse with no new Diagnostic.

This suite guards the exact `yaml` pin across upgrades (§5.6).

### 16.3 `wirdigen-wasm` contract

- Native `cargo test` (in the existing Rust jobs) checks `analyze`'s JSON: a snapshot of `{ diagnostics, facts }`, UTF-16 spans on non-ASCII text, a contained panic.
- A `wasm` job builds for `wasm32-unknown-unknown` and fails if the generated `.d.ts` differs from the committed copy. The editor's `tsc` checks against that copy, so any contract change is a reviewed diff.

### 16.4 Desktop shell

A small Linux-only `tauri-driver` smoke suite under `xvfb`: launch with a file argument, edit and save in place, reconcile a change on disk, export a Dissector, recover a Draft. It is the one place the real WebKitGTK runs. Nothing runs on Windows; the Windows installers are covered only by the manual pass (§13.10).

### 16.5 CI jobs

- In `ci.yml`: `editor` (lint, typecheck, unit, patch, component), `editor-e2e` (one job per browser), `wasm` and `desktop-e2e`.
- A `changes` job (dorny/paths-filter) gates them with a job-level `if`, so a skipped job counts as passed and all of them are **required checks**. They run on changes to `editor/**`, `crates/wirdigen-wasm/**`, `crates/wirdigen/**`, `Cargo.lock` and `.github/workflows/ci.yml`; on `main` everything runs.
- **CI tests run on Linux only**, on GitHub-hosted runners: no self-hosted runner. Jobs install Playwright browsers, WebKitGTK and `tauri-driver` per run and cache npm, Playwright browsers and Cargo. The Rust `test` matrix goes Linux only too ([Run the Rust test job on Linux only](https://github.com/Cerclique/wirdigen/issues/279)); the macOS and Windows CLI binaries keep shipping, untested.
- `release.yml` does not re-run tests: the tagged commit was tested on `main`.

Left out on purpose: screenshot or visual-regression tests, coverage thresholds, a weekly run against beta browsers.

## 17. Versioning and compatibility

*ADR 0022.*

- The editor **gates `1.0.0`**: it ships in the same `1.0.0-alpha.N` → `-beta.N` → `-rc.N` → `1.0.0` releases as the library and CLI (ADR 0003), from the same tags, with one version (§14.1).
- The editor's **UI is outside ADR 0001's semver contract**: lenses, commands, shortcuts, house style and quick fixes may change in any release. So are `wirdigen-wasm`'s exports and JSON and the `unstable-editor` feature (ADR 0023). The four covered surfaces are unchanged: the format, the library's Rust API with default features, the CLI, and Dissector behaviour.
- What the editor writes is always a Protocol Description under the format's contract: a file the editor saves means the same to the CLI of that release.

## 18. User documentation

The editor is documented in the book (spec §11), for people who don't know YAML or the format as much as for those who do. The book stays the one place for help text.

### 18.1 The Editor part

A top-level **Editor** part of `book/`, between "User guide" and "Format reference". It links to the Format reference and the Diagnostics index rather than repeating them. Its chapters, in order:

1. **Getting started**: what the editor is, the web build and the desktop app, the window layout, New and Open example, and the walkthrough (§18.3).
2. **Installing the desktop app**: the Linux packages and Windows installers, updates, the file association, the glibc floor (§15).
3. **Self-hosting the web build**: the Release zip, the `ghcr.io` image, the `docker run`, Compose and reverse-proxy subpath examples, the recommended cache headers, and browser support: save in place in Chromium only, upload and Download elsewhere (§14).
4. **Files**: Open, Save, Drafts and recovery, changes made on disk, Export Dissector, the save-with-errors prompt (§12).
5. **The structured view**: the four lenses, the shared selection, the action menu and insert chips, what the views do while the YAML doesn't parse (§6–§8).
6. **The YAML view**: completion, hover, go to definition, the Problems list (§10).
7. **Diagnostics, quick fixes and Rename**: Diagnostics in each lens, Ctrl+., the "allow" fix, Rename with F2 and its Filter Name list (§9, §11). Each Diagnostic links to its Diagnostics index entry.
8. **Keyboard and accessibility**: the keyboard rules, the shortcut table, the outline-as-equivalent rule and the accessibility statement (§13).

### 18.2 Keeping it accurate

- The text is the documentation. The only images are a **fixed set of about six screenshots**, the window layout and one per lens. A Playwright script opens files from `examples/` in the built `dist/` of the same ref and captures them during the Pages deploy, so `/` shows the tag and `/dev/` shows `main`. They are never committed and never compared; PR CI runs the script, so a broken capture fails the build. They are documentation, not the visual-regression tests §16.5 leaves out.
- The **shortcut table** is generated from the keymap table the editor binds (§13.8) and included in the book, like `wirdigen --help` in the CLI chapter.

### 18.3 Walkthrough

Getting started builds the tutorial's UDP telemetry example (spec §11) in the structured view: New, the Fields, the enum, the bitfield, `info:`, the port Registration, then Export Dissector. It links to the YAML tutorial for the format's concepts instead of explaining them again, and its only images are those of §18.2. A **Playwright end-to-end test performs the same steps** and checks that the result validates and generates the same Dissector as `examples/telemetry`.

### 18.4 Help in the editor

- The **Help menu**: Editor guide (Getting started), Keyboard shortcuts (Ctrl+/, §13.8), Format reference, Diagnostics index, Report a problem (the bug-report form), Check for updates (desktop only, §15) and About (the version, linking to its changelog section).
- Each lens's ⋯ action menu ends with **Help on this view**, which opens that lens's anchor in "The structured view".
- Links follow §14.4. Apart from schema hover, Diagnostic messages and the shortcut panel, no help text lives in the app.

### 18.5 When it is written

- **Docs ship with the feature.** An early ticket creates the Editor part's eight chapters, the screenshot job and the generated shortcut table. From then on, every implementation ticket that changes what users see updates its chapter in the same PR, as part of being done.
- One last ticket before `1.0.0` reviews the whole part and writes the **accessibility statement**: the WCAG 2.2 AA target, what was tested, and the known issues from the manual screen-reader pass (§13.10).

### 18.6 Elsewhere

- The README gets a short Editor paragraph: what it is, with links to the install and self-hosting chapters.
- `docs/CONTRIBUTING.md` gets the same-PR rule of §18.5 and how to run the screenshot script locally.

## 19. Out of scope

- Testing a description against real traffic (a hex-bytes preview, loading a capture, running tshark): the editor produces the `.lua`, and users try it in Wireshark as today.
- A visual Expression builder: an Expression stays a text field with Field Path completion.
- A server-side backend running Wirdigen.
- A CLI `--fix` and library fix suggestions: quick fixes live only in the editor.
- A public hosted instance, and a service worker or offline mode for the web build: offline and local use is the desktop app's job.
- A macOS desktop build, Windows on Arm and Flatpak; any channel besides GitHub Releases (winget, Flathub, an apt/dnf repository, the AUR).
- Selecting several nodes at once, "fix all", remapping shortcuts, an external accessibility audit or VPAT.
- The prototype's set-aside lenses: blocks, Wireshark mirror, RFC ASCII diagram and command bar.

## 20. Left to implementation

These are not open design questions, but this spec leaves them to the implementation tickets:

- `wasm-bindgen --target web` or `--target bundler` with Vite, settled in the first build.
- The debounce before `analyze` and the timeout writes wait for fresh facts (§8.4).
- The construct table's exact rows, and the keymap table's exact bindings beyond those named here.
- Bundle size, which was never measured.

## 21. Decision index

| Area | Ticket | ADR |
|---|---|---|
| Desktop shell | [Which desktop shell should wrap the editor's web build?](https://github.com/Cerclique/wirdigen/issues/253), [Do CodeMirror 6 and a wasm-bindgen module run reliably in Tauri on WebKitGTK?](https://github.com/Cerclique/wirdigen/issues/259) | [0025](adr/0025-tauri-desktop-shell-for-linux-and-windows.md) |
| Text as state | [Can a JS YAML document model keep comments and layout through structured edits?](https://github.com/Cerclique/wirdigen/issues/254) | [0026](adr/0026-the-yaml-text-is-the-editor-state.md) |
| UI stack | [Which TypeScript framework and code-editor component should the editor use?](https://github.com/Cerclique/wirdigen/issues/255), [Svelte 5 or React with React Aria for the editor UI?](https://github.com/Cerclique/wirdigen/issues/260) | [0024](adr/0024-react-react-aria-and-codemirror-for-the-editor-ui.md) |
| Lenses | [How should the structured view look and behave?](https://github.com/Cerclique/wirdigen/issues/256) | — |
| Skeleton and facts | [How does the structured view learn a description's structure without a public model?](https://github.com/Cerclique/wirdigen/issues/257) | [0023](adr/0023-unstable-editor-feature-and-private-wasm-crate.md), [0026](adr/0026-the-yaml-text-is-the-editor-state.md) |
| `wirdigen-wasm` | [What does wirdigen-wasm expose, and in what JSON shape?](https://github.com/Cerclique/wirdigen/issues/258) | [0023](adr/0023-unstable-editor-feature-and-private-wasm-crate.md) |
| Patches and house style | [How does a structured edit become a text patch, and what style do new nodes take?](https://github.com/Cerclique/wirdigen/issues/261) | — |
| Rename | [How does renaming a Field update the Expressions and Info Templates that name it?](https://github.com/Cerclique/wirdigen/issues/262) | — |
| Completion | [Where does completion in the YAML view come from?](https://github.com/Cerclique/wirdigen/issues/263) | — |
| Quick fixes | [Which Diagnostics get a quick fix, and who writes them?](https://github.com/Cerclique/wirdigen/issues/270) | — |
| Editing commands | [How does each lens insert, reorder and delete every construct?](https://github.com/Cerclique/wirdigen/issues/271) | — |
| Unparsable text | [What do the views show while the YAML text does not parse or validate?](https://github.com/Cerclique/wirdigen/issues/272) | — |
| Files and Drafts | [How are files opened, saved and drafted in the browser and in the desktop app?](https://github.com/Cerclique/wirdigen/issues/273) | — |
| Web hosting | [Where is the web build hosted and how is it released?](https://github.com/Cerclique/wirdigen/issues/274) | — |
| Desktop installers | [How are the desktop installers built, signed, shipped and updated?](https://github.com/Cerclique/wirdigen/issues/275) | [0025](adr/0025-tauri-desktop-shell-for-linux-and-windows.md) |
| Testing and CI | [What is the editor's testing strategy and which CI jobs run it?](https://github.com/Cerclique/wirdigen/issues/276), [Should Linux test jobs run on a self-hosted runner, and how?](https://github.com/Cerclique/wirdigen/issues/278) | — |
| Accessibility | [How is the structured view used by keyboard and assistive technology?](https://github.com/Cerclique/wirdigen/issues/277) | — |
| Repository, release and semver | [Wirdigen editor](https://github.com/Cerclique/wirdigen/issues/252) (decided while charting) | [0021](adr/0021-editor-in-this-repository.md), [0022](adr/0022-editor-gates-1-0-0-outside-semver.md) |
| User documentation | [What user documentation does the editor need, and where does it live?](https://github.com/Cerclique/wirdigen/issues/266) | — |
