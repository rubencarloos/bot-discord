// /lista: manda por privado el @ de todos los que participaron en un evento (los del foro de asistencia).
import { MessageFlags } from 'discord.js';
import { eventos as cfg } from '../config.js';
import { nivelDe } from '../util.js';
import { participantesAsistencia } from './asistencia.js';

const NIVEL = 5;
const MAX_MENSAJE = 1900; // Discord corta en 2000
const CACHE_MS = 60_000;

// Publicaciones «Evento NOMBRE» del foro, las más nuevas primero. Se guardan un minuto para que la lista salga rápido.
let cache = { cuando: 0, publicaciones: [], cargando: null };
function cargar(guild) {
  cache.cargando ??= (async () => {
    const foro = await guild.channels.fetch(cfg.asistenciaId);
    const activos = await foro.threads.fetchActive();
    const archivados = await foro.threads.fetchArchived({ limit: 100 }).catch(() => ({ threads: new Map() }));
    const hilos = new Map([...activos.threads, ...archivados.threads]);
    const publicaciones = [...hilos.values()]
      .filter((h) => h.parentId === foro.id && h.name?.startsWith('Evento '))
      .sort((a, b) => b.createdTimestamp - a.createdTimestamp)
      .map((h) => ({ id: h.id, nombre: h.name.slice('Evento '.length), cuando: h.createdTimestamp }));
    cache = { cuando: Date.now(), publicaciones, cargando: null };
  })().catch((e) => { console.error('/lista, leyendo el foro de asistencia:', e.message); cache.cargando = null; });
  return cache.cargando;
}

// Discord solo espera 3 segundos: si el foro tarda, se usa lo que haya en memoria
export async function autocompletar(i) {
  const texto = String(i.options.getFocused() ?? '').toLowerCase();
  if (Date.now() - cache.cuando > CACHE_MS) await Promise.race([cargar(i.guild), new Promise((r) => { setTimeout(r, 2000).unref?.(); })]);
  await i.respond(cache.publicaciones
    .filter((p) => p.nombre.toLowerCase().includes(texto) || p.id.startsWith(texto))
    .slice(0, 25)
    .map((p) => {
      const fecha = ` · ${new Date(p.cuando).toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid' })}`;
      return { name: p.nombre.slice(0, 100 - fecha.length) + fecha, value: p.id };
    }));
}

function trocear(lineas) {
  const trozos = [''];
  for (const l of lineas) {
    if (trozos.at(-1).length + l.length + 1 > MAX_MENSAJE) trozos.push('');
    trozos[trozos.length - 1] += `${trozos.at(-1) ? '\n' : ''}${l}`;
  }
  return trozos;
}

export async function comandoLista(i) {
  if (nivelDe(i.member) < NIVEL) {
    return i.reply({ content: `⛔ Solo el nivel de autoridad ${NIVEL} puede usar este comando.`, flags: MessageFlags.Ephemeral });
  }
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const id = i.options.getString('evento', true).match(/\d{15,}/)?.[0];
  if (!id) return i.editReply('❌ Elige el evento de la lista.');
  const r = await participantesAsistencia(i.client, id);
  if (!r) return i.editReply('❌ No encuentro el registro de asistencia de ese evento.');
  const nombre = r.nombre ?? 'el evento';
  if (!r.ids.size && !r.sinDiscord.length) return i.editReply(`ℹ️ En el registro de **${nombre}** no hay nadie apuntado.`);

  const lineas = [`📋 **Participantes de ${nombre}** · ${r.ids.size}`, ...[...r.ids].map((u) => `<@${u}>`)];
  if (r.sinDiscord.length) {
    lineas.push(`⚠️ **Sin Discord conocido** · ${r.sinDiscord.length} (solo sé su nametag)`, ...r.sinDiscord.map((n) => `\`${n}\``));
  }
  try {
    // En un privado las menciones no avisan a nadie más: solo sirven para que se vea el nombre
    for (const content of trocear(lineas)) await i.user.send({ content, allowedMentions: { parse: ['users'] } });
  } catch (e) {
    console.error('/lista, enviando el privado:', e.message);
    return i.editReply('❌ No he podido mandarte el privado. Activa los mensajes directos de este servidor y vuelve a probar.');
  }
  return i.editReply(`📩 Te he mandado por privado los participantes de **${nombre}**: **${r.ids.size}**${r.sinDiscord.length ? ` (y ${r.sinDiscord.length} sin Discord conocido)` : ''}.`);
}
