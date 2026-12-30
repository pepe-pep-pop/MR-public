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
 *
 * La casella è di ogni sessione, non della persona (arch, 29/12): viene solo da MR_CASELLA, che l'harness
 * mette per ogni sessione. La chiave «casella» del file si ignora, con un avviso: con più progetti aperti
 * tutte le sessioni avrebbero la stessa, e una sessione senza casella leggerebbe i testi di quella.
 * La home è quella dell'utente del sistema (userInfo), non HOME: una HOME finta non porta un altro file.
 */

import { existsSync, readFileSync, statSync, lstatSync, realpathSync, readdirSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ErroreUso } from './contratto.mjs';

export const FORMATO_CONFIG = 1;
const homedir = () => userInfo().homedir;
export const CONFIG_DEFAULT = join(homedir(), '.mr', 'config.json');
export const RADICE_DEFAULT = '~/lavoro';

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

// --- copia di MR dentro un'app (0.6-z60): pacchetto.json nella radice della copia fissa tutti i percorsi

/** radice della copia di MR: tools/mr/lib → tre cartelle sopra */
export const RADICE_MR = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const PACCHETTO_FILE = join(RADICE_MR, 'pacchetto.json');
/** nella copia dell'app restano solo queste: la casella e «solo i miei» le mette l'harness per ogni sessione;
 * MR_FIGLIO_TIMEOUT è il segno interno di --timeout, che vale solo se è il pid del padre */
export const AMMESSE_NEL_PACCHETTO = new Set(['MR_CASELLA', 'MR_POSTA_SOLO_MIEI', 'MR_FIGLIO_TIMEOUT', 'MR_PACCHETTO']);
/** la cartella della posta dell'app ha questo segno, scritto dall'app quando la crea */
export const SEGNO_POSTA_APP = '.mr-posta-app';
let pacchetto = null;

/** Z1 di special: l'harness dichiara con MR_PACCHETTO che il pacchetto ci deve essere (spenta solo se assente, vuota o 0) */
export const pacchettoObbligatorio = (env = process.env) => !(env.MR_PACCHETTO === undefined || env.MR_PACCHETTO === '' || env.MR_PACCHETTO === '0');

/**
 * pacchetto.json: { formato: 1, config, indice, uso }, tre percorsi assoluti; null se non c'è.
 * Z1: se manca e MR_PACCHETTO lo chiede, exit 2; un collegamento (anche rotto) o un file non normale, sempre exit 2.
 */
export function leggiPacchetto(file = PACCHETTO_FILE, obbligatorio = false) {
  let st = null;
  try { st = lstatSync(file); } catch { /* non c'è */ }
  if (!st) {
    if (obbligatorio) throw new ErroreUso(`pacchetto: MR_PACCHETTO chiede ${file}, che non c'è: MR non torna alla configurazione della persona`);
    return null;
  }
  if (!st.isFile()) throw new ErroreUso(`pacchetto: ${file} non è un file normale (collegamento o cartella)`);
  let d;
  try { d = JSON.parse(readFileSync(file, 'utf-8')); } catch (err) { throw new ErroreUso(`pacchetto: ${file} non è JSON valido (${err.message})`); }
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw new ErroreUso(`pacchetto: ${file} deve contenere un oggetto JSON`);
  if (d.formato !== 1) throw new ErroreUso(`pacchetto: ${file} ha formato ${JSON.stringify(d.formato)}, serve 1`);
  for (const k of Object.keys(d)) if (!['formato', 'config', 'indice', 'uso'].includes(k)) throw new ErroreUso(`pacchetto: ${file}: chiave sconosciuta «${k}»`);
  for (const k of ['config', 'indice', 'uso']) if (typeof d[k] !== 'string' || !isAbsolute(d[k])) throw new ErroreUso(`pacchetto: ${file}: «${k}» deve essere un percorso assoluto`);
  return { file, config: resolve(d.config), indice: resolve(d.indice), uso: resolve(d.uso) };
}

/**
 * Se la copia ha pacchetto.json: toglie dall'ambiente ogni MR_* tranne quelle ammesse, così nessuna
 * variabile porta MR altrove, e fissa indice e log d'uso. Il file di configurazione è quello del pacchetto:
 * ~/.mr/config.json e MR_CONFIG non contano.
 */
export function applicaPacchetto(env = process.env, file = PACCHETTO_FILE) {
  pacchetto = leggiPacchetto(file, pacchettoObbligatorio(env));
  if (!pacchetto) return null;
  for (const k of Object.keys(env)) if (k.startsWith('MR_') && !AMMESSE_NEL_PACCHETTO.has(k)) delete env[k];
  env.MR_INDICE_DIR = pacchetto.indice;
  env.MR_USO_DIR = pacchetto.uso;
  return pacchetto;
}

/** radice e posta di GL (default e quelle del file della persona): quelle dell'app non possono esserle né contenerle */
function diGL() {
  const radici = [espandi(RADICE_DEFAULT)], poste = [dove('_posta', espandi(RADICE_DEFAULT))];
  try {
    const d = JSON.parse(readFileSync(CONFIG_DEFAULT, 'utf-8'));
    const r = d?.radice ? dove(d.radice, homedir()) : espandi(RADICE_DEFAULT);
    radici.push(r);
    poste.push(d?.percorsi?.posta ? dove(d.percorsi.posta, r) : dove('_posta', r));
  } catch { /* nessun file della persona */ }
  return { radici, poste };
}

const idDi = (p) => { try { const s = statSync(p); return `${s.dev}:${s.ino}`; } catch { return null; } };
/**
 * Z3: p è dir o sta dentro dir? Confronta dispositivo e inode risalendo i genitori di p, così un altro nome
 * della stessa cartella (/System/Volumes/Data/…, maiuscole diverse, collegamenti) non sfugge.
 */
function sottoVero(p, dir) {
  const d = idDi(dir);
  if (!d) return dentro(veraFinoDove(p), veraFinoDove(dir));
  // si risale dal percorso vero: un collegamento verso una sottocartella di GL non si nasconde dietro il suo nome
  for (let c = veraFinoDove(p); ; c = dirname(c)) {
    if (idDi(c) === d) return true;
    if (dirname(c) === c) return false;
  }
}
const intreccia = (a, b) => sottoVero(a, b) || sottoVero(b, a);
/**
 * Il percorso vero anche se la cartella non esiste ancora: si risolve il primo genitore che esiste (special,
 * 29/12) e gli si riattacca il resto. Così «collegamento/nuova», con il collegamento verso GL, resta in GL.
 */
function veraFinoDove(p) {
  const resto = [];
  for (let c = resolve(p); ; c = dirname(c)) {
    try { return join(realpathSync.native(c), ...resto.reverse()); } catch { /* non esiste: si sale */ }
    if (dirname(c) === c) return resolve(p);
    resto.push(basename(c));
  }
}

/**
 * Legge il file: { file, esplicito, esiste, dati, avvisi }. Errori (exit 2): file illeggibile, JSON rotto,
 * non un oggetto, `formato` mancante o diverso da 1, tipi sbagliati. Chiavi sconosciute: solo avvisi.
 */
export function leggiConfig(env = process.env) {
  const esplicito = !pacchetto && Boolean(env.MR_CONFIG);
  const file = pacchetto ? pacchetto.config : esplicito ? resolve(espandi(env.MR_CONFIG)) : CONFIG_DEFAULT;
  const base = { file, esplicito, pacchetto: Boolean(pacchetto), esiste: false, dati: null, avvisi: [] };
  // Z2: con il pacchetto il file di configurazione dell'app ci deve essere
  if (!existsSync(file)) {
    if (pacchetto) throw new ErroreUso(`configurazione: il pacchetto indica ${file}, che non esiste`);
    return base;
  }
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
  if (dati.casella !== undefined) avvisi.push('«casella» si ignora: la casella è di ogni sessione e viene da MR_CASELLA');
  tipo(dati.radice === undefined || (typeof dati.radice === 'string' && dati.radice.trim()), '«radice» deve essere un percorso');
  // Z2: senza radice si andrebbe in GL
  tipo(!pacchetto || dati.radice !== undefined, 'con il pacchetto «radice» è obbligatoria');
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
  imposta('casella', 'MR_CASELLA', undefined, null);
  imposta('radice', 'MR_GL_ROOT', d.radice !== undefined ? dove(d.radice, homedir()) : undefined, espandi(RADICE_DEFAULT));
  const radice = valori.radice.valore;
  // Z2: la radice dell'app non può essere GL, starci dentro o contenerla
  if (cfg.pacchetto && diGL().radici.some((r) => intreccia(radice, r))) throw new ErroreUso(`configurazione: ${cfg.file}: la radice dell'app non può essere GL, starci dentro o contenerla`);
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

const vera = (p) => { try { return realpathSync.native(p); } catch { return resolve(p); } };
const dentro = (p, dir) => p === dir || p.startsWith(`${dir}/`);

/** nomi di posta.escluse che non sono una cartella della posta: un refuso escluderebbe niente, in silenzio */
function escluseIgnote(escluse, cartella) {
  let caselle;
  try { caselle = new Set(readdirSync(cartella, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name.toLowerCase())); } catch { return []; }
  return escluse.filter((c) => !caselle.has(c));
}

/** ricerca nella posta: { accesa, motivo, cartella, escluse, ultimo } (regole in testa al file) */
export function statoPosta(cfg, cartellaPosta) {
  const cartella = vera(cartellaPosta);
  const p = cfg.dati?.posta || {};
  const storia = p.storia || [];
  const ultimo = storia.length ? storia[storia.length - 1] : null;
  // escluse senza maiuscole (le cartelle della posta sono minuscole); i nomi che non sono una casella si dicono
  const escluse = p.escluse ? p.escluse.map((c) => c.trim().toLowerCase()) : null;
  const base = { accesa: false, cartella, escluse, ultimo, escluse_ignote: escluse ? escluseIgnote(escluse, cartella) : [] };
  if (!cfg.esiste) return { ...base, motivo: cfg.esplicito ? `MR_CONFIG indica ${cfg.file}, che non esiste` : 'nessun file di configurazione' };
  if (p.ricerca !== true) return { ...base, motivo: 'posta.ricerca non è true' };
  if (!p.escluse) return { ...base, motivo: 'manca posta.escluse: le caselle da escludere vanno scritte prima del sì' };
  if (!ultimo || ultimo.si !== true) return { ...base, motivo: 'l\'ultima voce di posta.storia non è un sì' };
  if (vera(ultimo.cartella) !== cartella) return { ...base, motivo: `il sì è per ${ultimo.cartella}, la posta ora è ${cartella}: serve un sì nuovo` };
  // S2: un file da MR_CONFIG accende solo una posta di prova nella cartella temporanea, mai nella home vera
  // (TMPDIR puntata sulla home non basta). Così sulla posta vera vale solo il file della persona, e un suo
  // no vince sempre (T2)
  if (cfg.esplicito && (!dentro(cartella, vera(tmpdir())) || dentro(cartella, vera(homedir())))) return { ...base, motivo: 'un file indicato da MR_CONFIG non accende la ricerca sulla posta vera, solo su una posta di prova' };
  // copia dell'app (D6 di special): solo una cartella creata dall'app, mai la posta di GL né una che la contiene
  if (cfg.pacchetto) {
    if (diGL().poste.some((gl) => intreccia(cartella, gl))) return { ...base, motivo: 'la posta dell\'app non può essere la posta di GL, né starci dentro o contenerla' };
    if (!existsSync(join(cartella, SEGNO_POSTA_APP))) return { ...base, motivo: `la cartella della posta non ha ${SEGNO_POSTA_APP}: non l'ha creata l'app` };
  }
  return { ...base, accesa: true, motivo: `sì del ${ultimo.data}` };
}

/**
 * È la posta dell'app (agente-ricerca e app-agenti, 29/12)? Solo se ha il segno .mr-posta-app come file normale (non un
 * collegamento) e sta fuori da GL: non dentro una radice di GL né intorno a una. Lì i nomi dei file vengono
 * dall'oggetto, e «IUD» è anche un termine medico: il filtro sui nomi non si applica. Nella posta di GL il segno
 * non conta, così nessuno lo usa per aggirare il filtro.
 */
export function postaDellApp(cartella) {
  try { if (!lstatSync(join(cartella, SEGNO_POSTA_APP)).isFile()) return false; } catch { return false; }
  const v = vera(cartella);
  return !diGL().radici.some((r) => intreccia(v, r));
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
  throw new ErroreUso(`trova --posta: ricerca nei messaggi degli agenti spenta (${s.posta.motivo}). Si accende con un sì esplicito dalla pagina di configurazione.`);
}
