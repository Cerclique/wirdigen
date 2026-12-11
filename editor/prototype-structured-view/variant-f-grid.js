// PROTOTYPE — Variant F: spreadsheet grid.
// One row per Field, one column per setting, every cell editable in place. Nesting
// (Bitfield bits, switch cases, Types) is shown by indentation and section rows.
// Keyboard: ↑ ↓ move between rows in the same column, Tab / Shift+Tab across,
// Ctrl+Enter inserts a row below, Alt+↑/↓ moves the row, Ctrl+Delete removes it.
// Paste rows copied from a spreadsheet or a datasheet table (name⇥type⇥description…)
// into a Name cell to insert them all.

VARIANTS.push({
  key: 'F',
  name: 'Spreadsheet grid',
  render(root) {
    const COLS = [
      ['name', 'Name', 170], ['type', 'Type', 90], ['size', 'Size', 80], ['count', 'Count', 60], ['repeat', 'Repeat', 64],
      ['if', 'Present if', 110], ['display', 'Display', 64], ['values', 'Values', 70], ['expect', 'Expect', 70],
      ['unit', 'Unit', 90], ['hidden', 'Hidden', 50], ['description', 'Description', 220],
    ];
    const BITCOLS = new Set(['name', 'type', 'display', 'values', 'expect', 'unit', 'hidden', 'description']);
    const rows = [];

    const cell = (n, key, rowIdx, colIdx, opts = {}) => {
      if (opts.off) return h('td', { class: 'gx off' });
      const ds = diagsFor(n.id, key);
      const nav = (ev) => {
        const go = (r, c) => { const el = root.querySelector(`[data-r="${r}"][data-c="${c}"]`); if (el) { ev.preventDefault(); el.focus(); el.select?.(); } };
        if (ev.key === 'ArrowDown' || (ev.key === 'Enter' && !ev.ctrlKey)) { if (ev.key === 'Enter') ev.target.blur(); go(rowIdx + 1, colIdx); }
        else if (ev.key === 'ArrowUp') go(rowIdx - 1, colIdx);
        else if (ev.key === 'Enter' && ev.ctrlKey) { ev.preventDefault(); const e = IDX.get(n.id); if (e?.list && !e.isCase) insertTemplate(e.isBit ? 'uint8' : 'uint8', e.list, e.index + 1); }
        else if (ev.altKey && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown')) { ev.preventDefault(); const e = IDX.get(n.id); if (e?.list) move(n.id, e.list, Math.max(0, e.index + (ev.key === 'ArrowUp' ? -1 : 2))); }
        else if (ev.key === 'Delete' && ev.ctrlKey) { ev.preventDefault(); remove(n.id); }
      };
      const common = {
        'data-r': rowIdx, 'data-c': colIdx, 'data-fk': `${n.id}:${key}`, onkeydown: nav,
        onfocus: () => { if (S.sel !== n.id) { S.sel = n.id; highlight(); } },
        title: ds.map((d) => `${d.code}: ${d.msg}`).join('\n') || null,
      };
      let input;
      if (key === 'hidden') input = h('input', { ...common, type: 'checkbox', checked: !!n.hidden, onchange: (ev) => set(n, 'hidden', ev.target.checked) });
      else if (key === 'type' && opts.bit) input = h('span', { class: 'gro' }, `${n.width ?? n.padding} bit`);
      else if (['type', 'display', 'values', 'repeat'].includes(key)) {
        const options = key === 'type' ? [...Object.keys(BUILTIN), ...D.types.map((t) => t.name)]
          : key === 'display' ? ['', 'dec', 'hex', 'oct', 'bin'] : key === 'values' ? ['', ...D.enums.map((e) => e.name)] : ['', 'to_end'];
        input = h('select', { ...common, class: 'gin', onchange: (ev) => set(n, key, ev.target.value) },
          options.map((o) => h('option', { value: o, selected: (n[key] ?? '') === o ? true : null }, o)));
      } else {
        input = h('input', {
          ...common, class: 'gin' + (['if', 'size', 'count', 'expect'].includes(key) ? ' mono' : ''), value: n[key] ?? '',
          onchange: (ev) => set(n, key, ev.target.value),
          onpaste: key === 'name' ? (ev) => pasteRows(ev, n) : null,
        });
      }
      return h('td', { class: 'gx' + (ds.length ? ' bad ' + ds[0].sev : '') }, input);
    };

    function pasteRows(ev, n) {
      const text = ev.clipboardData.getData('text');
      if (!/[\t\n]/.test(text)) return;
      ev.preventDefault();
      const e = IDX.get(n.id);
      const lines = text.trim().split(/\r?\n/).map((l) => l.split('\t').map((x) => x.trim()));
      const TYPEMAP = { '1': 'uint8', '2': 'uint16', '4': 'uint32', '8': 'uint64' };
      let at = e.index + 1;
      for (const [name, type = 'uint8', ...rest] of lines) {
        const t = type in BUILTIN ? type : TYPEMAP[type] || (/^u?int\d+$/i.test(type) ? type.toLowerCase() : 'uint8');
        const f = F({ name: uniqueName(e.list, snake(name)), type: t });
        if (rest.length) f.description = rest.join(' ');
        e.list.splice(at++, 0, f);
      }
      rerender();
    }

    const fieldRow = (n, depth, opts = {}) => {
      const r = rows.length;
      rows.push(n.id);
      const k = kindOf(n);
      const kindIcon = { bitfield: '⊞', switch: '⑂', typeref: '▣', struct: '▤', padding: '░', bit: '·', bitpad: '░' }[k] || '';
      if (k === 'padding' || k === 'bitpad') {
        return h('tr', { class: 'grw pad' + (S.sel === n.id ? ' sel' : ''), 'data-id': n.id },
          h('td', { class: 'gnum' }, r + 1, diagBadge(n.id)),
          h('td', { class: 'gx', style: { paddingLeft: depth * 16 + 'px' } }, h('span', { class: 'gro' }, kindIcon, ' padding')),
          h('td', { class: 'gx', colspan: COLS.length - 1 }, h('input', { class: 'gin mono', style: { width: '260px' }, value: n.padding, 'data-r': r, 'data-c': 1, 'data-fk': `${n.id}:padding`, onchange: (ev) => set(n, 'padding', ev.target.value), onfocus: () => { S.sel = n.id; highlight(); } }), h('span', { class: 'muted' }, k === 'bitpad' ? ' bits' : ' bytes')));
      }
      return h('tr', { class: 'grw' + (S.sel === n.id ? ' sel' : '') + ' k-' + k, 'data-id': n.id },
        h('td', { class: 'gnum' }, r + 1, diagBadge(n.id)),
        COLS.map(([key], c) => {
          if (key === 'name') {
            const td = cell(n, key, r, c);
            td.style.paddingLeft = depth * 16 + 'px';
            td.prepend(h('span', { class: 'gki' }, kindIcon));
            return td;
          }
          if (k === 'switch' && key === 'type') return h('td', { class: 'gx' }, h('span', { class: 'gro' }, 'switch on'));
          if (k === 'switch' && key === 'size') return h('td', { class: 'gx', colspan: 1 }, h('input', { class: 'gin mono', value: n.switch || '', 'data-r': r, 'data-c': c, 'data-fk': `${n.id}:switch`, onchange: (ev) => set(n, 'switch', ev.target.value) }));
          if (opts.bit && !BITCOLS.has(key)) return cell(n, key, r, c, { off: true });
          if ((k === 'switch' || k === 'struct') && !['name', 'if', 'description', 'hidden'].includes(key)) return cell(n, key, r, c, { off: true });
          if (key === 'size' && !['string', 'bytes'].includes(n.type)) return cell(n, key, r, c, { off: true });
          return cell(n, key, r, c, { bit: opts.bit });
        }));
    };
    const section = (label, cls, id, extra) => h('tr', { class: 'gsec ' + cls + (S.sel === id ? ' sel' : ''), onclick: () => select(id) },
      h('td', { class: 'gnum' }, diagBadge(id)), h('td', { colspan: COLS.length }, label, extra));
    const list = (fields, depth) => fields.flatMap((n) => [
      fieldRow(n, depth),
      ...(n.bits || []).map((b) => fieldRow(b, depth + 1, { bit: true })),
      ...(n.fields ? list(n.fields, depth + 1) : []),
      ...(n.cases || []).flatMap((c) => [
        h('tr', { class: 'gcase' + (S.sel === c.id ? ' sel' : ''), onclick: () => select(c.id) },
          h('td', { class: 'gnum' }, diagBadge(c.id)),
          h('td', { colspan: COLS.length, style: { paddingLeft: (depth + 1) * 16 + 'px' } },
            c.key === 'default' ? 'otherwise' : `when ${n.switch} = `, c.key !== 'default' && h('input', { class: 'gin mono small', value: c.key, 'data-fk': `${c.id}:key`, onchange: (ev) => set(c, 'key', ev.target.value) }))),
        ...list(c.fields, depth + 2),
      ]),
    ]);

    const table = h('table', { class: 'gtable' },
      h('thead', {}, h('tr', {}, h('th', { class: 'gnum' }, '#'), COLS.map(([, l, w]) => h('th', { style: { width: w + 'px' } }, l)))),
      h('tbody', {},
        section(h('b', {}, D.title), 'gproto', 'proto', h('span', { class: 'muted' }, `  ${D.name} · udp ${D.ports} · info “${D.info}”`)),
        list(D.fields, 0),
        D.types.flatMap((t) => [section(['Type ', h('b', {}, t.name)], 'gtyp', t.id), ...list(t.fields, 0)]),
        D.enums.map((e) => section(['Enum ', h('b', {}, e.name), h('span', { class: 'muted' }, '  ', e.values.map(([a, b]) => `${a} ${b}`).join(' · '))], 'genm', e.id))));

    const sel = node(S.sel);
    const ds = sel ? diagsFor(sel.id) : [];
    const foot = h('div', { class: 'gfoot' },
      sel ? [h('code', {}, IDX.get(S.sel).path.join(' › ')), ' ', ds.map(dmsgEl)] : h('span', { class: 'muted' }, 'Click a cell. ↑ ↓ move, Tab across, Ctrl+Enter new row, Alt+↑↓ move row. Paste tab-separated rows into a Name cell.'),
      (kindOf(sel || {}) === 'protocol' || IDX.get(S.sel)?.isEnum || IDX.get(S.sel)?.isType || IDX.get(S.sel)?.isCase) && fieldEditor(sel, { compact: true, noTitle: true }));

    root.replaceChildren(h('div', { class: 'vF' }, h('div', { class: 'gscroll' }, table), foot));

    function highlight() {
      root.querySelectorAll('.grw.sel').forEach((r) => r.classList.remove('sel'));
      root.querySelector(`.grw[data-id="${S.sel}"]`)?.classList.add('sel');
      renderYaml(document.getElementById('yaml'));
    }
  },
});
