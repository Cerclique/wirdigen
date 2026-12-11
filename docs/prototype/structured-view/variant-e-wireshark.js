// PROTOTYPE — Variant E: Wireshark mirror ("edit what you'll see").
// The structured view *is* the Dissector's output: the Packet Details tree Wireshark will
// show, with placeholder values, the bitmask notation for Bitfields, filter names, and
// the Info column. Hidden Fields and padding are ghosted in. You edit a line in place:
// double-click its label to rename, click to open its settings inline under the line.
// A switch shows every case as an alternative branch ("one of, by tag").

VARIANTS.push({
  key: 'E',
  name: 'Wireshark mirror',
  render(root) {
    const ph = (n) => {
      if (n.values) return `‹${n.values}›`;
      if (n.display === 'hex') return '0x' + '·'.repeat((BUILTIN[n.type] || 8) / 4);
      if (n.type === 'string') return '“…”';
      if (n.type === 'bytes') return n.dissector ? `→ ${n.dissector}` : '‹bytes›';
      if (n.type?.startsWith('float')) return '‹1.5›';
      return `‹${n.type}›`;
    };
    const bitmask = (bits, b, total) => {
      let start = 0;
      for (const x of bits) { if (x === b) break; start += Number(x.width ?? x.padding); }
      const w = Number(b.width ?? b.padding);
      let s = '';
      for (let i = 0; i < total; i++) { s += i >= start && i < start + w ? (w === 1 ? '1' : '·') : '.'; if (i % 4 === 3 && i < total - 1) s += ' '; }
      return s;
    };

    function line(n, depth, text, opts = {}) {
      const id = n.id;
      const sel = S.sel === id;
      const collapsible = opts.kids && opts.kids.length;
      const collapsed = S.ui.collapsed['E' + id];
      const fn = !opts.nofilter && n.name && filterName(id, opts.via);
      return [
        h('div', {
          class: 'wl' + (sel ? ' sel' : '') + (opts.ghost ? ' ghost' : '') + (opts.cond ? ' cond' : '') + (diagsFor(id).length ? ' bad' : ''),
          style: { paddingLeft: 6 + depth * 16 + 'px' }, 'data-id': id,
          onclick: () => select(sel ? null : id),
        },
          h('span', { class: 'wtw', onclick: (ev) => { ev.stopPropagation(); S.ui.collapsed['E' + id] = !collapsed; rerender(); } }, collapsible ? (collapsed ? '▸' : '▾') : ' '),
          opts.mask && h('span', { class: 'wmask' }, opts.mask, ' = '),
          h('span', {
            class: 'wlabel', title: 'Double-click to rename',
            ondblclick: (ev) => { ev.stopPropagation(); if (!n.name) return; const v = prompt(`Rename Field “${n.name}” (its label follows unless set)`, n.name); if (v) set(n, 'name', v); },
          }, text),
          opts.after,
          opts.note && h('span', { class: 'wnote' }, opts.note),
          h('span', { class: 'sp' }),
          diagBadge(id, collapsed),
          fn && h('code', { class: 'wfilter' }, fn)),
        sel && h('div', { class: 'winline', style: { marginLeft: 22 + depth * 16 + 'px' }, onclick: (ev) => ev.stopPropagation() }, fieldEditor(n, { compact: true })),
        !collapsed && opts.kids,
      ];
    }

    function fields(list, depth, via) {
      return list.map((n) => {
        const k = kindOf(n);
        const cond = n.if ? `only if ${n.if}` : null;
        if (k === 'padding') return line(n, depth, `Padding: ${isLiteral(n.padding) ? n.padding + ' bytes' : n.padding}`, { ghost: true, nofilter: true, note: 'no filter name' });
        if (n.bits) {
          const total = BUILTIN[n.type] || 8;
          return line(n, depth, `${labelOf(n)}: ${ph(n)}`, {
            ghost: n.hidden, cond, via, note: [n.hidden && 'hidden', cond].filter(Boolean).join(' · '),
            kids: n.bits.filter((b) => !isPadding(b) || true).map((b) => isPadding(b)
              ? line(b, depth + 1, `(${b.padding} padding bits)`, { mask: bitmask(n.bits, b, total), ghost: true, nofilter: true })
              : line(b, depth + 1, `${labelOf(b)}: ${b.width === 1 && !b.values ? 'Set / Not set' : ph({ ...b, type: 'uint8' })}`, { mask: bitmask(n.bits, b, total), via })),
          });
        }
        if (k === 'switch') {
          const ctl = IDX.get(n.id).list.find((m) => m.name === n.switch);
          const en = ctl && D.enums.find((e) => e.name === ctl.values);
          return line(n, depth, `${labelOf(n)}`, {
            nofilter: true, note: `one of, by ${n.switch}:`, cond,
            kids: n.cases.map((c) => line(c, depth + 1, c.key === 'default' ? 'otherwise' : `${n.switch} = ${c.key}${en ? ` (${en.values.find(([v]) => v === c.key)?.[1] ?? '?'})` : ''}`, {
              nofilter: true, ghost: false, after: h('span', { class: 'wcase' }, ' ⇢'), kids: fields(c.fields, depth + 2, via),
            })),
          });
        }
        if (k === 'typeref') {
          const t = D.types.find((x) => x.name === n.type);
          const arr = n.repeat === 'to_end' ? 'repeated until end of packet' : n.count ? `repeated ${n.count} times` : '';
          const elem = t && line(t, depth + 1, `${labelOf(n)} [0]`, { nofilter: true, note: `Type ${t.name} — shared`, kids: fields(t.fields, depth + 2, n.name) });
          return arr ? line(n, depth, labelOf(n), { note: [arr, cond].filter(Boolean).join(' · '), cond, kids: [elem, h('div', { class: 'wl ghost', style: { paddingLeft: 22 + (depth + 1) * 16 + 'px' } }, `${labelOf(n)} [1] …`)] })
            : line(n, depth, labelOf(n), { note: cond, cond, kids: t ? fields(t.fields, depth + 1, n.name) : [] });
        }
        if (k === 'struct') return line(n, depth, labelOf(n), { cond, note: cond, kids: fields(n.fields, depth + 1, via) });
        const notes = [n.hidden && 'hidden: not in the tree', cond, n.expect && `expect ${n.expect}`, n.unit && `unit ${n.unit}`].filter(Boolean).join(' · ');
        return line(n, depth, `${labelOf(n)}: ${ph(n)}`, { ghost: n.hidden, cond, via, note: notes });
      });
    }

    const tree = h('div', { class: 'wtree' },
      h('div', { class: 'wframe' }, 'Frame 1: ‹n› bytes on wire'),
      h('div', { class: 'wframe' }, 'Ethernet II · Internet Protocol · User Datagram Protocol, Dst Port: ', D.ports),
      line(D, 0, D.title, { nofilter: true, kids: fields(D.fields, 1), note: `${D.name} · udp ${D.ports}` }));

    const info = h('div', { class: 'winfo' },
      h('div', { class: 'whdr' }, 'Packet list'),
      h('div', { class: 'wplist' },
        h('span', {}, '1'), h('span', {}, '0.000'), h('span', {}, D.name.toUpperCase()),
        h('span', { class: 'winfo-t' }, D.info.split(/(\{[^}]+\})/).map((p) => p.startsWith('{') ? h('span', { class: 'wph', title: 'Info Template placeholder' }, '‹', p.slice(1, -1), '›') : p))),
      h('div', { class: 'hint' }, 'Info column from the Info Template; click to edit the protocol.'),
      h('button', { class: 'add', onclick: () => select('proto') }, 'Edit protocol'));

    const side = h('div', { class: 'wside' },
      h('div', { class: 'whdr' }, 'Enums'),
      D.enums.map((e) => h('div', { class: 'wenum' + (S.sel === e.id ? ' sel' : ''), onclick: () => select(e.id) }, h('b', {}, e.name), diagBadge(e.id), ' ', e.values.map(([k, v]) => `${k} ${v}`).join(' · '))),
      node(S.sel) && IDX.get(S.sel).isEnum ? fieldEditor(node(S.sel), { compact: true }) : null,
      h('div', { class: 'whdr' }, 'Add a line after the selection'),
      h('div', {}, ['uint8', 'uint16', 'uint32', 'string', 'bytes', 'bitfield', 'switch', 'padding'].map((t) => h('button', {
        class: 'add', onclick: () => { const e = IDX.get(S.sel); if (e?.list && !e.isType && !e.isEnum && !e.isCase && !e.isBit) insertTemplate(t, e.list, e.index + 1); else if (e?.isCase) insertTemplate(t, e.node.fields, e.node.fields.length); else insertTemplate(t, D.fields, D.fields.length); },
      }, t))));

    root.replaceChildren(h('div', { class: 'vE' }, h('div', { class: 'wmain' }, info, h('div', { class: 'whdr' }, 'Packet details — as the generated Dissector will show it'), tree), side));
  },
});
