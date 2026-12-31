import { readFileSync, readdirSync } from 'node:fs';

const server = readFileSync('dist/server.js', 'utf8');
const files = [...readdirSync('dist/views/admin').map(f => 'dist/views/admin/' + f),
...readdirSync('dist/views/site').map(f => 'dist/views/site/' + f),
...readdirSync('dist/views/shared').map(f => 'dist/views/shared/' + f),
...readdirSync('dist/api').map(f => 'dist/api/' + f),
...readdirSync('dist/utils').map(f => 'dist/utils/' + f)];

console.log('== exported symbols never referenced in server.js ==');
for (const f of files) {
    const src = readFileSync(f, 'utf8');
    const exps = [];
    const re = /export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z0-9_$]+)/g;
    let m; while ((m = re.exec(src))) exps.push(m[1]);
    const re2 = /export\s*\{([^}]+)\}/g;
    while ((m = re2.exec(src))) m[1].split(',').forEach(s => { const n = s.split(' as ').pop().trim(); if (n) exps.push(n); });
    const unused = [...new Set(exps)].filter(n => !new RegExp('\\b' + n.replace(/\$/g, '\\$') + '\\b').test(server));
    if (unused.length) console.log(`${f}: ${unused.join(', ')}`);
}
