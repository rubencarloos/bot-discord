// Conexión con el servidor de Minecraft alojado en exaroton (https://developers.exaroton.com)
// Variables en Railway: EXAROTON_TOKEN (clave de la API) y EXAROTON_SERVER_ID (ID del servidor del evento)

import { createHash } from 'node:crypto';
import { Client as Exaroton } from 'exaroton';

const API = 'https://api.exaroton.com/v1';

// Las variables se limpian por si llevan espacios, comillas o la URL entera del panel
// (https://exaroton.com/servers/ABC123/ -> ABC123)
export const tokenExaroton = () => String(process.env.EXAROTON_TOKEN ?? '').trim().replace(/^["']|["']$/g, '').replace(/^Bearer\s+/i, '');
export function idServidorExaroton() {
  const v = String(process.env.EXAROTON_SERVER_ID ?? '').trim().replace(/^["']|["']$/g, '');
  return v.match(/servers\/([A-Za-z0-9]+)/)?.[1] ?? v.replace(/[^A-Za-z0-9]/g, '');
}
export const exarotonConfigurado = () => Boolean(tokenExaroton() && idServidorExaroton());

async function llamar(metodo, ruta, cuerpo) {
  if (!exarotonConfigurado()) throw new Error('Falta configurar EXAROTON_TOKEN o EXAROTON_SERVER_ID en Railway');
  return pedir(`/servers/${idServidorExaroton()}${ruta}`, metodo, cuerpo);
}

async function pedir(ruta, metodo = 'GET', cuerpo = null) {
  const res = await fetch(`${API}${ruta}`, {
    method: metodo,
    headers: {
      Authorization: `Bearer ${tokenExaroton()}`,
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
  servidorExaroton ??= new Exaroton(tokenExaroton()).server(idServidorExaroton());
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

// ─── Diagnóstico (/exaroton) ─────────────────────────────────────────────────
// Comprueba paso a paso la conexión y devuelve [{ paso, ok, texto }]
export async function diagnosticar() {
  const pasos = [];
  const anotar = (paso, ok, texto) => pasos.push({ paso, ok, texto });
  const tokenCrudo = String(process.env.EXAROTON_TOKEN ?? '');
  const idCrudo = String(process.env.EXAROTON_SERVER_ID ?? '');
  const id = idServidorExaroton();

  if (!tokenCrudo) anotar('🔑 EXAROTON_TOKEN', false, 'No está puesta en Railway.');
  else anotar('🔑 EXAROTON_TOKEN', true, `Puesta (${tokenExaroton().length} caracteres)${tokenCrudo !== tokenExaroton() ? ' · tenía espacios, comillas o «Bearer»: los quito yo' : ''}.`);
  if (!idCrudo) anotar('🆔 EXAROTON_SERVER_ID', false, 'No está puesta en Railway.');
  else anotar('🆔 EXAROTON_SERVER_ID', true, `\`${id}\`${idCrudo !== id ? ` · la tenías como \`${idCrudo.slice(0, 60)}\`: uso solo el ID` : ''}`);
  if (!tokenCrudo || !idCrudo) return pasos;

  const cuenta = await pedir('/account/').catch((e) => e);
  if (cuenta instanceof Error) {
    anotar('👤 Cuenta de exaroton', false, `exaroton no acepta la clave: \`${cuenta.message}\`. Crea una nueva en exaroton → Account → API y cámbiala en Railway.`);
    return pasos;
  }
  anotar('👤 Cuenta de exaroton', true, `La clave es válida (cuenta **${cuenta.name ?? '?'}**).`);

  const servidores = await pedir('/servers/').catch((e) => e);
  if (servidores instanceof Error) anotar('🗂️ Servidores de la cuenta', false, `\`${servidores.message}\``);
  else {
    const lista = servidores.map((x) => `\`${x.id}\` · ${x.name}${x.id === id ? ' ◀️ el configurado' : ''}`).join('\n') || '(ninguno)';
    const esta = servidores.some((x) => x.id === id);
    anotar('🗂️ Servidores de esta clave', esta, esta ? lista : `**El ID configurado no está entre los servidores de esta cuenta.** Pon en Railway uno de estos:\n${lista}`);
    if (!esta) return pasos;
  }

  const info = await infoServidor().catch((e) => e);
  if (info instanceof Error) anotar('🖥️ Servidor', false, `\`${info.message}\``);
  else anotar('🖥️ Servidor', true, `**${info.name}** · ${({ 0: '🔴 apagado', 1: '🟢 encendido', 2: '🟡 arrancando', 3: '🟡 apagándose', 4: '🟡 reiniciando', 5: '🟡 preparando', 6: '🟡 cargando', 7: '🔴 se ha caído' })[info.status] ?? `estado ${info.status}`}`);

  const wl = await verWhitelist().catch((e) => e);
  if (wl instanceof Error) anotar('📃 whitelist.json', false, `No puedo leerla: \`${wl.message}\``);
  else anotar('📃 whitelist.json', true, `Se lee bien (${wl.length} jugador(es)).`);
  return pasos;
}

export const _test = { usarServidor: (s) => { servidorExaroton = s; } };
