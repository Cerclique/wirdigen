// PROTOTYPE — Variant A: outline + form.
// The conventional baseline: a collapsible tree of everything in the description on the
// left, a form for the selected element on the right. Keyboard: ↑ ↓ select, Enter edits,
// Alt+↑/↓ moves, Delete removes, + adds a Field after.

VARIANTS.push({
  key: 'A',
  name: 'Outline + form',
  render(root) {
    const order = [];
    const ICON = { protocol: '◆', scalar: '▪', typeref: '▣', bitfield: '⊞', bit: '·', bitpad: '·', padding: '░', switch: '⑂', case: '↳', struct: '▤', type: 'T', enum: 'E' };

    const rowFor = (n, depth, kids) => {
      const k = kindOf(n);
      order.push(n.id);
      const collapsed = S.ui.collapsed[n.id];
      const chips = [];
      if (n.if) chips.push(h('span', { class: 'chip cond', title: 'Present if' }, '? ', n.if));
      if (n.repeat === 'to_end') chips.push(h('span', { class: 'chip arr' }, '× to end'));
      if (n.count) chips.push(h('span', { class: 'chip arr' }, '× ', n.count));
      if (n.hidden) chips.push(h('span', { class: 'chip hid' }, 'hidden'));
      if (n.values && k !== 'enum') chips.push(h('span', { class: 'chip enum' }, n.values));
      if (k === 'enum') chips.push(h('span', { class: 'muted' }, n.values.map(([a, b]) => `${a} ${b}`).join(' · ')));
      const name = k === 'case' ? (n.key === 'default' ? 'default' : `case ${n.key}`) : k === 'padding' || k === 'bitpad' ? `padding ${n.padding}` : n.name;
      const caseLabel = k === 'case' && n.key !== 'default' && caseName(n);
      const typ = k === 'bit' ? `${n.width} bit${n.width > 1 ? 's' : ''}` : ['scalar', 'typeref', 'bitfield', 'switch', 'struct'].includes(k) ? typeLabel(n) : '';
      return [
        h('div', {
          class: 'trow' + (S.sel === n.id ? ' sel' : '') + ' k-' + k, 'data-id': n.id,
          style: { paddingLeft: 8 + depth * 18 + 'px' },
          onclick: () => select(n.id),
        },
          h('span', { class: 'tw', onclick: (ev) => { ev.stopPropagation(); S.ui.collapsed[n.id] = !collapsed; rerender(); } }, kids.length ? (collapsed ? '▸' : '▾') : ''),
          h('span', { class: 'ic' }, ICON[k]),
          h('span', { class: 'nm' }, name),
          caseLabel && h('span', { class: 'muted' }, caseLabel),
          typ && h('span', { class: 'ty' }, typ),
          chips,
          h('span', { class: 'sp' }),
          diagBadge(n.id, collapsed),
        ),
        !collapsed && kids,
      ];
    };
    const caseName = (c) => {
      const sw = IDX.get(c.id).parent;
      const ctl = IDX.get(sw.id).list.find((m) => m.name === sw.switch);
      const en = ctl && D.enums.find((e) => e.name === ctl.values);
      return en ? en.values.find(([k]) => k === c.key)?.[1] : '';
    };
    const list = (fields, depth) => fields.map((n) => rowFor(n, depth, children(n, depth + 1)));
    const children = (n, depth) => [
      ...(n.bits || []).map((b) => rowFor(b, depth, [])),
      ...(n.fields ? list(n.fields, depth) : []),
      ...(n.cases || []).map((c) => rowFor(c, depth, list(c.fields, depth + 1))),
    ];

    const tree = h('div', { class: 'tree', tabindex: 0, onkeydown: keys },
      h('div', { class: 'tsec' }, 'Packet'),
      rowFor(D, 0, list(D.fields, 1)),
      h('div', { class: 'tsec' }, 'Types'),
      D.types.map((t) => rowFor(t, 0, list(t.fields, 1))),
      h('div', { class: 'tsec' }, 'Enums'),
      D.enums.map((e) => rowFor(e, 0, [])),
      h('div', { class: 'addbar' }, 'Add after selection: ',
        ['uint8', 'uint16', 'uint32', 'string', 'bytes', 'bitfield', 'switch', 'padding'].map((t) =>
          h('button', { class: 'add', onclick: () => addAfter(t) }, t))),
    );

    const sel = node(S.sel);
    const crumbs = sel ? IDX.get(S.sel).path : [];
    const inspector = h('div', { class: 'inspector' },
      h('div', { class: 'crumbs' }, crumbs.map((c, i) => [i ? h('span', { class: 'muted' }, ' › ') : null, c])),
      fieldEditor(sel, { empty: 'Select an element in the outline. ↑ ↓ to move, Enter to edit.' }),
      sel && sel.name && filterName(sel.id) && h('div', { class: 'hint fname' }, 'Filter name: ', h('code', {}, filterName(sel.id))));

    root.replaceChildren(h('div', { class: 'vA' }, tree, inspector));
    if (!document.activeElement || document.activeElement === document.body) tree.focus({ preventScroll: true });

    function addAfter(tpl) {
      const e = IDX.get(S.sel);
      if (e && e.list && !e.isType && !e.isEnum && !e.isCase && !e.isBit) insertTemplate(tpl, e.list, e.index + 1);
      else if (e && e.isCase) insertTemplate(tpl, e.node.fields, e.node.fields.length);
      else insertTemplate(tpl, D.fields, D.fields.length);
    }
    function keys(ev) {
      const i = order.indexOf(S.sel);
      if (ev.key === 'ArrowDown' && !ev.altKey) { ev.preventDefault(); select(order[Math.min(order.length - 1, i + 1)]); }
      else if (ev.key === 'ArrowUp' && !ev.altKey) { ev.preventDefault(); select(order[Math.max(0, i - 1)]); }
      else if (ev.altKey && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown')) {
        ev.preventDefault();
        const e = IDX.get(S.sel);
        if (e?.list) move(S.sel, e.list, Math.max(0, e.index + (ev.key === 'ArrowUp' ? -1 : 2)));
      } else if (ev.key === 'Enter') { ev.preventDefault(); document.querySelector('.inspector .in')?.focus(); }
      else if (ev.key === 'Delete') remove(S.sel);
      else if (ev.key === '+') addAfter('uint8');
      else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
        ev.stopPropagation();
        if (S.sel) { S.ui.collapsed[S.sel] = ev.key === 'ArrowLeft'; rerender(); }
      }
    }
  },
});
