# Structured edits to a YAML Protocol Description without losing its layout

Research for [#254](https://github.com/Cerclique/wirdigen/issues/254), part of the editor map [#252](https://github.com/Cerclique/wirdigen/issues/252). Researched 2026-12-11.

**Question:** The editor shows one `*.wirdigen.yaml` Protocol Description in two views kept in sync: a structured view and a YAML text view (CodeMirror 6). Which JS/TS YAML library can apply structured edits (add, remove, reorder or rename a Field in a sequence of mappings; change a scalar value) while keeping the comments, key order, flow or block style and quoting the user wrote? Does it handle the ADR 0005 subset? Does it report source ranges that map onto a CodeMirror document? What are its round-trip limits?

## Short answer

- **Use the [`yaml`](https://github.com/eemeli/yaml) npm package (eemeli, v2.9.1, ISC, no dependencies).** It is the only maintained JS YAML library that keeps comments. Its other layers matter just as much: a lossless CST, source ranges on every node, and parsing that does not throw on broken input. Red Hat's `yaml-language-server` builds on it too. Of the alternatives, js-yaml drops comments by design and `yaml-ast-parser` is archived. Lezer and tree-sitter grammars are syntax trees for highlighting, with no editing or serialising API.
- **Do not save the file with `Document.toString()`.** Re-stringifying the whole Document keeps comments, key order, quoting and block or flow style, but it normalises layout. On our three examples it changed every file even with tuned options: `[47300]` became `[ 47300 ]`, `0x01` became `0x1`, and with default options long flow mappings were split over several lines. The maintainer's position is that this is intended, and that "if you need to retain whitespace, you should be applying your changes to the CST and serialising that" ([eemeli/yaml#570](https://github.com/eemeli/yaml/issues/570)).
- **Recommended sync model: the text is the state, and structured edits become text patches.** The CodeMirror document holds the source of truth. After each change, re-parse it with `parseDocument` (about 0.5 ms for a 63-line example) to derive the structured view. A structured edit becomes a minimal text change at a node's `range`, built by stringifying only the node that changed, and is dispatched as an ordinary CodeMirror transaction, so undo works. Everything outside the touched node stays byte-identical. This is what the experiments below show.
- **ADR 0005 subset:** the default YAML 1.2 core schema keeps `no`, `on` and `yes` as strings. A second document gives an error (`MULTIPLE_DOCS`), and so does a duplicate key (`DUPLICATE_KEY`). **Anchors, aliases, merge keys and custom tags are accepted silently** (an unknown tag only gives a warning). The editor either detects them with a visitor or, better, leaves them to the Rust library's Diagnostics through WASM, which already enforces the subset.
- **Ranges:** every parsed node has `range: [start, valueEnd, nodeEnd]` as JS string offsets, which are UTF-16 code units. CodeMirror 6 positions are UTF-16 code units too, so they map one-to-one, with one exception: `\r\n` (see §4). Rust Diagnostics carry **UTF-8 byte** ranges, which differ as soon as the file contains non-ASCII text.

## Provenance

- `yaml` **2.9.1** (latest release, tagged 2026-09-11 per `gh api repos/eemeli/yaml/releases/latest`). The experiments used a copy already in the local npm cache, run with Node 26.13.1 in a container with networking turned off. They ran against `examples/{tracker,kvstore,telemetry}/*.wirdigen.yaml` on commit `f25ca94`. The scripts were throwaway and are not committed. The relevant snippets are quoted below.
- The docs are from [eemeli.org/yaml](https://eemeli.org/yaml/) and [`docs/07_parsing_yaml.md`](https://github.com/eemeli/yaml/blob/main/docs/07_parsing_yaml.md). Typings are from the 2.9.1 package (`dist/options.d.ts`, `dist/nodes/Node.d.ts`). The maintainer's statements are from the eemeli/yaml issue tracker. The CodeMirror facts are from the [reference manual](https://codemirror.net/docs/ref/).
- Not tried: CodeMirror itself (no browser harness). The range-to-position claims rest on the docs plus the UTF-16 check in §4.

## 1. What `yaml` offers: three layers

The README lists three layers: "Parse & Stringify, Documents, and the underlying Lexer/Parser/Composer" ([README](https://github.com/eemeli/yaml#api-overview)).

| Layer | Keeps | Loses | Use in the editor |
|---|---|---|---|
| `parse()` / `stringify()` | data only | all formatting ([#599](https://github.com/eemeli/yaml/issues/599): "`parse()` … does not retain any of the formatting information") | nothing |
| `parseDocument()` → `Document` (AST) | comments (`commentBefore`, `comment`), blank lines (`spaceBefore`), key order, scalar quoting style (`Scalar.type`: `PLAIN`, `QUOTE_DOUBLE`…), flow or block per collection (`flow`), the source text of each scalar (`Scalar.source`), `range` | whitespace inside flow collections, number formatting, line folding, exact comment positions | deriving the structured view, mapping between nodes and offsets, stringifying **single nodes** for patches |
| Lexer / `Parser` → CST tokens (+ `Composer`) | "every character of the input, including whitespace" ([docs](https://github.com/eemeli/yaml/blob/main/docs/07_parsing_yaml.md#working-with-cst-tokens)) | nothing | byte-exact output after an edit, which the patch model gets without touching tokens |

Other useful facts from the docs and typings:

- `keepSourceTokens: true` puts the CST token on each node as `srcToken` ([parse options](https://eemeli.org/yaml/#parse-options)). `LineCounter` turns an offset into a 1-based `{ line, col }` ([docs](https://github.com/eemeli/yaml/blob/main/docs/07_parsing_yaml.md)).
- The parse functions "should not throw, provided that `str` is a reasonable string", and the Parser "should never throw errors", reporting error tokens instead ([docs](https://eemeli.org/yaml/#parsing-documents)). Observed: on text half-way through an edit (an unclosed `{`, a bad indent, an unterminated quote) `parseDocument` returned errors with offsets *and* a best-effort `contents`. That matters for the not-yet-specified question in #252 of what the views do while the YAML does not parse.
- The maintainer warns that "the library's comment handling is not completely stable, in particular for trailing comments" and that "comments may sometimes be associated with a different node" ([docs: comments](https://eemeli.org/yaml/#comments-and-blank-lines)).

## 2. Experiments on the examples

### 2.1 Round trip with no edit

| | tracker | kvstore | telemetry |
|---|---|---|---|
| CST: `Parser` → `CST.stringify` | identical | identical | identical |
| `parseDocument(src).toString()` (defaults) | differs (~37 lines) | differs (~51 lines) | differs (~29 lines) |
| `toString({ lineWidth: 0 })` | 2 lines differ | 7 lines differ | 1 line differs |
| `toString({ lineWidth: 0 })`, plus a custom tag that keeps hex source | 2 lines differ | 1 line differs | 1 line differs |

What changed, and why:

- **Line folding (default `lineWidth: 80`).** A flow mapping longer than 80 columns, such as `- { name: asset, type: uint16, description: "Identifier of the tracked container" }`, is rewritten as a multi-line flow mapping with one key per line. `lineWidth: 0` turns folding off ([`ToStringOptions.lineWidth`](https://eemeli.org/yaml/#tostring-options)).
- **Flow padding.** `flowCollectionPadding` is one global switch, defaulting to `true` ([options](https://eemeli.org/yaml/#tostring-options)). Our examples mix both styles: `{ name: … }` with padding and `[47300]` or `unit: [degree, degrees]` without. With `true`, `[47300]` becomes `[ 47300 ]`. With `false`, every `{ name: … }` becomes `{name: …}`. No setting reproduces all three files. Whitespace inside flow collections is not stored on the Document ([#570](https://github.com/eemeli/yaml/issues/570), closed as intended).
- **Number formatting.** In kvstore, the hex keys `0x01:` … `0x03:` (Cases and Enum values) come back as `0x1:`. Values whose shortest form equals the source, such as `0x4154` and `0x81`, survive. The original text is still on `Scalar.source`, so a custom tag fixes it. This is the one used above:

  ```js
  const keepHex = tags => tags.map(t => t.format === 'HEX'
    ? { ...t, stringify: (node, ctx, a, b) =>
          node.source && Number(node.source) === node.value ? node.source : t.stringify(node, ctx, a, b) }
    : t)
  parseDocument(src, { customTags: keepHex })
  ```

  The same applies to any other number spelling the user picks, such as `0o17` or `1.0` ([#628](https://github.com/eemeli/yaml/issues/628)).
- Comments, key order, quoting (`"Asset {asset}"` stays double-quoted, plain scalars stay plain) and flow or block per collection all survived.

### 2.2 Structured edits through the Document API, then `toString({ lineWidth: 0 })`

On `tracker.wirdigen.yaml`, each edit compared with the unedited `toString` output, so that only the edit's own effect shows:

| Edit | Code | Result |
|---|---|---|
| change a scalar | `doc.setIn(['fields', 1, 'expect'], 2)` | one line changed; `setIn` on an existing scalar sets `.value` and keeps the node and its style |
| change a quoted string | `doc.setIn(['info'], 'Asset {asset}!')` | stays double-quoted |
| rename a Field | `doc.setIn(['fields', 3, 'name'], 'container')` | one line changed, still a flow mapping |
| rename a mapping key | `pair.key.value = 'label'` | `title:` became `label:`, value and position kept |
| add a Field | `items.splice(2, 0, doc.createNode({...}))` | inserted as a **block** mapping; set `node.flow = true` to match flow siblings |
| remove a Field | `doc.deleteIn(['fields', 4])` | the line is removed |
| reorder | splice `items` | items move; see comments below |

Comments attached to moved or removed nodes, on a small input:

```yaml
fields:
  # the magic number
  - { name: magic, type: uint16 }  # trailing
  - name: version   # ver
    type: uint8

  # blank line above, comment on records
  - { name: records, type: Record }
```

- **Spacing before a trailing comment is normalised:** `}  # trailing` becomes `} # trailing` (and `version   # ver` becomes `version # ver`).
- **A comment above the first item belongs to the sequence, not to the item.** `# the magic number` is not on `items[0].commentBefore`. When `fields[0]` is deleted, the comment stays and now sits above `version`. When `records` is moved to the front, it stays at the top too.
- **A comment above any other item moves with it** (`commentBefore`), and so does its blank line (`spaceBefore`). After moving `records` to the front, the output had a whitespace-only line `"  "` between the sequence's comment and the moved item's comment.
- **A trailing comment is deleted with its node** (`# trailing` is gone after deleting `magic`).
- Open maintainer issues in the same area: comments on key lines move to the next line ([#602](https://github.com/eemeli/yaml/issues/602)), attachment to the parent rather than the child ([#575](https://github.com/eemeli/yaml/issues/575)), multi-line plain scalars are collapsed ([#572](https://github.com/eemeli/yaml/issues/572)), and blank-line quirks ([#600](https://github.com/eemeli/yaml/issues/600), [#639](https://github.com/eemeli/yaml/issues/639)).

### 2.3 CST surgery

- `CST.setScalarValue(token, 'Container id', { type: 'QUOTE_DOUBLE' })` followed by `CST.stringify` changed exactly one scalar and left every other byte identical. A token can be found by offset (the docs give a `findScalarAtOffset` helper) or through `srcToken`.
- Moving or removing whole **items** in the CST is fiddly. A `block-seq` item's `start` holds the indent, `-` and leading comments, except for the first item: its indent and leading comments sit in the parent pair's `sep`. A trailing comment sits in the value's `end` tokens. Moving the last item to the front gave a line `- { … }` with no indentation. CST item surgery is possible, but the editor would have to normalise indentation itself.

### 2.4 Range-splice patches: the recommended model

Take the node's `range` from a fresh `parseDocument`, stringify only the changed node with `YAML.stringify(node, { lineWidth: 0 })`, and replace `src.slice(range[0], range[1])`:

- Adding `display: hex` to `fields[3]` replaced just that flow mapping. Its padding style matched because flow padding is the default, and the rest of the file was untouched.
- Deleting a Field means deleting from the start of its first line to the end of its last line (`range[0]` back to the line start, `range[1]` forward to the newline). Inserting means stringifying the new node, prefixing the indent and `- ` of its siblings, and inserting after the previous sibling's line. Both re-parsed without errors.
- Changing a scalar means replacing `scalar.range[0]..range[1]`. The text comes from `CST.setScalarValue` or `createScalarToken`, or from stringifying a `Scalar` of the same `type`.

Because a patch only rewrites the node it touches, the global-option limits in §2.1 (padding, hex, folding) apply only inside that node. The comment quirks in §2.2 do not apply at all, since the comments outside the node are never re-serialised. Each structured action becomes one CodeMirror transaction holding one or more `ChangeSpec`s, all relative to the start document unless `sequential` is set ([ref: `EditorState.update`](https://codemirror.net/docs/ref/#state.EditorState.update)). That gives one undo step for free (`Transaction.addToHistory`, `userEvent`).

What the patch builder still has to handle, and what no library does for it:

- indentation of inserted block nodes, and choosing flow or block to match their siblings;
- what happens to the comment lines directly above a removed or moved item: keep them, delete them, or move them with the item;
- when a flow mapping grows too long, whether to leave it on one line (what `lineWidth: 0` does) or convert it to block style;
- a **Field rename** in Wirdigen is a refactor, not one scalar edit: Field Paths in Expressions (`if: flags.on_trip`) and Info Templates (`"Asset {asset}"`) name the Field too. The patch model handles it as several splices in one transaction, but finding the references needs the library's resolver (see #257 and #258).

### 2.5 Speed of re-parsing on each keystroke

`parseDocument(src, { keepSourceTokens: true })` took about **0.5 ms** on kvstore (1.7 KiB, 63 lines), averaged over 2000 runs. A synthetic 200 KiB file took about **77 ms**, an order of magnitude beyond any plausible description. Re-parsing the whole text on each change, debounced, is affordable.

## 3. How editors usually sync

- **Re-parse the full text, not incrementally.** Red Hat's `yaml-language-server` (behind the VS Code YAML extension, depending on `yaml` 2.8.3) re-parses the whole text with `new Parser()` → `Composer` with `keepSourceTokens: true` and a `LineCounter` ([`yamlParser07.ts`](https://github.com/redhat-developer/yaml-language-server/blob/main/src/languageservice/parser/yamlParser07.ts)). Its edits go back as LSP `TextEdit` ranges, the same idea as §2.4.
- **Incremental parsing is for highlighting.** `@codemirror/lang-yaml` (6.1.3) uses a Lezer grammar (`@lezer/yaml`). That gives an incremental syntax tree for highlighting and folding, but it has no data model or serialiser, so it complements `yaml` rather than replacing it. Both repositories now point to `code.haverbeke.berlin` (the GitHub mirrors are archived or read-only).
- **Patch rather than regenerate** is the only way to meet "the YAML file is the only source of truth" (#252) without reformatting files the CLI also reads. Regenerating text from a model, then diffing it to minimise the change, would still bring in the whole-document normalisation of §2.1.

## 4. Mapping ranges to CodeMirror and to Rust Diagnostics

- CodeMirror: "Character positions are counted from zero, and count each line break and UTF-16 code unit as one unit" ([ref](https://codemirror.net/docs/ref/#state.Text)). `yaml` ranges are JS string indices, also UTF-16. Checked: in `title: "Café 📡"\nname: x`, the range of `x` starts at 23 (UTF-16), while the UTF-8 byte offset is 26.
- **CRLF:** by default CodeMirror treats `\n`, `\r\n` and `\r` all as line breaks and joins lines with `\n`. `yaml` counts `\r` in its offsets: in `a: 1\r\nb: 2\r\n`, the value of `b` starts at 9, but at 8 once normalised. Either parse `view.state.doc.toString()` (normalised, so ranges agree) and write line endings back on save, or set the `EditorState.lineSeparator` facet so the document keeps them ([ref](https://codemirror.net/docs/ref/#state.EditorState^lineSeparator)). Separately, `Document.toString()` always writes `\n`.
- **Rust Diagnostics use UTF-8 byte ranges:** `crates/wirdigen/src/yaml.rs` converts saphyr's character indices to byte offsets (`Reader::byte`). Something has to convert these to UTF-16 before CodeMirror can show them, either in `wirdigen-wasm` or in the TS side (#258). Two parsers now read the same text: `saphyr-parser` (authoritative, through WASM) and `yaml` (editing only). On text they disagree about, the Rust Diagnostics should win.

## 5. ADR 0005 subset, as `yaml` sees it

Default options (YAML 1.2, core schema), observed:

| Input | `yaml` 2.9.1 | ADR 0005 |
|---|---|---|
| two documents (`---`) | error `MULTIPLE_DOCS` from `parseDocument` | error |
| duplicate key | error `DUPLICATE_KEY` (`uniqueKeys` defaults to on) | error |
| `&a` / `*a` | accepted, no message | error |
| `<<: *b` | accepted as an ordinary key `<<` (merge is off in 1.2) | error |
| `!foo 1` | warning `TAG_RESOLVE_FAILED`, value becomes the string `"1"` | error |
| `no`, `on`, `yes` | strings | strings |
| `0x4154`, `0o17` | integers | — |

Unknown keys are a schema matter, so `yaml` knows nothing of them. The editor should rely on the WASM-backed Diagnostics for every subset rule. The only `yaml`-side subset checks worth writing are ones that change how the structured view works. With an alias, for instance, one node shows up in two places, so the structured view may want to refuse structured edits until the alias is removed.

## 6. Alternatives considered

| Library | Comments | Formatting | Status | Verdict |
|---|---|---|---|---|
| [`js-yaml`](https://github.com/nodeca/js-yaml) | dropped | data only | maintained | maintainer: preserving comments is "impossible without full parser rewrite" ([#624](https://github.com/nodeca/js-yaml/issues/624)), "This parser has no AST and works with data only" ([#549](https://github.com/nodeca/js-yaml/issues/549)) |
| [`yaml-ast-parser`](https://github.com/mulesoft-labs/yaml-ast-parser) | in the AST | no serialiser | archived (last push 2022) | no |
| `@lezer/yaml` / `@codemirror/lang-yaml` | syntax tree | no serialiser | maintained | for highlighting in the text view only |
| [`tree-sitter-yaml`](https://github.com/ikatyang/tree-sitter-yaml) (via `web-tree-sitter`) | syntax tree | no serialiser | last push 2023 | no |
| `yaml` (eemeli) | AST + CST | CST lossless | maintained, 2.9.1 | **recommended** |

## 7. What remains for humans to decide

1. **Adopt the patch model** (text is the state, structured edits become range splices), against `Document.toString()` with fixed options, which reformats on first save. The patch model is more code: a small patch builder per edit kind, with tests on the examples.
2. **House style for nodes the editor creates:** flow or block for a new Field (the examples use one-line flow mappings for simple Fields and block style for Fields with children), padding, and when a flow mapping is long enough to turn into block style.
3. **Comment rules on remove and move:** does a comment directly above a Field belong to it?
4. **CRLF policy:** keep or normalise line endings.
5. **Where the UTF-8 to UTF-16 range conversion lives:** `wirdigen-wasm` or TS.
6. **Whether to pin `yaml` exactly:** the README warns that "undocumented library internals may change between minor versions", and the CST token shapes the patch builder may rely on are partly internal.
