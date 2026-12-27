import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const BASE = 'http://localhost:3000';
const serverSrc = readFileSync('dist/server.js', 'utf8');
const routes = [];
{ const re = /app\.get\(\s*'([^']+)'/g; let m; while ((m = re.exec(serverSrc))) if (m[1].startsWith('/admin')) routes.push(m[1]); }

const login = await (await fetch(`${BASE}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@netcorepro.ir', password: 'admin123' }),
})).json();
const token = login.data.token;

let bad = 0, checked = 0;
for (const r of [...new Set(routes)]) {
    const url = BASE + r.replace(/:ids/g, '1').replace(/:id/g, '1');
    const html = await (await fetch(url, { headers: { Cookie: `token=${token}` } })).text();
    const noComments = html.replace(/<!--[\s\S]*?-->/g, '');
    const scripts = [...noComments.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/gi)]
        .filter(m => !/\ssrc\s*=/i.test(m[1]) && !/type\s*=\s*["'](?!module["'])[^"']*["']/i.test(m[1]))
        .map(m => m[2]);
    for (const [i, s] of scripts.entries()) {
        checked++;
        try { new vm.Script(s, { filename: `${r}#${i}` }); }
        catch (e) { bad++; console.log(`SYNTAX ERROR in ${r} script#${i}: ${e.message}`); }
    }
}
console.log(`inline scripts checked: ${checked}, syntax errors: ${bad}`);
