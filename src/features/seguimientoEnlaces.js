// TEMPORAL: lista de la gente que ha entrado con los enlaces de una persona (config.js → seguimientoEnlaces).
//  · Un mensaje con la lista completa, que siempre queda el último del canal, en apartados con puntos:
//    🎮 uno por evento, con los que han participado (salen en su registro de asistencia; si están en varios, suman
//    los puntos de cada uno) · 💬 solo están en Discord (verificados, en ningún evento) · ⏳ no se han verificado.
//  · Un aviso cada vez que alguien entra con esos enlaces, se verifica o se va del servidor.
//  · Al arrancar, se añaden los que ya constaban como invitados por esa persona (y los extras puestos a mano)
//    y se quitan los que ya no están.
import { EmbedBuilder, Events } from 'discord.js';
import { seguimientoEnlaces as cfg, verificacion } from '../config.js';
import {
  dejarDeSeguir, estaSeguido, guardarMensajeSeguimiento, invitadosPor, mensajeSeguimiento, seguidos, seguir,
} from '../datos.js';
import { todosLosMiembros, ts } from '../util.js';
import { participantesAsistencia } from './asistencia.js';
import { alUsarInvitacion } from './invitaciones.js';

const MAX_DESCRIPCION = 3900;
const REFRESCO_MS = 10 * 60_000; // por si cambia el registro de asistencia o un rol sin que el bot lo vea
let antiguosRevisados = false; // los antiguos se buscan una vez por arranque
let ultimoTexto = null; // lo último publicado, para no editar si no ha cambiado nada
let cola = Promise.resolve(); // todo de uno en uno para que la lista no se duplique
const enCola = (f) => { cola = cola.then(f).catch((e) => console.error('Seguimiento de enlaces:', e.message)); return cola; };

const esDelOrigen = (usada) => usada.por === cfg.origenId || usada.canal === cfg.origenId;
const nombreDe = (user) => user.displayName ?? user.globalName ?? user.username;
const pts = (n) => `${n} pt${n === 1 ? '' : 's'}`;

async function canal(client) {
  const c = await client.channels.fetch(cfg.canalId).catch(() => null);
  if (!c?.isTextBased?.()) throw new Error(`no encuentro el canal ${cfg.canalId} o no es de texto`);
  return c;
}

// ─── Apartados ───────────────────────────────────────────────────────────────
// eventos: [{ id, nombre, ids: Set (o null si no se encontró el registro) }] · verificado(userId) -> boolean
// Quien ha estado en varios eventos sale en el apartado de cada uno.
export function clasificar(lista, eventos, verificado) {
  const enAlguno = (x) => eventos.some((e) => e.ids?.has(x.userId));
  const resto = lista.filter((x) => !enAlguno(x));
  return [
    ...eventos.map((e) => ({
      id: e.id, titulo: `🎮 Usuarios que han participado en ${e.nombre}`, puntos: cfg.puntos.participado, usuarios: lista.filter((x) => e.ids?.has(x.userId)),
    })),
    { id: 'discord', titulo: '💬 Usuarios que solo están en Discord', puntos: cfg.puntos.discord, usuarios: resto.filter((x) => verificado(x.userId)) },
    { id: 'sinVerificar', titulo: '⏳ Usuarios que no se han verificado', puntos: cfg.puntos.sinVerificar, usuarios: resto.filter((x) => !verificado(x.userId)) },
  ];
}

// Devuelve un mensaje por cada trozo: Discord no deja pasar de 6000 caracteres entre todos los embeds de un mensaje
export function construirLista(apartados, { avisos = [] } = {}) {
  const total = new Set(apartados.flatMap((a) => a.usuarios.map((x) => x.userId))).size;
  const puntos = apartados.reduce((s, a) => s + a.usuarios.length * a.puntos, 0);
  const lineas = [`Enlaces de <@${cfg.origenId}>`, `⭐ **${pts(puntos)}** en total`, ...avisos.map((a) => `-# ${a}`)];
  for (const a of apartados) {
    lineas.push('', `### ${a.titulo} · ${a.usuarios.length}`, `-# ${pts(a.puntos)} cada uno · ${pts(a.usuarios.length * a.puntos)}`);
    if (!a.usuarios.length) lineas.push('_Nadie._');
    a.usuarios.forEach((x, n) => lineas.push(`\`${String(n + 1).padStart(2, ' ')}.\` <@${x.userId}> · ${x.nombre ?? '?'} · ${ts(x.cuando, 'R')}${x.manual ? ' · ✋' : ''}`));
  }
  const trozos = [[]];
  let largo = 0;
  for (const l of lineas) {
    if (largo + l.length + 1 > MAX_DESCRIPCION) { trozos.push([]); largo = 0; }
    trozos.at(-1).push(l);
    largo += l.length + 1;
  }
  const embeds = trozos.map((t) => new EmbedBuilder().setColor(0x5865f2).setDescription(t.join('\n')));
  embeds[0].setTitle(`📋 Unidos con los enlaces · ${total}`);
  embeds.at(-1).setFooter({ text: 'Solo salen los que siguen en el servidor · ✋ añadido a mano · se actualiza solo' }).setTimestamp();
  return embeds.map((e) => ({ embeds: [e], allowedMentions: { parse: [] } }));
}

async function datosLista(client) {
  const c = await canal(client);
  const eventos = [];
  for (const { id, nombre } of cfg.eventos) {
    const r = await participantesAsistencia(client, id).catch((e) => { console.error('Seguimiento (asistencia):', e.message); return null; });
    eventos.push({ id, nombre: nombre ?? r?.nombre ?? `el evento ${id}`, ids: r?.ids ?? null });
  }
  const verificado = (id) => Boolean(c.guild.members.cache.get(id)?.roles.cache.has(verificacion.rolVerificadoId));
  const apartados = clasificar(seguidos(), eventos, verificado);
  const avisos = eventos.filter((e) => !e.ids)
    .map((e) => `⚠️ No encuentro el registro de asistencia de «${e.nombre}»: nadie cuenta como participante de ese evento.`);
  return { c, mensajes: construirLista(apartados, { avisos }), apartados };
}

const textoDe = (mensajes) => JSON.stringify(mensajes.map((p) => p.embeds[0].data.description));
const publicados = () => [mensajeSeguimiento() ?? []].flat(); // antes se guardaba un solo ID

// Borra la lista anterior y la vuelve a mandar, para que quede siempre la última del canal
async function publicarLista(client) {
  const { c, mensajes } = await datosLista(client);
  for (const id of publicados()) await c.messages.delete(id).catch(() => {});
  const ids = [];
  for (const p of mensajes) {
    ids.push((await c.send(p)).id);
    guardarMensajeSeguimiento([...ids]);
  }
  ultimoTexto = textoDe(mensajes);
}

// Cada rato: si algo ha cambiado (asistencia, roles), se edita la lista sin moverla
async function refrescar(client) {
  const { c, mensajes } = await datosLista(client);
  if (textoDe(mensajes) === ultimoTexto) return;
  const actuales = await Promise.all(publicados().map((id) => c.messages.fetch(id).catch(() => null)));
  if (actuales.length !== mensajes.length || actuales.includes(null)) return publicarLista(client);
  for (const [n, m] of actuales.entries()) await m.edit(mensajes[n]);
  ultimoTexto = textoDe(mensajes);
}

async function avisar(client, texto) {
  const c = await canal(client);
  await c.send({ content: texto, allowedMentions: { parse: [] } });
}

function alEntrar(member, usada) {
  if (!esDelOrigen(usada) || member.user.bot) return;
  return enCola(async () => {
    seguir(member.id, { nombre: nombreDe(member.user), codigo: usada.codigo });
    await avisar(member.client, `📥 **${nombreDe(member.user)}** (<@${member.id}>) se ha unido con el enlace \`${usada.codigo}\` · ahora son **${seguidos().length}**`);
    await publicarLista(member.client);
  });
}

function alSalir(member) {
  if (!estaSeguido(member.id)) return;
  return enCola(async () => {
    const habia = dejarDeSeguir(member.id);
    if (!habia) return;
    await avisar(member.client, `📤 **${habia.nombre ?? nombreDe(member.user)}** (<@${member.id}>) se ha ido del servidor · ahora son **${seguidos().length}**`);
    await publicarLista(member.client);
  });
}

// Se verifica (o le quitan el rol): cambia de apartado
function alCambiarRoles(antes, despues) {
  if (!estaSeguido(despues.id)) return;
  const tiene = despues.roles.cache.has(verificacion.rolVerificadoId);
  if (!antes.partial && antes.roles.cache.has(verificacion.rolVerificadoId) === tiene) return;
  return enCola(async () => {
    if (tiene) {
      // Si ya cuenta por algún evento, verificarse no le suma nada
      const { apartados } = await datosLista(despues.client);
      const suma = apartados.find((a) => a.id === 'discord').usuarios.some((x) => x.userId === despues.id);
      await avisar(despues.client, `✅ **${nombreDe(despues.user)}** (<@${despues.id}>) se ha verificado${suma ? ` · +${pts(cfg.puntos.discord - cfg.puntos.sinVerificar)}` : ''}`);
    }
    await publicarLista(despues.client);
  });
}

// ─── Los que entraron ANTES de que el bot vigilara las invitaciones ──────────
// Discord guarda con qué invitación entró cada miembro (lo que se ve en Ajustes → Miembros) y lo da su búsqueda de
// miembros (POST /guilds/{id}/members-search). No está documentada para bots: si falla, se avisa en el canal.
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

export async function entradasAntiguas(guild) {
  // Códigos de los enlaces del origen que siguen existiendo (por si Discord no da quién invitó)
  const invs = await guild.invites.fetch({ cache: false }).catch(() => null);
  const codigos = new Set([...(invs?.values() ?? [])]
    .filter((x) => (x.inviterId ?? x.inviter?.id) === cfg.origenId || x.channelId === cfg.origenId).map((x) => x.code));
  const encontrados = new Map();
  const vistos = new Set();
  let despues = null;
  for (let pagina = 0; pagina < 200; pagina++) {
    let r = null;
    for (let intento = 0; intento < 4; intento++) {
      r = await guild.client.rest.post(`/guilds/${guild.id}/members-search`, {
        body: { limit: 250, sort: 2, ...(despues ? { after: despues } : {}) }, // 2 = los más antiguos primero
      });
      if (!r?.retry_after || Array.isArray(r?.members)) break; // Discord aún está preparando el índice: esperar
      await esperar(Math.min(Number(r.retry_after) * 1000 || 5000, 30_000));
    }
    const lista = Array.isArray(r?.members) ? r.members : null;
    if (!lista) throw new Error(`respuesta inesperada de Discord: ${JSON.stringify(r).slice(0, 150)}`);
    let nuevos = 0;
    for (const x of lista) {
      const user = x.member?.user;
      if (!user?.id || vistos.has(user.id)) continue;
      vistos.add(user.id);
      nuevos++;
      if (user.bot) continue;
      if (x.inviter_id === cfg.origenId || (x.source_invite_code && codigos.has(x.source_invite_code))) {
        encontrados.set(user.id, {
          nombre: x.member.nick ?? user.global_name ?? user.username,
          codigo: x.source_invite_code ?? '?',
          cuando: x.member.joined_at ? Date.parse(x.member.joined_at) : Date.now(),
        });
      }
    }
    const ultimo = lista.at(-1)?.member;
    if (lista.length < 250 || !nuevos || !ultimo?.user?.id) break;
    despues = { user_id: ultimo.user.id, guild_joined_at: Date.parse(ultimo.joined_at) };
  }
  return { encontrados, revisados: vistos.size };
}

// Al arrancar: suma los que ya constaban y quita los que se fueron mientras el bot estaba apagado
function sincronizar(client) {
  return enCola(async () => {
    const c = await canal(client);
    const guild = c.guild;
    const miembros = await todosLosMiembros(guild).catch((e) => { console.error('Seguimiento (miembros):', e.message); return null; });
    if (!miembros) return;
    if (!antiguosRevisados) {
      try {
        const { encontrados, revisados } = await entradasAntiguas(guild);
        const nuevos = [...encontrados].filter(([id]) => miembros.has(id) && !estaSeguido(id));
        for (const [id, info] of nuevos) seguir(id, info);
        antiguosRevisados = true;
        console.log(`📋 Seguimiento: revisados ${revisados} miembros, ${encontrados.size} entraron con los enlaces (${nuevos.length} nuevos en la lista)`);
        if (nuevos.length) await avisar(client, `🔎 He revisado a los **${revisados}** miembros del servidor: **${nuevos.length}** entraron con estos enlaces antes de que empezara a vigilarlos y los he añadido a la lista.`);
      } catch (e) {
        console.error('Seguimiento (entradas antiguas):', e.message);
        await avisar(client, `⚠️ No he podido ver con qué enlace entraron los miembros antiguos (\`${String(e.message).slice(0, 200)}\`). Solo salen los que el bot ha visto entrar.`);
        antiguosRevisados = true;
      }
    }
    for (const x of invitadosPor(cfg.origenId)) {
      const m = miembros.get(x.invitadoId);
      if (m && !estaSeguido(x.invitadoId)) seguir(x.invitadoId, { nombre: nombreDe(m.user), codigo: x.codigo, cuando: x.cuando });
    }
    // Los añadidos a mano (config.js → extras)
    for (const id of cfg.extras ?? []) {
      const m = miembros.get(id);
      if (!m) { console.log(`📋 Seguimiento: el extra ${id} no está en el servidor`); continue; }
      if (!estaSeguido(id)) seguir(id, { nombre: nombreDe(m.user), codigo: 'a mano', cuando: m.joinedTimestamp ?? Date.now(), manual: true });
    }
    const idos = seguidos().filter((x) => !miembros.has(x.userId));
    for (const x of idos) dejarDeSeguir(x.userId);
    if (idos.length) {
      await avisar(client, `📤 Se han ido del servidor mientras el bot estaba apagado: ${idos.map((x) => `**${x.nombre ?? '?'}** (<@${x.userId}>)`).join(', ')} · ahora son **${seguidos().length}**`);
    }
    await publicarLista(client);
  });
}

export function registrarSeguimientoEnlaces(client) {
  if (!cfg.activado) return;
  alUsarInvitacion.add(alEntrar);
  client.on(Events.GuildMemberRemove, alSalir);
  client.on(Events.GuildMemberUpdate, alCambiarRoles);
  client.once(Events.ClientReady, () => {
    sincronizar(client);
    setInterval(() => enCola(() => refrescar(client)), REFRESCO_MS).unref?.();
  });
}

export const _test = { alEntrar, alSalir, alCambiarRoles, sincronizar, refrescar, esperar: () => cola };
