// Datos que tienen que sobrevivir a los reinicios del bot (códigos de verificación, IPs y dueños de nametags).
// En Railway se guardan en el volumen montado en /data. Si no existe, en ./data (se pierde al redesplegar).
import { randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const DIR = process.env.DATA_DIR || (existsSync('/data') ? '/data' : path.resolve('data'));
const ARCHIVO = path.join(DIR, 'verificacion.json');
export const almacenamientoPersistente = DIR === '/data' || Boolean(process.env.DATA_DIR);
if (DIR !== '/data' && !process.env.DATA_DIR) console.warn(`⚠️ No hay volumen en /data: los códigos se guardan en ${DIR} y se perderán al redesplegar.`);

// jugadores: nametag (minúsculas) -> { nametag, userId, codigo, eventos: { id: nombre }, ip, verificadoEn }
// staff:     nametag (minúsculas) -> { nametag, userId, codigo, ip, verificadoEn, desde }   (códigos fijos de /micodigo)
// duenos:    nametag (minúsculas) -> { nametag, userId, desde }   (vínculo permanente nametag <-> cuenta de Discord)
let datos = {};
try {
  datos = JSON.parse(readFileSync(ARCHIVO, 'utf8'));
} catch { /* primera vez */ }
datos.jugadores ??= {};
datos.staff ??= {};
datos.duenos ??= {};
datos.ipsProgramadas ??= {}; // id del canal -> { ip, cuando, usuarios: [ids], nombre }  (/ip con hora)
// Para que a los que se acepten más tarde también les llegue todo:
datos.mensajesEvento ??= {}; // id del evento -> [{ id, texto, conCodigo, archivos: [{ ruta, nombre }], enviadoA: [ids] }]
datos.canalesIp ??= {}; // id del evento -> { canalId, ip, cuando, publicada }
datos.asistenciaActiva ??= {}; // id del evento -> { desde, por }  (registro de asistencia encendido con /intro)
datos.eventosPublicados ??= {}; // id del evento -> { canalId, anuncioId, formularioId, datos }  (/crearevento → /modificarevento)
datos.ranking ??= { puntos: {}, mensajeId: null }; // puntos: userId -> { puntos, desde }  (/puntos y top 10)
// Los aceptados de antes de existir los dueños pasan a ser dueños de su nametag
for (const [clave, j] of Object.entries(datos.jugadores)) datos.duenos[clave] ??= { nametag: j.nametag, userId: j.userId, desde: Date.now() };

const k = (nametag) => nametag.toLowerCase();
const nuevoCodigo = () => String(randomInt(100000, 1000000));

// Funciones que se avisan cuando cambian los códigos (para mandarlos al plugin del servidor)
export const alCambiarCodigos = new Set();

function guardar(cambianCodigos = true) {
  mkdirSync(DIR, { recursive: true });
  writeFileSync(`${ARCHIVO}.tmp`, JSON.stringify(datos, null, 2));
  renameSync(`${ARCHIVO}.tmp`, ARCHIVO);
  if (cambianCodigos) for (const f of alCambiarCodigos) f();
}

// Lo que se manda al plugin: nametag -> código (el del staff manda sobre el de los eventos)
export function codigosParaPlugin() {
  const jugadores = {};
  for (const [clave, j] of [...Object.entries(datos.jugadores), ...Object.entries(datos.staff)]) {
    jugadores[clave] = { nametag: j.nametag, codigo: j.codigo };
  }
  return { generado: new Date().toISOString(), jugadores };
}

// Jugador de evento o miembro del staff con ese nametag (o null)
export function jugador(nametag) {
  const c = k(nametag);
  const s = datos.staff[c];
  if (s) return { ...s, eventos: datos.jugadores[c]?.eventos ?? {}, esStaff: true };
  return datos.jugadores[c] ?? null;
}

// ─── Dueños de nametag ───────────────────────────────────────────────────────
export const duenoDe = (nametag) => datos.duenos[k(nametag)] ?? null;
export const staffDe = (nametag) => datos.staff[k(nametag)] ?? null;
export const staffDeUsuario = (userId) => Object.values(datos.staff).find((s) => s.userId === userId) ?? null;

export function asignarDueno(nametag, userId) {
  datos.duenos[k(nametag)] = { nametag, userId, desde: Date.now() };
  guardar(false);
}

// Quita el dueño y, si era del staff, también su código fijo
export function liberarDueno(nametag) {
  const c = k(nametag);
  const habia = { dueno: datos.duenos[c] ?? null, staff: Boolean(datos.staff[c]) };
  delete datos.duenos[c];
  delete datos.staff[c];
  guardar(habia.staff);
  return habia;
}

// ─── Formularios de eventos ──────────────────────────────────────────────────
// Al aceptar: si ya tenía código activo (otro evento a la vez) se mantiene; si es staff, usa su código fijo.
export function darAlta({ nametag, userId, eventoId, eventoNombre }) {
  const clave = k(nametag);
  const previo = datos.jugadores[clave];
  const staff = datos.staff[clave];
  const j = previo && previo.userId === userId
    ? previo
    : { nametag, userId, codigo: nuevoCodigo(), eventos: {}, ip: null, verificadoEn: null };
  if (staff && staff.userId === userId) j.codigo = staff.codigo;
  j.nametag = nametag;
  j.eventos[eventoId] = eventoNombre;
  datos.jugadores[clave] = j;
  datos.duenos[clave] = { nametag, userId, desde: datos.duenos[clave]?.userId === userId ? datos.duenos[clave].desde : Date.now() };
  guardar();
  return j;
}

export function marcarVerificado(nametag, ip) {
  for (const lista of [datos.jugadores, datos.staff]) {
    const j = lista[k(nametag)];
    if (!j) continue;
    j.ip = ip;
    j.verificadoEn = ip ? Date.now() : null;
  }
  guardar(false);
}

// Eventos con formularios aceptados guardados: [{ id, nombre, jugadores }]
export function eventosGuardados() {
  const mapa = new Map();
  for (const j of Object.values(datos.jugadores)) {
    for (const [id, nombre] of Object.entries(j.eventos)) {
      const e = mapa.get(id) ?? { id, nombre, jugadores: 0 };
      e.jugadores++;
      mapa.set(id, e);
    }
  }
  return [...mapa.values()];
}

// Quita un evento: devuelve los nametags que se quedan sin ningún evento (código e IP borrados).
// Los dueños de nametag se mantienen. Los del staff conservan su código fijo y no se devuelven.
export function quitarEvento(eventoId) {
  const sinEventos = [];
  for (const [clave, j] of Object.entries(datos.jugadores)) {
    if (!(eventoId in j.eventos)) continue;
    delete j.eventos[eventoId];
    if (!Object.keys(j.eventos).length) {
      if (!datos.staff[clave]) sinEventos.push(j.nametag);
      delete datos.jugadores[clave];
    }
  }
  guardar();
  return sinEventos;
}

// Quita un evento a un jugador (se ha borrado su inscripción aceptada). Devuelve true si hay que quitarle
// de la whitelist: se queda sin eventos (código e IP borrados) o se aceptó antes de los códigos, y no es del staff.
export function quitarJugadorDeEvento(nametag, eventoId) {
  const c = k(nametag);
  const j = datos.jugadores[c];
  if (!j) return !datos.staff[c];
  if (!(eventoId in j.eventos)) return false;
  delete j.eventos[eventoId];
  const vacio = !Object.keys(j.eventos).length;
  if (vacio) delete datos.jugadores[c];
  guardar();
  return vacio && !datos.staff[c];
}

// ─── Staff (/micodigo) ───────────────────────────────────────────────────────
// Registra (o cambia) el nametag de un miembro del staff. nuevo = true genera otro código (y obliga a verificarse otra vez).
export function registrarStaff(userId, nametag, nuevo = false) {
  const previo = staffDeUsuario(userId);
  const mismo = previo && k(previo.nametag) === k(nametag);
  if (previo && !mismo) delete datos.staff[k(previo.nametag)];
  const s = mismo && !nuevo
    ? previo
    : { nametag, userId, codigo: nuevoCodigo(), ip: null, verificadoEn: null, desde: Date.now() };
  s.nametag = nametag;
  datos.staff[k(nametag)] = s;
  datos.duenos[k(nametag)] = { nametag, userId, desde: Date.now() };
  // Si también está en algún evento, usa el mismo código
  if (datos.jugadores[k(nametag)]?.userId === userId) datos.jugadores[k(nametag)].codigo = s.codigo;
  guardar();
  return { staff: s, anterior: previo && !mismo ? previo.nametag : null };
}

// ─── IPs programadas (/ip con hora) ──────────────────────────────────────────
export const ipsProgramadas = () => Object.entries(datos.ipsProgramadas).map(([canalId, p]) => ({ canalId, ...p }));

export function programarIp(canalId, datosIp) {
  datos.ipsProgramadas[canalId] = datosIp;
  guardar(false);
}

export function quitarIpProgramada(canalId) {
  delete datos.ipsProgramadas[canalId];
  guardar(false);
}

export function actualizarIpProgramada(canalId, cambios) {
  if (!datos.ipsProgramadas[canalId]) return;
  Object.assign(datos.ipsProgramadas[canalId], cambios);
  guardar(false);
}

// ─── Mensajes de /mensajewhitelist y canales de /ip por evento ───────────────
export const DIR_DATOS = DIR;
export const mensajesDeEvento = (eventoId) => datos.mensajesEvento[eventoId] ?? [];

export function guardarMensajeEvento(eventoId, mensaje) {
  (datos.mensajesEvento[eventoId] ??= []).push(mensaje);
  guardar(false);
}

export function marcarMensajeEnviado(eventoId, mensajeId, userId) {
  const m = mensajesDeEvento(eventoId).find((x) => x.id === mensajeId);
  if (!m || m.enviadoA.includes(userId)) return;
  m.enviadoA.push(userId);
  guardar(false);
}

export const canalIpDe = (eventoId) => datos.canalesIp[eventoId] ?? null;
export const eventoDeCanalIp = (canalId) => Object.keys(datos.canalesIp).find((e) => datos.canalesIp[e].canalId === canalId) ?? null;

export function guardarCanalIp(eventoId, info) {
  datos.canalesIp[eventoId] = { ...(datos.canalesIp[eventoId] ?? {}), ...info };
  guardar(false);
}

export function quitarCanalIp(eventoId) {
  delete datos.canalesIp[eventoId];
  guardar(false);
}

// Borra los mensajes guardados y el canal de IP de un evento (devuelve los mensajes para borrar sus archivos)
export function limpiarSeguimientoEvento(eventoId) {
  const mensajes = mensajesDeEvento(eventoId);
  const canal = canalIpDe(eventoId);
  delete datos.mensajesEvento[eventoId];
  delete datos.canalesIp[eventoId];
  guardar(false);
  return { mensajes, canal };
}

// Eventos que tienen mensajes guardados o canal de IP
export const eventosConSeguimiento = () => [...new Set([...Object.keys(datos.mensajesEvento), ...Object.keys(datos.canalesIp)])];

// ─── Ranking (/puntos) ───────────────────────────────────────────────────────
// Suma (o resta, si es negativo) puntos. Nunca baja de 0; con 0 sale del ranking. Devuelve los puntos nuevos.
export function sumarPuntos(userId, cantidad) {
  const previo = datos.ranking.puntos[userId];
  const puntos = Math.max(0, (previo?.puntos ?? 0) + cantidad);
  if (puntos === 0) delete datos.ranking.puntos[userId];
  // «desde» = cuándo llegó a su puntuación actual: en un empate va delante quien llegó antes
  else datos.ranking.puntos[userId] = { puntos, desde: Date.now() };
  guardar(false);
  return puntos;
}

export const puntosDe = (userId) => datos.ranking.puntos[userId]?.puntos ?? 0;

// Todos ordenados de más a menos puntos: [{ userId, puntos, desde }]
export const clasificacion = () => Object.entries(datos.ranking.puntos)
  .map(([userId, p]) => ({ userId, ...p }))
  .sort((a, b) => b.puntos - a.puntos || a.desde - b.desde);

export function reiniciarPuntos() {
  const n = Object.keys(datos.ranking.puntos).length;
  datos.ranking.puntos = {};
  guardar(false);
  return n;
}

export const mensajeRanking = () => datos.ranking.mensajeId;
export function guardarMensajeRanking(id) {
  datos.ranking.mensajeId = id;
  guardar(false);
}

// ─── Registro de asistencia (se enciende cuando un op pone /intro) ───────────
export const asistenciaActiva = (eventoId) => Boolean(datos.asistenciaActiva[eventoId]);
export const eventosConAsistencia = () => Object.keys(datos.asistenciaActiva);

export function activarAsistencia(eventoId, por) {
  if (datos.asistenciaActiva[eventoId]) return false;
  datos.asistenciaActiva[eventoId] = { desde: Date.now(), por };
  guardar(false);
  return true;
}

export function terminarAsistencia(eventoId) {
  if (!datos.asistenciaActiva[eventoId]) return;
  delete datos.asistenciaActiva[eventoId];
  guardar(false);
}
export const infoAsistencia = (eventoId) => datos.asistenciaActiva[eventoId] ?? null;

// ─── Moderación automática ───────────────────────────────────────────────────
datos.moderacion ??= { activado: true, faltas: {} }; // faltas: userId -> [{ id, cuando, norma, gravedad, motivo, minutos, mensajeId }]
const DIA = 86_400_000;
export const moderacionActivada = () => datos.moderacion.activado !== false;

export function activarModeracion(activado) {
  datos.moderacion.activado = activado;
  guardar(false);
}

// Faltas de un usuario en los últimos X días (las más recientes al final)
export const faltasDe = (userId, dias = 30) =>
  (datos.moderacion.faltas[userId] ?? []).filter((f) => Date.now() - f.cuando < dias * DIA);

export const mensajeYaSancionado = (mensajeId) =>
  Object.values(datos.moderacion.faltas).some((l) => l.some((f) => f.mensajeId === mensajeId));

export function anadirFalta(userId, falta) {
  const f = { id: `${Date.now().toString(36)}${randomInt(1000, 10000)}`, cuando: Date.now(), ...falta };
  datos.moderacion.faltas[userId] = [...faltasDe(userId, 90), f]; // se guardan 90 días como mucho
  guardar(false);
  return f;
}

export function quitarFalta(userId, id) {
  const lista = datos.moderacion.faltas[userId] ?? [];
  const falta = lista.find((f) => f.id === id) ?? null;
  datos.moderacion.faltas[userId] = lista.filter((f) => f.id !== id);
  if (!datos.moderacion.faltas[userId].length) delete datos.moderacion.faltas[userId];
  guardar(false);
  return falta;
}

export function perdonarFaltas(userId) {
  const n = (datos.moderacion.faltas[userId] ?? []).length;
  delete datos.moderacion.faltas[userId];
  guardar(false);
  return n;
}

// Faltas de todos en las últimas X horas
export const faltasRecientes = (horas = 24) => Object.values(datos.moderacion.faltas)
  .flat().filter((f) => Date.now() - f.cuando < horas * 3_600_000);

// Falta que borró un mensaje concreto (para cuando alguien reporta un mensaje que ya no existe): { userId, ...falta } o null
export function faltaDeMensaje(mensajeId) {
  for (const [userId, lista] of Object.entries(datos.moderacion.faltas)) {
    const f = lista.find((x) => x.mensajeId === mensajeId);
    if (f) return { userId, ...f };
  }
  return null;
}

// ─── Eventos publicados con /crearevento (para /modificarevento) ─────────────
export const eventoPublicado = (eventoId) => datos.eventosPublicados[eventoId] ?? null;

export function guardarEventoPublicado(eventoId, info) {
  datos.eventosPublicados[eventoId] = { ...(datos.eventosPublicados[eventoId] ?? {}), ...info };
  guardar(false);
}

// Cambia el nombre del evento en los jugadores aceptados (el código y la IP no cambian)
export function renombrarEvento(eventoId, nombre) {
  let n = 0;
  for (const j of Object.values(datos.jugadores)) {
    if (!(eventoId in j.eventos)) continue;
    j.eventos[eventoId] = nombre;
    n++;
  }
  if (n) guardar(false);
  return n;
}

// ─── Invitaciones (puntos por traer gente) ───────────────────────────────────
// invitadoId -> { por, codigo, cuando, cuentaCreada, verificado, puntosVerificado, evento, seFue }
// Nunca se sobrescribe: si alguien sale y vuelve a entrar, cuenta la primera invitación (no se puede farmear)
datos.invitaciones ??= {};
export const invitacionDe = (invitadoId) => datos.invitaciones[invitadoId] ?? null;
export const invitadosPor = (userId) => Object.entries(datos.invitaciones)
  .filter(([, x]) => x.por === userId).map(([invitadoId, x]) => ({ invitadoId, ...x }));

export function guardarInvitacion(invitadoId, info) {
  if (datos.invitaciones[invitadoId]) return false;
  datos.invitaciones[invitadoId] = { cuando: Date.now(), verificado: null, puntosVerificado: 0, evento: null, seFue: null, ...info };
  guardar(false);
  return true;
}

export function actualizarInvitacion(invitadoId, cambios) {
  if (!datos.invitaciones[invitadoId]) return null;
  Object.assign(datos.invitaciones[invitadoId], cambios);
  guardar(false);
  return datos.invitaciones[invitadoId];
}

// ─── Actividad en el foro de la comunidad ────────────────────────────────────
// userId -> { pendientes: [{ id, t, hilo, texto, antes }], dia, premiosHoy, total }
datos.actividad ??= {};
const hoyMadrid = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' }); // AAAA-MM-DD

export function actividadDe(userId) {
  const a = datos.actividad[userId] ??= { pendientes: [], dia: hoyMadrid(), premiosHoy: 0, total: 0 };
  if (a.dia !== hoyMadrid()) { a.dia = hoyMadrid(); a.premiosHoy = 0; }
  return a;
}

export function anadirMensajeActividad(userId, mensaje) {
  const a = actividadDe(userId);
  a.pendientes.push(mensaje);
  guardar(false);
  return a.pendientes.length;
}

export function quitarMensajeActividad(mensajeId) {
  for (const a of Object.values(datos.actividad)) {
    const antes = a.pendientes.length;
    a.pendientes = a.pendientes.filter((m) => m.id !== mensajeId);
    if (a.pendientes.length !== antes) { guardar(false); return true; }
  }
  return false;
}

// Vacía los mensajes ya valorados y, si se premió, lo apunta en el día
export function cerrarTandaActividad(userId, premiado) {
  const a = actividadDe(userId);
  a.pendientes = [];
  if (premiado) { a.premiosHoy++; a.total++; }
  guardar(false);
  return a;
}

// ─── TEMPORAL: seguimiento de enlaces (config.js → seguimientoEnlaces) ───────
datos.seguimientoEnlaces ??= { mensajeId: null, miembros: {} }; // miembros: userId -> { nombre, cuando, codigo }
export const seguidos = () => Object.entries(datos.seguimientoEnlaces.miembros)
  .map(([userId, x]) => ({ userId, ...x })).sort((a, b) => a.cuando - b.cuando);
export const estaSeguido = (userId) => Boolean(datos.seguimientoEnlaces.miembros[userId]);
export function seguir(userId, info) {
  datos.seguimientoEnlaces.miembros[userId] = { cuando: Date.now(), ...info };
  guardar(false);
}
export function dejarDeSeguir(userId) {
  const habia = datos.seguimientoEnlaces.miembros[userId] ?? null;
  delete datos.seguimientoEnlaces.miembros[userId];
  if (habia) guardar(false);
  return habia;
}
export const mensajeSeguimiento = () => datos.seguimientoEnlaces.mensajeId;
export function guardarMensajeSeguimiento(id) {
  datos.seguimientoEnlaces.mensajeId = id;
  guardar(false);
}
