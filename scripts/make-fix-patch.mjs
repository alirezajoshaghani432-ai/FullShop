// Generate a unified diff patch for the 3 backslash fixes in dist/views/admin/pages.js
import fs from 'node:fs';

const FILE = 'dist/views/admin/pages.js';
const lines = fs.readFileSync(FILE, 'utf8').split('\n');

// Current (fixed) line texts — 1-based line numbers: 1513, 1528, 3264
const fixes = [
  {
    n: 1513,
    cur: lines[1512],
    orig: null, // built below
    makeOrig: (s) => s
      .replace('placeholder="نسبت پورت‌ها&#10;استاندارد کابل&#10;توان مصرفی"', 'placeholder="نسبت پورت‌ها\\nاستاندارد کابل\\nتوان مصرفی"')
      .replace(".join('\\\\n')", ".join('\\n')"),
  },
  {
    n: 1528,
    cur: lines[1527],
    makeOrig: (s) => s.replace("split(/\\\\n+/)", "split(/\\n+/)"),
  },
  {
    n: 3264,
    cur: lines[3263],
    makeOrig: (s) => s.replace("split(/[\\\\s,;\\\\n]+/)", "split(/[\\s,;\\n]+/)"),
  },
];

const CTX = 2;
const out = ['--- a/' + FILE, '+++ b/' + FILE];

for (const f of fixes) {
  const orig = f.makeOrig(f.cur);
  if (orig === f.cur) { console.error('FIX ' + f.n + ' did not produce a difference!'); process.exit(1); }
  const start = f.n - 1; // 0-based index of changed line
  const ctxBefore = lines.slice(start - CTX, start);
  const ctxAfter = lines.slice(start + 1, start + 1 + CTX);
  out.push(`@@ -${f.n - CTX},${CTX * 2 + 1} +${f.n - CTX},${CTX * 2 + 1} @@`);
  for (const l of ctxBefore) out.push(' ' + l);
  out.push('-' + orig);
  out.push('+' + f.cur);
  for (const l of ctxAfter) out.push(' ' + l);
}

fs.writeFileSync('FIX-backslash-admin-pages.patch', out.join('\n') + '\n', 'utf8');
console.log('Patch written: FIX-backslash-admin-pages.patch (' + out.length + ' lines)');
