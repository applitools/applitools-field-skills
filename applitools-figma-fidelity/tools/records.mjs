#!/usr/bin/env node
// Run-record bookkeeping, so the model does not hand-write it.
//
//   records.mjs <dir> <cmd> ...      <dir> = the run-records folder (e.g. logs/reconcile)
//
//   undo     <ts> <N> <file...>      save the CURRENT content of each file to <ts>-undo/r<N>/<path> (before editing)
//   diff     <ts> <N> [rejected]     write <ts>/r<N>.diff (diff -U0 of the undo copy against the file now)
//   restore  <ts> <N> <file...>      copy the round's undo files back, after checking the file is unchanged since
//                                    the diff was written (prints MISMATCH and does nothing otherwise)
//   batch    <ts> <key> <id> [acct]  record a batch id in <ts>/batches.json (key: before, r1, ref1, final, ...)
//   rehash   <ts> <scope globs,...>  write <ts>/pre-run-hashes.txt and print any difference from start-hashes.txt
//   final    <ts> <file...>          copy the files to <ts>/final-copy/<path> and write final-hashes.txt
//   settings <ts> <line>             write <dir>/<ts>-settings.txt and print the line
//
// Never commits, restores from git or stashes. Paths are repo-relative; run from the repo root.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';

const [dir, cmd, ts, ...rest] = process.argv.slice(2);
if (!dir || !cmd || !ts) { console.error('usage: records.mjs <dir> <cmd> <ts> ...  (see header)'); process.exit(2); }
const run = `${dir}/${ts}`;
const undo = (n, f) => `${dir}/${ts}-undo/r${n}/${f}`;
const hash = f => execFileSync('git', ['hash-object', f], { encoding: 'utf8' }).trim();
const sha = f => crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex').slice(0, 7);
const cp = (src, dst) => { fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(src, dst); };

switch (cmd) {
  case 'undo': {
    const [n, ...files] = rest;
    for (const f of files) { cp(f, undo(n, f)); console.log(`saved ${f} -> ${undo(n, f)} (${hash(f).slice(0, 7)})`); }
    break;
  }
  case 'diff': {
    const [n, flag] = rest;
    const root = `${dir}/${ts}-undo/r${n}`;
    const files = []; const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => (e.isDirectory() ? walk(`${d}/${e.name}`) : files.push(`${d}/${e.name}`.slice(root.length + 1))));
    walk(root);
    let out = flag === 'rejected' ? '# rejected\n' : '';
    for (const f of files) out += spawnSync('diff', ['-U0', `--label=a/${f}`, `--label=b/${f}`, undo(n, f), f], { encoding: 'utf8' }).stdout;
    fs.mkdirSync(run, { recursive: true });
    fs.writeFileSync(`${run}/r${n}.diff`, out);
    fs.writeFileSync(`${run}/r${n}.after-hashes`, files.map(f => `${hash(f)} ${f}`).join('\n') + '\n');
    console.log(`wrote ${run}/r${n}.diff (${out.split('\n').filter(l => /^[+-][^+-]/.test(l)).length} changed lines in ${files.length} file(s))`);
    break;
  }
  case 'restore': {
    const [n, ...files] = rest;
    const after = Object.fromEntries(fs.readFileSync(`${run}/r${n}.after-hashes`, 'utf8').split('\n').filter(Boolean).map(l => l.split(/ (.+)/).slice(0, 2).reverse()));
    const bad = files.filter(f => after[f] !== hash(f));
    if (bad.length) { console.log(`MISMATCH (changed since round ${n}; a later round or the person edited it, nothing restored): ${bad.join(', ')}`); process.exit(1); }
    for (const f of files) { cp(undo(n, f), f); console.log(`restored ${f} (${hash(f).slice(0, 7)})`); }
    break;
  }
  case 'batch': {
    const [key, id, acct] = rest;
    const p = `${run}/batches.json`;
    const j = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : { batches: {} };
    j.batches[key] = id; if (acct) j.accountId = acct;
    fs.mkdirSync(run, { recursive: true });
    fs.writeFileSync(p, JSON.stringify(j, null, 1));
    console.log(`${key} = ${id}`);
    break;
  }
  case 'rehash': {
    const files = rest[0].split(',').flatMap(s => execFileSync('git', ['ls-files', '--', ...s.trim().split(/\s+/)], { encoding: 'utf8' }).split('\n').filter(Boolean));
    const now = files.map(f => `${hash(f)} ${f}`);
    fs.mkdirSync(run, { recursive: true });
    fs.writeFileSync(`${run}/pre-run-hashes.txt`, now.join('\n') + '\n');
    const start = fs.existsSync(`${run}/start-hashes.txt`) ? fs.readFileSync(`${run}/start-hashes.txt`, 'utf8').split('\n').filter(l => /^[0-9a-f]{40} /.test(l)) : [];
    const diffs = now.filter(l => !start.includes(l)).map(l => { const [h, f] = l.split(/ (.+)/); const o = (start.find(s => s.endsWith(' ' + f)) || '').slice(0, 7); return `${f} ${o || 'new'} -> ${h.slice(0, 7)}`; });
    if (diffs.length) { const msg = `Start point moved during the questions: ${diffs.join('; ')}; measuring from the current files.`; fs.appendFileSync(`${run}/pre-run-hashes.txt`, msg + '\n'); console.log(msg); }
    else console.log('start point unchanged');
    break;
  }
  case 'final': {
    for (const f of rest) cp(f, `${run}/final-copy/${f}`);
    fs.writeFileSync(`${run}/final-hashes.txt`, rest.map(f => `${hash(f)} ${f}`).join('\n') + '\n');
    console.log(`copied ${rest.length} file(s) to ${run}/final-copy/`);
    break;
  }
  case 'settings': {
    const line = rest.join(' ');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(`${dir}/${ts}-settings.txt`, line + '\n');
    console.log(line);
    break;
  }
  default: console.error(`unknown command ${cmd}`); process.exit(2);
}
