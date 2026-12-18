// Red de seguridad: un error que nadie ha capturado se apunta en los registros en vez de apagar el bot.
// (La librería de exaroton, por ejemplo, consulta el estado del servidor sin capturar el error si su API falla.)
// El mismo error repetido se escribe como mucho una vez cada 10 minutos.
import { Events } from 'discord.js';

const REPETIDO_MS = 10 * 60_000;
const vistos = new Map(); // texto -> { cuando, callados }

export function apuntarError(origen, e) {
  const http = e?.statusCode ? ` (respuesta HTTP ${e.statusCode})` : '';
  const texto = `${origen}${http}: ${e?.stack ?? e?.message ?? e}`;
  const clave = `${origen}: ${e?.name ?? ''} ${e?.message ?? e}`;
  const previo = vistos.get(clave);
  if (previo && Date.now() - previo.cuando < REPETIDO_MS) { previo.callados++; return; }
  console.error(previo?.callados ? `${texto}\n(se ha repetido ${previo.callados} vez/veces más desde el último aviso)` : texto);
  vistos.set(clave, { cuando: Date.now(), callados: 0 });
  if (vistos.size > 200) vistos.delete(vistos.keys().next().value);
}

export function instalarRedSeguridad(client) {
  client?.on(Events.Error, (e) => apuntarError('Discord', e));
  process.on('unhandledRejection', (e) => apuntarError('Error sin capturar', e));
}
