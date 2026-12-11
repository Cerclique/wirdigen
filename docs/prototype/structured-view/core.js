// PROTOTYPE — throwaway. Shared plumbing for the structured-view variants:
// in-memory document model of examples/tracker, a YAML emitter that tracks which
// node owns each line, toy Diagnostics, and a field editor widget.
//
// Not how the real editor works: per "Can a JS YAML document model keep comments
// and layout through structured edits?" the real editor keeps the YAML text as the
// state and patches it. Here the YAML is regenerated from the model, which is
// enough to judge how the structured view looks and behaves.

const BUILTIN = {
  uint8: 8, int8: 8, uint16: 16, int16: 16, uint24: 24, uint32: 32, int32: 32,
  uint64: 64, int64: 64, float32: 32, float64: 64, bool: 8, string: null, bytes: null,
};
const INTS = ['uint8', 'int8', 'uint16', 'int16', 'uint24', 'uint32', 'int32', 'uint64', 'int64'];

let NID = 0;
const nid = () => 'n' + (++NID);
const F = (o) => ((o.id = nid()), o);
const C = (key, fields) => ({ id: nid(), key, fields });

function makeDoc() {
  return {
    id: 'proto',
    name: 'tracker',
    title: 'Asset Tracker',
    ports: '47300',
    info: 'Asset {asset}',
    fields: [
      F({ name: 'magic', type: 'uint16', display: 'hex', hidden: true, expect: '0x4154' }),
      F({ name: 'version', type: 'uint8', expect: '1' }),
      F({ name: 'flags', type: 'uint8', display: 'hex', bits: [F({ name: 'on_trip', width: 1 }), F({ padding: 7 })] }),
      F({ name: 'asset', type: 'uint16', description: 'Identifier of the tracked container' }),
      F({ name: 'trip', type: 'uint32', if: 'flags.on_trip', description: 'Present while on a trip' }),
      F({ name: 'records', type: 'Record', repeat: 'to_end' }),
    ],
    types: [
      {
        id: nid(), name: 'Record', fields: [
          F({ name: 'tag', type: 'uint8', values: 'Tag' }),
          F({ name: 'length', type: 'uint8', hidden: true }),
          F({
            name: 'value', switch: 'tag', cases: [
              C('1', [
                F({ name: 'latitude', type: 'int32', description: 'Millionths of a degree' }),
                F({ name: 'longitude', type: 'int32', description: 'Millionths of a degree' }),
              ]),
              C('2', [F({ name: 'heading', type: 'uint16', unit: '[degree, degrees]', expect: '0-359' })]),
              C('3', [F({ name: 'note', type: 'string', size: 'length' })]),
              C('4', [F({ name: 'manifest', type: 'bytes', size: 'length', dissector: 'json' })]),
              C('default', [F({ name: 'data', type: 'bytes', size: 'length' })]),
            ],
          }),
          F({ padding: '(4 - (length + 2) % 4) % 4' }),
        ],
      },
    ],
    enums: [
      { id: nid(), name: 'Tag', values: [['1', 'Position'], ['2', 'Heading'], ['3', 'Note'], ['4', 'Manifest']] },
    ],
  };
}

// ---------------------------------------------------------------- state

let D = makeDoc();
const S = {
  sel: null,
  variant: new URLSearchParams(location.search).get('variant') || 'A',
  yaml: new URLSearchParams(location.search).get('yaml') || 'side',
  tab: 'structured',
  ui: { collapsed: {}, activeCase: {}, pos: {}, layers: { structure: true, refs: true, enums: true } },
};
let IDX = new Map();
let DIAGS = [];
const VARIANTS = [];

// ---------------------------------------------------------------- DOM helper

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (['value', 'checked', 'draggable', 'tabIndex'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}
function svg(tag, attrs) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
  return el;
}

// ---------------------------------------------------------------- model queries

const isPadding = (n) => n && 'padding' in n;
const isCase = (n) => n && 'key' in n && Array.isArray(n.fields) && !('name' in n);
const isTypeRef = (n) => n && n.type && !(n.type in BUILTIN);
const labelOf = (n) => n.label || (n.name ? n.name[0].toUpperCase() + n.name.slice(1).replace(/_/g, ' ') : 'Padding');

function kindOf(n) {
  const e = IDX.get(n.id) || {};
  if (n.id === 'proto') return 'protocol';
  if (e.isType) return 'type';
  if (e.isEnum) return 'enum';
  if (e.isCase) return 'case';
  if (e.isBit) return isPadding(n) ? 'bitpad' : 'bit';
  if (isPadding(n)) return 'padding';
  if (n.cases) return 'switch';
  if (n.bits) return 'bitfield';
  if (n.fields) return 'struct';
  if (isTypeRef(n)) return 'typeref';
  return 'scalar';
}

function typeLabel(n) {
  const k = kindOf(n);
  let t = k === 'switch' ? `switch ${n.switch || '?'}` : k === 'struct' ? 'structure' : n.type || '?';
  if (n.repeat === 'to_end') t += ' ×…end';
  else if (n.count) t += ` ×${n.count}`;
  return t;
}

function walkList(list, parent, path, cb, extra = {}) {
  list.forEach((n, i) => {
    const p = [...path, isPadding(n) ? 'padding' : n.name];
    cb(n, { list, index: i, parent, path: p, ...extra });
    if (n.bits) n.bits.forEach((b, j) => cb(b, { list: n.bits, index: j, parent: n, path: [...p, isPadding(b) ? 'padding' : b.name], isBit: true, ...extra }));
    if (n.fields) walkList(n.fields, n, p, cb, extra);
    if (n.cases) n.cases.forEach((c, j) => {
      const cp = [...p, c.key === 'default' ? 'default' : `case ${c.key}`];
      cb(c, { list: n.cases, index: j, parent: n, path: cp, isCase: true, ...extra });
      walkList(c.fields, c, cp, cb, extra);
    });
  });
}

function buildIndex() {
  IDX = new Map();
  IDX.set('proto', { node: D, path: [D.name] });
  walkList(D.fields, D, [D.name], (n, e) => IDX.set(n.id, { node: n, ...e }));
  D.types.forEach((t, i) => {
    IDX.set(t.id, { node: t, list: D.types, index: i, path: ['types', t.name], isType: true });
    walkList(t.fields, t, ['types', t.name], (n, e) => IDX.set(n.id, { node: n, ...e }), { inType: t.name });
  });
  D.enums.forEach((e, i) => IDX.set(e.id, { node: e, list: D.enums, index: i, path: ['enums', e.name], isEnum: true }));
}

const node = (id) => IDX.get(id)?.node;

// Filter name, per spec §5.2: protocol + chain of Field names; Type names and cases add nothing.
function filterName(id, viaType) {
  const e = IDX.get(id);
  if (!e || isPadding(e.node)) return null;
  const names = e.path.filter((p) => !p.startsWith('case ') && p !== 'default' && p !== 'padding');
  if (e.inType) {
    const use = viaType || 'records';
    return `${D.name}.${use}.${names.slice(2).join('.')}`;
  }
  return names.join('.');
}

// ---------------------------------------------------------------- diagnostics (toy, but the real names)

const NAME_RE = /^[a-z][a-z0-9_]*$/;
function refsOf(expr) {
  return (String(expr).match(/[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*/g) || [])
    .filter((r) => !['and', 'or', 'not', 'true', 'false'].includes(r) && !r.startsWith('_'));
}
const isLiteral = (v) => /^\s*(\d+|0x[0-9a-f]+)\s*$/i.test(String(v));

function diagnose() {
  const out = [];
  const add = (sev, code, id, key, msg) => out.push({ sev, code, id, key, msg });
  const typeNames = new Set(D.types.map((t) => t.name));
  const enumNames = new Set(D.enums.map((e) => e.name));
  const usedT = new Set(), usedE = new Set();

  function checkRef(n, key, expr, scope, list) {
    for (const r of refsOf(expr)) {
      const [head, sub] = r.split('.');
      const hit = [...scope].reverse().find((s) => s.name === head);
      if (!hit) {
        const later = list.some((m) => m.name === head);
        add('error', later ? 'forward-reference' : 'unknown-field', n.id, key,
          later ? `\`${head}\` is read after this Field` : `\`${head}\` names no Field in scope`);
      } else if (sub) {
        if (!hit.bits?.some((b) => b.name === sub)) add('error', 'unknown-field', n.id, key, `\`${head}\` has no sub-Field \`${sub}\``);
      } else if (hit.fields || hit.cases || hit.bits && false || ['string', 'bytes'].includes(hit.type) || isTypeRef(hit)) {
        add('error', 'non-numeric-reference', n.id, key, `\`${head}\` is not an integer`);
      }
    }
  }

  function checkList(list, outer) {
    const scope = [...outer];
    const names = new Set();
    let endAt = null;
    for (const n of list) {
      if (endAt) add('warning', 'unreachable-field', n.id, null, `Never read: \`${endAt}\` already reads to the end of the message`);
      if (isPadding(n)) {
        if (!isLiteral(n.padding)) checkRef(n, 'padding', n.padding, scope, list);
        continue;
      }
      if (!NAME_RE.test(n.name || '')) add('error', 'invalid-field-name', n.id, 'name', `\`${n.name}\` is not a Field name: use lower snake_case`);
      else if (names.has(n.name)) add('error', 'duplicate-field', n.id, 'name', `Another Field here is already named \`${n.name}\``);
      names.add(n.name);
      if (!n.cases && !n.fields) {
        if (!n.type) add('error', 'missing-field-kind', n.id, 'type', 'This Field has no type');
        else if (!(n.type in BUILTIN)) {
          if (typeNames.has(n.type)) usedT.add(n.type);
          else add('error', 'unknown-type', n.id, 'type', `No Type is named \`${n.type}\``);
        }
      }
      if (['string', 'bytes'].includes(n.type) && !n.size && !n.prefix && !n.terminator)
        add('error', 'missing-length', n.id, 'size', `A \`${n.type}\` Field needs a size`);
      if (n.values) {
        if (enumNames.has(n.values)) usedE.add(n.values);
        else add('error', 'unknown-enum', n.id, 'values', `No Enum is named \`${n.values}\``);
      }
      for (const k of ['if', 'size', 'count']) {
        if (n[k] == null || isLiteral(n[k]) || n[k] === '_remaining') continue;
        checkRef(n, k, n[k], scope, list);
      }
      if (n.cases) {
        if (!n.switch) add('error', 'missing-switch', n.id, 'switch', 'A switch needs an Expression to switch on');
        else checkRef(n, 'switch', n.switch, scope, list);
        const keys = new Set();
        n.cases.forEach((c) => {
          if (keys.has(c.key)) add('error', 'overlapping-cases', c.id, 'key', `Case \`${c.key}\` appears twice`);
          keys.add(c.key);
          checkList(c.fields, scope);
        });
      }
      if (n.bits) {
        const total = BUILTIN[n.type];
        if (!INTS.includes(n.type) || n.type.startsWith('int')) add('error', 'invalid-bits', n.id, 'type', '`bits:` needs a fixed-size unsigned integer');
        const sum = n.bits.reduce((a, b) => a + Number(b.width ?? b.padding ?? 0), 0);
        if (total && sum !== total) add('error', 'mismatched-bit-widths', n.id, 'bits', `Bit widths add up to ${sum}, but \`${n.type}\` holds ${total}`);
        for (const b of n.bits) {
          if (!isPadding(b) && !NAME_RE.test(b.name || '')) add('error', 'invalid-field-name', b.id, 'name', `\`${b.name}\` is not a Field name`);
          if (Number(b.width ?? b.padding) < 1) add('error', 'invalid-bit-width', b.id, isPadding(b) ? 'padding' : 'width', 'A bit width must be at least 1');
        }
      }
      if (n.fields) checkList(n.fields, scope);
      scope.push(n);
      if (n.repeat === 'to_end' || n.size === '_remaining') endAt = n.name;
    }
  }

  checkList(D.fields, []);
  D.types.forEach((t) => {
    if (!/^[A-Z][A-Za-z0-9]*$/.test(t.name)) add('error', 'invalid-type-name', t.id, 'name', 'A Type name is UpperCamelCase');
    checkList(t.fields, []);
  });
  D.types.forEach((t) => { if (!usedT.has(t.name)) add('warning', 'unused-type', t.id, null, `Type \`${t.name}\` is never used`); });
  D.enums.forEach((e) => {
    if (!usedE.has(e.name)) add('warning', 'unused-enum', e.id, null, `Enum \`${e.name}\` is never used`);
    const seen = new Set();
    e.values.forEach(([k]) => { if (seen.has(k)) add('error', 'overlapping-values', e.id, 'values', `Value ${k} is mapped twice`); seen.add(k); });
  });
  if (!/^[a-z][a-z0-9_]*$/.test(D.name)) add('error', 'invalid-protocol-name', 'proto', 'name', 'A protocol name is lower snake_case');
  return out;
}

const diagsFor = (id, key) => DIAGS.filter((d) => d.id === id && (key === undefined || d.key === key));
// ---------------------------------------------------------------- quick fixes
// Most Diagnostics have an obvious repair; offering it as a button is a cross-cutting idea
// that every variant can use (forms, popovers, the command bar).

const snake = (x) => String(x).replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase().replace(/^(\d)/, 'f_$1') || 'field';
function lev(a, b) {
  const m = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) m[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return m[a.length][b.length];
}
function fixesFor(d) {
  const n = node(d.id), e = IDX.get(d.id), fx = [];
  if (!n) return fx;
  const bad = d.msg.match(/`([^`]+)`/)?.[1];
  switch (d.code) {
    case 'invalid-field-name': fx.push({ label: `Rename to ${snake(n.name)}`, apply: () => { n.name = snake(n.name); } }); break;
    case 'mismatched-bit-widths': {
      const total = BUILTIN[n.type], sum = n.bits.reduce((a, b) => a + Number(b.width ?? b.padding ?? 0), 0), diff = total - sum;
      const pad = [...n.bits].reverse().find(isPadding);
      if (pad && Number(pad.padding) + diff >= 1) fx.push({ label: `Set the padding to ${Number(pad.padding) + diff} bits`, apply: () => { pad.padding = Number(pad.padding) + diff; } });
      else if (diff > 0) fx.push({ label: `Add ${diff} padding bits`, apply: () => n.bits.push(F({ padding: diff })) });
      const fits = INTS.find((t) => t.startsWith('u') && BUILTIN[t] === sum);
      if (fits) fx.push({ label: `Make it a ${fits}`, apply: () => { n.type = fits; } });
      break;
    }
    case 'unknown-field': {
      const head = bad?.split('.')[0];
      const names = [...new Set([...IDX.values()].map((x) => x.node.name).filter(Boolean))];
      const best = names.map((x) => [x, lev(head || '', x)]).sort((a, b) => a[1] - b[1])[0];
      if (head && best && best[1] <= 2) fx.push({ label: `Change \`${head}\` to \`${best[0]}\``, apply: () => { n[d.key] = String(n[d.key]).replace(new RegExp(`\\b${head}\\b`), best[0]); } });
      if (d.key) fx.push({ label: `Clear ${d.key}`, apply: () => { delete n[d.key]; } });
      break;
    }
    case 'forward-reference': {
      const target = e.list.find((m) => m.name === bad);
      // only offer the move when it can work: the target is a plain integer that does not read to the end
      if (target && INTS.includes(target.type) && !target.repeat && !target.count) fx.push({ label: `Move \`${n.name}\` after \`${bad}\``, apply: () => { e.list.splice(e.list.indexOf(n), 1); e.list.splice(e.list.indexOf(target) + 1, 0, n); } });
      fx.push({ label: `Clear ${d.key}`, apply: () => { delete n[d.key]; } });
      break;
    }
    case 'unreachable-field': {
      const end = e.list.findIndex((m) => m.repeat === 'to_end' || m.size === '_remaining');
      if (end >= 0) fx.push({ label: `Move it before \`${e.list[end].name}\``, apply: () => { e.list.splice(e.list.indexOf(n), 1); e.list.splice(end, 0, n); } });
      break;
    }
    case 'missing-length': fx.push({ label: 'Read to the end (size: _remaining)', apply: () => { n.size = '_remaining'; } }); break;
    case 'unused-type': case 'unused-enum': {
      const l = d.code === 'unused-type' ? D.types : D.enums;
      fx.push({ label: 'Delete it', apply: () => l.splice(l.indexOf(n), 1) });
      break;
    }
  }
  return fx.map((f) => ({ ...f, run: () => { f.apply(); rerender(); } }));
}
const dmsgEl = (d) => h('div', { class: 'dmsg ' + d.sev }, h('b', {}, d.code), ' ', d.msg,
  fixesFor(d).map((f) => h('button', { class: 'fixbtn', onclick: (ev) => { ev.stopPropagation(); f.run(); } }, '⚡ ', f.label)));

function worstIn(id) {
  // worst Diagnostic on this node or anything under it
  const under = (did) => {
    let cur = did, e = IDX.get(cur);
    while (e) {
      if (cur === id) return true;
      if (!e.parent) return false;
      cur = e.parent.id; e = IDX.get(cur);
    }
    return false;
  };
  const ds = DIAGS.filter((d) => under(d.id));
  return ds.some((d) => d.sev === 'error') ? 'error' : ds.length ? 'warning' : null;
}
function diagBadge(id, deep) {
  const own = diagsFor(id);
  const sev = own.some((d) => d.sev === 'error') ? 'error' : own.length ? 'warning' : deep ? worstIn(id) : null;
  if (!sev) return null;
  return h('span', { class: 'dbadge ' + sev, title: own.map((d) => `${d.code}: ${d.msg}`).join('\n') || 'Something inside has a Diagnostic' }, sev === 'error' ? '✕' : '!');
}

// ---------------------------------------------------------------- YAML emitter (line → owning node ids)

const KEYS = ['name', 'type', 'switch', 'display', 'values', 'size', 'prefix', 'count', 'repeat', 'if', 'hidden', 'unit', 'expect', 'dissector', 'label', 'description', 'width'];
function sc(v) {
  if (v === true) return 'true';
  const s = String(v);
  if (/^[A-Za-z0-9_.]+$/.test(s) || /^\[.*\]$/.test(s) || /^0x[0-9a-f]+$/i.test(s)) return s;
  return JSON.stringify(s);
}
const pairs = (n) => KEYS.filter((k) => n[k] != null && n[k] !== '').map((k) => `${k}: ${sc(n[k])}`);

function emitYaml() {
  const L = [];
  const line = (text, ids = [], cls) => L.push({ text, ids, cls });
  [
    '# Asset Tracker, an invented protocol: the book\'s tagged records example.',
    '#',
    '# (the real editor keeps every comment: this prototype regenerates the YAML)',
  ].forEach((t) => line(t, [], 'comment'));
  line(`name: ${D.name}`, ['proto']);
  line(`title: ${D.title}`, ['proto']);
  line('registration:', ['proto']);
  line('  ports:', ['proto']);
  line(`    udp: [${D.ports}]`, ['proto']);
  line(`info: ${JSON.stringify(D.info)}`, ['proto']);
  line('fields:');
  emitList(D.fields, 2, []);
  if (D.types.length) line('types:');
  D.types.forEach((t) => { line(`  ${t.name}:`, [t.id]); line('    fields:', [t.id]); emitList(t.fields, 6, [t.id]); });
  if (D.enums.length) line('enums:');
  D.enums.forEach((e) => { line(`  ${e.name}:`, [e.id]); e.values.forEach(([k, v]) => line(`    ${k}: ${v}`, [e.id])); });

  function emitList(list, indent, anc) {
    const ind = ' '.repeat(indent);
    for (const n of list) {
      const ids = [...anc, n.id];
      if (isPadding(n)) { line(`${ind}- { padding: ${sc(n.padding)} }`, ids); continue; }
      if (!n.bits && !n.cases && !n.fields) { line(`${ind}- { ${pairs(n).join(', ')} }`, ids); continue; }
      const ps = pairs(n);
      line(`${ind}- ${ps[0]}`, ids);
      ps.slice(1).forEach((p) => line(`${ind}  ${p}`, ids));
      if (n.bits) {
        line(`${ind}  bits:`, ids);
        n.bits.forEach((b) => line(`${ind}    - { ${isPadding(b) ? `padding: ${sc(b.padding)}` : pairs(b).join(', ')} }`, [...ids, b.id]));
      }
      if (n.fields) { line(`${ind}  fields:`, ids); emitList(n.fields, indent + 4, ids); }
      if (n.cases) {
        line(`${ind}  cases:`, ids);
        n.cases.filter((c) => c.key !== 'default').forEach((c) => { line(`${ind}    ${c.key}:`, [...ids, c.id]); emitList(c.fields, indent + 6, [...ids, c.id]); });
        const d = n.cases.find((c) => c.key === 'default');
        if (d) { line(`${ind}  default:`, [...ids, d.id]); emitList(d.fields, indent + 4, [...ids, d.id]); }
      }
    }
  }
  return L;
}

// ---------------------------------------------------------------- mutations

function select(id) { S.sel = id; rerender(); }
function set(n, key, val) {
  if (val === '' || val === false || val == null) delete n[key];
  else n[key] = val;
  rerender();
}
function uniqueName(list, base) {
  let name = base, i = 2;
  while (list.some((n) => n.name === name)) name = `${base}_${i++}`;
  return name;
}
const TEMPLATES = {
  uint8: () => F({ name: 'field', type: 'uint8' }),
  uint16: () => F({ name: 'field', type: 'uint16' }),
  uint32: () => F({ name: 'field', type: 'uint32' }),
  int32: () => F({ name: 'field', type: 'int32' }),
  float32: () => F({ name: 'field', type: 'float32' }),
  string: () => F({ name: 'text', type: 'string', size: '1' }),
  bytes: () => F({ name: 'data', type: 'bytes', size: '_remaining' }),
  padding: () => F({ padding: 1 }),
  bitfield: () => F({ name: 'flags', type: 'uint8', display: 'hex', bits: [F({ name: 'bit', width: 1 }), F({ padding: 7 })] }),
  switch: () => F({ name: 'body', switch: '', cases: [C('1', []), C('default', [])] }),
  struct: () => F({ name: 'group', fields: [] }),
  Record: () => F({ name: 'record', type: 'Record' }),
};
function insert(list, index, n) {
  if (n.name) n.name = uniqueName(list, n.name);
  list.splice(index, 0, n);
  S.sel = n.id;
  rerender();
}
function insertTemplate(tpl, list, index) { insert(list, index, TEMPLATES[tpl]()); }
function contains(n, list) {
  if (n.fields === list || n.bits === list) return true;
  return [...(n.fields || []), ...(n.cases || []).flatMap((c) => [c, ...c.fields])].some((m) => m.fields === list || contains(m, list));
}
function move(id, list, index) {
  const e = IDX.get(id);
  if (!e || !e.list || e.list === D.types || e.list === D.enums) return;
  if (contains(e.node, list)) return;
  if (e.isBit !== (list.some((x) => IDX.get(x.id)?.isBit) || false) && list.length) return;
  let at = index;
  if (e.list === list && e.index < index) at--;
  e.list.splice(e.index, 1);
  list.splice(at, 0, e.node);
  rerender();
}
function remove(id) {
  const e = IDX.get(id);
  if (!e || !e.list) return;
  e.list.splice(e.list.indexOf(e.node), 1);
  if (S.sel === id) S.sel = null;
  rerender();
}

// ---------------------------------------------------------------- the field editor widget
// Shared by every variant: what changes between variants is where it appears and how
// it is opened, not which settings a Field has.

function fieldEditor(n, opts = {}) {
  if (!n) return h('div', { class: 'fe empty' }, opts.empty || 'Select something to edit it.');
  const k = kindOf(n);
  const fk = (key) => `${n.id}:${key}`;
  const text = (key, o = {}) => h('input', {
    class: 'in' + (o.mono ? ' mono' : '') + (diagsFor(n.id, key).length ? ' bad' : ''),
    value: n[key] ?? '', placeholder: o.ph || '', 'data-fk': fk(key), list: o.list,
    onchange: (ev) => set(n, key, ev.target.value),
  });
  const pick = (key, options) => h('select', {
    class: 'in' + (diagsFor(n.id, key).length ? ' bad' : ''), 'data-fk': fk(key),
    onchange: (ev) => set(n, key, ev.target.value),
  }, options.map((o) => h('option', { value: o, selected: (n[key] ?? '') === o ? true : null }, o || '—')));
  const check = (key) => h('input', { type: 'checkbox', checked: !!n[key], 'data-fk': fk(key), onchange: (ev) => set(n, key, ev.target.checked) });
  const row = (label, key, input, hint) => h('div', { class: 'frow' },
    h('label', {}, label), h('div', { class: 'fcell' }, input,
      hint && h('div', { class: 'hint' }, hint),
      diagsFor(n.id, key).map((d) => dmsgEl(d))));
  const typeOpts = [...Object.keys(BUILTIN), ...D.types.map((t) => t.name)];
  const enumOpts = ['', ...D.enums.map((e) => e.name)];
  const rows = [];

  if (k === 'protocol') {
    rows.push(row('Name', 'name', text('name')), row('Title', 'title', text('title')),
      row('UDP ports', 'ports', text('ports')), row('Info column', 'info', text('info', { mono: true }), 'Info Template: {field} inserts a value'));
  } else if (k === 'type') {
    rows.push(row('Type name', 'name', text('name')), h('div', { class: 'hint' }, `${n.fields.length} Fields. Used by: `,
      [...IDX.values()].filter((e) => e.node.type === n.name).map((e) => h('a', { href: '#', onclick: (ev) => { ev.preventDefault(); select(e.node.id); } }, e.path.join('.'), ' '))));
  } else if (k === 'enum') {
    rows.push(row('Enum name', 'name', text('name')));
    rows.push(h('div', { class: 'enumrows' }, n.values.map((pair, i) => h('div', { class: 'erow' },
      h('input', { class: 'in mono small', value: pair[0], onchange: (ev) => { pair[0] = ev.target.value; rerender(); } }),
      h('span', {}, '→'),
      h('input', { class: 'in', value: pair[1], onchange: (ev) => { pair[1] = ev.target.value; rerender(); } }),
      h('button', { class: 'x', title: 'Remove', onclick: () => { n.values.splice(i, 1); rerender(); } }, '×'))),
    h('button', { class: 'add', onclick: () => { n.values.push([String(n.values.length + 1), 'Value']); rerender(); } }, '+ value')));
  } else if (k === 'case') {
    rows.push(row('Case value', 'key', text('key', { mono: true, ph: 'default, 3, 5-9' }), 'A value or range of the switch Expression, or default'));
  } else if (k === 'padding' || k === 'bitpad') {
    rows.push(row(k === 'bitpad' ? 'Padding bits' : 'Padding bytes', 'padding', text('padding', { mono: true }), 'A number, or an Expression'));
  } else if (k === 'bit') {
    rows.push(row('Name', 'name', text('name')), row('Width (bits)', 'width', text('width', { mono: true })),
      row('Values', 'values', pick('values', enumOpts)), row('Label', 'label', text('label', { ph: labelOf(n) })),
      row('Description', 'description', text('description')));
  } else {
    rows.push(row('Name', 'name', text('name')));
    if (k === 'switch') rows.push(row('Switch on', 'switch', text('switch', { mono: true, ph: 'tag' }), 'Expression; each case below is a value of it'));
    else if (k !== 'struct') rows.push(row('Type', 'type', pick('type', typeOpts)));
    const isInt = INTS.includes(n.type);
    if (isInt) rows.push(row('Display', 'display', pick('display', ['', 'dec', 'hex', 'oct', 'bin', 'dec_hex', 'hex_dec'])),
      row('Values', 'values', pick('values', enumOpts), 'Enum giving names to values'));
    if (['string', 'bytes'].includes(n.type)) rows.push(row('Size', 'size', text('size', { mono: true, ph: 'length, 4, _remaining' }), 'Bytes: a number or an Expression'));
    if (n.type === 'bytes') rows.push(row('Hand off to', 'dissector', text('dissector', { ph: 'json' })));
    rows.push(row('Present if', 'if', text('if', { mono: true, ph: 'always' }), 'Expression; leave empty for always'));
    rows.push(row('Repeat', 'repeat', pick('repeat', ['', 'to_end'])), row('Count', 'count', text('count', { mono: true, ph: 'not an array' })));
    if (isInt || n.type?.startsWith('float')) rows.push(row('Unit', 'unit', text('unit', { ph: 'byte or [byte, bytes]' })), row('Expect', 'expect', text('expect', { mono: true, ph: '1, 0-359' })));
    rows.push(row('Hidden', 'hidden', check('hidden')), row('Label', 'label', text('label', { ph: labelOf(n) })), row('Description', 'description', text('description')));
    if (n.bits) rows.push(row('Bits', 'bits', h('div', { class: 'hint' }, n.bits.map((b) => isPadding(b) ? `·${b.padding}` : `${b.name}:${b.width}`).join('  '))));
  }
  const other = diagsFor(n.id).filter((d) => !d.key);
  return h('div', { class: 'fe' + (opts.compact ? ' compact' : '') },
    !opts.noTitle && h('div', { class: 'fetitle' }, h('span', { class: 'kind' }, k), ' ', n.name || n.key || ''),
    other.map((d) => dmsgEl(d)),
    rows,
    n.id !== 'proto' && !IDX.get(n.id)?.isType && !IDX.get(n.id)?.isEnum && h('div', { class: 'feactions' },
      h('button', { class: 'danger', onclick: () => remove(n.id) }, 'Delete')));
}

// ---------------------------------------------------------------- app shell

function renderYaml(el) {
  const lines = emitYaml();
  const firstLineOf = new Map();
  lines.forEach((l, i) => { const own = l.ids[l.ids.length - 1]; if (own && !firstLineOf.has(own)) firstLineOf.set(own, i); });
  const markAt = new Map();
  DIAGS.forEach((d) => { const i = firstLineOf.get(d.id); if (i != null) (markAt.get(i) || markAt.set(i, []).get(i)).push(d); });
  const code = h('div', { class: 'ycode' }, lines.map((l, i) => {
    const marks = markAt.get(i) || [];
    const sev = marks.some((d) => d.sev === 'error') ? 'error' : marks.length ? 'warning' : '';
    return h('div', {
      class: 'yl' + (S.sel && l.ids.includes(S.sel) ? ' hl' : '') + (l.cls ? ' ' + l.cls : '') + (sev ? ' ' + sev : ''),
      onclick: () => l.ids.length && select(l.ids[l.ids.length - 1]),
      title: marks.map((d) => `${d.code}: ${d.msg}`).join('\n') || null,
    }, h('span', { class: 'ln' }, sev ? (sev === 'error' ? '✕' : '!') : i + 1), h('span', { class: 'yt' }, l.text || ' '));
  }));
  el.replaceChildren(
    h('div', { class: 'ytitle' }, 'tracker.wirdigen.yaml', h('span', { class: 'muted' }, ' — YAML view (read-only in this prototype; click a line to select)')),
    code,
    h('div', { class: 'problems' },
      h('div', { class: 'ptitle' }, `Problems (${DIAGS.length})`),
      DIAGS.length === 0 && h('div', { class: 'muted' }, 'No Diagnostics. Try “Break it”.'),
      DIAGS.map((d) => h('div', { class: 'prob ' + d.sev, onclick: () => select(d.id) },
        h('b', {}, d.sev === 'error' ? '✕ ' : '! ', d.code), ' ', d.msg, h('span', { class: 'muted' }, '  ', IDX.get(d.id)?.path.join(' › ')),
        fixesFor(d).slice(0, 1).map((f) => h('button', { class: 'fixbtn', onclick: (ev) => { ev.stopPropagation(); f.run(); } }, '⚡ ', f.label)))))
  );
  const hl = code.querySelector('.hl');
  if (hl) hl.scrollIntoView({ block: 'nearest' });
}

function rerender() {
  const fk = document.activeElement?.dataset?.fk;
  buildIndex();
  DIAGS = diagnose();
  const errs = DIAGS.filter((d) => d.sev === 'error').length, warns = DIAGS.length - errs;
  document.body.dataset.yaml = S.yaml;
  document.body.dataset.tab = S.tab;
  const v = VARIANTS.find((x) => x.key === S.variant) || VARIANTS[0];
  document.getElementById('status').replaceChildren(
    h('span', { class: errs ? 'cnt error' : 'cnt ok' }, `✕ ${errs}`), h('span', { class: warns ? 'cnt warning' : 'cnt ok' }, `! ${warns}`),
    h('span', { class: 'muted' }, errs ? ' no Dissector until errors are fixed' : ' ready to generate'));
  const st = document.getElementById('structured');
  st.className = 'pane variant-' + v.key;
  const scroll = st.scrollTop;
  v.render(st);
  st.scrollTop = scroll;
  renderYaml(document.getElementById('yaml'));
  renderSwitcher();
  if (fk) document.querySelector(`[data-fk="${CSS.escape(fk)}"]`)?.focus();
}

function setVariant(key) {
  S.variant = key;
  const u = new URL(location); u.searchParams.set('variant', key); history.replaceState(null, '', u);
  rerender();
}
function setYaml(mode) {
  S.yaml = mode;
  const u = new URL(location); u.searchParams.set('yaml', mode); history.replaceState(null, '', u);
  rerender();
}

function renderSwitcher() {
  const i = Math.max(0, VARIANTS.findIndex((x) => x.key === S.variant));
  const v = VARIANTS[i];
  const go = (d) => setVariant(VARIANTS[(i + d + VARIANTS.length) % VARIANTS.length].key);
  document.getElementById('switcher').replaceChildren(...[
    h('button', { onclick: () => go(-1), title: 'Previous variant (←)' }, '◀'),
    h('span', { class: 'vlabel' }, `${v.key} · ${v.name}`),
    h('button', { onclick: () => go(1), title: 'Next variant (→)' }, '▶'),
    h('span', { class: 'sep' }),
    h('span', { class: 'muted' }, 'YAML'),
    ['side', 'tab', 'drawer'].map((m) => h('button', { class: S.yaml === m ? 'on' : '', onclick: () => setYaml(m) }, m)),
    h('span', { class: 'sep' }),
    h('button', { onclick: breakIt, title: 'Introduce a few mistakes to see Diagnostics' }, 'Break it'),
    h('button', { onclick: () => { D = makeDoc(); S.sel = null; rerender(); } }, 'Reset')].flat());
}

function breakIt() {
  buildIndex();
  const find = (name) => [...IDX.values()].find((e) => e.node.name === name)?.node;
  find('on_trip').width = 2;                 // mismatched-bit-widths on flags
  find('note').size = 'lenght';              // unknown-field
  find('trip').if = 'records';               // forward-reference
  D.fields.push(F({ name: 'Checksum', type: 'uint16' })); // invalid name + unreachable-field
  rerender();
}

document.addEventListener('keydown', (ev) => {
  const t = ev.target;
  if (t.closest && t.closest('input, textarea, select, [contenteditable]')) return;
  const i = VARIANTS.findIndex((x) => x.key === S.variant);
  if (ev.key === 'ArrowLeft' && !ev.altKey) setVariant(VARIANTS[(i - 1 + VARIANTS.length) % VARIANTS.length].key);
  if (ev.key === 'ArrowRight' && !ev.altKey) setVariant(VARIANTS[(i + 1) % VARIANTS.length].key);
});
