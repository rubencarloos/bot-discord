// /modificarevento: cambia un evento ya publicado (nombre, fecha, premio, puntos...) y lo actualiza en todas partes:
// evento de Discord, anuncio, formulario, registro de inscripciones, asistencia, canal de IP y datos guardados.
// Los aceptados siguen aceptados (mismo código) y reciben un MD con los cambios y el motivo.
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder, Events, MessageFlags, ModalBuilder,
  TextInputBuilder, TextInputStyle,
} from 'discord.js';
import { canales, eventos as cfg } from '../config.js';
import { canalIpDe, eventoPublicado, guardarEventoPublicado, renombrarEvento } from '../datos.js';
import { esCanalIp, nivelDe, ts } from '../util.js';
import {
  autocompletar as autocompletarFechaHora, datosGuardables, descripcionEvento, dosCifras, etiquetaDia, leerFecha, leerHora,
  lineasPuntos, madridAUtc, minutosDuracion, partesMadrid, textoAnuncio, textoFecha,
} from './crearEvento.js';
import { autocompletarEventos, mensajeFormulario } from './eventos.js';
import { ipCfg, nombreCanal } from './ip.js';
import { destinatarios } from './mensajeWhitelist.js';
import { mensajesDelRegistro } from './whitelist.js';

const PAUSA_MS = 1200;
const pendientes = new Map(); // id de la interacción -> cambios pedidos (y luego el plan completo)
const OPCIONES_PUNTOS = { participar: 'puntos_participar', primero: 'puntos_1', segundo: 'puntos_2', tercero: 'puntos_3', main: 'puntos_main' };

// ─── Leer lo que ya hay ──────────────────────────────────────────────────────
// Reconstruye los datos de un anuncio de /crearevento (para eventos creados antes de guardar sus datos)
export function parsearAnuncio(t) {
  if (!t?.startsWith('# ')) return null;
  const lineas = t.split('\n');
  const iDesc = lineas.findIndex((l) => l.startsWith('> **🖊️Descripción🖊️**: '));
  const desc = [];
  if (iDesc >= 0) {
    desc.push(lineas[iDesc].replace('> **🖊️Descripción🖊️**: ', ''));
    for (let k = iDesc + 1; k < lineas.length && lineas[k] !== '> '; k++) desc.push(lineas[k].replace(/^> ?/, ''));
  }
  const jugadores = t.match(/Min\/Max Jugadores: (\d+)-(\d+)/);
  const premio = t.match(/^> 💵 (.+) 💵$/m)?.[1] ?? null;
  const num = (re) => {
    const v = t.match(re)?.[1];
    return v ? Number(v.replace(/\./g, '')) : null;
  };
  return {
    nombre: lineas[0].slice(2).trim(),
    descripcion: desc.join('\n').trim(),
    min: Number(jugadores?.[1] ?? 1),
    max: Number(jugadores?.[2] ?? 1),
    duracion: t.match(/Tiempo de evento \(aprox\): (.+)/)?.[1]?.trim() ?? '1h',
    conPremio: Boolean(premio),
    cantidad: premio,
    puntos: {
      participar: num(/Por participar: \*\*([\d.]+) pt/),
      primero: num(/(?:1º puesto|Ganador): \*\*([\d.]+) pt/),
      segundo: num(/2º puesto: \*\*([\d.]+) pt/),
      tercero: num(/3º puesto: \*\*([\d.]+) pt/),
      main: num(/Main character: \*\*([\d.]+) pt/),
    },
    portada: null,
  };
}

const botonesDe = (m) => m.components.flatMap((r) => r.components ?? []).map((c) => c.customId).filter(Boolean);

// Busca el anuncio y el mensaje del formulario: por los IDs guardados o, si no, en los canales donde suelen estar
async function buscarMensajes(guild, eventoId, guardado, canalComando) {
  if (guardado?.canalId) {
    const canal = await guild.channels.fetch(guardado.canalId).catch(() => null);
    const anuncio = canal && guardado.anuncioId ? await canal.messages.fetch(guardado.anuncioId).catch(() => null) : null;
    const formulario = canal && guardado.formularioId ? await canal.messages.fetch(guardado.formularioId).catch(() => null) : null;
    if (anuncio || formulario) return { anuncio, formulario };
  }
  for (const id of [...new Set([canales.convocatorias, canalComando].filter(Boolean))]) {
    const canal = await guild.channels.fetch(id).catch(() => null);
    if (!canal?.messages) continue;
    const lote = await canal.messages.fetch({ limit: 100 }).catch(() => null);
    if (!lote) continue;
    const lista = [...lote.values()].sort((a, b) => a.createdTimestamp - b.createdTimestamp);
    const k = lista.findIndex((m) => m.author.id === guild.client.user.id && botonesDe(m).includes(`ev:abrir:${eventoId}`));
    if (k < 0) continue;
    const anuncio = lista.slice(0, k).reverse().find((m) => m.author.id === guild.client.user.id && m.content?.startsWith('# ')) ?? null;
    return { anuncio, formulario: lista[k] };
  }
  return { anuncio: null, formulario: null };
}

// ─── /modificarevento ────────────────────────────────────────────────────────
export async function comandoModificarEvento(i) {
  if (nivelDe(i.member) < cfg.nivelPublicar) {
    return i.reply({ content: `⛔ Necesitas nivel de autoridad ${cfg.nivelPublicar}.`, flags: MessageFlags.Ephemeral });
  }
  const o = i.options;
  const eventoId = o.getString('evento', true).match(/\d{15,}/)?.[0];
  if (!eventoId) return i.reply({ content: '❌ Elige el evento de la lista.', flags: MessageFlags.Ephemeral });

  const cambios = {
    nombre: o.getString('nombre')?.trim() || null,
    descripcion: o.getString('descripcion')?.trim() || null,
    min: o.getInteger('jugadores_min'),
    max: o.getInteger('jugadores_max'),
    duracion: o.getString('duracion')?.trim() || null,
    fecha: o.getString('fecha')?.trim() || null,
    hora: o.getString('hora')?.trim() || null,
    premio: o.getString('premio'),
    cantidad: o.getString('cantidad_premio')?.trim() || null,
    puntos: Object.fromEntries(Object.entries(OPCIONES_PUNTOS).map(([k, n]) => [k, o.getInteger(n)]).filter(([, v]) => v !== null)),
    quitarPuntos: o.getBoolean('quitar_puntos') ?? false,
    portada: o.getAttachment('portada'),
    notificar: o.getBoolean('notificar') ?? true,
  };
  const errores = [];
  if (cambios.fecha && !leerFecha(cambios.fecha)) errores.push('📅 La **fecha** debe ser `DD/MM/AAAA`.');
  if (cambios.hora && !leerHora(cambios.hora)) errores.push('🕒 La **hora** debe ser `HH:MM`.');
  if (cambios.portada && !cambios.portada.contentType?.startsWith('image/')) errores.push('🖼️ La portada tiene que ser una imagen.');
  const algo = Object.entries(cambios).some(([k, v]) => !['notificar', 'puntos', 'quitarPuntos'].includes(k) && v !== null)
    || Object.keys(cambios.puntos).length || cambios.quitarPuntos;
  if (!algo) errores.push('✏️ No has puesto nada que cambiar. Rellena solo las opciones que quieras modificar.');
  if (errores.length) return i.reply({ content: errores.join('\n'), flags: MessageFlags.Ephemeral });

  pendientes.set(i.id, { eventoId, cambios, canalComando: i.channelId });
  setTimeout(() => pendientes.delete(i.id), 14 * 60_000).unref?.();

  // El motivo se escribe en un formulario (como /mensajewhitelist), así se pueden usar saltos de línea
  return i.showModal(new ModalBuilder()
    .setCustomId(`me:modal:${i.id}`)
    .setTitle('Motivo del cambio')
    .addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder()
      .setCustomId('motivo')
      .setLabel('¿Por qué cambia? (lo leen los aceptados)')
      .setStyle(TextInputStyle.Paragraph)
      .setPlaceholder('Ej: Hemos movido el evento al sábado porque varios jugadores no podían el viernes.')
      .setMaxLength(1500)
      .setRequired(false))));
}

// ─── Preparar los cambios y enseñar la vista previa ──────────────────────────
const textoPuntos = (p) => lineasPuntos(p).map((l) => l.replaceAll('**', '')).join(' · ') || 'Sin puntos';
const textoPremio = (d) => (d.conPremio ? d.cantidad : 'Sin premio');

async function preparar(i, p, motivo) {
  const ev = await i.guild.scheduledEvents.fetch(p.eventoId).catch(() => null);
  if (!ev) throw new Error('No encuentro ese evento en Discord (¿lo han borrado?).');
  const guardado = eventoPublicado(ev.id);
  const mensajes = await buscarMensajes(i.guild, ev.id, guardado, p.canalComando);
  const base = guardado?.datos ?? parsearAnuncio(mensajes.anuncio?.content) ?? {
    nombre: ev.name, descripcion: (ev.description ?? '').split('\n\n')[0], min: 1, max: 1, duracion: '1h',
    conPremio: !(ev.description ?? '').includes('🏆 Sin premio'), cantidad: null, puntos: {}, portada: null,
  };
  const c = p.cambios;
  const nuevo = {
    ...base,
    nombre: c.nombre ?? base.nombre,
    descripcion: c.descripcion ?? base.descripcion,
    min: c.min ?? base.min,
    max: c.max ?? base.max,
    duracion: c.duracion ?? base.duracion,
    conPremio: c.premio ? c.premio === 'si' : base.conPremio,
    cantidad: c.cantidad ?? base.cantidad,
    puntos: c.quitarPuntos ? { ...c.puntos } : { ...(base.puntos ?? {}), ...c.puntos },
    portada: c.portada?.url ?? base.portada ?? null,
  };

  // Fechas: lo que no se cambie se queda como está en el evento de Discord
  const actual = partesMadrid(ev.scheduledStartTimestamp);
  const f = c.fecha ? leerFecha(c.fecha) : { y: actual.y, m: actual.m, d: actual.d };
  const h = c.hora ? leerHora(c.hora) : { h: actual.h, min: actual.min };
  const inicio = madridAUtc(f.y, f.m, f.d, h.h, h.min);
  const duracionMs = c.duracion || !ev.scheduledEndTimestamp
    ? minutosDuracion(nuevo.duracion) * 60_000
    : ev.scheduledEndTimestamp - ev.scheduledStartTimestamp;
  const d = {
    ...nuevo, inicio, fin: inicio + duracionMs,
    fechaTexto: textoFecha(f.y, f.m, f.d), horaTexto: `${dosCifras(h.h)}:${dosCifras(h.min)}`, etiqueta: etiquetaDia(f.y, f.m, f.d),
  };

  const errores = [];
  if (d.min > d.max) errores.push('👥 El mínimo de jugadores no puede ser mayor que el máximo.');
  if (d.conPremio && !d.cantidad) errores.push('🏆 El evento tendría premio pero sin cantidad: pon también `cantidad_premio`.');
  if ((d.puntos.segundo || d.puntos.tercero) && !d.puntos.primero) errores.push('🎯 Si das puntos al **2º** o al **3º**, también tiene que haberlos para el **1º**.');
  if (d.puntos.tercero && !d.puntos.segundo) errores.push('🎯 Si das puntos al **3º**, también tiene que haberlos para el **2º**.');
  if (inicio !== ev.scheduledStartTimestamp && inicio < Date.now() + 60_000) errores.push('⏰ La nueva fecha y hora tienen que ser en el **futuro**.');
  if (errores.length) throw new Error(errores.join('\n'));

  // Lista de cambios (lo que verán los jugadores)
  const lista = [];
  if (d.nombre !== base.nombre) lista.push(['🏷️ Nombre', `${base.nombre} → **${d.nombre}**`]);
  if (inicio !== ev.scheduledStartTimestamp) lista.push(['📅 Fecha y hora', `${ts(ev.scheduledStartTimestamp, 'f')} → **${ts(inicio, 'F')}** (${ts(inicio, 'R')})`]);
  if (d.duracion !== base.duracion) lista.push(['⏱️ Duración', `${base.duracion} → **${d.duracion}**`]);
  if (d.min !== base.min || d.max !== base.max) lista.push(['👥 Jugadores', `${base.min}-${base.max} → **${d.min}-${d.max}**`]);
  if (d.descripcion !== base.descripcion) lista.push(['🖊️ Descripción', 'Actualizada (mira el anuncio).']);
  if (textoPremio(d) !== textoPremio(base)) lista.push(['🏆 Premio', `${textoPremio(base)} → **${textoPremio(d)}**`]);
  if (textoPuntos(d.puntos) !== textoPuntos(base.puntos ?? {})) lista.push(['🎯 Puntos de la liga', `${textoPuntos(base.puntos ?? {})} → **${textoPuntos(d.puntos)}**`]);
  if (c.portada) lista.push(['🖼️ Portada', 'Nueva imagen.']);
  if (!lista.length) throw new Error('✏️ Con lo que has puesto, el evento se queda igual. No hay nada que cambiar.');

  const aceptados = p.cambios.notificar ? await destinatarios(i.guild, ev.id, true).catch(() => []) : [];
  return { ev, base, d, lista, motivo, mensajes, aceptados, guardado, compacto: !mensajes.formulario?.embeds[0]?.fields?.some((x) => x.name.includes('Sobre el evento')) };
}

function textoMd(plan) {
  const { d, base, lista, motivo } = plan;
  return [
    `**📢 Cambio en el evento ${d.nombre}**${d.nombre !== base.nombre ? ` (antes «${base.nombre}»)` : ''}`,
    '',
    '**Qué cambia:**',
    ...lista.map(([n, v]) => `${n}: ${v}`),
    ...(motivo ? ['', '**Motivo:**', motivo] : []),
    '',
    '-# Sigues aceptado en el evento: no tienes que volver a inscribirte y tu código de verificación es el mismo.',
  ].join('\n').slice(0, 1990);
}

export async function modalModificarEvento(i) {
  const id = i.customId.split(':')[2];
  const p = pendientes.get(id);
  if (!p) return i.reply({ content: '⌛ Esto ha caducado. Vuelve a usar `/modificarevento`.', flags: MessageFlags.Ephemeral });
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  let plan;
  try {
    plan = await preparar(i, p, i.fields.getTextInputValue('motivo')?.trim() || null);
  } catch (e) {
    pendientes.delete(id);
    return i.editReply(`**No puedo modificar el evento:**\n${e.message}`);
  }
  pendientes.set(id, { ...p, plan });

  const resumen = new EmbedBuilder()
    .setTitle(`✏️ Modificar · ${plan.base.nombre}`)
    .setColor(0xfee75c)
    .setDescription('Arriba tienes **cómo quedará el anuncio**. Esto es lo que cambia:')
    .addFields(
      ...plan.lista.map(([n, v]) => ({ name: n, value: v.slice(0, 1024) })),
      {
        name: '🔄 Se actualizará',
        value: [
          '> 📅 Evento de Discord',
          `> 📣 Anuncio ${plan.mensajes.anuncio ? '' : '— ⚠️ no lo encuentro, no se cambiará'}`,
          `> 📋 Formulario ${plan.mensajes.formulario ? '' : '— ⚠️ no lo encuentro, no se cambiará'}`,
          plan.d.nombre !== plan.base.nombre ? '> 🗂️ Registro de inscripciones, asistencia y canal de IP (nombre)' : null,
        ].filter(Boolean).join('\n'),
      },
      {
        name: '📨 Aviso por MD',
        value: p.cambios.notificar
          ? `A **${plan.aceptados.length}** jugador(es) aceptado(s). Siguen aceptados y con el mismo código.`
          : 'Has elegido **no avisar** a los jugadores.',
      },
    )
    .setFooter({ text: 'Esta vista previa caduca en 14 minutos' });
  if (plan.d.portada && p.cambios.portada) resumen.setImage(plan.d.portada);

  await i.editReply({ content: textoAnuncio(plan.d).slice(0, 2000), embeds: [resumen], allowedMentions: { parse: [] } });
  if (p.cambios.notificar && plan.aceptados.length) {
    await i.followUp({ content: `-# Así les llegará el mensaje privado:\n${textoMd(plan)}`.slice(0, 2000), flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  }
  return i.followUp({
    content: '¿Aplico los cambios?',
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`me:aplicar:${id}`).setLabel('Aplicar cambios').setEmoji('✅').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`me:cancelar:${id}`).setLabel('Cancelar').setStyle(ButtonStyle.Secondary),
    )],
    flags: MessageFlags.Ephemeral,
  });
}

// ─── Aplicar ─────────────────────────────────────────────────────────────────
async function paso(nombre, resultados, fn) {
  try {
    const r = await fn();
    resultados.push(`✅ ${nombre}${typeof r === 'string' ? ` · ${r}` : ''}`);
  } catch (e) {
    console.error(`/modificarevento (${nombre}):`, e.message);
    resultados.push(`❌ ${nombre} · \`${e.message.slice(0, 150)}\``);
  }
}

async function aplicar(i, p) {
  const { plan } = p;
  const { d, base, mensajes } = plan;
  const guild = i.guild;
  const renombrado = d.nombre !== base.nombre;
  const r = [];

  let ev = plan.ev;
  await paso('Evento de Discord', r, async () => {
    const cambios = { name: d.nombre.slice(0, 100), description: descripcionEvento(d) };
    if (d.inicio !== ev.scheduledStartTimestamp || d.fin !== ev.scheduledEndTimestamp) {
      cambios.scheduledStartTime = new Date(d.inicio);
      cambios.scheduledEndTime = new Date(d.fin);
    }
    if (p.cambios.portada) cambios.image = d.portada;
    ev = await ev.edit(cambios);
  });

  if (mensajes.anuncio) {
    await paso('Anuncio', r, () => mensajes.anuncio.edit({
      content: textoAnuncio(d), allowedMentions: { parse: [] },
      ...(p.cambios.portada ? { files: [d.portada], attachments: [] } : {}),
    }));
  } else r.push('⚠️ Anuncio · no lo he encontrado, cámbialo a mano');

  if (mensajes.formulario) {
    await paso('Formulario', r, async () => {
      const nuevoForm = mensajeFormulario(guild, ev, { compacto: plan.compacto });
      await mensajes.formulario.edit({ embeds: nuevoForm.embeds, components: nuevoForm.components });
    });
  } else r.push('⚠️ Formulario · no lo he encontrado');

  if (renombrado) {
    await paso('Registro de inscripciones', r, async () => {
      const reg = await guild.channels.fetch(cfg.registroId);
      const delEvento = (await mensajesDelRegistro(reg)).filter((m) => m.embeds[0]?.footer?.text?.endsWith(`evento:${ev.id}`));
      for (const m of delEvento) {
        const embeds = m.embeds.map((e, k) => (k === 0 ? EmbedBuilder.from(e).setAuthor({ name: `🎮 ${d.nombre}`, iconURL: e.author?.iconURL ?? undefined }) : e));
        await m.edit({ embeds }).catch(() => {});
        if (m.channel?.isThread?.() && m.channel.name.endsWith(` · ${base.nombre}`)) {
          await m.channel.setName(`${m.channel.name.slice(0, -base.nombre.length)}${d.nombre}`.slice(0, 100)).catch(() => {});
        }
      }
      return `${delEvento.length} inscripción(es)`;
    });
    await paso('Jugadores aceptados (datos)', r, () => `${renombrarEvento(ev.id, d.nombre)} jugador(es)`);
    await paso('Asistencia', r, async () => {
      const canal = await guild.channels.fetch(cfg.asistenciaId).catch(() => null);
      if (canal?.type !== ChannelType.GuildForum) return 'sin publicación';
      const activos = await canal.threads.fetchActive();
      const archivados = await canal.threads.fetchArchived({ limit: 50 }).catch(() => ({ threads: new Map() }));
      const hilo = [...activos.threads.values(), ...archivados.threads.values()].find((h) => h.parentId === canal.id && h.name === `Evento ${base.nombre}`.slice(0, 100));
      if (!hilo) return 'todavía no hay publicación';
      await hilo.setName(`Evento ${d.nombre}`.slice(0, 100));
      return 'publicación renombrada';
    });
    await paso('Canal de IP', r, async () => {
      const guardadoIp = canalIpDe(ev.id);
      let canal = guardadoIp ? await guild.channels.fetch(guardadoIp.canalId).catch(() => null) : null;
      if (!esCanalIp(canal, ev.id)) canal = null;
      canal ??= (await guild.channels.fetch()).find((c) => c?.parentId === ipCfg.categoriaId && esCanalIp(c, ev.id)) ?? null;
      if (!canal) return 'no hay canal de IP';
      await canal.edit({ name: nombreCanal(d.nombre), topic: `IP del evento ${d.nombre} · evento:${ev.id}` });
      return 'renombrado';
    });
  }

  guardarEventoPublicado(ev.id, {
    canalId: mensajes.formulario?.channelId ?? mensajes.anuncio?.channelId ?? plan.guardado?.canalId ?? null,
    anuncioId: mensajes.anuncio?.id ?? plan.guardado?.anuncioId ?? null,
    formularioId: mensajes.formulario?.id ?? plan.guardado?.formularioId ?? null,
    datos: datosGuardables(d),
  });

  // Aviso por MD a los aceptados
  let enviados = 0;
  const fallos = [];
  if (p.cambios.notificar) {
    const texto = textoMd(plan);
    for (const j of plan.aceptados) {
      const ok = await i.client.users.fetch(j.userId).then((u) => u.send({ content: texto, allowedMentions: { parse: [] } })).then(() => true).catch(() => false);
      if (ok) enviados++;
      else fallos.push(j);
      await new Promise((res) => { setTimeout(res, PAUSA_MS); });
    }
  }

  const final = new EmbedBuilder()
    .setTitle(`✅ Evento modificado · ${d.nombre}`)
    .setColor(r.some((x) => x.startsWith('❌')) ? 0xfee75c : 0x57f287)
    .setDescription(r.join('\n').slice(0, 4000))
    .addFields({
      name: '📨 Aviso por MD',
      value: p.cambios.notificar
        ? `${enviados} de ${plan.aceptados.length} recibido(s)${fallos.length ? `\nNo les ha llegado (MD cerrados): ${fallos.map((f) => `<@${f.userId}>`).join(' ')}`.slice(0, 900) : ''}`
        : 'No se ha avisado (elegiste no notificar).',
    });
  return i.editReply({ content: '', embeds: [final], components: [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setLabel('Ver evento').setEmoji('📅').setStyle(ButtonStyle.Link).setURL(ev.url),
  )] });
}

async function boton(i) {
  const [, accion, id] = i.customId.split(':');
  const p = pendientes.get(id);
  if (!p?.plan) return i.update({ content: '⌛ Esto ha caducado. Vuelve a usar `/modificarevento`.', components: [] });
  if (nivelDe(i.member) < cfg.nivelPublicar) return i.reply({ content: '⛔ Sin permiso.', flags: MessageFlags.Ephemeral });
  pendientes.delete(id);
  if (accion === 'cancelar') return i.update({ content: '❎ Cancelado, no se ha cambiado nada.', components: [] });
  await i.update({ content: `⏳ Aplicando cambios${p.cambios.notificar && p.plan.aceptados.length ? ` y avisando a ${p.plan.aceptados.length} jugador(es)` : ''}…`, components: [] });
  return aplicar(i, p);
}

// Autocompletado: «evento» con la lista de eventos; fecha y hora como en /crearevento
export function autocompletar(i) {
  return i.options.getFocused(true).name === 'evento' ? autocompletarEventos(i) : autocompletarFechaHora(i);
}

export function registrarModificarEvento(client) {
  client.on(Events.InteractionCreate, async (i) => {
    try {
      if (i.isModalSubmit() && i.customId.startsWith('me:modal:')) return await modalModificarEvento(i);
      if (i.isButton() && i.customId.startsWith('me:')) return await boton(i);
    } catch (e) {
      console.error('/modificarevento:', e);
      const msg = `❌ Algo ha fallado: \`${e.message}\``;
      if (i.deferred || i.replied) await i.followUp({ content: msg, flags: MessageFlags.Ephemeral }).catch(() => {});
      else if (i.isRepliable()) await i.reply({ content: msg, flags: MessageFlags.Ephemeral }).catch(() => {});
    }
    return null;
  });
}

export const _test = { preparar, aplicar, textoMd, pendientes };
