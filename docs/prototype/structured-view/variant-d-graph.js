// PROTOTYPE — Variant D: node graph.
// Every structure (the packet, each Type, each switch case) is a node listing its Fields.
// Wires show what the YAML only implies: solid = "is of Type / has cases", violet = "named
// by Enum", dashed orange = an Expression reading another Field (size, if, switch,
// padding). A broken reference wires to a red stub. Drag node headers to rearrange;
// click a row to edit it in the dock.

VARIANTS.push({
  key: 'D',
  name: 'Node graph',
  render(root) {
    const nodes = []; // {id, title, sub, rows, x, y, cls}
    const wires = []; // {from: elId, to: elId, kind}
    const portId = (id, side) => `port-${id}-${side}`;

    // build graph nodes
    const pos = (id, x, y) => S.ui.pos[id] || (S.ui.pos[id] = { x, y });
    nodes.push({ id: 'proto', title: D.title, sub: `udp ${D.ports}`, rows: D.fields, ...pos('proto', 20, 20), cls: 'gproto' });
    let caseY = 20;
    D.types.forEach((t, i) => nodes.push({ id: t.id, title: `Type ${t.name}`, rows: t.fields, ...pos(t.id, 360, 20 + i * 260), cls: 'gtype' }));
    const addCases = (list, x) => list.forEach((n) => {
      if (n.cases) n.cases.forEach((c) => {
        nodes.push({ id: c.id, title: c.key === 'default' ? 'default' : `case ${n.switch} = ${c.key}`, rows: c.fields, ...pos(c.id, x, caseY), cls: 'gcase' });
        caseY += 74 + Math.max(1, c.fields.length) * 24;
        addCases(c.fields, x + 280);
      });
      if (n.fields) {
        nodes.push({ id: n.id + '-s', title: `group ${n.name}`, rows: n.fields, ...pos(n.id + '-s', x, caseY), cls: 'gcase', owner: n.id });
        caseY += 74 + n.fields.length * 24;
      }
    });
    addCases(D.fields, 360); D.types.forEach((t) => addCases(t.fields, 700));
    D.enums.forEach((e, i) => nodes.push({ id: e.id, title: `Enum ${e.name}`, enumNode: e, ...pos(e.id, 360, 300 + i * 160), cls: 'genum' }));

    const canvas = h('div', { class: 'gcanvas' });
    const svgEl = svg('svg', { class: 'gwires' });
    canvas.append(svgEl);

    const rowEl = (n, scopeList) => {
      const k = kindOf(n);
      const refs = [];
      for (const key of ['size', 'if', 'switch', 'count']) if (n[key] && !isLiteral(n[key]) && n[key] !== '_remaining') refs.push([key, n[key]]);
      if (isPadding(n) && !isLiteral(n.padding)) refs.push(['padding', n.padding]);
      refs.forEach(([key, expr]) => refsOf(expr).forEach((r) => {
        const head = r.split('.')[0];
        const target = findInScope(n.id, head);
        wires.push({ from: portId(n.id, 'l'), to: target ? portId(target.id, 'l') : null, kind: 'ref', label: `${key}`, bad: diagsFor(n.id, key).length > 0 });
      }));
      if (k === 'typeref') wires.push({ from: portId(n.id, 'r'), to: `gin-${D.types.find((t) => t.name === n.type)?.id}`, kind: 'struct' });
      if (n.values) wires.push({ from: portId(n.id, 'r'), to: `gin-${D.enums.find((e) => e.name === n.values)?.id}`, kind: 'enum' });
      if (n.fields) wires.push({ from: portId(n.id, 'r'), to: `gin-${n.id}-s`, kind: 'struct' });
      const el = h('div', {
        class: 'grow' + (S.sel === n.id ? ' sel' : '') + (diagsFor(n.id).length ? ' bad' : '') + (n.hidden ? ' hidden' : ''), 'data-id': n.id,
        onclick: (ev) => { ev.stopPropagation(); select(n.id); },
      },
        h('span', { class: 'gport l', id: portId(n.id, 'l') }),
        h('span', { class: 'gname' }, isPadding(n) ? 'padding' : n.name),
        h('span', { class: 'gty' }, isPadding(n) ? n.padding : typeLabel(n)),
        n.if && h('span', { class: 'gif' }, 'if'),
        diagBadge(n.id),
        h('span', { class: 'gport r', id: portId(n.id, 'r') }));
      const sub = [];
      if (n.bits) sub.push(h('div', { class: 'gbits' }, n.bits.map((b) => h('span', {
        class: 'gbit' + (S.sel === b.id ? ' sel' : '') + (diagsFor(b.id).length ? ' bad' : ''), id: portId(b.id, 'l'),
        onclick: (ev) => { ev.stopPropagation(); select(b.id); },
      }, isPadding(b) ? `·${b.padding}` : `${b.name}:${b.width}`))));
      if (n.cases) sub.push(...n.cases.map((c) => {
        wires.push({ from: portId(c.id, 'r'), to: `gin-${c.id}`, kind: 'struct' });
        return h('div', { class: 'grow gcaserow' + (S.sel === c.id ? ' sel' : ''), onclick: (ev) => { ev.stopPropagation(); select(c.id); } },
          h('span', { class: 'gname' }, '↳ ', c.key === 'default' ? 'default' : c.key), diagBadge(c.id, true), h('span', { class: 'gport r', id: portId(c.id, 'r') }));
      }));
      return [el, ...sub];
    };

    function findInScope(id, name) {
      // walk up: earlier siblings, then the parent's earlier siblings
      let e = IDX.get(id);
      while (e && e.list) {
        const hit = e.list.slice(0, e.list.indexOf(e.node)).reverse().find((m) => m.name === name);
        if (hit) return hit;
        const p = e.parent;
        if (!p || p.id === 'proto') return null;
        e = IDX.get(p.id);
        if (e && e.isCase) e = IDX.get(e.parent.id);
        if (e && e.isType) return null;
      }
      return null;
    }

    for (const g of nodes) {
      const header = h('div', {
        class: 'ghead',
        onmousedown: (ev) => {
          const start = { x: ev.clientX, y: ev.clientY, ox: S.ui.pos[g.id].x, oy: S.ui.pos[g.id].y };
          const mm = (e2) => { S.ui.pos[g.id].x = start.ox + e2.clientX - start.x; S.ui.pos[g.id].y = start.oy + e2.clientY - start.y; el.style.left = S.ui.pos[g.id].x + 'px'; el.style.top = S.ui.pos[g.id].y + 'px'; drawWires(); };
          const mu = () => { removeEventListener('mousemove', mm); removeEventListener('mouseup', mu); };
          addEventListener('mousemove', mm); addEventListener('mouseup', mu);
        },
        onclick: () => select(g.owner || g.id),
      }, h('span', { class: 'gport in', id: `gin-${g.id}` }), g.title, g.sub && h('span', { class: 'muted' }, ' · ', g.sub), diagBadge(g.owner || g.id));
      const rows = g.enumNode
        ? g.enumNode.values.map(([k, v]) => h('div', { class: 'grow' }, h('code', {}, k), ' ', v))
        : [...g.rows.flatMap((n) => rowEl(n)), h('button', { class: 'gadd', onclick: (ev) => { ev.stopPropagation(); insertTemplate('uint8', g.rows, g.rows.length); } }, '+ field')];
      const el = h('div', { class: 'gnode ' + g.cls + (S.sel === g.id ? ' sel' : ''), style: { left: g.x + 'px', top: g.y + 'px' } }, header, rows);
      canvas.append(el);
    }

    const layers = S.ui.layers;
    const toolbar = h('div', { class: 'gtool' },
      [['structure', 'Types & cases'], ['enums', 'Enums'], ['refs', 'Expression references']].map(([k, l]) =>
        h('label', { class: 'gl-' + k }, h('input', { type: 'checkbox', checked: layers[k], onchange: (ev) => { layers[k] = ev.target.checked; drawWires(); } }), ' ', l)),
      h('button', { class: 'add', onclick: () => { S.ui.pos = {}; rerender(); } }, 'Re-layout'));

    const sel = node(S.sel);
    const dock = h('div', { class: 'gdock' + (sel ? '' : ' closed') }, sel && fieldEditor(sel, { compact: true }));
    root.replaceChildren(h('div', { class: 'vD', onclick: (ev) => { if (ev.target === canvas) select(null); } }, toolbar, canvas, dock));

    function drawWires() {
      svgEl.replaceChildren();
      const c = canvas.getBoundingClientRect();
      const pt = (id, side) => {
        const el = document.getElementById(id);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.left - c.left + canvas.scrollLeft + r.width / 2, y: r.top - c.top + canvas.scrollTop + r.height / 2 };
      };
      let maxX = 0, maxY = 0;
      canvas.querySelectorAll('.gnode').forEach((n) => { maxX = Math.max(maxX, n.offsetLeft + n.offsetWidth); maxY = Math.max(maxY, n.offsetTop + n.offsetHeight); });
      svgEl.setAttribute('width', maxX + 200); svgEl.setAttribute('height', maxY + 200);
      for (const w of wires) {
        if ((w.kind === 'ref' && !layers.refs) || (w.kind === 'enum' && !layers.enums) || (w.kind === 'struct' && !layers.structure)) continue;
        const a = pt(w.from);
        if (!a) continue;
        const b = w.to ? pt(w.to) : null;
        let d;
        if (w.kind === 'ref') {
          if (!b) {
            svgEl.append(svg('path', { d: `M${a.x},${a.y} h-26`, class: 'w ref bad' }), Object.assign(svg('text', { x: a.x - 44, y: a.y + 4, class: 'wbadt' }), { textContent: '?' }));
            continue;
          }
          const bulge = Math.max(30, Math.abs(a.y - b.y) * 0.35 + 20);
          d = `M${a.x},${a.y} C${Math.min(a.x, b.x) - bulge},${a.y} ${Math.min(a.x, b.x) - bulge},${b.y} ${b.x},${b.y}`;
        } else {
          if (!b) continue;
          const dx = Math.max(40, (b.x - a.x) / 2);
          d = `M${a.x},${a.y} C${a.x + dx},${a.y} ${b.x - dx},${b.y} ${b.x},${b.y}`;
        }
        svgEl.append(svg('path', { d, class: `w ${w.kind}${w.bad ? ' bad' : ''}` }));
        if (w.kind === 'ref' && b) svgEl.append(svg('circle', { cx: b.x, cy: b.y, r: 3, class: 'wdot' }));
      }
    }
    requestAnimationFrame(drawWires);
  },
});
