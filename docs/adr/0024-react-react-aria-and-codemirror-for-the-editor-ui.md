# The editor UI is React with React Aria Components, React Flow and CodeMirror 6

The editor is a TypeScript app built with Vite. Its UI is **React**. **React Aria Components** is its only component library, styled with the editor's own CSS: the outline lens's `Tree`, the grid lens's `Table`, and the menus, popovers and dialogs of the other lenses. **React Flow** draws the node graph, which React Aria has nothing like. **CodeMirror 6** is the YAML view; completion and hover are built on its own completion and tooltip extensions, and Wirdigen's Diagnostics reach it as its only lint source.

The four lenses must share one focus model and one set of accessible behaviour, including a Tree with documented keyboard and screen-reader drag and drop, to meet WCAG 2.2 AA. React Aria specifies that most completely. React is what most contributors and coding agents already know. Svelte 5's smaller runtime matters little here, because CodeMirror and the `wirdigen-wasm` module make up most of the download.

## Consequences

- No second component kit (Radix, shadcn/ui, MUI). Anything React Aria lacks is built on its hooks or, for the graph, React Flow with its keyboard node moving turned off.
- The JSON Schema gives completion and hover only, never lint (ADR 0008): a schema linter would show the same mistake twice, worded differently.
- The editor writes its own small JSON Schema lookup instead of vendoring the dormant `codemirror-json-schema`.
- `wasm-bindgen --target web` or `--target bundler` is left to the first build.
- Changing any of these later means rewriting every lens, which is why this is an ADR.

## Considered Options

- **Svelte 5 with Ark UI's `tree-view`**: the research's first pick. Rejected for wider familiarity and React Aria's specified drag and drop, which Ark's tree doesn't document.
- **Solid 2.0, Vue or Lit**: rejected. Solid's ecosystem was still migrating after 2.0, and Lit lacks comparable accessible components.
- **Monaco**: rejected. It doesn't support mobile browsers, costs about 2.4 MB, needs a web worker (one more unknown on WebKitGTK), and allows only one configured instance at a time, which rules out light Expression inputs in the structured view. Its one advantage, `monaco-yaml`'s schema completion, doesn't cover Field Paths, Types or Enums, which need a custom source in either editor.
- **Mixing component libraries**: rejected. Two focus models across four lenses would break the shared keyboard behaviour.
