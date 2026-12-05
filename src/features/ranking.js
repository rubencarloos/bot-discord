// Ranking de puntos: /puntos ver (todos), /puntosstaff añadir | remover | reiniciar y el mensaje del top 10 (el bot lo edita solo)
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelFlags, ChannelType, EmbedBuilder, MessageFlags, ThreadAutoArchiveDuration,
} from 'discord.js';
import { ligaPuntos, ranking as cfg } from '../config.js';
import {
  actividadDe, clasificacion, guardarMensajeRanking, invitacionDe, invitadosPor, mensajeRanking, puntosDe, reiniciarPuntos, sumarPuntos,
} from '../datos.js';
import { nivelDe } from '../util.js';

const PUESTOS = 10;
const NOMBRE_HILO = '🏆 Top 10 Ranked';
const ICONOS = { 1: '🥇', 2: '🥈', 3: '🥉', 4: '4️⃣', 5: '5️⃣', 6: '6️⃣', 7: '7️⃣', 8: '8️⃣', 9: '9️⃣', 10: '🔟' };
const fmt = (n) => n.toLocaleString('es-ES');

// Barra de progreso comparada con el primero: ▰▰▰▰▰▱▱▱▱▱
function barra(puntos, maximo) {
  const llenos = maximo ? Math.max(1, Math.round((puntos / maximo) * 10)) : 0;
  return '▰'.repeat(llenos) + '▱'.repeat(10 - llenos);
}

function linea(puesto, j, maximo) {
  if (!j) return `${ICONOS[puesto]} **#${puesto}** ⬛ *Puesto libre*`;
  const pts = `**${fmt(j.puntos)}** pt${j.puntos === 1 ? '' : 's'}`;
  if (puesto === 1) return `👑 **#1** · <@${j.userId}> 👑\n> ${ICONOS[1]} ${pts}  \`${barra(j.puntos, maximo)}\``;
  if (puesto <= 3) return `${ICONOS[puesto]} **#${puesto}** · <@${j.userId}>\n> ${pts}  \`${barra(j.puntos, maximo)}\``;
  return `${ICONOS[puesto]} **#${puesto}** <@${j.userId}> · ${pts}  \`${barra(j.puntos, maximo)}\``;
}

// El top 10 va del puesto 10 (arriba) al 1 (abajo), con el podio al final
export async function embedTop(guild) {
  const lista = clasificacion();
  const top = lista.slice(0, PUESTOS);
  const maximo = top[0]?.puntos ?? 0;
  const resto = [];
  const podio = [];
  for (let puesto = PUESTOS; puesto >= 1; puesto--) (puesto <= 3 ? podio : resto).push(linea(puesto, top[puesto - 1], maximo));

  const descripcion = [
    '*Los 10 mejores jugadores de Tmb Studio. Cada punto cuenta.* ⚔️',
    '',
    '━━━━━━━━ 🎖️ **CLASIFICACIÓN** 🎖️ ━━━━━━━━',
    '',
    resto.join('\n'),
    '',
    '━━━━━━━━━━ 🏅 **PODIO** 🏅 ━━━━━━━━━━',
    '',
    podio.join('\n\n'),
    '',
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
    lista.length > PUESTOS ? `👥 **${lista.length}** jugadores en el ranking · ¡Sube al top!` : `👥 **${lista.length}** jugador(es) en el ranking`,
  ].join('\n');

  const embed = new EmbedBuilder()
    .setColor(0xf1c40f)
    .setAuthor({ name: `${guild.name} · Ranked`, iconURL: guild.iconURL() ?? undefined })
    .setTitle('🏆 ═══ TOP 10 RANKED ═══ 🏆')
    .setDescription(descripcion)
    .setFooter({ text: 'Se actualiza solo · Última actualización' })
    .setTimestamp();
  if (top[0]) {
    const primero = await guild.client.users.fetch(top[0].userId).catch(() => null);
    if (primero) embed.setThumbnail(primero.displayAvatarURL({ size: 256 }));
  }
  return embed;
}

// ─── Mensaje del canal (siempre el mismo, se edita) ──────────────────────────
async function mensajeExistente(canal) {
  const id = mensajeRanking();
  if (canal.type === ChannelType.GuildForum) {
    const activos = await canal.threads.fetchActive();
    const archivados = await canal.threads.fetchArchived({ limit: 50 }).catch(() => ({ threads: new Map() }));
    const hilo = [...activos.threads.values(), ...archivados.threads.values()]
      .find((h) => h.parentId === canal.id && (h.id === id || (h.name === NOMBRE_HILO && h.ownerId === canal.client.user.id)));
    if (!hilo) return null;
    if (hilo.archived) await hilo.setArchived(false).catch(() => {});
    return hilo.fetchStarterMessage().catch(() => null);
  }
  return id ? canal.messages.fetch(id).catch(() => null) : null;
}

let cola = Promise.resolve();
// Se hacen de una en una para que dos comandos seguidos no creen dos mensajes
export function actualizarTop(client) {
  cola = cola.then(() => actualizar(client)).catch((e) => console.error('Top 10:', e.message));
  return cola;
}

async function actualizar(client) {
  const canal = await client.channels.fetch(cfg.canalId).catch(() => null);
  if (!canal) throw new Error(`no encuentro el canal del top 10 (${cfg.canalId})`);
  const embed = await embedTop(canal.guild);
  const mensaje = await mensajeExistente(canal);
  if (mensaje) {
    await mensaje.edit({ content: '', embeds: [embed], allowedMentions: { parse: [] } });
    if (mensaje.id !== mensajeRanking()) guardarMensajeRanking(mensaje.id);
    return;
  }
  if (canal.type === ChannelType.GuildForum) {
    const obligaEtiqueta = canal.flags?.has(ChannelFlags.RequireTag) && canal.availableTags.length > 0;
    const hilo = await canal.threads.create({
      name: NOMBRE_HILO,
      autoArchiveDuration: ThreadAutoArchiveDuration.OneWeek,
      appliedTags: obligaEtiqueta ? [canal.availableTags[0].id] : [],
      message: { embeds: [embed], allowedMentions: { parse: [] } },
    });
    guardarMensajeRanking(hilo.id);
    return;
  }
  const nuevo = await canal.send({ embeds: [embed], allowedMentions: { parse: [] } });
  guardarMensajeRanking(nuevo.id);
}

// ─── Puntos automáticos (invitaciones, actividad) ────────────────────────────
// Suma los puntos, lo anuncia en el canal de la liga, avisa por privado (si hay texto) y pone al día el top 10
export async function premiar(client, userId, cantidad, motivo, { privado = null } = {}) {
  const total = sumarPuntos(userId, cantidad);
  const canal = await client.channels.fetch(ligaPuntos.anunciosId).catch(() => null);
  if (canal?.isTextBased?.()) {
    await canal.send({ content: `🎁 El usuario <@${userId}> ha recibido **${fmt(cantidad)} pts** por ${motivo}.`, allowedMentions: { parse: [] } })
      .catch((e) => console.error('Anuncio de puntos:', e.message));
  } else console.error('⚠️ No encuentro el canal de anuncios de puntos', ligaPuntos.anunciosId);
  if (privado) {
    const user = await client.users.fetch(userId).catch(() => null);
    await user?.send(privado).catch(() => {}); // si tiene los privados cerrados, no pasa nada
  }
  actualizarTop(client);
  return total;
}

// ─── /puntos ─────────────────────────────────────────────────────────────────
const puestoDe = (userId) => clasificacion().findIndex((j) => j.userId === userId) + 1;

// /puntos ver: lo puede usar cualquiera
function verPuntos(i) {
  const usuario = i.options.getUser('usuario') ?? i.user;
  if (usuario.bot) return i.reply({ content: '🤖 Los bots no tienen puntos.', flags: MessageFlags.Ephemeral });
  const lista = clasificacion();
  const puesto = puestoDe(usuario.id);
  const puntos = puntosDe(usuario.id);
  const decimo = lista[PUESTOS - 1]?.puntos;
  const estado = !puesto ? '*Todavía no está en el ranking.*'
    : puesto <= PUESTOS ? `🏆 En el **Top 10**${puesto === 1 ? ' · **¡número 1!** 👑' : ''}`
      : `📈 Le faltan **${fmt(decimo - puntos + 1)} pts** para entrar en el Top 10`;
  const invitados = invitadosPor(usuario.id);
  const verificados = invitados.filter((x) => x.verificado).length;
  const jugaron = invitados.filter((x) => x.evento).length;
  const act = actividadDe(usuario.id);
  const a = ligaPuntos.actividad;
  const quien = invitacionDe(usuario.id)?.por;
  const embed = new EmbedBuilder()
    .setColor(0xf1c40f)
    .setAuthor({ name: `Liga Tmb · ${usuario.displayName ?? usuario.username}`, iconURL: usuario.displayAvatarURL() })
    .setThumbnail(usuario.displayAvatarURL({ size: 256 }))
    .setDescription(`## ${{ 1: '🥇', 2: '🥈', 3: '🥉' }[puesto] ?? '🎖️'} ${fmt(puntos)} pt${puntos === 1 ? '' : 's'}
`
      + `${puesto ? `Puesto **#${puesto}** de ${lista.length}` : 'Sin puesto'}
${estado}`)
    .addFields(
      { name: '📨 Invitaciones', value: `**${verificados}** verificado(s) · **${jugaron}** han jugado un evento${quien ? `
*Entró invitado por <@${quien}>*` : ''}`, inline: true },
      { name: '💬 Actividad hoy', value: `Premios: **${act.premiosHoy}/${a.maxPremiosDia}**
Progreso: **${act.pendientes.length}/${a.mensajes}** mensajes`, inline: true },
    )
    .setFooter({ text: 'Usa el menú de información → Puntos para ver cómo ganar más' });
  return i.reply({ embeds: [embed], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
}

export async function comandoPuntos(i) {
  if (i.options.getSubcommand() === 'ver') return verPuntos(i);
  if (nivelDe(i.member) < cfg.nivel) {
    return i.reply({ content: `⛔ Solo el nivel de autoridad ${cfg.nivel} puede usar este comando.`, flags: MessageFlags.Ephemeral });
  }
  const sub = i.options.getSubcommand();

  if (sub === 'reiniciar') {
    const total = clasificacion().length;
    if (!total) return i.reply({ content: 'ℹ️ El ranking ya está vacío.', flags: MessageFlags.Ephemeral });
    const respuesta = await i.reply({
      content: `⚠️ Se van a borrar los puntos de **${total}** jugador(es) y el top 10 se quedará vacío. **No se puede deshacer.**`,
      components: [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('pts:si').setLabel('Sí, reiniciar').setEmoji('🔄').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId('pts:no').setLabel('Cancelar').setStyle(ButtonStyle.Secondary),
      )],
      flags: MessageFlags.Ephemeral,
      withResponse: true,
    });
    const boton = await respuesta.resource.message
      .awaitMessageComponent({ filter: (b) => b.user.id === i.user.id, time: 60_000 }).catch(() => null);
    if (!boton || boton.customId === 'pts:no') {
      return i.editReply({ content: boton ? '❎ Cancelado.' : '⌛ Tiempo agotado, no se ha borrado nada.', components: [] });
    }
    const n = reiniciarPuntos();
    await boton.update({ content: `🔄 Ranking reiniciado: borrados los puntos de **${n}** jugador(es).`, components: [] });
    return actualizarTop(i.client);
  }

  const usuario = i.options.getUser('usuario', true);
  if (usuario.bot) return i.reply({ content: '❌ Los bots no pueden tener puntos.', flags: MessageFlags.Ephemeral });
  const cantidad = i.options.getInteger('cantidad') ?? 1;
  const antes = puntosDe(usuario.id);
  if (sub === 'remover' && !antes) return i.reply({ content: `ℹ️ <@${usuario.id}> no tiene puntos.`, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

  const ahora = sumarPuntos(usuario.id, sub === 'añadir' ? cantidad : -cantidad);
  const puesto = puestoDe(usuario.id);
  const signo = sub === 'añadir' ? `➕ **${fmt(cantidad)}**` : `➖ **${fmt(Math.min(cantidad, antes))}**`;
  await i.reply({
    content: `${signo} punto(s) para <@${usuario.id}> · ahora tiene **${fmt(ahora)}**`
      + (puesto ? ` · puesto **#${puesto}**${puesto <= PUESTOS ? ' del top 10 🏆' : ''}` : ' · fuera del ranking'),
    flags: MessageFlags.Ephemeral,
    allowedMentions: { parse: [] },
  });
  return actualizarTop(i.client);
}

export function registrarRanking(client) {
  // Al arrancar, crea o pone al día el mensaje del top 10
  client.once('clientReady', () => actualizarTop(client));
}
