// TEMPORAL: lista de la gente que ha entrado con los enlaces de una persona (config.js → seguimientoEnlaces).
//  · Un mensaje con la lista completa, que siempre queda el último del canal.
//  · Un aviso cada vez que alguien entra con esos enlaces o se va del servidor.
//  · Al arrancar, se añaden los que ya constaban como invitados por esa persona y se quitan los que ya no están.
import { EmbedBuilder, Events } from 'discord.js';
import { seguimientoEnlaces as cfg } from '../config.js';
import {
  dejarDeSeguir, estaSeguido, guardarMensajeSeguimiento, invitadosPor, mensajeSeguimiento, seguidos, seguir,
} from '../datos.js';
import { ts } from '../util.js';
import { alUsarInvitacion } from './invitaciones.js';

const MAX_DESCRIPCION = 3900;
let antiguosRevisados = false; // los antiguos se buscan una vez por arranque
let cola = Promise.resolve(); // todo de uno en uno para que la lista no se duplique
const enCola = (f) => { cola = cola.then(f).catch((e) => console.error('Seguimiento de enlaces:', e.message)); return cola; };

const esDelOrigen = (usada) => usada.por === cfg.origenId || usada.canal === cfg.origenId;
const nombreDe = (user) => user.displayName ?? user.globalName ?? user.username;

async function canal(client) {
  const c = await client.channels.fetch(cfg.canalId).catch(() => null);
  if (!c?.isTextBased?.()) throw new Error(`no encuentro el canal ${cfg.canalId} o no es de texto`);
  return c;
}

export function construirLista(lista) {
  const lineas = lista.map((x, n) => `\`${String(n + 1).padStart(2, ' ')}.\` <@${x.userId}> · ${x.nombre ?? '?'} · ${ts(x.cuando, 'R')}`);
  const trozos = [[]];
  let largo = 0;
  for (const l of lineas) {
    if (largo + l.length + 1 > MAX_DESCRIPCION) { trozos.push([]); largo = 0; }
    trozos.at(-1).push(l);
    largo += l.length + 1;
  }
  const embeds = trozos.slice(0, 10).map((t) => new EmbedBuilder().setColor(0x5865f2).setDescription(t.join('\n') || '_Todavía no ha entrado nadie con estos enlaces._'));
  embeds[0].setTitle(`📋 Unidos con los enlaces · ${lista.length}`)
    .setDescription(`Enlaces de <@${cfg.origenId}>\n\n${embeds[0].data.description}`);
  embeds.at(-1).setFooter({ text: 'Solo salen los que siguen en el servidor · se actualiza solo' }).setTimestamp();
  return { embeds, allowedMentions: { parse: [] } };
}

// Borra la lista anterior y la vuelve a mandar, para que quede siempre la última del canal
async function publicarLista(client) {
  const c = await canal(client);
  const anterior = mensajeSeguimiento();
  if (anterior) await c.messages.delete(anterior).catch(() => {});
  const m = await c.send(construirLista(seguidos()));
  guardarMensajeSeguimiento(m.id);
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
    const miembros = await guild.members.fetch().catch(() => null);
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
  client.once(Events.ClientReady, () => sincronizar(client));
}

export const _test = { alEntrar, alSalir, sincronizar, esperar: () => cola };
