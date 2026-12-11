// PROTOTYPE — Variant C: blocks (Scratch-like).
// The description as a stack of snapping blocks read top to bottom like a program:
// "if …" and "repeat until end" wrap the Field they govern, a switch has one mouth per
// case, a Type is a "define" hat. Settings are editable slots right in the block; "+"
// on a block adds an optional setting. Diagnostics are speech-bubble comments on the block.
// Drag blocks from the palette or within the stacks; drop "if" / "repeat" onto a Field to wrap it.

VARIANTS.push({
  key: 'C',
  name: 'Blocks (drag & drop)',
  render(root) {
    const slot = (n, key, o = {}) => h('input', {
      class: 'cslot' + (o.mono ? ' mono' : '') + (diagsFor(n.id, key).length ? ' bad' : ''),
      value: n[key] ?? '', size: Math.max(o.min || 2, String(n[key] ?? '').length + 1), placeholder: o.ph || '',
      'data-fk': `${n.id}:${key}`, title: key,
      onclick: (ev) => ev.stopPropagation(), onmousedown: (ev) => ev.stopPropagation(),
      onchange: (ev) => set(n, key, ev.target.value),
    });
    const drop = (list, at) => ({
      ondragover: (ev) => { ev.preventDefault(); ev.stopPropagation(); ev.currentTarget.classList.add('over'); },
      ondragleave: (ev) => ev.currentTarget.classList.remove('over'),
      ondrop: (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        const r = ev.currentTarget.getBoundingClientRect();
        const index = typeof at === 'function' ? at(ev.clientY < r.top + r.height / 2) : at;
        const tpl = ev.dataTransfer.getData('text/tpl'), mv = ev.dataTransfer.getData('text/move'), wrap = ev.dataTransfer.getData('text/wrap');
        if (tpl) insertTemplate(tpl, list, index);
        else if (mv) move(mv, list, index);
        else if (wrap && typeof at === 'function') {
          const target = list[Math.min(index, list.length - 1)] && node(ev.currentTarget.dataset.id);
          if (target) { if (wrap === 'if') target.if = target.if || 'flags.on_trip'; else target.repeat = 'to_end'; S.sel = target.id; rerender(); }
        }
      },
    });
    const comment = (id) => diagsFor(id).map((d) => h('div', { class: 'ccomment ' + d.sev }, h('b', {}, d.code), h('br'), d.msg));

    const COLOR = { int: 'cint', float: 'cint', string: 'ctext', bytes: 'ctext', padding: 'cpad', bitfield: 'cbits', switch: 'cctl', struct: 'cstruct', typeref: 'ctype', bool: 'cint' };
    const color = (n) => isPadding(n) ? 'cpad' : n.cases ? 'cctl' : n.bits ? 'cbits' : n.fields ? 'cstruct' : isTypeRef(n) ? 'ctype' : COLOR[n.type?.replace(/\d+$/, '').replace(/^u/, '')] || 'cint';

    const OPTIONAL = { display: 'shown as', values: 'named by', unit: 'unit', expect: 'expect', description: 'about', label: 'label', hidden: 'hidden', dissector: 'hand to', size: 'size' };
    function addMenu(n) {
      return h('select', {
        class: 'cplus', title: 'Add a setting', onclick: (ev) => ev.stopPropagation(),
        onchange: (ev) => { const k = ev.target.value; n[k] = k === 'hidden' ? true : k === 'display' ? 'hex' : k === 'values' ? (D.enums[0]?.name || '') : '…'; S.sel = n.id; rerender(); },
      }, h('option', { value: '' }, '+'), Object.keys(OPTIONAL).filter((k) => n[k] == null).map((k) => h('option', { value: k }, OPTIONAL[k])));
    }

    function fieldBlock(n, list, i) {
      let inner;
      const k = kindOf(n);
      if (k === 'padding') {
        inner = h('div', { class: 'cline' }, 'skip', slot(n, 'padding', { mono: true }), 'bytes');
      } else if (k === 'switch') {
        inner = [
          h('div', { class: 'cline' }, 'switch on', slot(n, 'switch', { mono: true, ph: 'expr' }), 'as', slot(n, 'name')),
          n.cases.map((c) => h('div', { class: 'cmouth' + (S.sel === c.id ? ' sel' : '') },
            h('div', { class: 'cline ccase', onclick: (ev) => { ev.stopPropagation(); select(c.id); } },
              c.key === 'default' ? 'otherwise' : ['case', slot(c, 'key', { mono: true })], caseName(n, c) && h('span', { class: 'cnote' }, caseName(n, c)), diagBadge(c.id)),
            stack(c.fields))),
          h('div', { class: 'cline cfoot' }, h('button', { class: 'cmini', onclick: (ev) => { ev.stopPropagation(); n.cases.splice(n.cases.length - 1, 0, { id: nid(), key: '?', fields: [] }); rerender(); } }, '+ case')),
        ];
      } else if (k === 'bitfield') {
        inner = [
          h('div', { class: 'cline' }, slot(n, 'type', { mono: true }), slot(n, 'name'), 'split into bits', settings(n), addMenu(n)),
          h('div', { class: 'cmouth' }, h('div', { class: 'cstack' }, n.bits.map((b) => h('div', {
            class: 'cblock cbit' + (S.sel === b.id ? ' sel' : '') + (diagsFor(b.id).length ? ' bad' : ''), 'data-id': b.id,
            onclick: (ev) => { ev.stopPropagation(); select(b.id); },
          }, isPadding(b) ? h('div', { class: 'cline' }, 'skip', slot(b, 'padding', { mono: true }), 'bits')
            : h('div', { class: 'cline' }, 'bit', slot(b, 'name'), 'width', slot(b, 'width', { mono: true })), comment(b.id))),
          h('button', { class: 'cmini', onclick: (ev) => { ev.stopPropagation(); n.bits.push(F({ name: 'bit', width: 1 })); rerender(); } }, '+ bit'))),
        ];
      } else if (k === 'struct') {
        inner = [h('div', { class: 'cline' }, 'group', slot(n, 'name')), h('div', { class: 'cmouth' }, stack(n.fields))];
      } else {
        inner = h('div', { class: 'cline' },
          h('span', { class: 'ctype' }, slot(n, 'type', { mono: true, min: 4 })), slot(n, 'name', { min: 5 }),
          settings(n), addMenu(n));
      }
      let block = h('div', {
        class: `cblock ${color(n)}` + (S.sel === n.id ? ' sel' : '') + (diagsFor(n.id).length ? ' bad' : ''), 'data-id': n.id,
        draggable: true, ondragstart: (ev) => { ev.stopPropagation(); ev.dataTransfer.setData('text/move', n.id); },
        onclick: (ev) => { ev.stopPropagation(); select(n.id); },
        ...drop(list, (before) => (before ? i : i + 1)),
      }, inner, comment(n.id));
      // presentational wrappers for the keys that govern a Field
      if (n.repeat || n.count) {
        block = h('div', { class: 'cwrap cloop' },
          h('div', { class: 'cline' }, n.repeat === 'to_end' ? 'repeat until end of packet' : ['repeat', slot(n, 'count', { mono: true }), 'times'],
            h('button', { class: 'cmini', title: 'Unwrap', onclick: (ev) => { ev.stopPropagation(); delete n.repeat; delete n.count; rerender(); } }, '×')),
          h('div', { class: 'cmouth' }, block));
      }
      if (n.if) {
        block = h('div', { class: 'cwrap cif' + (diagsFor(n.id, 'if').length ? ' bad' : '') },
          h('div', { class: 'cline' }, 'if', slot(n, 'if', { mono: true }), 'then',
            h('button', { class: 'cmini', title: 'Unwrap', onclick: (ev) => { ev.stopPropagation(); delete n.if; rerender(); } }, '×')),
          h('div', { class: 'cmouth' }, block));
      }
      return block;
    }
    function settings(n) {
      return Object.keys(OPTIONAL).filter((k) => n[k] != null && !(k === 'size' && false)).map((k) =>
        k === 'hidden' ? h('span', { class: 'cpill', title: 'hidden: click to remove', onclick: (ev) => { ev.stopPropagation(); set(n, 'hidden', false); } }, '🚫 hidden')
          : h('span', { class: 'cpill' }, OPTIONAL[k], ' ', slot(n, k, { mono: ['size', 'expect', 'values', 'display'].includes(k) })));
    }
    function caseName(sw, c) {
      const ctl = IDX.get(sw.id).list.find((m) => m.name === sw.switch);
      const en = ctl && D.enums.find((e) => e.name === ctl.values);
      return en && c.key !== 'default' ? en.values.find(([k]) => k === c.key)?.[1] : '';
    }
    function stack(list) {
      return h('div', { class: 'cstack' }, list.map((n, i) => fieldBlock(n, list, i)),
        h('div', { class: 'cend', ...drop(list, list.length) }, list.length ? '' : 'drop blocks here'));
    }

    const palItem = (label, cls, data) => h('div', {
      class: 'cblock cpal ' + cls, draggable: true,
      ondragstart: (ev) => ev.dataTransfer.setData(data[0], data[1]),
    }, h('div', { class: 'cline' }, label));
    const palette = h('div', { class: 'cpalette' },
      h('div', { class: 'cpcat' }, 'Numbers'), ['uint8', 'uint16', 'uint32', 'int32', 'float32'].map((t) => palItem(t, 'cint', ['text/tpl', t])),
      h('div', { class: 'cpcat' }, 'Text & bytes'), ['string', 'bytes'].map((t) => palItem(t, 'ctext', ['text/tpl', t])),
      h('div', { class: 'cpcat' }, 'Shape'),
      palItem('bits …', 'cbits', ['text/tpl', 'bitfield']), palItem('switch on …', 'cctl', ['text/tpl', 'switch']),
      palItem('group', 'cstruct', ['text/tpl', 'struct']), palItem('skip n bytes', 'cpad', ['text/tpl', 'padding']),
      h('div', { class: 'cpcat' }, 'Wrap a Field'), palItem('if … then', 'cif', ['text/wrap', 'if']), palItem('repeat until end', 'cloop', ['text/wrap', 'repeat']),
      h('div', { class: 'cpcat' }, 'Types'), D.types.map((t) => palItem(t.name, 'ctype', ['text/tpl', t.name in TEMPLATES ? t.name : 'uint8'])));

    const main = h('div', { class: 'cws' },
      h('div', { class: 'ccol' },
        h('div', { class: 'chat' + (S.sel === 'proto' ? ' sel' : ''), onclick: () => select('proto') },
          'when a packet arrives on udp', h('input', { class: 'cslot mono', value: D.ports, size: 6, 'data-fk': 'proto:ports', onchange: (ev) => set(D, 'ports', ev.target.value) }),
          'decode', h('b', {}, ' ', D.title), diagBadge('proto')),
        stack(D.fields),
        h('div', { class: 'chat cinfo' }, 'show in Info column', h('input', { class: 'cslot mono', value: D.info, size: D.info.length + 1, 'data-fk': 'proto:info', onchange: (ev) => set(D, 'info', ev.target.value) }))),
      h('div', { class: 'ccol' },
        D.types.map((t) => [h('div', { class: 'chat cdefine' + (S.sel === t.id ? ' sel' : ''), onclick: () => select(t.id) }, 'define Type', h('b', {}, ' ', t.name), diagBadge(t.id)), comment(t.id), stack(t.fields)]),
        D.enums.map((e) => h('div', { class: 'cblock cenum' + (S.sel === e.id ? ' sel' : ''), onclick: () => select(e.id) },
          h('div', { class: 'cline' }, 'Enum', h('b', {}, ' ', e.name), diagBadge(e.id)),
          e.values.map(([k, v]) => h('div', { class: 'cline small' }, h('code', {}, k), ' → ', v)), comment(e.id)))));

    root.replaceChildren(h('div', { class: 'vC' }, palette, main));
  },
});
