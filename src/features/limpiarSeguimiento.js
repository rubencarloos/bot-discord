// Limpieza, una sola vez, de lo que dejó el seguimiento de enlaces (ya quitado): borra su lista y sus avisos del canal
// y los datos guardados. Solo toca mensajes del propio bot que reconoce como del seguimiento.
// Cuando haya terminado (sale en los registros) este archivo se puede borrar.
import { Events } from 'discord.js';
import { olvidarSeguimiento, seguimientoLimpio } from '../datos.js';

const CANAL_ID = '1578770439780565052';
const DESDE = Date.parse('2026-12-05T00:00:00Z'); // el seguimiento empezó ese día: no se mira más atrás
const REPASO_MS = 3 * 60_000; // al desplegar, el bot anterior sigue encendido un momento y podría mandar algo más

const AVISOS = [
  /^📥 .*\(<@\d+>\) se ha unido con el enlace `[^`]*` · ahora son \*\*\d+\*\*$/s,
  /^📤 .*\(<@\d+>\) se ha ido del servidor · ahora son \*\*\d+\*\*$/s,
  /^📤 Se han ido del servidor mientras el bot estaba apagado: .* · ahora son \*\*\d+\*\*$/s,
  /^✅ .*\(<@\d+>\) se ha verificado( · \+\d+ pts?)?$/s,
  /^🔎 He revisado a los \*\*\d+\*\* miembros del servidor: .* entraron con estos enlaces /s,
  /^⚠️ No he podido ver con qué enlace entraron los miembros antiguos /,
];
// Los trozos intermedios de una lista larga no llevan título ni pie: se reconocen por sus líneas
const LINEA_LISTA = /^(`\s*\d+\.` <@\d+> · .*|### .*|-# .*|_Nadie\._|)$/;

export function esDelSeguimiento(m) {
  const e = m.embeds?.[0];
  if (!e) return AVISOS.some((r) => r.test(m.content ?? ''));
  if (m.content) return false;
  return Boolean(e.title?.startsWith('📋 Unidos con los enlaces · ')
    || e.footer?.text?.startsWith('Solo salen los que siguen en el servidor · ')
    || (!e.title && !e.footer && e.description && e.description.split('\n').every((l) => LINEA_LISTA.test(l))));
}

// Devuelve { borrados, fallos }
export async function limpiar(client) {
  const canal = await client.channels.fetch(CANAL_ID).catch((e) => { if (e.code === 10003) return null; throw e; });
  let borrados = 0;
  let fallos = 0;
  let before;
  while (canal) {
    const pagina = [...(await canal.messages.fetch({ limit: 100, before, cache: false })).values()];
    for (const m of pagina) {
      if (m.createdTimestamp < DESDE || m.author?.id !== client.user.id || !esDelSeguimiento(m)) continue;
      await m.delete().then(() => { borrados++; }, (e) => {
        if (e.code === 10008) return; // ya no estaba
        fallos++;
        console.error('Limpieza del seguimiento:', e.message);
      });
    }
    if (pagina.length < 100 || pagina.at(-1).createdTimestamp < DESDE) break;
    before = pagina.at(-1).id;
  }
  return { borrados, fallos };
}

export function registrarLimpiezaSeguimiento(client, repasoMs = REPASO_MS) {
  if (seguimientoLimpio()) return;
  client.once(Events.ClientReady, async () => {
    try {
      const a = await limpiar(client);
      console.log(`🧹 Seguimiento de enlaces: ${a.borrados} mensaje(s) borrado(s)`);
      await new Promise((r) => { setTimeout(r, repasoMs); });
      const b = await limpiar(client);
      if (b.fallos) return console.error(`Limpieza del seguimiento: quedan ${b.fallos} mensaje(s) sin borrar, se reintenta al reiniciar`);
      olvidarSeguimiento();
      console.log(`🧹 Seguimiento de enlaces: limpieza terminada (${a.borrados + b.borrados} mensajes)`);
    } catch (e) {
      console.error('Limpieza del seguimiento (se reintenta al reiniciar):', e.message);
    }
  });
}
