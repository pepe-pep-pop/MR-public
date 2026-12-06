#!/usr/bin/env node
/**
 * verifica-rilascio.mjs — la copia di rilascio è sul commit atteso del tag (0.6-z40, R6 di
 * report/sicurezza-2026-10-18.md).
 *
 *   node tools/mr/verifica-rilascio.mjs <tag> <sha> [--dir <repo>]
 *
 * I tag di MR non sono firmati e i ruleset sui tag non sono attivabili: chi ha scrittura su MR può
 * spostare un tag. Lo sha del commit del tag si annota nella riga di posta del rilascio, e dopo il
 * checkout in `~/.mr/rilascio` (default di `--dir`) si controlla qui che:
 *   1. HEAD sia staccato (detached), cioè sul tag e non su un branch;
 *   2. `git rev-parse HEAD` sia il commit del tag (`<tag>^{commit}`);
 *   3. il commit del tag sia lo sha annotato (intero o prefisso di almeno 7 caratteri).
 * Solo `rev-parse`: niente fetch, niente checkout, niente scrittura. Exit 0 se tutto torna, 1 se
 * qualcosa non torna, 2 per un uso sbagliato.
 */

import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { realpathSync } from 'node:fs';
import { gitSicuro } from '../lib/git-sicuro.mjs';

const TAG = /^v[0-9A-Za-z][\w.-]*$/;
const SHA = /^[0-9a-f]{7,40}$/;

function revParse(dir, args) {
  try {
    return gitSicuro(dir, ['rev-parse', ...args], { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

/**
 * @param {string} dir - repo della copia di rilascio
 * @param {string} tag - es. v0.6.0-z40
 * @param {string} sha - commit atteso del tag (scritto nella riga di posta)
 * @returns {{ ok: boolean, righe: string[] }}
 */
export function verificaRilascio(dir, tag, sha) {
  const righe = [];
  let ok = true;
  const esito = (bene, testo) => {
    righe.push(`${bene ? 'OK ' : 'NO '} ${testo}`);
    if (!bene) ok = false;
  };
  const ramo = revParse(dir, ['--abbrev-ref', 'HEAD']);
  const head = revParse(dir, ['--verify', 'HEAD']);
  const delTag = revParse(dir, ['--verify', '--quiet', `refs/tags/${tag}^{commit}`]);
  const atteso = sha.toLowerCase();
  esito(ramo === 'HEAD', ramo === 'HEAD' ? 'HEAD staccato (detached)' : `HEAD non è staccato (${ramo === null ? 'repo non leggibile' : `branch ${ramo}`})`);
  esito(!!delTag, delTag ? `${tag} → ${delTag}` : `il tag ${tag} non esiste in ${dir}`);
  esito(!!head && !!delTag && head === delTag, head && delTag && head === delTag ? `HEAD = commit del tag (${head})` : `HEAD (${head || '?'}) non è il commit del tag (${delTag || '?'})`);
  esito(!!delTag && delTag.startsWith(atteso), delTag && delTag.startsWith(atteso) ? `commit del tag = sha annotato (${atteso})` : `il commit del tag (${delTag || '?'}) non è lo sha annotato (${atteso})`);
  return { ok, righe };
}

function main(argv) {
  let dir = join(homedir(), '.mr/rilascio');
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--dir') dir = resolve(argv[++i] || '');
    else pos.push(argv[i]);
  }
  if (pos.length !== 2 || !TAG.test(pos[0]) || !SHA.test(pos[1].toLowerCase())) {
    console.error('uso: node tools/mr/verifica-rilascio.mjs <tag, es. v0.6.0-z40> <sha del commit del tag, 7-40 caratteri esadecimali> [--dir <repo>]');
    return 2;
  }
  const r = verificaRilascio(dir, pos[0], pos[1]);
  console.log(`Verifica rilascio — ${dir}`);
  for (const l of r.righe) console.log(l);
  console.log(r.ok ? 'Risultato: OK' : 'Risultato: NON TORNA — non usare questa copia, avvisa arch');
  return r.ok ? 0 : 1;
}

let eseguito = false;
try {
  eseguito = realpathSync(process.argv[1] || '') === realpathSync(fileURLToPath(import.meta.url));
} catch { /* import da un altro modulo */ }
if (eseguito) process.exit(main(process.argv.slice(2)));
