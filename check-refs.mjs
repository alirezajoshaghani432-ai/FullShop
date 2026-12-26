import { readFileSync, readdirSync } from 'node:fs';

const BASE = process.env.BASE || 'http://localhost:3000';
const serverSrc = readFileSync('dist/server.js', 'utf8');

// route table (path set, all methods) — reuse logic from check-api2
const prefixById = new Map();
const defaultIdOf = new Map();
{
    const imp = /import\s+(\w+)(?:\s*,\s*\{([^}]*)\})?\s+from\s+'\.\/api\/([\w-]+)\.js'/g;
    let m;
    while ((m = imp.exec(serverSrc))) {
        defaultIdOf.set(m[3], m[1]);
        for (const id of [m[1], ...(m[2] || '').split(',').map(s => s.trim()).filter(Boolean)]) prefixById.set(id, { file: m[3], prefixes: [] });
    }
    const rt = /app\.route\('([^']+)',\s*(\w+)\)/g;
    while ((m = rt.exec(serverSrc))) if (prefixById.has(m[2])) prefixById.get(m[2]).prefixes.push(m[1]);
}
const paths = new Set();
const add = (p) => { p = p.replace(/\/{2,}/g, '/'); if (p.length > 1) p = p.replace(/\/$/, ''); paths.add(p); };
{
    const re = /app\.(get|post|put|patch|delete|all|on)\(\s*'([^']+)'/g; let m;
    while ((m = re.exec(serverSrc))) add(m[2]);
}
for (const [file, defId] of defaultIdOf) {
    const info = { file, prefixes: prefixById.get(defId)?.prefixes || [] };
    const src = readFileSync(`dist/api/${file}.js`, 'utf8');
    const honoVars = []; const hv = /\b(\w+)\s*=\s*new Hono\(\)/g; let h;
    while ((h = hv.exec(src))) honoVars.push(h[1]);
    for (const vn of honoVars) {
        const own = prefixById.get(vn)?.prefixes || [];
        const prefixes = (own.length ? own : info.prefixes).length ? (own.length ? own : info.prefixes) : [''];
        const re = new RegExp(`\\b${vn}\\.(get|post|put|patch|delete|all|on)\\(\\s*'([^']+)'`, 'g');
        let m2;
        while ((m2 = re.exec(src))) for (const p of prefixes) add((p + m2[2]).replace(/\/{2,}/g, '/'));
    }
}
// normalize param paths for matching
const toRegex = (p) => new RegExp('^' + p.split('/').map(seg =>
    seg.includes(':') ? '[^/]+' : seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('/') + '$');
const regexes = [...paths].map(toRegex);
const matchPath = (p) => regexes.some(re => re.test(p));

// ---- 1. admin menu links vs routes ----
const layout = readFileSync('dist/views/admin/layout.js', 'utf8');
const linkRe = /link\('([^']+)'/g;
const menuLinks = new Set(); let m;
while ((m = linkRe.exec(layout))) menuLinks.add(m[1]);
console.log('== MENU LINKS ==');
for (const l of menuLinks) {
    const ok = paths.has(l) || matchPath(l);
    console.log(`${ok ? 'OK ' : 'MISSING'} ${l}`);
}

// ---- 2. API paths referenced in admin views vs route table ----
const viewFiles = readdirSync('dist/views/admin').map(f => 'dist/views/admin/' + f);
const refs = new Map();
for (const f of viewFiles) {
    const src = readFileSync(f, 'utf8');
    const re = /['"`](\/api\/[A-Za-z0-9_\-./:{}$]*)['"`]/g;
    let mm;
    while ((mm = re.exec(src))) {
        const p = mm[1].replace(/\$\{[^}]+\}/g, 'x').replace(/\+ *['"][^'"]*['"]/g, '');
        if (!refs.has(p)) refs.set(p, f);
    }
}
console.log('\n== VIEW API REFS WITHOUT MATCHING ROUTE ==');
if (process.env.DEBUG_MISSING === '1') {
    console.log('has /api/admin/reports2/export.csv in paths:', paths.has('/api/admin/reports2/export.csv'));
    console.log([...paths].filter(p => p.includes('reports2')));
}
let miss = 0;
for (const [p, f] of refs) {
    const clean = p.replace(/[?#].*$/, '');
    const asPrefix = clean.endsWith('/') ? clean + 'x' : null;
    const stripped = clean.replace(/\/$/, '');
    if (!matchPath(stripped) && !(asPrefix && matchPath(asPrefix))) { console.log(`MISSING ${p}  [${f}]`); miss++; }
}
if (!miss) console.log('none');
console.log(`\n(${refs.size} distinct api refs checked, ${menuLinks.size} menu links)`);
