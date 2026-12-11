// PROTOTYPE — Variant B: packet diagram.
// The description drawn the way RFCs draw headers: a 32-bit ruler, each Field a block as
// wide as its bits. Variable-length Fields take a full row with a ragged edge; a Type is
// drawn inline in a frame; a switch shows its cases as tabs. Drag a type from the palette
// onto a block (left half = before, right half = after), or drag blocks to reorder.
// Click a block to edit it in a popover.

VARIANTS.push({
  key: 'B',
  name: 'Packet diagram',
  render(root) {
    const COLS = 32;
    const expanded = new Set();

    function fixedBits(n) {
      if (isPadding(n)) return isLiteral(n.padding) ? Number(n.padding) * 8 : null;
      if (n.repeat || n.count || n.cases || n.fields) return null;
      return BUILTIN[n.type] ?? null;
    }

    function dropHandlers(list, index) {
      return {
        ondragover: (ev) => { ev.preventDefault(); ev.currentTarget.classList.add('over'); },
        ondragleave: (ev) => ev.currentTarget.classList.remove('over'),
        ondrop: (ev) => {
          ev.preventDefault();
          const r = ev.currentTarget.getBoundingClientRect();
          const at = typeof index === 'function' ? index(ev.clientX < r.left + r.width / 2) : index;
          const tpl = ev.dataTransfer.getData('text/tpl'), mv = ev.dataTransfer.getData('text/move');
          if (tpl) insertTemplate(tpl, list, at);
          else if (mv) move(mv, list, at);
        },
      };
    }

    function diagram(list, opts = {}) {
      const grid = h('div', { class: 'pgrid' });
      let col = 0, bitPos = opts.offset === null ? null : 0; // bits from the start of this structure, null once unknown
      const rowLabel = () => grid.append(h('div', { class: 'poff' }, bitPos == null ? '+?' : `+${Math.floor(bitPos / 8)}`));
      const place = (el, span, bits = 0) => {
        if (col === 0) rowLabel();
        el.style.gridColumn = `span ${span}`;
        grid.append(el);
        col = (col + span) % COLS;
        if (bitPos != null) bitPos += bits;
      };
      const finishRow = () => { if (col) place(h('div', { class: 'pfill' }), COLS - col); };
      list.forEach((n, i) => {
        const bits = fixedBits(n);
        const common = (span, first, cont) => ({
          class: 'pblock k-' + kindOf(n) + (S.sel === n.id ? ' sel' : '') + (n.if ? ' cond' : '') + (n.hidden ? ' hidden' : '') + (cont ? ' cont' : '') + (diagsFor(n.id).length ? ' bad' : ''),
          'data-id': first ? n.id : null, draggable: true,
          ondragstart: (ev) => ev.dataTransfer.setData('text/move', n.id),
          onclick: (ev) => { ev.stopPropagation(); S.ui.pop = n.id; select(n.id); },
          title: diagsFor(n.id).map((d) => d.msg).join('\n') || null,
          ...dropHandlers(list, (before) => (before ? i : i + 1)),
        });
        if (bits && !n.bits) {
          let left = bits, first = true;
          while (left > 0) {
            const span = Math.min(left, COLS - col);
            place(h('div', common(span, first, !first || left > span),
              first && blockLabel(n, span),
              !first && h('span', { class: 'muted' }, '… ', n.name)), span, span);
            left -= span; first = false;
          }
        } else if (n.bits) {
          const span = bits;
          const el = h('div', common(span, true), h('div', { class: 'pbits' },
            n.bits.map((b) => h('div', {
              class: 'pbit' + (isPadding(b) ? ' pad' : '') + (S.sel === b.id ? ' sel' : '') + (diagsFor(b.id).length ? ' bad' : ''),
              style: { flex: Number(b.width ?? b.padding) || 1 }, 'data-id': b.id,
              title: isPadding(b) ? `padding ${b.padding}` : `${b.name}: ${b.width} bit`,
              onclick: (ev) => { ev.stopPropagation(); S.ui.pop = b.id; select(b.id); },
            }, isPadding(b) ? '' : b.name))),
          h('div', { class: 'psub' }, n.name, ' · ', n.type));
          place(el, span, span);
        } else {
          finishRow();
          place(bigBlock(n, common(COLS, true)), COLS);
          bitPos = null;
        }
      });
      finishRow();
      grid.append(h('div', { class: 'pdrop', style: { gridColumn: `span ${COLS + 1}` }, ...dropHandlers(list, list.length) }, '+ drop here'));
      return grid;
    }

    function blockLabel(n, span) {
      const k = kindOf(n);
      const small = span <= 8;
      return [
        h('div', { class: 'pname' }, k === 'padding' ? 'padding' : n.name, diagBadge(n.id)),
        !small && h('div', { class: 'psub' }, n.type || '', n.expect ? ` = ${n.expect}` : '', n.values ? ` → ${n.values}` : ''),
        small && h('div', { class: 'psub' }, n.type),
        n.if && h('div', { class: 'ptag' }, 'if ', n.if),
      ];
    }

    function bigBlock(n, attrs) {
      const k = kindOf(n);
      const head = h('div', { class: 'phead' },
        h('b', {}, isPadding(n) ? 'padding' : n.name), ' ',
        h('span', { class: 'muted' }, isPadding(n) ? n.padding : typeLabel(n)),
        n.size && h('span', { class: 'ptag' }, 'size ', n.size),
        n.if && h('span', { class: 'ptag' }, 'if ', n.if),
        n.dissector && h('span', { class: 'ptag' }, '→ ', n.dissector),
        diagBadge(n.id, true));
      if (k === 'switch') {
        const active = S.ui.activeCase[n.id] ?? n.cases[0]?.id;
        const ac = n.cases.find((c) => c.id === active) || n.cases[0];
        const ctl = IDX.get(n.id).list.find((m) => m.name === n.switch);
        const en = ctl && D.enums.find((e) => e.name === ctl.values);
        return h('div', { ...attrs, class: attrs.class + ' pswitch' }, head,
          h('div', { class: 'ptabs' }, n.cases.map((c) => h('button', {
            class: 'ptab' + (c === ac ? ' on' : '') + (worstIn(c.id) ? ' bad' : ''),
            onclick: (ev) => { ev.stopPropagation(); S.ui.activeCase[n.id] = c.id; S.ui.pop = null; S.sel = c.id; rerender(); },
          }, c.key === 'default' ? 'default' : `${n.switch} = ${c.key}`, en && c.key !== 'default' ? ` · ${en.values.find(([v]) => v === c.key)?.[1] ?? ''}` : '')),
          h('button', { class: 'ptab add', onclick: (ev) => { ev.stopPropagation(); n.cases.splice(n.cases.length - 1, 0, { id: nid(), key: String(n.cases.length), fields: [] }); rerender(); } }, '+ case')),
          ac && h('div', { class: 'pnest' }, diagram(ac.fields, { offset: 0 })));
      }
      if (k === 'typeref') {
        const t = D.types.find((x) => x.name === n.type);
        expanded.add(n.type);
        return h('div', { ...attrs, class: attrs.class + ' ptyperef' }, head,
          t ? h('div', { class: 'pnest' }, h('div', { class: 'pnesttitle' }, `Type ${t.name} — shared: editing it here changes every Field of type ${t.name}`, ' ',
            h('a', { href: '#', onclick: (ev) => { ev.preventDefault(); ev.stopPropagation(); S.ui.pop = null; select(t.id); } }, 'select Type')),
            diagram(t.fields, { offset: 0 }))
            : h('div', { class: 'dmsg error' }, `Unknown Type ${n.type}`));
      }
      if (k === 'struct') return h('div', { ...attrs, class: attrs.class + ' ptyperef' }, head, h('div', { class: 'pnest' }, diagram(n.fields, { offset: 0 })));
      return h('div', { ...attrs, class: attrs.class + ' pvar' }, head);
    }

    const ruler = h('div', { class: 'pgrid ruler' }, h('div', { class: 'poff' }, 'byte'),
      Array.from({ length: 32 }, (_, i) => h('div', { class: 'pr' + (i % 8 === 0 ? ' b' : '') }, i % 8 === 0 ? `${i / 8}` : i % 8)));

    const palette = h('div', { class: 'ppal' }, h('span', { class: 'muted' }, 'Drag onto the packet: '),
      ['uint8', 'uint16', 'uint32', 'int32', 'float32', 'string', 'bytes', 'bitfield', 'switch', 'padding', 'Record'].map((t) =>
        h('span', { class: 'pchip', draggable: true, ondragstart: (ev) => ev.dataTransfer.setData('text/tpl', t) }, t)));

    const body = h('div', { class: 'pbody' },
      h('div', { class: 'ptitle', onclick: () => { S.ui.pop = 'proto'; select('proto'); } },
        h('b', {}, D.title), h('span', { class: 'muted' }, ` · ${D.name} · udp ${D.ports} · info “${D.info}”`), diagBadge('proto')),
      ruler, diagram(D.fields));
    const others = D.types.filter((t) => !expanded.has(t.name));
    if (others.length) body.append(h('h4', {}, 'Other Types'), ...others.flatMap((t) => [h('div', { class: 'pnesttitle', onclick: () => select(t.id) }, 'Type ', t.name, diagBadge(t.id)), diagram(t.fields, { offset: 0 })]));
    body.append(h('h4', {}, 'Enums'), h('div', { class: 'penums' }, D.enums.map((e) => h('div', {
      class: 'penum' + (S.sel === e.id ? ' sel' : ''), onclick: () => { S.ui.pop = e.id; select(e.id); },
    }, h('b', {}, e.name), diagBadge(e.id), e.values.map(([k, v]) => h('div', {}, h('code', {}, k), ' ', v))))));

    const wrap = h('div', { class: 'vB', onclick: () => { if (S.ui.pop) { S.ui.pop = null; rerender(); } } }, palette, body);
    root.replaceChildren(wrap);

    // popover anchored under the selected block
    const pid = S.ui.pop && S.sel === S.ui.pop ? S.sel : null;
    if (pid) {
      const anchor = wrap.querySelector(`[data-id="${pid}"]`) || wrap.querySelector('.ptitle');
      const pop = h('div', { class: 'popover', onclick: (ev) => ev.stopPropagation() },
        h('button', { class: 'x close', onclick: () => { S.ui.pop = null; rerender(); } }, '×'),
        fieldEditor(node(pid), { compact: true }));
      wrap.append(pop);
      const a = anchor.getBoundingClientRect(), w = wrap.getBoundingClientRect();
      pop.style.top = a.bottom - w.top + 6 + 'px';
      pop.style.left = Math.max(8, Math.min(a.left - w.left, w.width - 380)) + 'px';
    }
  },
});
