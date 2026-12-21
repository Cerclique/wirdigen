# The YAML text is the editor's state; the structured view is derived from it and edits it by patches

The editor has one piece of state per document: the CodeMirror text. The structured view is derived from that text, and never the other way round.

- After every change, the editor re-parses the text with the `yaml` npm package (pinned exactly) and builds a **skeleton**: the tree of nodes (Packet, Fields, Sub-Fields, Cases, Types, Enums) with their source ranges. A small TypeScript construct table gives each node its kind; the JSON Schema gives per-key details.
- **Every structured edit is a text patch**: one CodeMirror transaction that replaces the edited node's range with that node alone, written in the editor's house style. Text outside the range stays byte-identical. One action is one undo step, shared with typing.
- The editor **never saves through `Document.toString()`**. The file on disk is the text the user sees.
- Facts from `annotate` (ADR 0023) only decorate the skeleton, joined by span. **The skeleton wins**: a node exists because the text says so; a fact that lands on no node is dropped, and a node with no fact just shows no width or wire. Wirdigen's Diagnostics, not the `yaml` package, decide what is valid.

Users keep their comments, key order, blank lines, quoting, flow or block style, hex literals and line endings however they edit. A round trip through a document model cannot promise that: `yaml`'s `toString()` changed every example file, even with tuned options (`[47300]` became `[ 47300 ]`, `0x01` became `0x1`, long flow mappings were split), and its maintainer says preserving whitespace means editing the source.

## Consequences

- One undo history covers typing and structured edits, and a structured edit can always be inspected as a text diff.
- The editor owns rules the `yaml` package doesn't give it: which comments a node owns, indentation of new text, when a flow leaf becomes block. Its patch code depends on `yaml`'s CST shapes, partly internal, so `yaml` is pinned exactly and an upgrade merges only when a byte-identical patch suite passes.
- The structured view keeps working on text that only half-parses (read-only while `yaml` reports errors) or doesn't validate, because the skeleton needs neither the library nor a valid description.
- The editor never invents structure the text doesn't have: an alias, a merge key or an unclassifiable mapping is shown as an opaque or "unrecognised" node, still movable and deletable by its range.
- Re-parsing the full text after each change costs about 0.5 ms on a small example and about 77 ms on 200 KiB.

## Considered Options

- **A document model as the state, serialized on save**: rejected. Serialization rewrites layout the user didn't touch.
- **An outline from `wirdigen-wasm` as the skeleton**: rejected. It would exist only while the description deserializes, and the outline, form and grid must keep working on broken text.
- **Facts as the source of truth when they disagree with the skeleton**: rejected. Facts can be stale or partial; the text is always current.
- **js-yaml, `yaml-ast-parser`, Lezer or tree-sitter**: rejected. js-yaml drops comments, `yaml-ast-parser` is archived, and the last two give syntax trees without YAML semantics.
