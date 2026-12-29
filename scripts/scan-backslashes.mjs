// Scan for single backslashes that a JS template literal would consume
// (i.e. NOT \\ , NOT \$ , NOT \` ). Review hits manually.
import fs from 'node:fs';
import path from 'node:path';

function walk(d) {
  return fs.readdirSync(d, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
}

for (const f of walk('dist').filter(f => f.endsWith('.js'))) {
  const src = fs.readFileSync(f, 'utf8');
  const lines = src.split('\n');
  const hits = [];
  lines.forEach((l, i) => {
    for (let j = 0; j < l.length; j++) {
      if (l[j] === '\\') {
        const nxt = l[j + 1];
        if (nxt === '\\' || nxt === '$' || nxt === '`') { j++; continue; }
        hits.push(`${i + 1}: ${l.trim().slice(0, 160)}`);
        break;
      }
    }
  });
  if (hits.length) {
    console.log(`== ${f} ==`);
    hits.forEach(h => console.log('  ' + h));
  }
}
