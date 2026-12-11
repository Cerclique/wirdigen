// PROTOTYPE — Variant G: RFC ASCII diagram, both ways.
// Every structure (the packet, each Type, each switch case) is drawn as the ASCII header
// diagram RFCs use, in an editable text box. Edit the art, or paste one straight from an
// RFC or a datasheet, and the box previews what would change; Apply turns it into Fields.
// The diagram owns the layout (order, names, widths); every other setting carries over by
// name, and a new name becomes an unsigned integer of its width. Labels too long for their
// cell are abbreviated, with a legend under the diagram ("O = on_trip").

VARIANTS.push({
  key: 'G',
  name: 'RFC ASCII diagram',
  render(root) {
    S.ui.ascii = S.ui.ascii || {};
    const BORDER = '+' + '-+'.repeat(32);
    const RULER = [' 0                   1                   2                   3', ' 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1'];
    const PADNAMES = ['padding', 'pad', 'reserved', 'rsvd', '-'];

    // ---------- model → art
    function segmentsOf(list) {
      const segs = [];
      for (const n of list) {
        if (n.bits) for (const b of n.bits) segs.push({ label: isPadding(b) ? 'padding' : b.name, bits: Number(b.width ?? b.padding), id: b.id });
        else if (isPadding(n) && isLiteral(n.padding)) segs.push({ label: 'padding', bits: Number(n.padding) * 8, id: n.id });
        else if (!isPadding(n) && BUILTIN[n.type] && !n.repeat && !n.count) segs.push({ label: n.name, bits: BUILTIN[n.type], id: n.id });
        else segs.push({ label: isPadding(n) ? `padding: ${n.padding}` : `${n.name}: ${typeLabel(n)}${n.size ? `, size ${n.size}` : ''}`, bits: null, id: n.id });
      }
      return segs;
    }
    function art(list) {
      const out = [...RULER, BORDER];
      const legend = [];
      const abbr = (label, width) => {
        if (label.length <= width) return label;
        let a = label.split('_').map((w) => w[0]).join('').toUpperCase().slice(0, Math.max(1, width));
        while (legend.some(([x, l]) => x === a && l !== label)) a = a.slice(0, -1) + String.fromCharCode(a.charCodeAt(a.length - 1) + 1);
        if (!legend.some(([x]) => x === a)) legend.push([a, label]);
        return a;
      };
      const center = (t, w) => { const l = Math.floor((w - t.length) / 2); return ' '.repeat(l) + t + ' '.repeat(w - t.length - l); };
      let row = [], used = 0;
      const flush = (full) => {
        if (!row.length) return;
        out.push('|' + row.join('|') + '|');
        out.push(full ? BORDER : '+' + '-+'.repeat(used));
        row = []; used = 0;
      };
      for (const s of segmentsOf(list)) {
        if (s.bits == null) {
          flush(true);
          const inner = 63;
          out.push('/' + center(s.label.length > inner ? s.label.slice(0, inner) : s.label, inner) + '/');
          out.push(BORDER);
          continue;
        }
        let left = s.bits, first = true;
        while (left > 0) {
          const take = Math.min(left, 32 - used);
          const w = take * 2 - 1;
          row.push(center(first ? abbr(s.label, w) : '', w));
          used += take; left -= take; first = false;
          if (used === 32) flush(true);
        }
      }
      flush(false);
      if (legend.length) out.push('', ...legend.map(([a, l]) => `${a} = ${l}`));
      return out.join('\n');
    }

    // ---------- art → model
    function parse(text, oldList) {
      const lines = text.split('\n');
      const errors = [], legend = {}, segs = [];
      lines.forEach((l) => { const m = l.match(/^\s*([A-Za-z0-9_?-]+)\s*=\s*([A-Za-z_][\w]*)\s*$/); if (m) legend[m[1]] = m[2]; });
      lines.forEach((l, i) => {
        const t = l.trimEnd();
        if (/^\|.*\|$/.test(t)) {
          let rowBits = 0;
          for (const part of t.slice(1, -1).split('|')) {
            if ((part.length + 1) % 2) { errors.push({ line: i, msg: `a cell ${part.length} characters wide is not a whole number of bits` }); continue; }
            const bits = (part.length + 1) / 2;
            rowBits += bits;
            const label = part.trim();
            if (!label && segs.length && segs[segs.length - 1].bits != null) segs[segs.length - 1].bits += bits;
            else segs.push({ label: label || '?', bits, line: i });
          }
          if (rowBits > 32) errors.push({ line: i, msg: `this row holds ${rowBits} bits, more than 32` });
        } else if (/^[/~].*[/~]$/.test(t)) {
          segs.push({ label: t.slice(1, -1).trim(), bits: null, line: i });
        }
      });
      const nameOf = (label) => legend[label] || (PADNAMES.includes(label.toLowerCase().split(':')[0].trim()) ? 'padding' : snake(label.split(':')[0].replace(/\(.*\)/, '').trim()));
      const old = new Map();
      const oldPads = [];
      const oldBitOwner = new Map();
      for (const n of oldList) {
        if (isPadding(n)) oldPads.push(n); else old.set(n.name, n);
        (n.bits || []).forEach((b) => b.name && oldBitOwner.set(b.name, n));
      }
      const out = [];
      const changes = [];
      const intOf = (bits) => ({ 8: 'uint8', 16: 'uint16', 24: 'uint24', 32: 'uint32', 64: 'uint64' })[bits];
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i], name = nameOf(s.label);
        if (s.bits == null) {
          if (name === 'padding') { const p = oldPads.shift() || F({ padding: s.label.split(':')[1]?.trim() || '1' }); out.push(p); continue; }
          const keep = old.get(name);
          if (keep) { out.push(keep); old.delete(name); }
          else { out.push(F({ name, type: 'bytes', size: '_remaining' })); changes.push(`+ ${name}: bytes to the end (new)`); }
          continue;
        }
        if (s.bits % 8 !== 0) {
          // a run of sub-byte cells becomes one Bitfield
          const group = [];
          let sum = 0;
          while (i < segs.length && segs[i].bits != null) { group.push(segs[i]); sum += segs[i].bits; if (sum % 8 === 0) break; i++; }
          const bitNames = group.map((g) => nameOf(g.label));
          const owner = bitNames.map((b) => oldBitOwner.get(b)).find(Boolean);
          const bits = group.map((g, j) => bitNames[j] === 'padding' ? F({ padding: g.bits })
            : Object.assign(owner?.bits.find((b) => b.name === bitNames[j]) || F({ name: bitNames[j] }), { width: g.bits }));
          if (sum % 8) errors.push({ line: group[group.length - 1].line, msg: `bits ${bitNames.join(', ')} add up to ${sum}, not whole bytes` });
          const type = intOf(sum) || 'uint8';
          if (owner) { old.delete(owner.name); if (owner.type !== type) changes.push(`~ ${owner.name}: ${owner.type} → ${type}`); out.push(Object.assign(owner, { type, bits })); }
          else { out.push(F({ name: uniqueName(out, 'flags'), type, display: 'hex', bits })); changes.push(`+ flags: ${type} split into ${bitNames.join(', ')} (new)`); }
          continue;
        }
        if (name === 'padding') { out.push(F({ padding: s.bits / 8 })); continue; }
        const keep = old.get(name);
        const type = intOf(s.bits);
        if (keep) {
          old.delete(name);
          if (!keep.bits && type && BUILTIN[keep.type] !== s.bits) { changes.push(`~ ${name}: ${keep.type} → ${keep.type.startsWith('int') ? type.slice(1) : type}`); keep.type = keep.type.startsWith('int') ? type.slice(1) : type; }
          if (keep.bits) changes.push(`~ ${name}: no longer split into bits`), delete keep.bits;
          out.push(keep);
        } else {
          out.push(type ? F({ name, type }) : F({ name, type: 'bytes', size: String(s.bits / 8) }));
          changes.push(`+ ${name}: ${type || `bytes, size ${s.bits / 8}`} (new)`);
        }
      }
      for (const n of old.values()) changes.push(`− ${n.name} (removed)`);
      const was = oldList.map((n) => n.name || 'padding').join(' '), now = out.map((n) => n.name || 'padding').join(' ');
      if (was !== now && !changes.length) changes.push('~ order changed');
      return { fields: out, errors, changes };
    }

    // ---------- structures to draw
    const structures = [{ key: 'packet', title: [h('b', {}, D.title), h('span', { class: 'muted' }, ` · ${D.name} · udp ${D.ports}`)], list: D.fields, selId: 'proto' }];
    const addCases = (list, prefix) => list.forEach((n) => {
      if (n.cases) n.cases.forEach((c) => {
        structures.push({ key: c.id, title: [h('span', { class: 'muted' }, prefix + ' › '), h('b', {}, n.name), c.key === 'default' ? ' otherwise' : ` when ${n.switch} = ${c.key}`], list: c.fields, selId: c.id, depth: 1 });
        addCases(c.fields, `${prefix} › ${n.name}`);
      });
      if (n.fields) { structures.push({ key: n.id, title: [h('b', {}, n.name)], list: n.fields, selId: n.id, depth: 1 }); addCases(n.fields, n.name); }
    });
    addCases(D.fields, D.name);
    D.types.forEach((t) => { structures.push({ key: t.id, title: ['Type ', h('b', {}, t.name)], list: t.fields, selId: t.id }); addCases(t.fields, t.name); });

    const blocks = structures.map((st) => {
      const generated = art(st.list);
      const draft = S.ui.ascii[st.key];
      const ta = h('textarea', { class: 'atext', spellcheck: 'false', wrap: 'off', 'data-fk': `ascii:${st.key}`, rows: generated.split('\n').length + 1 });
      ta.value = draft ?? generated;
      const gutter = h('div', { class: 'agutter' });
      const preview = h('div', { class: 'apreview' });
      const names = new Map(st.list.flatMap((n) => [[n.name || 'padding', n], ...(n.bits || []).filter((b) => b.name).map((b) => [b.name, b])]));
      const legendOf = (text) => Object.fromEntries([...text.matchAll(/^\s*(\S+)\s*=\s*(\w+)\s*$/gm)].map((m) => [m[1], m[2]]));
      const update = () => {
        const text = ta.value;
        const dirty = text !== generated;
        if (dirty) S.ui.ascii[st.key] = text; else delete S.ui.ascii[st.key];
        ta.rows = text.split('\n').length + 1;
        // gutter: Diagnostics of the Fields named on each line
        const leg = legendOf(text);
        const lines = text.split('\n');
        const res = dirty ? parse(text, st.list.map((n) => ({ ...n, bits: n.bits && n.bits.map((b) => ({ ...b })) }))) : null;
        gutter.replaceChildren(...lines.map((l, i) => {
          const labels = /^[|/~]/.test(l) ? l.replace(/^[|/~]|[|/~]$/g, '').split('|').map((x) => x.trim().split(':')[0].trim()).filter(Boolean) : [];
          const ds = labels.flatMap((lb) => { const n = names.get(leg[lb] || lb); return n ? diagsFor(n.id) : []; });
          const perr = res?.errors.find((e) => e.line === i);
          const sev = perr || ds.some((d) => d.sev === 'error') ? 'error' : ds.length ? 'warning' : '';
          return h('div', { class: 'agl ' + sev, title: [perr?.msg, ...ds.map((d) => `${d.code}: ${d.msg}`)].filter(Boolean).join('\n') || null }, sev ? (sev === 'error' ? '✕' : '!') : '');
        }));
        preview.replaceChildren(...[
          !dirty ? h('span', { class: 'muted' }, 'In step with the description. Edit the art, or paste a diagram from an RFC.')
            : [
              res.errors.map((e) => h('div', { class: 'dmsg error' }, `line ${e.line + 1}: ${e.msg}`)),
              res.changes.length ? h('pre', { class: 'achanges' }, res.changes.join('\n')) : h('div', { class: 'muted' }, 'No change to the Fields.'),
              h('button', { class: 'abtn primary', disabled: res.errors.length ? true : null, onclick: () => apply(st, ta.value) }, 'Apply to description'),
              h('button', { class: 'abtn', onclick: () => { delete S.ui.ascii[st.key]; rerender(); } }, 'Discard'),
            ]].flat(Infinity).filter(Boolean));
      };
      ta.addEventListener('input', update);
      const pick = () => {
        // select the Field whose cell holds the caret
        const before = ta.value.slice(0, ta.selectionStart);
        const lineStart = before.lastIndexOf('\n') + 1;
        const line = ta.value.slice(lineStart).split('\n')[0];
        const col = ta.selectionStart - lineStart;
        if (!/^[|/~]/.test(line)) return;
        const l = line.lastIndexOf('|', col - 1), r = line.indexOf('|', col);
        let label = (/^[/~]/.test(line) ? line.slice(1, -1) : line.slice(l + 1, r < 0 ? undefined : r)).trim().split(':')[0].trim();
        label = legendOf(ta.value)[label] || label;
        const n = names.get(label);
        if (n && S.sel !== n.id) { S.sel = n.id; renderYaml(document.getElementById('yaml')); root.querySelectorAll('.asel').forEach((x) => x.classList.remove('asel')); }
      };
      ta.addEventListener('click', pick);
      ta.addEventListener('keyup', (ev) => { if (ev.key.startsWith('Arrow')) pick(); });
      update();
      const own = st.list.flatMap((n) => [n, ...(n.bits || [])]).flatMap((n) => diagsFor(n.id).map((d) => [n, d]));
      return h('div', { class: 'ablock' + (st.depth ? ' nested' : '') },
        h('div', { class: 'atitle', onclick: () => select(st.selId) }, st.title, diagBadge(st.selId)),
        h('div', { class: 'aedit' }, gutter, ta),
        preview,
        own.length ? h('div', { class: 'adiags' }, own.map(([n, d]) => h('div', {}, h('code', {}, n.name || 'padding'), ' ', dmsgEl(d)))) : null);
    });

    function apply(st, text) {
      const res = parse(text, st.list);
      st.list.splice(0, st.list.length, ...res.fields);
      delete S.ui.ascii[st.key];
      rerender();
    }

    const sel = node(S.sel);
    root.replaceChildren(h('div', { class: 'vG' },
      h('div', { class: 'acol' }, h('div', { class: 'hint' }, 'The diagram is the layout: order, names and widths. Other settings carry over by name; a new name becomes an unsigned integer of its width; / … / rows are variable-length. Abbreviate long names with a legend line such as “O = on_trip”.'), blocks),
      h('div', { class: 'aside' }, h('div', { class: 'ptitle' }, 'Settings of the selected Field'), fieldEditor(sel, { compact: true, empty: 'Click a cell in a diagram to select its Field.' }),
        h('div', { class: 'ptitle' }, 'Enums'), D.enums.map((e) => h('div', { class: 'penum', onclick: () => select(e.id) }, h('b', {}, e.name), ' ', e.values.map(([a, b]) => `${a} ${b}`).join(' · '))))));
  },
});
