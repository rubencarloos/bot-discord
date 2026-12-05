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

// Al arrancar: suma los que ya constaban y quita los que se fueron mientras el bot estaba apagado
function sincronizar(client) {
  return enCola(async () => {
    const guild = (await canal(client)).guild;
    const miembros = await guild.members.fetch().catch(() => null);
    if (!miembros) return;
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
