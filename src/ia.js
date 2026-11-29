// Conexión con Claude (Anthropic). La clave va en la variable ANTHROPIC_API_KEY de Railway.
import Anthropic from '@anthropic-ai/sdk';
import { ia as cfg } from './config.js';

export const iaConfigurada = () => Boolean(process.env.ANTHROPIC_API_KEY);

let cliente = null;
const api = () => (cliente ??= new Anthropic({ maxRetries: 2, timeout: 60_000 }));

const TIPOS_IMAGEN = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const MAX_IMAGEN = 5 * 1024 * 1024;

// Tipo real de la imagen mirando sus primeros bytes (Discord a veces dice webp cuando es png, etc.)
export function tipoReal(buf) {
  if (buf.length >= 8 && buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 6 && buf.toString('ascii', 0, 4) === 'GIF8') return 'image/gif';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

// Descarga un adjunto de Discord y lo prepara para Claude (o null si no es una imagen válida)
export async function bloqueImagen(adjunto) {
  if (!adjunto.contentType?.startsWith('image/') || adjunto.size > MAX_IMAGEN) return null;
  try {
    const res = await fetch(adjunto.url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    const tipo = tipoReal(buf);
    if (!TIPOS_IMAGEN.includes(tipo) || buf.length > MAX_IMAGEN) return null;
    return { type: 'image', source: { type: 'base64', media_type: tipo, data: buf.toString('base64') } };
  } catch {
    return null;
  }
}

function leerJson(respuesta) {
  if (respuesta.stop_reason === 'refusal') return { rechazo: true };
  const texto = respuesta.content.find((b) => b.type === 'text')?.text;
  if (!texto) throw new Error(`respuesta sin texto (${respuesta.stop_reason})`);
  return JSON.parse(texto);
}

const sistemaCacheado = (texto) => [{ type: 'text', text: texto, cache_control: { type: 'ephemeral' } }];

// Modelo rápido (Haiku): sin pensar, respuesta corta en JSON
export async function rapido({ sistema, contenido, esquema, maxTokens = 300 }) {
  const r = await api().messages.create({
    model: cfg.modeloRapido,
    max_tokens: maxTokens,
    thinking: { type: 'disabled' },
    system: sistemaCacheado(sistema),
    messages: [{ role: 'user', content: contenido }],
    output_config: { format: { type: 'json_schema', schema: esquema } },
  });
  return leerJson(r);
}

// Modelo fino (Opus). Si se niega por seguridad, el servidor reintenta solo con otro modelo (fallbacks).
export async function fino({ sistema, mensajes, esquema, esfuerzo = cfg.esfuerzo, maxTokens = 8000 }) {
  const r = await api().beta.messages.create({
    model: cfg.modeloFino,
    max_tokens: maxTokens,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: sistemaCacheado(sistema),
    messages: mensajes,
    output_config: { effort: esfuerzo, format: { type: 'json_schema', schema: esquema } },
  });
  return leerJson(r);
}

// Normas numeradas sacadas del texto oficial: { 1: 'Respeto absoluto', ... }
export function titulosNormas(texto) {
  return Object.fromEntries([...texto.matchAll(/\*\*(\d+)\. ([^:*(]+)/g)].map((m) => [Number(m[1]), m[2].trim()]));
}
