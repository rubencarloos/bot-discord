// Registro de asistencia: se enciende cuando un op pone /intro en el servidor de Minecraft
// (o solo, si a los config.eventos.introAutomaticoMin minutos de empezar nadie lo ha puesto).
// Desde ahí, hasta que acaba el evento, mira cada minuto quién está conectado (exaroton)
// y lo apunta una sola vez en el foro de asistencia (una publicación «Evento NOMBRE» por evento),
// junto con su usuario de Discord (sacado de las inscripciones aceptadas).
import {
  ChannelFlags, ChannelType, EmbedBuilder, Events, GuildScheduledEventStatus as Estado, ThreadAutoArchiveDuration,
} from 'discord.js';
import { eventos as cfg } from '../config.js';
import {
  activarAsistencia, asistenciaActiva, duenoDe, eventosConAsistencia, infoAsistencia, terminarAsistencia,
} from '../datos.js';
import { exarotonConfigurado, infoServidor, verOps } from '../exaroton.js';
import { ts } from '../util.js';
import { alParticiparEvento } from './invitaciones.js';
import { comandoServidor, escucharConsola } from './verificacionMc.js';
import { leerAceptado, mensajesDelRegistro } from './whitelist.js';

const INTERVALO_MS = 60_000;
const CACHE_INSCRITOS_MS = 5 * 60_000;
const MAX_LINEAS_EMBED = 3900;
const COLOR = { vivo: 0x57f287, fin: 0x5865f2 };

const mensajes = new Map(); // eventoId -> mensaje de asistencia
let inscritos = { cuando: 0, porNametag: new Map() };
let trabajando = false;

// ─── Ventana del evento ──────────────────────────────────────────────────────
const finDe = (ev) => (ev.scheduledEndTimestamp ?? ev.scheduledStartTimestamp + 3 * 3600_000) + cfg.margenFinMin * 60_000;

// Sigue en curso hasta su hora de fin (+ margen), salvo que se haya cancelado o terminado en Discord
function enCurso(ev, ahora = Date.now()) {
  if (ev.status === Estado.Canceled || ev.status === Estado.Completed) return false;
  return ev.status === Estado.Active || ahora <= finDe(ev);
}

// Evento al que pertenece un /intro: solo uno que YA haya llegado a su hora de inicio (o esté iniciado en Discord)
// y no haya terminado. Si hay varios, el que empezó más tarde (el más reciente).
export function eventoParaIntro(evs, ahora = Date.now()) {
  const candidatos = [...evs.values()].filter((ev) => enCurso(ev, ahora)
    && (ev.status === Estado.Active || ev.scheduledStartTimestamp <= ahora));
  return candidatos.sort((a, b) => b.scheduledStartTimestamp - a.scheduledStartTimestamp)[0] ?? null;
}

// Próximo evento que aún no ha empezado (para avisar al op de cuánto falta)
export function proximoEvento(evs, ahora = Date.now()) {
  return [...evs.values()]
    .filter((ev) => ev.status === Estado.Scheduled && ev.scheduledStartTimestamp > ahora)
    .sort((a, b) => a.scheduledStartTimestamp - b.scheduledStartTimestamp)[0] ?? null;
}

const horaMadrid = (ms) => new Date(ms).toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' });

// ─── Nametag -> usuario de Discord (inscripciones aceptadas) ────────────────
async function cargarInscritos(guild) {
  if (Date.now() - inscritos.cuando < CACHE_INSCRITOS_MS) return inscritos.porNametag;
  const reg = await guild.channels.fetch(cfg.registroId).catch(() => null);
  const mapa = new Map();
  if (reg) {
    for (const a of (await mensajesDelRegistro(reg)).map(leerAceptado).filter(Boolean)) {
      const clave = a.nametag.toLowerCase();
      const previo = mapa.get(clave);
      // Si hay varias, se guardan todos los eventos en los que fue aceptado
      mapa.set(clave, { usuarioId: a.usuarioId ?? previo?.usuarioId, eventos: new Set([...(previo?.eventos ?? []), a.eventoId]) });
    }
  }
  inscritos = { cuando: Date.now(), porNametag: mapa };
  return mapa;
}

// ─── Mensaje de asistencia (se reconstruye desde Discord, así no se pierde al reiniciar) ─
const pie = (ev) => `Asistencia · evento:${ev.id}`;

const esDelEvento = (m, ev) => m?.author.id === m?.client.user.id && m.embeds.some((e) => e.footer?.text === pie(ev));
const tituloPublicacion = (ev) => `Evento ${ev.name}`.slice(0, 100);

// Foro: una publicación "Evento NOMBRE" por evento. Canal de texto: un mensaje por evento.
async function buscarMensaje(canal, ev) {
  if (mensajes.has(ev.id)) return mensajes.get(ev.id);
  let m = null;
  if (canal.type === ChannelType.GuildForum) {
    const activos = await canal.threads.fetchActive();
    const archivados = await canal.threads.fetchArchived({ limit: 50 }).catch(() => ({ threads: new Map() }));
    const hilos = [...activos.threads.values(), ...archivados.threads.values()]
      .filter((h) => h.parentId === canal.id && h.name === tituloPublicacion(ev));
    for (const h of hilos) {
      const inicial = await h.fetchStarterMessage().catch(() => null);
      if (esDelEvento(inicial, ev)) { m = inicial; break; }
    }
  } else {
    const recientes = await canal.messages.fetch({ limit: 50 });
    m = recientes.find((x) => esDelEvento(x, ev)) ?? null;
  }
  if (m) mensajes.set(ev.id, m);
  return m;
}

async function crearMensaje(canal, ev, payload) {
  if (canal.type !== ChannelType.GuildForum) return canal.send(payload);
  const obligaEtiqueta = canal.flags?.has(ChannelFlags.RequireTag) && canal.availableTags.length > 0;
  const hilo = await canal.threads.create({
    name: tituloPublicacion(ev),
    message: payload,
    autoArchiveDuration: ThreadAutoArchiveDuration.OneWeek,
    appliedTags: obligaEtiqueta ? [canal.availableTags[0].id] : [],
  });
  return hilo.fetchStarterMessage();
}

async function editarMensaje(m, payload) {
  if (m.channel?.isThread?.() && m.channel.archived) await m.channel.setArchived(false).catch(() => {});
  return m.edit(payload);
}

// Cada línea: "`12.` ✅ `Nametag` · <@id> · <t:..:t>"
function leerLineas(m) {
  return (m?.embeds ?? []).flatMap((e) => (e.description ?? '').split('\n')).filter((l) => /^`\d+\.`/.test(l));
}
const nametagDeLinea = (l) => l.match(/^`\d+\.` \S+ `([^`]+)`/)?.[1]?.toLowerCase();

const CAMPO_INICIO = '▶️ Registro iniciado';
const textoInicio = (info) => {
  if (!info) return null;
  if (!info.por) return `🤖 Automático: nadie puso **/intro** en ${cfg.introAutomaticoMin} min · ${ts(info.desde, 't')}`;
  return `Por \`${info.por}\` con **/intro** · ${ts(info.desde, 't')}`;
};

// Eventos que empezaron hace más de X minutos, siguen en curso y nadie ha puesto /intro: el registro empieza solo
export function eventosSinIntro(evs, ahora = Date.now()) {
  return [...evs.values()].filter((ev) => enCurso(ev, ahora) && !asistenciaActiva(ev.id)
    && ahora >= ev.scheduledStartTimestamp + cfg.introAutomaticoMin * 60_000);
}
const inicioDeMensaje = (m) => m?.embeds[0]?.fields?.find((f) => f.name === CAMPO_INICIO)?.value ?? null;

function construir(ev, lineas, vivo, inicio = null) {
  const trozos = [[]];
  let largo = 0;
  for (const l of lineas) {
    if (largo + l.length + 1 > MAX_LINEAS_EMBED) { trozos.push([]); largo = 0; }
    trozos.at(-1).push(l);
    largo += l.length + 1;
  }
  const sinInscripcion = lineas.filter((l) => l.includes('⚠️')).length;
  const embeds = trozos.slice(0, 10).map((t, n) => {
    const e = new EmbedBuilder().setColor(vivo ? COLOR.vivo : COLOR.fin).setDescription(t.join('\n') || '_Todavía no se ha conectado nadie._');
    if (n === 0) {
      e.setAuthor({ name: `🎮 ${ev.name}` })
        .setTitle(vivo ? '🟢 Asistencia en directo' : '🏁 Asistencia final')
        .addFields(
          { name: '📅 Evento', value: `${ts(ev.scheduledStartTimestamp)}\n[Ver evento](${ev.url})`, inline: true },
          { name: '👥 Conectados', value: `**${lineas.length}** jugador(es)${sinInscripcion ? `\n⚠️ ${sinInscripcion} sin inscripción aceptada` : ''}`, inline: true },
        );
      if (inicio) e.addFields({ name: CAMPO_INICIO, value: inicio, inline: true });
    }
    return e;
  });
  embeds.at(-1)
    .setFooter({ text: pie(ev) })
    .setTimestamp();
  embeds[0].addFields({ name: 'Leyenda', value: '✅ inscrito y aceptado en este evento · 🟡 aceptado en otro evento · ⚠️ sin inscripción aceptada' });
  return { embeds, allowedMentions: { parse: [] } };
}

// ─── Bucle principal ─────────────────────────────────────────────────────────
async function revisar(client) {
  if (trabajando || !exarotonConfigurado()) return;
  trabajando = true;
  try {
    for (const guild of client.guilds.cache.values()) {
      const evs = await guild.scheduledEvents.fetch().catch(() => null);
      if (!evs) continue;
      const canal = await guild.channels.fetch(cfg.asistenciaId).catch(() => null);
      const canalOk = Boolean(canal && (canal.isTextBased() || canal.type === ChannelType.GuildForum));

      // Si el admin no ha puesto /intro a los X minutos de empezar, se apunta a los conectados igualmente
      for (const ev of eventosSinIntro(evs)) {
        activarAsistencia(ev.id, null);
        console.log(`🤖 Asistencia de «${ev.name}» activada automáticamente (nadie puso /intro en ${cfg.introAutomaticoMin} min)`);
      }

      // Solo los eventos en los que un op ha puesto /intro. Los que ya acabaron pasan a «Asistencia final».
      const activos = [];
      for (const id of eventosConAsistencia()) {
        const ev = evs.get(id);
        if (ev && enCurso(ev)) { activos.push(ev); continue; }
        if (ev && canalOk) {
          const m = await buscarMensaje(canal, ev).catch(() => null);
          if (m) await editarMensaje(m, construir(ev, leerLineas(m), false, inicioDeMensaje(m))).catch(() => {});
        }
        mensajes.delete(id);
        terminarAsistencia(id);
      }
      if (!activos.length) continue;
      if (!canalOk) { console.error('⚠️ No encuentro el canal de asistencia', cfg.asistenciaId); continue; }

      const servidor = await infoServidor().catch((e) => { console.error('exaroton:', e.message); return null; });
      if (servidor?.status !== 1) continue; // 1 = encendido
      const conectados = servidor.players?.list ?? [];

      for (const ev of activos) {
        const existente = await buscarMensaje(canal, ev);
        const lineas = leerLineas(existente);
        const vistos = new Set(lineas.map(nametagDeLinea));
        const nuevos = [...new Set(conectados)].filter((n) => !vistos.has(n.toLowerCase()));
        if (!nuevos.length && existente) continue;

        const mapa = nuevos.length ? await cargarInscritos(guild) : new Map();
        for (const nametag of nuevos) {
          vistos.add(nametag.toLowerCase());
          const ins = mapa.get(nametag.toLowerCase());
          const icono = !ins ? '⚠️' : ins.eventos.has(ev.id) ? '✅' : '🟡';
          const discord = ins?.usuarioId ? `<@${ins.usuarioId}>` : '_Discord desconocido_';
          lineas.push(`\`${lineas.length + 1}.\` ${icono} \`${nametag}\` · ${discord} · ${ts(Date.now(), 't')}`);
          // Si entró al Discord invitado por alguien, el que lo invitó gana puntos (solo la primera vez)
          if (ins?.usuarioId) alParticiparEvento(guild, ins.usuarioId, ev).catch((e) => console.error('Puntos por invitación (evento):', e.message));
        }
        const payload = construir(ev, lineas, true, textoInicio(infoAsistencia(ev.id)) ?? inicioDeMensaje(existente));
        if (existente) await editarMensaje(existente, payload);
        else mensajes.set(ev.id, await crearMensaje(canal, ev, payload));
      }
    }
  } catch (e) {
    console.error('Error en asistencia:', e);
  } finally {
    trabajando = false;
  }
}

// ─── /intro en el servidor de Minecraft ──────────────────────────────────────
// Paper escribe en consola: "[12:00:00 INFO]: Nametag issued server command: /intro ..."
const RE_INTRO = /(?:^|[\s:\]])(\w{1,16}) issued server command: \/intro(?:\s|$)/i;
const avisarJugador = (nametag, texto, color) => comandoServidor(`tellraw ${nametag} ${JSON.stringify({ text: texto, color })}`);

async function esOp(nametag) {
  try {
    const ops = await verOps();
    return ops.some((n) => String(n).toLowerCase() === nametag.toLowerCase());
  } catch (e) {
    console.error('No he podido leer la lista de ops de exaroton:', e.message);
    return true; // /intro ya suele ser solo para ops: mejor no perder el registro por un fallo de exaroton
  }
}

export async function alLeerConsola(client, linea) {
  // eslint-disable-next-line no-control-regex
  const nametag = String(linea).replace(/\u001b\[[0-9;]*m/g, '').match(RE_INTRO)?.[1];
  if (!nametag || !(await esOp(nametag))) return;
  for (const guild of client.guilds.cache.values()) {
    const evs = await guild.scheduledEvents.fetch().catch(() => null);
    const ev = evs && eventoParaIntro(evs);
    if (!ev) {
      const proximo = evs && proximoEvento(evs);
      const faltan = proximo ? Math.ceil((proximo.scheduledStartTimestamp - Date.now()) / 60_000) : 0;
      await avisarJugador(nametag, proximo
        ? `[Tmb] Registro de asistencia NO activado: «${proximo.name}» empieza a las ${horaMadrid(proximo.scheduledStartTimestamp)} (faltan ${faltan >= 60 ? `${Math.floor(faltan / 60)} h ${faltan % 60} min` : `${faltan} min`}). Usa /intro cuando llegue la hora.`
        : '[Tmb] Registro de asistencia NO activado: no hay ningún evento en curso ahora mismo.', 'yellow');
      continue;
    }
    if (asistenciaActiva(ev.id)) { // ya estaba en marcha
      if (!infoAsistencia(ev.id)?.por) await avisarJugador(nametag, `[Tmb] El registro de asistencia de «${ev.name}» ya se activó solo (nadie puso /intro en ${cfg.introAutomaticoMin} min).`, 'yellow');
      continue;
    }
    activarAsistencia(ev.id, nametag);
    console.log(`▶️ Asistencia de «${ev.name}» activada por ${nametag} (/intro)`);
    await avisarJugador(nametag, `[Tmb] Registro de asistencia activado para «${ev.name}».`, 'green');
  }
  await revisar(client);
}

export function registrarAsistencia(client) {
  escucharConsola((linea) => alLeerConsola(client, linea));
  client.once(Events.ClientReady, () => {
    revisar(client);
    setInterval(() => revisar(client), INTERVALO_MS);
  });
}

// Usuarios de Discord que salen en el registro de asistencia de un evento.
// id: la publicación del foro de asistencia o el ID del evento.
// Devuelve { ids: Set, nombre, sinDiscord: [nametags sin cuenta conocida] } o null si no encuentra el registro.
export async function participantesAsistencia(client, id) {
  const registro = (x, final) => x?.author?.id === client.user.id
    && x.embeds?.some((e) => e.footer?.text?.startsWith('Asistencia · evento:') && e.footer.text.endsWith(final));
  const delEvento = (x) => registro(x, `evento:${id}`);
  let m = null;
  const ch = await client.channels.fetch(id).catch(() => null);
  if (ch?.isThread?.()) m = await ch.fetchStarterMessage().catch(() => null);
  if (!registro(m, '')) {
    m = null;
    const canal = await client.channels.fetch(cfg.asistenciaId).catch(() => null);
    if (canal?.type === ChannelType.GuildForum) {
      const activos = await canal.threads.fetchActive().catch(() => ({ threads: new Map() }));
      const archivados = await canal.threads.fetchArchived({ limit: 100 }).catch(() => ({ threads: new Map() }));
      for (const h of [...activos.threads.values(), ...archivados.threads.values()]) {
        if (h.parentId !== canal.id || !h.name?.startsWith('Evento ')) continue;
        const inicial = await h.fetchStarterMessage().catch(() => null);
        if (delEvento(inicial)) { m = inicial; break; }
      }
    } else if (canal?.isTextBased?.()) {
      m = (await canal.messages.fetch({ limit: 100 }).catch(() => new Map())).find?.(delEvento) ?? null;
    }
  }
  if (!m) return null;
  const ids = new Set();
  const sinDiscord = [];
  for (const l of leerLineas(m)) {
    const u = l.match(/<@!?(\d+)>/)?.[1] ?? duenoDe(nametagDeLinea(l) ?? '')?.userId;
    if (u) ids.add(u);
    else sinDiscord.push(l.match(/^`\d+\.` \S+ `([^`]+)`/)?.[1] ?? '?');
  }
  return { ids, sinDiscord, nombre: m.channel?.name?.match(/^Evento (.+)/)?.[1] ?? null };
}

export const _test = { revisar, enCurso, leerLineas, nametagDeLinea, RE_INTRO };
