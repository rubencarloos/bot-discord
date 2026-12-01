// /borrarmensajes: limpia los mensajes del canal donde se usa (todos o los N últimos, opcionalmente de un usuario).
// Por defecto respeta los mensajes fijados y los paneles del bot (mensajes con botones: menús, formularios, top 10...).
// Discord borra de 100 en 100 los de menos de 14 días; los más antiguos hay que borrarlos de uno en uno (más lento).
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags,
} from 'discord.js';
import { nivelDe } from '../util.js';

export const NIVEL = 5;
const CATORCE_DIAS = 14 * 86_400_000 - 60_000;
const esPanelDelBot = (m) => m.author.id === m.client.user.id && m.components?.length > 0;

export async function comandoBorrarMensajes(i) {
  if (nivelDe(i.member) < NIVEL) {
    return i.reply({ content: `⛔ Solo el nivel de autoridad ${NIVEL} puede usar este comando.`, flags: MessageFlags.Ephemeral });
  }
  const canal = i.channel;
  if (!canal?.messages || !canal.bulkDelete) return i.reply({ content: '❌ En este canal no se pueden borrar mensajes.', flags: MessageFlags.Ephemeral });
  const permisos = canal.permissionsFor(i.client.user);
  if (!permisos?.has(['ManageMessages', 'ReadMessageHistory'])) {
    return i.reply({ content: '❌ Me falta el permiso **Gestionar mensajes** (y **Leer el historial**) en este canal.', flags: MessageFlags.Ephemeral });
  }

  const cantidad = i.options.getInteger('cantidad'); // null = todos
  const usuario = i.options.getUser('usuario');
  const mantenerFijados = i.options.getBoolean('mantener_fijados') ?? true;
  const mantenerPaneles = i.options.getBoolean('mantener_paneles') ?? true;
  const que = `${cantidad ? `los **${cantidad}** últimos mensajes` : '**TODOS** los mensajes'}${usuario ? ` de ${usuario}` : ''} de ${canal}`;
  const respetar = [mantenerFijados ? '📌 fijados' : null, mantenerPaneles ? '🧩 paneles del bot (menús, formularios…)' : null].filter(Boolean);

  const respuesta = await i.reply({
    content: `🗑️ Vas a borrar ${que}.\n${respetar.length ? `Se mantienen: ${respetar.join(' y ')}.` : '⚠️ **No se mantiene nada**, tampoco los paneles del bot.'}\n**No se puede deshacer.** ¿Seguro?`,
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('bm:si').setLabel('Sí, borrar').setEmoji('🗑️').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('bm:no').setLabel('Cancelar').setStyle(ButtonStyle.Secondary),
    )],
    flags: MessageFlags.Ephemeral,
    allowedMentions: { parse: [] },
    withResponse: true,
  });
  const boton = await respuesta.resource.message
    .awaitMessageComponent({ filter: (b) => b.user.id === i.user.id, time: 60_000 }).catch(() => null);
  if (!boton || boton.customId === 'bm:no') {
    return i.editReply({ content: boton ? '❎ Cancelado, no se ha borrado nada.' : '⌛ Tiempo agotado, no se ha borrado nada.', components: [] });
  }
  await boton.update({ content: '⏳ Borrando…', components: [] });

  const filtro = (m) => (!usuario || m.author.id === usuario.id)
    && !(mantenerFijados && m.pinned)
    && !(mantenerPaneles && esPanelDelBot(m))
    && !m.system;
  const r = await borrar(canal, { limite: cantidad ?? Infinity, filtro, progreso: (n) => i.editReply(`⏳ Borrando… **${n}** mensaje(s) por ahora.`).catch(() => {}) });

  return i.editReply({
    content: `✅ Borrados **${r.borrados}** mensaje(s) de ${canal}.${r.fallidos ? `\n⚠️ ${r.fallidos} no se pudieron borrar.` : ''}${r.saltados ? `\n-# Se han mantenido ${r.saltados} (fijados o paneles del bot${usuario ? ', o de otros usuarios' : ''}).` : ''}`,
    allowedMentions: { parse: [] },
  }).catch(() => {}); // si ha tardado más de 15 min, Discord ya no deja editar la respuesta
}

// Borra hasta `limite` mensajes que cumplan `filtro`, del más nuevo al más antiguo. Devuelve { borrados, fallidos, saltados }.
export async function borrar(canal, { limite, filtro, progreso = () => {} }) {
  let borrados = 0;
  let fallidos = 0;
  let saltados = 0;
  let antes;
  let ultimoAviso = 0;
  while (borrados < limite) {
    const lote = await canal.messages.fetch({ limit: 100, before: antes });
    if (!lote.size) break;
    antes = lote.last().id;
    const elegidos = [];
    for (const m of lote.values()) {
      if (!filtro(m)) { saltados++; continue; }
      if (borrados + elegidos.length >= limite) break;
      elegidos.push(m);
    }
    const recientes = elegidos.filter((m) => Date.now() - m.createdTimestamp < CATORCE_DIAS);
    const viejos = elegidos.filter((m) => !recientes.includes(m));

    if (recientes.length >= 2) {
      const hechos = await canal.bulkDelete(recientes.map((m) => m.id), true).catch(() => null);
      borrados += hechos?.size ?? 0;
      fallidos += recientes.length - (hechos?.size ?? 0);
    } else {
      viejos.unshift(...recientes);
    }
    // Los de más de 14 días, de uno en uno (Discord no deja borrarlos en bloque)
    for (const m of viejos) {
      if (await m.delete().then(() => true).catch(() => false)) borrados++;
      else fallidos++;
      if (borrados - ultimoAviso >= 25) { ultimoAviso = borrados; await progreso(borrados); }
    }
    if (borrados - ultimoAviso >= 100) { ultimoAviso = borrados; await progreso(borrados); }
    if (lote.size < 100) break;
  }
  return { borrados, fallidos, saltados };
}
