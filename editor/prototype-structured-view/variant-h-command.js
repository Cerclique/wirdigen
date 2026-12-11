// PROTOTYPE — Variant H: command bar, keyboard-first.
// A compact, read-mostly listing of the description (one line per Field) driven by a
// command bar with completion, like an editor's command palette:
//   add uint16 crc after asset      set trip if flags.on_trip      unset trip if
//   rename asset container          move trip before asset         delete crc
//   bits flags on_trip:1 _:7        case value 5                   fix   /   fix all
// Ctrl+K or / focuses the bar; Tab completes; ↑ in an empty bar recalls history.
// Clicking a line puts "set <field> " in the bar. Quick fixes are offered by name.

VARIANTS.push({
  key: 'H',
  name: 'Command bar',
  render(root) {
    S.ui.log = S.ui.log || [];
    S.ui.cmd = S.ui.cmd ?? '';
    const VERBS = { add: 'add <type> [name] [after|before|in <field>]', set: 'set <field> <setting> <value>', unset: 'unset <field> <setting>', rename: 'rename <field> <new name>', move: 'move <field> after|before <field>', delete: 'delete <field>', bits: 'bits <field> name:width … (_ for padding)', case: 'case <switch> <value>', select: 'select <field>', fix: 'fix [all]' };
    const SETTINGS = ['type', 'display', 'values', 'size', 'count', 'repeat', 'if', 'hidden', 'unit', 'expect', 'dissector', 'label', 'description', 'switch', 'padding', 'width'];
    const fieldNames = () => [...IDX.values()].filter((e) => e.node.name && e.node.id !== 'proto' && !e.isType && !e.isEnum).map((e) => e.node.name);

    function resolve(ref) {
      if (!ref) return null;
      const segs = ref.split('.');
      const hits = [...IDX.values()].filter((e) => e.node.name === segs[segs.length - 1] && !e.isType && !e.isEnum && e.node.id !== 'proto'
        && segs.slice(0, -1).every((s) => e.path.includes(s)));
      return hits[0]?.node ? hits[0] : null;
    }

    function run(text) {
      const t = text.trim().split(/\s+/);
      const [verb, ...a] = t;
      const need = (ref) => { const e = resolve(ref); if (!e) throw new Error(`No Field named “${ref ?? ''}”`); return e; };
      switch (verb) {
        case 'add': {
          const type = a[0];
          if (!type || !(type in BUILTIN || type in TEMPLATES || D.types.some((x) => x.name === type))) throw new Error(`Unknown type “${type ?? ''}”: try uint16, string, bitfield, switch…`);
          let name = a[1] && !['after', 'before', 'in'].includes(a[1]) ? a[1] : null;
          const where = a.find((x) => ['after', 'before', 'in'].includes(x));
          const target = where ? need(a[a.indexOf(where) + 1]) : null;
          const n = TEMPLATES[type] ? TEMPLATES[type]() : F({ name: 'field', type });
          if (name) n.name = name;
          if (!target) insert(D.fields, D.fields.length, n);
          else if (where === 'in') { const list = target.node.fields || target.node.cases?.[0]?.fields; if (!list) throw new Error(`${target.node.name} holds no Fields`); insert(list, list.length, n); }
          else insert(target.list, target.list.indexOf(target.node) + (where === 'after' ? 1 : 0), n);
          return `added ${n.name || 'padding'}`;
        }
        case 'set': case 'unset': {
          const e = need(a[0]);
          const key = a[1];
          if (!SETTINGS.includes(key)) throw new Error(`Unknown setting “${key ?? ''}”`);
          const val = verb === 'unset' ? '' : key === 'hidden' ? (a[2] ?? 'true') !== 'false' : a.slice(2).join(' ');
          set(e.node, key, val);
          S.sel = e.node.id;
          return `${verb} ${e.node.name}.${key}${verb === 'set' ? ` = ${val}` : ''}`;
        }
        case 'rename': { const e = need(a[0]); if (!a[1]) throw new Error('rename <field> <new name>'); const old = e.node.name; set(e.node, 'name', a[1]); return `renamed ${old} → ${a[1]}`; }
        case 'move': {
          const e = need(a[0]); const where = a[1]; const tgt = need(a[2]);
          if (!['after', 'before'].includes(where)) throw new Error('move <field> after|before <field>');
          move(e.node.id, tgt.list, tgt.list.indexOf(tgt.node) + (where === 'after' ? 1 : 0));
          return `moved ${e.node.name} ${where} ${tgt.node.name}`;
        }
        case 'delete': { const e = need(a[0]); remove(e.node.id); return `deleted ${a[0]}`; }
        case 'select': { const e = need(a[0]); select(e.node.id); return `selected ${a[0]}`; }
        case 'bits': {
          const e = need(a[0]);
          const bits = a.slice(1).map((p) => { const [nm, w] = p.split(':'); return nm === '_' ? F({ padding: Number(w) }) : F({ name: nm, width: Number(w || 1) }); });
          if (!bits.length) throw new Error('bits <field> name:width …');
          e.node.bits = bits; if (!INTS.includes(e.node.type)) e.node.type = 'uint8';
          S.sel = e.node.id; rerender();
          return `${e.node.name} split into ${bits.length} parts`;
        }
        case 'case': {
          const e = need(a[0]); if (!e.node.cases) throw new Error(`${a[0]} is not a switch`);
          const c = { id: nid(), key: a[1] ?? '?', fields: [] };
          e.node.cases.splice(e.node.cases.findIndex((x) => x.key === 'default') >>> 0, 0, c);
          S.sel = c.id; rerender();
          return `added case ${c.key} to ${a[0]}`;
        }
        case 'fix': {
          const pool = a[0] === 'all' ? DIAGS : DIAGS.filter((d) => d.id === S.sel);
          const todo = (pool.length ? pool : DIAGS).map((d) => [d, fixesFor(d)[0]]).filter(([, f]) => f);
          if (!todo.length) throw new Error('No quick fix to apply');
          const done = [];
          for (const [d, f] of a[0] === 'all' ? todo : todo.slice(0, 1)) { f.apply(); done.push(`${d.code}: ${f.label}`); buildIndex(); }
          rerender();
          return done.join('; ');
        }
        default: throw new Error(`Unknown command “${verb ?? ''}”. Commands: ${Object.keys(VERBS).join(', ')}`);
      }
    }

    function suggestions(text) {
      const parts = text.split(/\s+/);
      const cur = parts[parts.length - 1], i = parts.length - 1, verb = parts[0];
      let pool = [];
      if (i === 0) pool = Object.keys(VERBS);
      else if (verb === 'add' && i === 1) pool = [...Object.keys(BUILTIN), 'bitfield', 'switch', 'struct', 'padding', ...D.types.map((x) => x.name)];
      else if (verb === 'add' && i >= 2) pool = ['after', 'before', 'in'].includes(parts[i - 1]) ? fieldNames() : ['after', 'before', 'in'];
      else if (['set', 'unset'].includes(verb) && i === 2) pool = SETTINGS;
      else if (verb === 'set' && i === 3) {
        const k = parts[2];
        pool = k === 'type' ? [...Object.keys(BUILTIN), ...D.types.map((x) => x.name)] : k === 'display' ? ['dec', 'hex', 'oct', 'bin'] : k === 'values' ? D.enums.map((e) => e.name)
          : k === 'repeat' ? ['to_end'] : k === 'hidden' ? ['true', 'false'] : ['if', 'size', 'count', 'switch'].includes(k) ? [...fieldNames(), '_remaining'] : [];
      } else if (verb === 'move' && i === 2) pool = ['after', 'before'];
      else if (verb === 'fix' && i === 1) pool = ['all'];
      else if (i === 1 || (verb === 'move' && i === 3)) pool = verb === 'case' ? [...IDX.values()].filter((e) => e.node.cases).map((e) => e.node.name) : fieldNames();
      return [...new Set(pool)].filter((p) => p.startsWith(cur) && p !== cur).slice(0, 8);
    }

    // ---------- listing
    const lines = [];
    const sel = S.sel;
    const lineFor = (n, depth, text, extra) => lines.push(h('div', {
      class: 'hl-line' + (sel === n.id ? ' sel' : '') + (diagsFor(n.id).length ? ' bad' : ''), 'data-id': n.id,
      style: { paddingLeft: 10 + depth * 18 + 'px' },
      onclick: () => { S.sel = n.id; S.ui.cmd = n.name ? `set ${n.name} ` : S.ui.cmd; rerender(); document.querySelector('.hbar input')?.focus(); },
    }, text, extra, h('span', { class: 'sp' }), diagsFor(n.id).map((d) => h('span', { class: 'hd ' + d.sev }, d.code))));
    const meta = (n) => h('span', { class: 'hmeta' }, [
      n.display && `display ${n.display}`, n.values && `values ${n.values}`, n.size && `size ${n.size}`, n.count && `count ${n.count}`, n.repeat && `repeat ${n.repeat}`,
      n.if && `if ${n.if}`, n.hidden && 'hidden', n.unit && `unit ${n.unit}`, n.expect && `expect ${n.expect}`, n.dissector && `→ ${n.dissector}`,
    ].filter(Boolean).map((x) => h('span', {}, x)));
    const walk = (list, depth) => list.forEach((n) => {
      if (isPadding(n)) return lineFor(n, depth, h('span', { class: 'hpad' }, `padding ${n.padding}`));
      lineFor(n, depth, [h('span', { class: 'hname' }, n.name), h('span', { class: 'htype' }, n.cases ? `switch ${n.switch}` : n.fields ? 'structure' : n.type)], meta(n));
      (n.bits || []).forEach((b) => lineFor(b, depth + 1, isPadding(b) ? h('span', { class: 'hpad' }, `_:${b.padding}`) : [h('span', { class: 'hname' }, b.name), h('span', { class: 'htype' }, `:${b.width}`)]));
      if (n.fields) walk(n.fields, depth + 1);
      (n.cases || []).forEach((c) => { lineFor(c, depth + 1, h('span', { class: 'hcase' }, c.key === 'default' ? 'otherwise' : `= ${c.key}`)); walk(c.fields, depth + 2); });
    });
    lines.push(h('div', { class: 'hsec' }, `${D.title} · ${D.name} · udp ${D.ports}`));
    walk(D.fields, 0);
    D.types.forEach((t) => { lines.push(h('div', { class: 'hsec' }, `Type ${t.name}`)); walk(t.fields, 0); });
    D.enums.forEach((e) => lines.push(h('div', { class: 'hsec' }, `Enum ${e.name}: `, e.values.map(([a, b]) => `${a} ${b}`).join(' · '))));

    // ---------- the bar
    const input = h('input', { class: 'hinput', value: S.ui.cmd, placeholder: 'Type a command — add, set, rename, move, delete, bits, case, fix…   (Ctrl+K)', 'data-fk': 'hbar', spellcheck: 'false', autocomplete: 'off' });
    const drop = h('div', { class: 'hdrop' });
    const help = h('div', { class: 'hhelp' });
    let hist = -1, pickIdx = 0;
    const refresh = () => {
      S.ui.cmd = input.value;
      const sug = suggestions(input.value);
      pickIdx = Math.min(pickIdx, Math.max(0, sug.length - 1));
      drop.replaceChildren(...sug.map((s, i) => h('div', { class: 'hsug' + (i === pickIdx ? ' on' : ''), onmousedown: (ev) => { ev.preventDefault(); complete(s); } }, s)));
      const verb = input.value.trim().split(/\s+/)[0];
      help.replaceChildren(VERBS[verb] ? h('code', {}, VERBS[verb]) : h('span', { class: 'muted' }, 'Commands: ', Object.keys(VERBS).join(' · ')));
    };
    const complete = (s) => { const p = input.value.split(/\s+/); p[p.length - 1] = s; input.value = p.join(' ') + ' '; pickIdx = 0; refresh(); input.focus(); };
    input.addEventListener('input', () => { pickIdx = 0; refresh(); });
    input.addEventListener('keydown', (ev) => {
      const sug = suggestions(input.value);
      if (ev.key === 'Tab') { ev.preventDefault(); if (sug.length) complete(sug[pickIdx]); }
      else if (ev.key === 'ArrowDown' && sug.length) { ev.preventDefault(); pickIdx = (pickIdx + 1) % sug.length; refresh(); }
      else if (ev.key === 'ArrowUp' && sug.length && input.value.trim()) { ev.preventDefault(); pickIdx = (pickIdx - 1 + sug.length) % sug.length; refresh(); }
      else if (ev.key === 'ArrowUp' && !input.value.trim()) { ev.preventDefault(); const cmds = S.ui.log.filter((l) => l.ok).map((l) => l.cmd); hist = Math.min(cmds.length - 1, hist + 1); if (cmds.length) { input.value = cmds[cmds.length - 1 - hist]; refresh(); } }
      else if (ev.key === 'Escape') { input.value = ''; refresh(); }
      else if (ev.key === 'Enter') {
        ev.preventDefault();
        const cmd = input.value.trim();
        if (!cmd) return;
        try { const r = run(cmd); S.ui.log.push({ cmd, ok: true, msg: r }); S.ui.cmd = ''; }
        catch (err) { S.ui.log.push({ cmd, ok: false, msg: err.message }); S.ui.cmd = cmd; }
        rerender();
      }
    });

    const selNode = node(S.sel);
    const fixes = selNode ? diagsFor(selNode.id).flatMap((d) => fixesFor(d).map((f) => [d, f])) : [];
    const panel = h('div', { class: 'hpanel' },
      h('div', { class: 'ptitle' }, 'Log'),
      S.ui.log.slice(-12).reverse().map((l) => h('div', { class: 'hlog ' + (l.ok ? 'ok' : 'err') }, h('code', {}, '› ', l.cmd), h('div', {}, l.msg))),
      !S.ui.log.length && h('div', { class: 'muted' }, 'Try: set trip if records  ·  add uint16 crc after asset  ·  fix all'),
      fixes.length ? [h('div', { class: 'ptitle' }, 'Quick fixes for the selection'), fixes.map(([d, f]) => h('div', {}, h('button', { class: 'fixbtn', onclick: () => { f.run(); S.ui.log.push({ cmd: 'fix', ok: true, msg: `${d.code}: ${f.label}` }); } }, '⚡ ', f.label)))] : null);

    root.replaceChildren(h('div', { class: 'vH' },
      h('div', { class: 'hbar' }, h('span', { class: 'hprompt' }, '›'), input, drop, help),
      h('div', { class: 'hbody' }, h('div', { class: 'hlist' }, lines), panel)));
    refresh();
    if (!root._kb) {
      root._kb = true;
      document.addEventListener('keydown', (ev) => {
        if (S.variant !== 'H') return;
        if ((ev.ctrlKey && ev.key === 'k') || (ev.key === '/' && !ev.target.closest('input, textarea, select'))) { ev.preventDefault(); document.querySelector('.hinput')?.focus(); }
      });
    }
  },
});
