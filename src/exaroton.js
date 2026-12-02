// Conexión con el servidor de Minecraft alojado en exaroton (https://developers.exaroton.com)
// Variables en Railway: EXAROTON_TOKEN (clave de la API) y EXAROTON_SERVER_ID (ID del servidor del evento)

import { createHash } from 'node:crypto';
import { Client as Exaroton } from 'exaroton';

const API = 'https://api.exaroton.com/v1';

export const exarotonConfigurado = () => Boolean(process.env.EXAROTON_TOKEN && process.env.EXAROTON_SERVER_ID);

async function llamar(metodo, ruta, cuerpo) {
  if (!exarotonConfigurado()) throw new Error('Falta configurar EXAROTON_TOKEN o EXAROTON_SERVER_ID en Railway');
  const res = await fetch(`${API}/servers/${process.env.EXAROTON_SERVER_ID}${ruta}`, {
    method: metodo,
    headers: {
      Authorization: `Bearer ${process.env.EXAROTON_TOKEN}`,
      ...(cuerpo ? { 'Content-Type': 'application/json' } : {}),
    },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) throw new Error(json?.error || `exaroton respondió ${res.status}`);
  return json.data;
}

export const verOps = () => llamar('GET', '/playerlists/ops/');
export const infoServidor = () => llamar('GET', '');

// ─── Whitelist (servidor NO premium) ─────────────────────────────────────────
// La lista de exaroton intenta validar cada nombre como cuenta oficial de Minecraft y falla con los no premium
// («Invalid account or server»). Por eso el bot edita directamente whitelist.json con el UUID «offline» que usa
// un servidor no premium y, si el servidor está encendido, le pide que la recargue (whitelist reload).
const ARCHIVO_WHITELIST = 'whitelist.json';
let servidorExaroton = null;
let cola = Promise.resolve(); // los cambios se hacen de uno en uno para no pisarse

function servidor() {
  if (!exarotonConfigurado()) throw new Error('Falta configurar EXAROTON_TOKEN o EXAROTON_SERVER_ID en Railway');
  servidorExaroton ??= new Exaroton(process.env.EXAROTON_TOKEN).server(process.env.EXAROTON_SERVER_ID);
  return servidorExaroton;
}

// UUID de un jugador en un servidor no premium (igual que Minecraft: «OfflinePlayer:Nombre», MD5, versión 3)
export function uuidOffline(nombre) {
  const b = createHash('md5').update(`OfflinePlayer:${nombre}`, 'utf8').digest();
  b[6] = (b[6] & 0x0f) | 0x30;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = b.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

async function leerWhitelist() {
  const texto = await servidor().getFile(ARCHIVO_WHITELIST).getContent().catch((e) => {
    if (/not found|404|does not exist/i.test(e.message)) return '[]'; // todavía no existe
    throw e;
  });
  const lista = JSON.parse(String(texto || '[]'));
  return Array.isArray(lista) ? lista : [];
}

async function escribirWhitelist(lista) {
  await servidor().getFile(ARCHIVO_WHITELIST).putContent(JSON.stringify(lista, null, 2));
  // Si está encendido, que la vuelva a leer; si está apagado, la leerá al arrancar
  await servidor().executeCommand('whitelist reload').catch(() => {});
}

function cambiarWhitelist(fn) {
  const tarea = cola.then(async () => {
    const lista = await leerWhitelist();
    const nueva = fn(lista);
    if (nueva) await escribirWhitelist(nueva);
    return nueva ?? lista;
  });
  cola = tarea.catch(() => {});
  return tarea;
}

export const anadirWhitelist = (nametags) => cambiarWhitelist((lista) => {
  const nuevos = [nametags].flat().filter((n) => !lista.some((x) => x.name?.toLowerCase() === n.toLowerCase()));
  return nuevos.length ? [...lista, ...nuevos.map((name) => ({ uuid: uuidOffline(name), name }))] : null;
});

export const quitarWhitelist = (nametags) => cambiarWhitelist((lista) => {
  const fuera = new Set([nametags].flat().map((n) => n.toLowerCase()));
  const nueva = lista.filter((x) => !fuera.has(x.name?.toLowerCase()));
  return nueva.length !== lista.length ? nueva : null;
});

export const verWhitelist = async () => (await leerWhitelist()).map((x) => x.name).filter(Boolean);

export const _test = { usarServidor: (s) => { servidorExaroton = s; } };
