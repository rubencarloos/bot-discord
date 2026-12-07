// Inscripciones del registro de eventos: una por usuario y evento.
// · Al terminar un formulario se borran las inscripciones anteriores de esa persona para ese evento.
// · Si alguien se va del Discord se borran sus inscripciones.
// · Al arrancar se borran los duplicados que ya había y las de quien ya no está en el servidor.
// Borrar una inscripción aceptada deshace la aceptación: código, whitelist y canal de la IP.
import { ChannelType, Events } from 'discord.js';
import { eventos as cfg } from '../config.js';
import { quitarJugadorDeEvento } from '../datos.js';
import { exarotonConfigurado, quitarWhitelist } from '../exaroton.js';
import { todosLosMiembros } from '../util.js';
import { mensajesDelRegistro } from './whitelist.js';

// `${userId}:${eventoId}` -> Set de ids (en un foro, el id del hilo es el de su primer mensaje)
const indice = new Map();
let cargado = Promise.resolve();
const clave = (userId, eventoId) => `${userId}:${eventoId}`;

export function leerInscripcion(m) {
  const e = m?.embeds?.[0];
  const eventoId = e?.footer?.text?.match(/evento:(\d{15,})/)?.[1];
  const campo = (txt) => e?.fields?.find((f) => f.name.includes(txt))?.value ?? '';
  const userId = campo('Usuario de Discord').match(/`(\d{15,})`/)?.[1];
  if (!eventoId || !userId) return null;
  return {
    id: m.id, userId, eventoId, cuando: m.createdTimestamp ?? 0,
    aceptada: e.footer.text.startsWith('Aceptado'),
    nametag: campo('Usuario Minecraft').match(/`([^`]+)`/)?.[1] ?? null,
  };
}

function anotar(ins) {
  const c = clave(ins.userId, ins.eventoId);
  if (!indice.has(c)) indice.set(c, new Set());
  indice.get(c).add(ins.id);
}
function olvidar(id) {
  for (const [c, ids] of indice) if (ids.delete(id) && !ids.size) indice.delete(c);
}

const registro = (client) => client.channels.fetch(cfg.registroId).catch(() => null);
const esForo = (reg) => reg.type === ChannelType.GuildForum;

// Vuelve a leer la inscripción (puede haberse aceptado o borrado a mano desde que se apuntó)
async function traer(client, reg, id) {
  if (esForo(reg)) {
    const hilo = await client.channels.fetch(id).catch(() => null);
    return hilo?.fetchStarterMessage ? hilo.fetchStarterMessage().catch(() => null) : null;
  }
  return reg.messages.fetch(id).catch(() => null);
}

// Inscripciones que siguen existiendo de una persona (y de un evento, si se indica): [{ mensaje, ...inscripción }]
async function vigentes(client, reg, userId, eventoId = null) {
  const ids = eventoId
    ? [...(indice.get(clave(userId, eventoId)) ?? [])]
    : [...indice].filter(([c]) => c.startsWith(`${userId}:`)).flatMap(([, s]) => [...s]);
  const lista = [];
  for (const id of ids) {
    const m = await traer(client, reg, id);
    const ins = leerInscripcion(m);
    if (!ins || ins.userId !== userId || (eventoId && ins.eventoId !== eventoId)) { olvidar(id); continue; }
    lista.push({ mensaje: m, ...ins });
  }
  return lista;
}

// ¿Ya ha hecho el formulario de este evento? Devuelve sus inscripciones ([] si no)
export async function inscripcionesDe(client, userId, eventoId) {
  await cargado;
  const reg = await registro(client);
  return reg ? vigentes(client, reg, userId, eventoId) : [];
}

// Borra una inscripción. Si estaba aceptada se deshace la aceptación, salvo lo que siga cubriendo otra:
// mismoNametag = no tocar código ni whitelist · mantenerCanal = no quitarle del canal de la IP
async function borrar(client, reg, ins, motivo, { mismoNametag = false, mantenerCanal = false } = {}) {
  const ok = esForo(reg) && ins.mensaje.channel?.isThread?.()
    ? await ins.mensaje.channel.delete(motivo).then(() => true).catch(() => false)
    : await ins.mensaje.delete().then(() => true).catch(() => false);
  if (!ok) return false;
  olvidar(ins.id);
  if (!ins.aceptada) return true;
  if (ins.nametag && !mismoNametag && quitarJugadorDeEvento(ins.nametag, ins.eventoId) && exarotonConfigurado()) {
    await quitarWhitelist(ins.nametag).catch((e) => console.error(`Inscripciones: no pude quitar a ${ins.nametag} de la whitelist:`, e.message));
  }
  if (!mantenerCanal) {
    try {
      const { quitarDelCanalIp } = await import('./ip.js');
      await quitarDelCanalIp(client, ins.eventoId, ins.userId);
    } catch (e) { console.error('Inscripciones: quitando del canal de la IP:', e.message); }
  }
  return true;
}

// Se ha registrado un formulario nuevo: se borran los anteriores de esa persona para ese evento
export async function trasRegistrar(client, { id, userId, eventoId }) {
  await cargado;
  const reg = await registro(client);
  if (!reg) return 0;
  let borradas = 0;
  for (const ins of await vigentes(client, reg, userId, eventoId)) {
    if (ins.id === id) continue;
    if (await borrar(client, reg, ins, 'Formulario repetido: vale el nuevo')) borradas++;
  }
  anotar({ id, userId, eventoId });
  if (borradas) console.log(`Inscripciones: ${borradas} formulario(s) anterior(es) de ${userId} borrado(s) al hacer uno nuevo`);
  return borradas;
}

// Se ha ido del servidor: fuera todas sus inscripciones
async function alSalir(member) {
  await cargado;
  const reg = await registro(member.client);
  if (!reg) return;
  let borradas = 0;
  for (const ins of await vigentes(member.client, reg, member.id)) {
    if (await borrar(member.client, reg, ins, 'Se ha ido del servidor')) borradas++;
  }
  if (borradas) console.log(`Inscripciones: ${member.user?.username ?? member.id} se ha ido, ${borradas} formulario(s) borrado(s)`);
}

// Se queda la aceptada más reciente; si ninguna está aceptada, la más reciente
const preferida = (a, b) => (a.aceptada !== b.aceptada ? (a.aceptada ? a : b) : (a.cuando >= b.cuando ? a : b));

// Al arrancar: lee el registro, apunta cada inscripción y limpia lo que sobra
async function escanear(client) {
  const reg = await registro(client);
  if (!reg) return console.warn('Inscripciones: no encuentro el canal de registro');
  const grupos = new Map();
  for (const m of await mensajesDelRegistro(reg)) {
    if (m.author?.id !== client.user.id) continue;
    const ins = leerInscripcion(m);
    if (!ins) continue;
    anotar(ins);
    const c = clave(ins.userId, ins.eventoId);
    if (!grupos.has(c)) grupos.set(c, []);
    grupos.get(c).push({ mensaje: m, ...ins });
  }

  // Quien ya no está en el servidor (si no se puede leer la lista de miembros, no se borra nada)
  let fuera = 0;
  const miembros = await todosLosMiembros(reg.guild).catch((e) => { console.warn('Inscripciones: no pude leer los miembros:', e.message); return null; });
  if (miembros) {
    const usuarios = new Set([...grupos.values()].map((g) => g[0].userId));
    for (const userId of usuarios) {
      if (miembros.has(userId)) continue;
      const seFue = await reg.guild.members.fetch({ user: userId, force: true }).then(() => false).catch((e) => e.code === 10007);
      if (!seFue) continue;
      for (const [c, g] of grupos) {
        if (!c.startsWith(`${userId}:`)) continue;
        for (const ins of g) if (await borrar(client, reg, ins, 'Ya no está en el servidor')) fuera++;
        grupos.delete(c);
      }
    }
  }

  // Duplicados del mismo evento
  let duplicadas = 0;
  for (const g of grupos.values()) {
    if (g.length < 2) continue;
    const queda = g.reduce(preferida);
    for (const ins of g) {
      if (ins === queda) continue;
      const mismoNametag = queda.aceptada && ins.nametag?.toLowerCase() === queda.nametag?.toLowerCase();
      if (await borrar(client, reg, ins, 'Formulario duplicado del mismo evento', { mismoNametag, mantenerCanal: queda.aceptada })) duplicadas++;
    }
  }
  console.log(`Inscripciones: ${indice.size} apuntadas · ${duplicadas} duplicada(s) y ${fuera} de gente que ya no está borradas`);
}

export function registrarInscripciones(client) {
  client.once(Events.ClientReady, () => {
    cargado = escanear(client).catch((e) => console.error('Inscripciones: revisando el registro:', e.message));
  });
  client.on(Events.GuildMemberRemove, (member) => {
    alSalir(member).catch((e) => console.error('Inscripciones: al irse alguien:', e.message));
  });
}

export const _test = { indice, escanear, alSalir, esperar: () => cargado };
