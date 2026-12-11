# Prototypes

Throwaway prototypes built while charting the [Wirdigen editor](https://github.com/Cerclique/wirdigen/issues/252). Each one answers a single design question. It is kept as a record of that decision, not as code to build on, and it is not kept up to date. Where a prototype and an ADR in `docs/adr/` disagree, the ADR is the decision.

## Structured view

[`structured-view/`](structured-view/index.html) answers [How should the structured view look and behave?](https://github.com/Cerclique/wirdigen/issues/256) on `examples/tracker`. The decision is in the issue's resolution comment.

The prototype is static HTML and JavaScript with no build step and no dependencies. Browsers refuse to load its scripts from `file://`, so serve the folder locally from the repository root:

```bash
python3 -m http.server 8765 -d docs/prototype/structured-view
```

Then open <http://localhost:8765>.

- **Switch variants** with the floating bar at the bottom, the `←` `→` keys, or `?variant=` in the URL.
- **Place the YAML view** with the bar's `side`, `tab` and `drawer` buttons, or `?yaml=`.
- **Show Diagnostics:** **Break it** adds a few mistakes; **Reset** restores the example.

| Key | Variant | Outcome |
|---|---|---|
| `A` | Outline + form | Kept: the default view |
| `B` | Packet diagram | Kept |
| `D` | Node graph | Kept |
| `F` | Spreadsheet grid | Kept |
| `G` | RFC ASCII diagram | Set aside |
| `H` | Command bar | Set aside |
| `C` | Blocks | Set aside; not loaded |
| `E` | Wireshark mirror | Set aside; not loaded |

To load C or E again, add `variant-c-blocks.js` or `variant-e-wireshark.js` to the script list at the bottom of `index.html`.

What it doesn't do:

- **YAML is regenerated.** It is rebuilt from an in-memory model and is read-only. The real editor patches the YAML text instead ([#254](https://github.com/Cerclique/wirdigen/issues/254)).
- **Diagnostics are toy copies.** They are simplified JavaScript checks that reuse the real Diagnostic names, not output from the library.
- **Nothing is saved.** Edits live in memory until you reload the page.
