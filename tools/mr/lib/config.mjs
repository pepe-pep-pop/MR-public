/**
 * config.mjs — file di configurazione di MR (piano spike W53, docs/configurazione.md).
 *
 * `~/.mr/config.json`, o il file di `MR_CONFIG`. MR lo legge e basta: lo scrive l'harness dalla sua
 * pagina. Precedenza: variabile MR_*, poi file, poi default. Senza file (e senza MR_CONFIG) MR fa
 * esattamente quello che faceva prima.
 *
 * Il file si applica all'avvio riempiendo le variabili MR_* che mancano: così tutto il resto di MR (e il
 * processo figlio di --timeout) lo vede senza cambiare. Le fonti si ricordano per `mr config`.
 *
 * Ricerca nella posta (arch e special, 29/12, punti S1-S6): accesa solo se tutto questo è vero:
 *   - c'è un file (S1: senza file è spenta, sempre);
 *   - è il file di default ~/.mr/config.json; uno indicato da MR_CONFIG, che chiunque lanci il comando può
 *     impostare, la accende solo su una posta finta nella cartella temporanea del sistema (S2, test);
 *   - `posta.ricerca === true` (S6: tipi stretti) e `posta.escluse` è scritto (S5);
 *   - l'ultima voce di `posta.storia` è un sì per la cartella della posta di adesso, dopo i collegamenti
 *     (S3: cambiare cartella vuole un sì nuovo).
 * Il sì è una scelta registrata, non una protezione: il file lo può scrivere ogni programma della persona.
 */

import { existsSync, readFileSync, statSync, realpathSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { ErroreUso } from './contratto.mjs';

export const FORMATO_CONFIG = 1;
export const CONFIG_DEFAULT = join(homedir(), '.mr', 'config.json');
export const RADICE_DEFAULT = '~/Documents/GL';

/** chiave di `percorsi` → variabile e percorso relativo alla radice (i 6 percorsi fissi di prima) */
export const PERCORSI = {
  indice_workspace: { variabile: 'MR_INDICE_ARCH', rel: '_code/_arch/segnalazioni/indice.md' },
  agenti: { variabile: 'MR_AGENTI_TSV', rel: '_code/_arch/tool/posta/agenti.tsv' },
  sessioni: { variabile: 'MR_SESSIONI_TSV', rel: '_code/_arch/tool/posta/sessioni.tsv' },
  posta: { variabile: 'MR_POSTA_DIR', rel: '_posta' },
  registro_repo: { variabile: 'MR_REGISTRO_TSV', rel: '_code/_arch/_protocolli/collaborazione/registro-repo.tsv' },
};
const CHIAVI = new Set(['formato', 'casella', 'radice', 'percorsi', 'posta', 'log_uso']);
const CHIAVI_POSTA = new Set(['ricerca', 'storia', 'escluse']);
export const INDICE_POSTA_NOME = 'INDICE_POSTA.tsv';

const espandi = (p) => (p === '~' ? homedir() : p.startsWith('~/') ? join(homedir(), p.slice(2)) : p);
const dove = (p, radice) => {
  const e = espandi(String(p));
  return isAbsolute(e) ? resolve(e) : resolve(radice, e);
};

/**
 * Legge il file: { file, esplicito, esiste, dati, avvisi }. Errori (exit 2): file illeggibile, JSON rotto,
 * non un oggetto, `formato` mancante o diverso da 1, tipi sbagliati. Chiavi sconosciute: solo avvisi.
 */
export function leggiConfig(env = process.env) {
  const esplicito = Boolean(env.MR_CONFIG);
  const file = esplicito ? resolve(espandi(env.MR_CONFIG)) : CONFIG_DEFAULT;
  const base = { file, esplicito, esiste: false, dati: null, avvisi: [] };
  if (!existsSync(file)) return base;
  if (!statSync(file).isFile()) throw new ErroreUso(`configurazione: ${file} non è un file`);
  let dati;
  try {
    dati = JSON.parse(readFileSync(file, 'utf-8'));
  } catch (err) {
    throw new ErroreUso(`configurazione: ${file} non è JSON valido (${err.message})`);
  }
  if (!dati || typeof dati !== 'object' || Array.isArray(dati)) throw new ErroreUso(`configurazione: ${file} deve contenere un oggetto JSON`);
  if (dati.formato !== FORMATO_CONFIG) throw new ErroreUso(`configurazione: ${file} ha formato ${JSON.stringify(dati.formato)}, questa versione di MR legge solo il formato ${FORMATO_CONFIG}`);
  const avvisi = [];
  for (const k of Object.keys(dati)) if (!CHIAVI.has(k)) avvisi.push(`chiave sconosciuta «${k}», ignorata`);
  const tipo = (cond, msg) => { if (!cond) throw new ErroreUso(`configurazione: ${file}: ${msg}`); };
  tipo(dati.casella === undefined || (typeof dati.casella === 'string' && dati.casella.trim()), '«casella» deve essere un testo non vuoto');
  tipo(dati.radice === undefined || (typeof dati.radice === 'string' && dati.radice.trim()), '«radice» deve essere un percorso');
  tipo(dati.log_uso === undefined || typeof dati.log_uso === 'boolean', '«log_uso» deve essere true o false');
  if (dati.percorsi !== undefined) {
    tipo(dati.percorsi && typeof dati.percorsi === 'object' && !Array.isArray(dati.percorsi), '«percorsi» deve essere un oggetto');
    for (const [k, v] of Object.entries(dati.percorsi)) {
      if (!PERCORSI[k]) { avvisi.push(`chiave sconosciuta «percorsi.${k}», ignorata`); continue; }
      tipo(typeof v === 'string' && v.trim(), `«percorsi.${k}» deve essere un percorso`);
    }
  }
  if (dati.posta !== undefined) {
    tipo(dati.posta && typeof dati.posta === 'object' && !Array.isArray(dati.posta), '«posta» deve essere un oggetto');
    for (const k of Object.keys(dati.posta)) if (!CHIAVI_POSTA.has(k)) avvisi.push(`chiave sconosciuta «posta.${k}», ignorata`);
    tipo(dati.posta.ricerca === undefined || typeof dati.posta.ricerca === 'boolean', '«posta.ricerca» deve essere true o false');
    tipo(dati.posta.storia === undefined || Array.isArray(dati.posta.storia), '«posta.storia» deve essere un elenco');
    (dati.posta.storia || []).forEach((v, i) => {
      tipo(v && typeof v === 'object' && !Array.isArray(v), `«posta.storia[${i}]» deve essere un oggetto`);
      tipo(typeof v.si === 'boolean', `«posta.storia[${i}].si» deve essere true o false`);
      tipo(typeof v.data === 'string' && v.data.trim(), `«posta.storia[${i}].data» deve essere una data`);
      tipo(typeof v.cartella === 'string' && v.cartella.trim(), `«posta.storia[${i}].cartella» deve essere il percorso della posta`);
    });
    tipo(dati.posta.escluse === undefined || (Array.isArray(dati.posta.escluse) && dati.posta.escluse.every((c) => typeof c === 'string' && c.trim())), '«posta.escluse» deve essere un elenco di caselle');
  }
  return { ...base, esiste: true, dati, avvisi };
}

let stato = null;

/**
 * Applica il file all'ambiente (solo le variabili che mancano) e ricorda le fonti. Una sola volta per
 * processo; ritorna lo stato per `mr config`.
 */
export function applicaConfig(env = process.env) {
  const cfg = leggiConfig(env);
  const d = cfg.dati || {};
  const valori = {};
  const imposta = (nome, variabile, daFile, def) => {
    if (env[variabile] !== undefined && env[variabile] !== '') valori[nome] = { valore: env[variabile], fonte: 'variabile', variabile };
    else if (daFile !== undefined) {
      env[variabile] = String(daFile);
      valori[nome] = { valore: String(daFile), fonte: 'file', variabile };
    } else valori[nome] = { valore: def ?? null, fonte: 'default', variabile };
  };
  imposta('casella', 'MR_CASELLA', d.casella?.trim(), null);
  imposta('radice', 'MR_GL_ROOT', d.radice !== undefined ? dove(d.radice, homedir()) : undefined, espandi(RADICE_DEFAULT));
  const radice = valori.radice.valore;
  for (const [k, { variabile, rel }] of Object.entries(PERCORSI)) {
    // con un file, i percorsi seguono la radice anche se non sono scritti; senza file, i default di prima
    const daFile = d.percorsi?.[k] !== undefined ? dove(d.percorsi[k], radice) : cfg.esiste ? dove(rel, radice) : undefined;
    imposta(`percorsi.${k}`, variabile, daFile, dove(rel, radice));
    valori[`percorsi.${k}`].esiste = existsSync(valori[`percorsi.${k}`].valore);
  }
  if (env.MR_LOG !== undefined && env.MR_LOG !== '') valori.log_uso = { valore: env.MR_LOG !== '0', fonte: 'variabile', variabile: 'MR_LOG' };
  else if (d.log_uso !== undefined) {
    if (d.log_uso === false) env.MR_LOG = '0';
    valori.log_uso = { valore: d.log_uso, fonte: 'file', variabile: 'MR_LOG' };
  } else valori.log_uso = { valore: true, fonte: 'default', variabile: 'MR_LOG' };
  stato = { ...cfg, valori, posta: statoPosta(cfg, valori['percorsi.posta'].valore) };
  return stato;
}

const vera = (p) => { try { return realpathSync(p); } catch { return resolve(p); } };
const dentro = (p, dir) => p === dir || p.startsWith(`${dir}/`);

/** il file di default dice no? (ricerca non true, o ultima voce della storia un no); illeggibile = no */
function noNelFileDellaPersona() {
  if (!existsSync(CONFIG_DEFAULT)) return false;
  try {
    const p = JSON.parse(readFileSync(CONFIG_DEFAULT, 'utf-8'))?.posta;
    if (!p) return false;
    const st = Array.isArray(p.storia) ? p.storia : [];
    return p.ricerca === false || (st.length > 0 && st[st.length - 1]?.si !== true);
  } catch {
    return true;
  }
}

/** ricerca nella posta: { accesa, motivo, cartella, escluse, ultimo } (regole in testa al file) */
export function statoPosta(cfg, cartellaPosta) {
  const cartella = vera(cartellaPosta);
  const p = cfg.dati?.posta || {};
  const storia = p.storia || [];
  const ultimo = storia.length ? storia[storia.length - 1] : null;
  const base = { accesa: false, cartella, escluse: p.escluse || null, ultimo };
  if (!cfg.esiste) return { ...base, motivo: cfg.esplicito ? `MR_CONFIG indica ${cfg.file}, che non esiste` : 'nessun file di configurazione' };
  if (p.ricerca !== true) return { ...base, motivo: 'posta.ricerca non è true' };
  if (!p.escluse) return { ...base, motivo: 'manca posta.escluse: le caselle da escludere vanno scritte prima del sì' };
  if (!ultimo || ultimo.si !== true) return { ...base, motivo: 'l\'ultima voce di posta.storia non è un sì' };
  if (vera(ultimo.cartella) !== cartella) return { ...base, motivo: `il sì è per ${ultimo.cartella}, la posta ora è ${cartella}: serve un sì nuovo` };
  if (cfg.esplicito && !dentro(cartella, vera(tmpdir()))) return { ...base, motivo: 'un file indicato da MR_CONFIG non accende la ricerca sulla posta vera, solo su una posta di prova' };
  // T2: un no nel file della persona vince sempre, anche se MR_CONFIG indica un altro file acceso
  if (cfg.esplicito && noNelFileDellaPersona()) return { ...base, motivo: `in ${CONFIG_DEFAULT} c'è un no: MR_CONFIG non lo supera` };
  return { ...base, accesa: true, motivo: `sì del ${ultimo.data}` };
}

/** lo stato applicato all'avvio (o lo applica adesso, per chi chiama le librerie senza mr.mjs) */
export function statoConfig(env = process.env) {
  return stato || applicaConfig(env);
}

/** per i test: dimentica lo stato */
export function azzeraConfig() {
  stato = null;
}

/** ricerca nella posta accesa? Spenta → errore d'uso con il rimedio */
export function controllaPostaAccesa(env = process.env) {
  const s = statoConfig(env);
  if (s.posta.accesa) return;
  throw new ErroreUso(`trova --posta: ricerca nella posta spenta (${s.posta.motivo}). Si accende con un sì esplicito dalla pagina di configurazione.`);
}
