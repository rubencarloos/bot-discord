// /puntosstaff multitud: los mismos puntos para muchos a la vez. Se eligen por evento (los de su registro de asistencia),
// pegando sus @ o las dos cosas (nadie cuenta dos veces). Enseña quiénes son y pide confirmación antes de tocar nada.
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags } from 'discord.js';
import { ranking as cfg } from '../config.js';
import { puntosDe, sumarPuntos } from '../datos.js';
import { nivelDe, todosLosMiembros } from '../util.js';
import { participantesAsistencia } from './asistencia.js';
import { actualizarTop } from './ranking.js';

const MAX_LISTADOS = 80; // los que se enseñan en la confirmación (los puntos van a todos)
const fmt = (n) => n.toLocaleString('es-ES');

// «<@123> 456 @pepe» -> IDs reconocidos y lo que no se entiende (un @ escrito como texto no lleva el ID)
export function leerUsuarios(texto) {
  const ids = new Set([...texto.matchAll(/<@!?(\d{15,20})>|(?<!\d)(\d{15,20})(?!\d)/g)].map((m) => m[1] ?? m[2]));
  const resto = texto.replace(/<@!?\d{15,20}>|(?<!\d)\d{15,20}(?!\d)/g, ' ').split(/[\s,;]+/).filter((x) => /[\p{L}\p{N}]/u.test(x));
  return { ids, resto };
}

export async function puntosMultitud(i) {
  if (nivelDe(i.member) < cfg.nivel) {
    return i.reply({ content: `⛔ Solo el nivel de autoridad ${cfg.nivel} puede usar este comando.`, flags: MessageFlags.Ephemeral });
  }
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const cantidad = i.options.getInteger('cantidad', true);
  const evento = i.options.getString('evento');
  const texto = i.options.getString('usuarios');
  if (!cantidad) return i.editReply('❌ La cantidad no puede ser 0.');
  if (!evento && !texto) return i.editReply('❌ Elige un **evento** o pon los @ en **usuarios**.');

  const ids = new Set();
  const avisos = [];
  let nombre = null;
  if (evento) {
    const id = evento.match(/\d{15,}/)?.[0];
    const r = id ? await participantesAsistencia(i.client, id) : null;
    if (!r) return i.editReply('❌ No encuentro el registro de asistencia de ese evento. Elígelo de la lista.');
    nombre = r.nombre ?? 'el evento';
    r.ids.forEach((u) => ids.add(u));
    if (r.sinDiscord.length) avisos.push(`⚠️ Sin Discord conocido, no reciben nada: ${r.sinDiscord.map((n) => `\`${n}\``).join(', ')}`);
  }
  if (texto) {
    const leidos = leerUsuarios(texto);
    leidos.ids.forEach((u) => ids.add(u));
    if (leidos.resto.length) avisos.push(`⚠️ No sé quiénes son: ${leidos.resto.map((x) => `\`${x.replaceAll('`', '')}\``).join(', ')}`);
  }

  // Al dar puntos solo cuentan los que están en el servidor; al quitar, los que tienen puntos
  const miembros = await todosLosMiembros(i.guild).catch((e) => { console.error('Puntos (miembros):', e.message); return null; });
  if (!miembros) return i.editReply('❌ No he podido leer los miembros del servidor. Prueba otra vez en un momento.');
  const personas = [...ids].filter((u) => !miembros.get(u)?.user.bot);
  const elegidos = personas.filter((u) => (cantidad > 0 ? miembros.has(u) : puntosDe(u) > 0));
  const fuera = personas.filter((u) => !elegidos.includes(u));
  if (fuera.length) avisos.push(`ℹ️ ${cantidad > 0 ? 'Ya no están en el servidor' : 'No tienen puntos que quitar'}: ${fuera.length}`);
  if (!elegidos.length) return i.editReply({ content: ['❌ No hay nadie a quien cambiarle los puntos.', ...avisos].join('\n').slice(0, 2000), allowedMentions: { parse: [] } });

  const n = Math.abs(cantidad);
  const accion = cantidad > 0 ? 'Dar' : 'Quitar';
  const lista = elegidos.slice(0, MAX_LISTADOS).map((u) => `<@${u}>`).join(' ') + (elegidos.length > MAX_LISTADOS ? ` y ${elegidos.length - MAX_LISTADOS} más` : '');
  const embed = new EmbedBuilder()
    .setColor(cantidad > 0 ? 0xf1c40f : 0xed4245)
    .setTitle(`${cantidad > 0 ? '➕' : '➖'} ${accion} ${fmt(n)} pt${n === 1 ? '' : 's'} a ${elegidos.length} usuario(s)`)
    .setDescription([nombre && `🎮 Participantes de **${nombre}**${texto ? ' y los que has puesto a mano' : ''}`, lista, ...avisos.map((a) => a.slice(0, 900))].filter(Boolean).join('\n\n'));
  const respuesta = await i.editReply({
    embeds: [embed],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('pts:si').setLabel(`Sí, ${accion.toLowerCase()} los puntos`).setStyle(cantidad > 0 ? ButtonStyle.Success : ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('pts:no').setLabel('Cancelar').setStyle(ButtonStyle.Secondary),
    )],
    allowedMentions: { parse: [] },
  });
  const boton = await respuesta.awaitMessageComponent({ filter: (b) => b.user.id === i.user.id, time: 120_000 }).catch(() => null);
  if (!boton || boton.customId === 'pts:no') {
    const content = boton ? '❎ Cancelado, no se ha cambiado nada.' : '⌛ Tiempo agotado, no se ha cambiado nada.';
    return boton ? boton.update({ content, embeds: [], components: [] }) : i.editReply({ content, embeds: [], components: [] });
  }
  await boton.deferUpdate();
  for (const u of elegidos) sumarPuntos(u, cantidad);
  console.log(`Puntos: ${i.user.username} ha cambiado ${cantidad} a ${elegidos.length} usuario(s)${nombre ? ` (${nombre})` : ''}`);
  embed.setColor(0x57f287).setTitle(`✅ ${cantidad > 0 ? 'Dados' : 'Quitados'} ${fmt(n)} pt${n === 1 ? '' : 's'} a ${elegidos.length} usuario(s)`);
  await i.editReply({ embeds: [embed], components: [] });
  return actualizarTop(i.client);
}
