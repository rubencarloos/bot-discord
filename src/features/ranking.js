// Ranking de puntos: /puntos añadir | remover | reiniciar y el mensaje del top 10 (el bot lo edita solo)
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelFlags, ChannelType, EmbedBuilder, MessageFlags, ThreadAutoArchiveDuration,
} from 'discord.js';
import { ranking as cfg } from '../config.js';
import {
  clasificacion, guardarMensajeRanking, mensajeRanking, puntosDe, reiniciarPuntos, sumarPuntos,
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

// ─── /puntos ─────────────────────────────────────────────────────────────────
const puestoDe = (userId) => clasificacion().findIndex((j) => j.userId === userId) + 1;

export async function comandoPuntos(i) {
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
