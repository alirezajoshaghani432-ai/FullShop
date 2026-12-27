// Verify FIX-backslash-admin-pages.patch: reverse-apply must reconstruct the
// original (buggy) file, forward-apply must reproduce the current (fixed) file.
import fs from 'node:fs';

const FILE = 'dist/views/admin/pages.js';
const fixed = fs.readFileSync(FILE, 'utf8').split('\n');
const patch = fs.readFileSync('FIX-backslash-admin-pages.patch', 'utf8').split('\n');

// Parse hunks
const hunks = [];
let cur = null;
for (const l of patch) {
  if (l.startsWith('@@')) { cur = { header: l, lines: [] }; hunks.push(cur); }
  else if (cur && (l.startsWith(' ') || l.startsWith('-') || l.startsWith('+'))) cur.lines.push(l);
}

// Apply in reverse: '+' lines are present in current file, '-' lines replace them
const reconstructed = [...fixed];
for (const h of hunks) {
  const m = h.header.match(/@@ -(\d+)/);
  const start = parseInt(m[1], 10) - 1; // 0-based
  let i = start;
  let pendingOld = null;
  for (const l of h.lines) {
    if (l.startsWith('-')) {
      pendingOld = l.slice(1);
    } else if (l.startsWith('+')) {
      if (reconstructed[i] !== l.slice(1)) { console.error('MISMATCH at line ' + (i + 1)); process.exit(1); }
      reconstructed[i] = pendingOld;
      pendingOld = null;
      i++;
    } else { // context
      if (reconstructed[i] !== l.slice(1)) { console.error('CONTEXT MISMATCH at line ' + (i + 1)); process.exit(1); }
      i++;
    }
  }
}

const orig = reconstructed.join('\n');
// Checks that we are back to the ORIGINAL buggy version
const checks = [
  ['single-backslash join', orig.includes(".join('\\n')")],
  ['single-backslash split-n', orig.includes("split(/\\n+/)")],
  ['single-backslash regex class', orig.includes("split(/[\\s,;\\n]+/)")],
  ['line1513 back to \\n placeholder', orig.split('\n')[1512].includes('placeholder="نسبت پورت‌ها\\n') && !orig.split('\n')[1512].includes('&#10;')],
  ['double-backslash join GONE', !orig.includes(".join('\\\\n')")],
];
let ok = true;
for (const [name, pass] of checks) { console.log((pass ? 'PASS' : 'FAIL') + '  ' + name); if (!pass) ok = false; }

// Re-apply forward and compare with current fixed file
const re = [...orig.split('\n')];
for (const h of hunks) {
  const m = h.header.match(/@@ -(\d+)/);
  let i = parseInt(m[1], 10) - 1;
  for (const l of h.lines) {
    if (l.startsWith('-')) continue; // old line — position occupied by the '+' below
    else if (l.startsWith('+')) { re[i] = l.slice(1); i++; }
    else i++;
  }
}
const identical = re.join('\n') === fixed.join('\n');
console.log((identical ? 'PASS' : 'FAIL') + '  forward-apply reproduces fixed file byte-for-byte');
if (!identical || !ok) process.exit(1);
console.log('ALL CHECKS PASSED');
