// /ip: crea un canal privado solo con los jugadores aceptados de un evento y, a la hora indicada
// (o tras una cuenta atrás), publica la IP en grande mencionándolos a todos a la vez.
// La publicación programada se guarda en disco, así que sobrevive a los reinicios del bot.
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, Events, MessageFlags,
  PermissionFlagsBits as P,
} from 'discord.js';
import {
  actualizarIpProgramada, canalIpDe, eventoDeCanalIp, guardarCanalIp, ipsProgramadas, programarIp, quitarCanalIp, quitarIpProgramada,
} from '../datos.js';
import { esCanalIp, nivelDe, rolesDesdeNivel, ts } from '../util.js';
import { madridAUtc } from './crearEvento.js';
import { nombreEventoRegistro, precargarEventos } from './eliminarFormularios.js';
import { destinatarios } from './mensajeWhitelist.js';

export const ipCfg = {
  categoriaId: '1573652090109038602', // categoría donde se crea el canal de la IP
  nivel: 5, // quién puede usar /ip y borrar el canal
  nivelStaffVe: 1, // el staff desde este nivel también ve el canal
};

const MAX_ESPERA = 2 ** 31 - 1; // límite de setTimeout (~24 días)
const temporizadores = new Map(); // id del canal -> timeout
export const nombreCanal = (nombre) => `ip-${nombre}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 90) || 'ip-evento';

// "HH:MM" de hoy en hora española -> timestamp (o null si no es válida)
function horaDeHoy(texto) {
  const m = texto.trim().match(/^([01]?\d|2[0-3])[:.]([0-5]\d)$/);
  if (!m) return null;
  const hoy = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date()).map((p) => [p.type, p.value]));
  return madridAUtc(Number(hoy.year), Number(hoy.month), Number(hoy.day), Number(m[1]), Number(m[2]));
}

const menciones = (ids) => ids.map((id) => `<@${id}>`);

// ─── Publicar la IP ──────────────────────────────────────────────────────────
async function publicar(client, canalId) {
  temporizadores.delete(canalId);
  const p = ipsProgramadas().find((x) => x.canalId === canalId);
  if (!p) return;
  quitarIpProgramada(canalId);
  const canal = await client.channels.fetch(canalId).catch(() => null);
  if (!canal) return; // lo borraron antes de tiempo
  if (p.eventoId) guardarCanalIp(p.eventoId, { publicada: true });
  const ids = p.usuarios;
  await canal.send({
    content: `# 🚀 LA IP ES: \`${p.ip}\`\n${menciones(ids.slice(0, 60)).join(' ')}`,
    allowedMentions: { users: ids.slice(0, 60) },
  });
  for (let n = 60; n < ids.length; n += 60) {
    await canal.send({ content: menciones(ids.slice(n, n + 60)).join(' '), allowedMentions: { users: ids.slice(n, n + 60) } });
  }
  await canal.send({
    embeds: [new EmbedBuilder().setColor(0x57f287).setDescription(`📋 Copia la IP: \`${p.ip}\`\n🔐 Al entrar, recuerda poner \`/verificacion TUCODIGO\`.\n\n¡Mucha suerte! 🍀`)],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('ip:borrar').setLabel('Borrar canal (staff)').setEmoji('🗑️').setStyle(ButtonStyle.Danger),
    )],
  });
}

function agendar(client, canalId, cuando) {
  clearTimeout(temporizadores.get(canalId));
  const espera = cuando - Date.now();
  // Para esperas muy largas se vuelve a programar por tramos
  const t = espera > MAX_ESPERA
    ? setTimeout(() => agendar(client, canalId, cuando), MAX_ESPERA)
    : setTimeout(() => publicar(client, canalId).catch((e) => console.error('Publicando IP:', e)), Math.max(0, espera));
  temporizadores.set(canalId, t);
}

// ─── Comando ─────────────────────────────────────────────────────────────────
export async function comandoIp(i) {
  if (nivelDe(i.member) < ipCfg.nivel) {
    return i.reply({ content: `⛔ Solo el nivel de autoridad ${ipCfg.nivel} puede usar este comando.`, flags: MessageFlags.Ephemeral });
  }
  const ip = i.options.getString('ip', true).trim();
  const eventoId = i.options.getString('evento', true).match(/\d{15,}/)?.[0];
  const horaTexto = i.options.getString('hora');
  if (!eventoId) return i.reply({ content: '❌ Elige el evento de la lista.', flags: MessageFlags.Ephemeral });

  let cuando;
  if (horaTexto) {
    cuando = horaDeHoy(horaTexto);
    if (!cuando) return i.reply({ content: '❌ La hora tiene que ir en formato **HH:MM** (por ejemplo `18:30`).', flags: MessageFlags.Ephemeral });
    if (cuando <= Date.now()) return i.reply({ content: `❌ Las **${horaTexto.trim()}** de hoy ya han pasado. Pon una hora más tarde.`, flags: MessageFlags.Ephemeral });
  } else {
    cuando = Date.now() + (i.options.getInteger('cuenta_atras') ?? 10) * 1000;
  }
  await i.deferReply({ flags: MessageFlags.Ephemeral });

  const categoria = await i.guild.channels.fetch(ipCfg.categoriaId).catch(() => null);
  if (!categoria) return i.editReply(`❌ No encuentro la categoría ${ipCfg.categoriaId}.`);

  // Jugadores aceptados de ese evento que siguen en el servidor
  const lista = await destinatarios(i.guild, eventoId, true).catch((e) => e);
  if (lista instanceof Error) return i.editReply(`❌ ${lista.message}`);
  const dentro = [];
  const fuera = [];
  for (const d of lista) {
    if (await i.guild.members.fetch(d.userId).catch(() => null)) dentro.push(d);
    else fuera.push(d);
  }
  if (!dentro.length) return i.editReply('ℹ️ No hay jugadores aceptados de ese evento en el servidor.');
  if (dentro.length > 90) return i.editReply(`❌ Son ${dentro.length} jugadores y un canal solo admite unos 90 permisos individuales.`);

  const evento = await i.guild.scheduledEvents.fetch(eventoId).catch(() => null);
  if (!evento && !nombreEventoRegistro(eventoId)) await precargarEventos(i.guild);
  const nombre = evento?.name ?? nombreEventoRegistro(eventoId) ?? 'evento';
  const ids = dentro.map((d) => d.userId);

  const canal = await i.guild.channels.create({
    name: nombreCanal(nombre),
    type: ChannelType.GuildText,
    parent: categoria.type === ChannelType.GuildCategory ? categoria.id : categoria.parentId ?? undefined,
    topic: `IP del evento ${nombre} · evento:${eventoId}`,
    permissionOverwrites: [
      { id: i.guild.roles.everyone.id, deny: [P.ViewChannel] },
      { id: i.client.user.id, allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.EmbedLinks, P.ManageChannels] },
      ...rolesDesdeNivel(i.guild, ipCfg.nivelStaffVe).map((id) => ({ id, allow: [P.ViewChannel, P.ReadMessageHistory] })),
      // Los jugadores solo pueden leer (así nadie tapa la IP escribiendo)
      ...ids.map((id) => ({ id, allow: [P.ViewChannel, P.ReadMessageHistory], deny: [P.SendMessages, P.AddReactions, P.CreatePublicThreads, P.CreatePrivateThreads] })),
    ],
  });

  // Se guarda antes de avisar, por si el bot se reinicia mientras espera
  programarIp(canal.id, { ip, cuando, usuarios: ids, nombre, eventoId });
  guardarCanalIp(eventoId, { canalId: canal.id, ip, cuando, publicada: false });
  agendar(i.client, canal.id, cuando);

  await canal.send({
    embeds: [new EmbedBuilder()
      .setColor(0xfee75c)
      .setTitle(`⏳ IP del evento · ${nombre}`)
      .setDescription(`La IP aparecerá aquí **${horaTexto ? `a las ${ts(cuando, 't')}` : 'en unos segundos'}** (${ts(cuando, 'R')}).\n\nCuando salga, **os mencionaré a todos a la vez**. Estad atentos: **entrarán los más rápidos**. 🏁`)],
  });
  return i.editReply(`✅ Canal ${canal} creado con **${ids.length}** jugador(es). La IP se publicará ${ts(cuando, 'F')} (${ts(cuando, 'R')}) mencionándolos a todos.${fuera.length ? `\n⚠️ ${fuera.length} aceptado(s) ya no están en el servidor: ${fuera.map((f) => `\`${f.nametag}\``).join(', ')}` : ''}`);
}

export function registrarIp(client) {
  // Al arrancar, volver a programar las IPs pendientes (si la hora ya pasó, se publican ya)
  client.once(Events.ClientReady, () => {
    for (const p of ipsProgramadas()) agendar(client, p.canalId, p.cuando);
  });

  client.on(Events.InteractionCreate, async (i) => {
    if (!i.isButton() || i.customId !== 'ip:borrar') return;
    if (nivelDe(i.member) < ipCfg.nivel) {
      await i.reply({ content: `⛔ Solo el nivel de autoridad ${ipCfg.nivel} puede borrar este canal.`, flags: MessageFlags.Ephemeral }).catch(() => {});
      return;
    }
    await i.reply({ content: '🗑️ Borrando el canal en 5 segundos…' }).catch(() => {});
    setTimeout(() => i.channel?.delete('Canal de IP del evento borrado por el staff').catch(() => {}), 5000);
  });

  // Si borran el canal: se cancela la IP pendiente y se olvida el canal del evento
  client.on(Events.ChannelDelete, (c) => {
    const eventoId = eventoDeCanalIp(c.id);
    if (eventoId) quitarCanalIp(eventoId);
    if (!temporizadores.has(c.id)) return;
    clearTimeout(temporizadores.get(c.id));
    temporizadores.delete(c.id);
    quitarIpProgramada(c.id);
  });
}

// Jugador aceptado después de usar /ip: se le añade al canal. Si la IP ya salió, se le menciona con ella;
// si no, se le apunta para mencionarle cuando salga. Devuelve true si se le ha añadido.
export async function agregarAlCanalIp(client, eventoId, userId) {
  let info = canalIpDe(eventoId);
  let canal = info ? await client.channels.fetch(info.canalId).catch(() => null) : null;
  if (canal && !esCanalIp(canal, eventoId)) canal = null; // apuntado mal (p. ej. un formulario): se olvida
  if (info && !canal) quitarCanalIp(eventoId);
  // Si no está apuntado (canal creado antes de esta función, o datos perdidos), se busca en la categoría
  if (!canal) {
    const encontrado = await buscarCanalIp(client, eventoId);
    if (!encontrado) return false;
    ({ canal, info } = encontrado);
    guardarCanalIp(eventoId, info);
  }
  await canal.permissionOverwrites.edit(userId, {
    ViewChannel: true, ReadMessageHistory: true, SendMessages: false, AddReactions: false, CreatePublicThreads: false, CreatePrivateThreads: false,
  });
  if (!info.publicada) {
    // Se le apunta para mencionarle junto a todos cuando salga la IP
    const p = ipsProgramadas().find((x) => x.canalId === canal.id);
    if (p && !p.usuarios.includes(userId)) actualizarIpProgramada(canal.id, { usuarios: [...p.usuarios, userId] });
  }
  // Mención que se borra sola: le llega el aviso y el canal le aparece, pero no queda nada a la vista de los demás
  const aviso = await canal.send({
    content: info.publicada ? `<@${userId}> 👆 La IP está arriba.` : `<@${userId}>`,
    allowedMentions: { users: [userId] },
  });
  setTimeout(() => aviso.delete().catch(() => {}), 5000).unref?.();
  return true;
}

// Se ha deshecho su aceptación: se le quita el acceso al canal de la IP y de la lista para mencionarle
export async function quitarDelCanalIp(client, eventoId, userId) {
  const info = canalIpDe(eventoId);
  let canal = info ? await client.channels.fetch(info.canalId).catch(() => null) : null;
  if (canal && !esCanalIp(canal, eventoId)) canal = null;
  canal ??= (await buscarCanalIp(client, eventoId))?.canal;
  if (!canal) return false;
  const p = ipsProgramadas().find((x) => x.canalId === canal.id);
  if (p?.usuarios.includes(userId)) actualizarIpProgramada(canal.id, { usuarios: p.usuarios.filter((u) => u !== userId) });
  if (!canal.permissionOverwrites.cache?.has(userId)) return false;
  await canal.permissionOverwrites.delete(userId, 'Inscripción del evento borrada');
  return true;
}

// Busca en la categoría el canal cuyo tema acaba en "evento:<id>" y mira si la IP ya se publicó
async function buscarCanalIp(client, eventoId) {
  const categoria = await client.channels.fetch(ipCfg.categoriaId).catch(() => null);
  if (!categoria?.guild) return null;
  const canales = await categoria.guild.channels.fetch().catch(() => categoria.guild.channels.cache);
  const canal = [...canales.values()].find((c) => c?.parentId === categoria.id && esCanalIp(c, eventoId));
  if (!canal) return null;
  const mensajes = await canal.messages.fetch({ limit: 50 }).catch(() => new Map());
  const conIp = [...mensajes.values()].find((m) => m.author?.id === client.user.id && /LA IP ES: `[^`]+`/.test(m.content ?? ''));
  const programada = ipsProgramadas().find((x) => x.canalId === canal.id);
  return {
    canal,
    info: conIp
      ? { canalId: canal.id, ip: conIp.content.match(/LA IP ES: `([^`]+)`/)[1], publicada: true }
      : { canalId: canal.id, ip: programada?.ip ?? null, cuando: programada?.cuando ?? null, publicada: false },
  };
}

export const _test = { horaDeHoy, publicar, agendar };
