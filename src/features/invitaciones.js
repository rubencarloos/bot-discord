// Puntos por invitar gente a la liga:
//  · Al entrar alguien, el bot mira qué invitación ha subido de usos y apunta quién le invitó.
//  · Cuando el invitado se verifica: +5 pts al que invitó (si la cuenta no es recién creada).
//  · La primera vez que el invitado aparece en el registro de jugadores de un evento: +30 pts.
//  · Si el invitado se va antes de X días desde que se verificó, se quitan los 5 pts.
// El bot necesita el permiso «Gestionar servidor» para poder leer las invitaciones.
import { EmbedBuilder, Events, MessageFlags } from 'discord.js';
import { ligaPuntos } from '../config.js';
import { actualizarInvitacion, guardarInvitacion, invitacionDe, invitadosPor, sumarPuntos } from '../datos.js';
import { duracion, nivelDe, ts } from '../util.js';
import { avisarStaff } from './moderacion.js';
import { actualizarTop, premiar } from './ranking.js';

const cfg = ligaPuntos.invitar;
const DIA = 86_400_000;
const usos = new Map(); // guildId -> Map(código -> { usos, por, max, canal })
// Funciones que se avisan cada vez que alguien entra con una invitación conocida: f(member, { codigo, por, canal })
export const alUsarInvitacion = new Set();
let avisoPermiso = false;
let cola = Promise.resolve(); // las entradas se miran de una en una para no confundir invitaciones

async function leerInvitaciones(guild) {
  try {
    const invs = await guild.invites.fetch({ cache: false });
    return new Map(invs.map((x) => [x.code, { usos: x.uses ?? 0, por: x.inviterId ?? x.inviter?.id ?? null, max: x.maxUses ?? 0, canal: x.channelId ?? x.channel?.id ?? null }]));
  } catch (e) {
    if (!avisoPermiso) {
      avisoPermiso = true;
      console.error(`⚠️ No puedo leer las invitaciones (${e.message}). Dale al bot el permiso «Gestionar servidor» para los puntos por invitar.`);
    }
    return null;
  }
}

// Qué invitación se ha usado comparando antes/después. Devuelve { codigo, por, canal } o null si no está claro.
export function invitacionUsada(antes, despues) {
  const de = ([codigo, x]) => ({ codigo, por: x.por, canal: x.canal ?? null });
  const subieron = [...despues].filter(([c, x]) => x.usos > (antes.get(c)?.usos ?? 0));
  if (subieron.length === 1) return de(subieron[0]);
  if (subieron.length) return null; // dos a la vez: no se sabe cuál
  // Una invitación de usos limitados desaparece al gastarse
  const gastadas = [...antes].filter(([c, x]) => !despues.has(c) && x.max && x.usos + 1 >= x.max);
  return gastadas.length === 1 ? de(gastadas[0]) : null;
}

async function alEntrar(member) {
  if (member.user.bot) return;
  const antes = usos.get(member.guild.id);
  const despues = await leerInvitaciones(member.guild);
  if (!despues) return;
  usos.set(member.guild.id, despues);
  if (!antes) return;
  const usada = invitacionUsada(antes, despues);
  if (usada) for (const f of alUsarInvitacion) await Promise.resolve(f(member, usada)).catch((e) => console.error('Aviso de invitación:', e.message));
  if (invitacionDe(member.id)) return; // si ya había entrado antes, para los puntos cuenta su primera invitación
  if (!usada?.por || usada.por === member.id) return;
  const invitador = await member.client.users.fetch(usada.por).catch(() => null);
  if (!invitador || invitador.bot) return;
  guardarInvitacion(member.id, { por: usada.por, codigo: usada.codigo, cuentaCreada: member.user.createdTimestamp });
  console.log(`📨 ${member.user.tag} ha entrado invitado por ${invitador.tag} (${usada.codigo})`);
}

const sigueEnServidor = (guild, userId) => guild.members.fetch(userId).then(() => true).catch(() => false);
const nombre = (user) => user.displayName ?? user.username;

function avisoStaff(client, titulo, texto) {
  return avisarStaff(client, new EmbedBuilder().setColor(0xfee75c).setTitle(titulo).setDescription(texto).setTimestamp());
}

// Lo llama la verificación al terminar el formulario
export async function alVerificarse(member) {
  const inv = invitacionDe(member.id);
  if (!inv || inv.verificado) return;
  actualizarInvitacion(member.id, { verificado: Date.now(), seFue: null });
  const client = member.client;
  if (!(await sigueEnServidor(member.guild, inv.por))) return;

  const edad = Date.now() - member.user.createdTimestamp;
  if (edad < cfg.diasCuentaMinimo * DIA) {
    return avisoStaff(client, '📨 Invitación sin puntos: cuenta nueva',
      `<@${member.id}> (invitado por <@${inv.por}>) tiene una cuenta de Discord de solo **${duracion(edad)}** (creada ${ts(member.user.createdTimestamp, 'R')}). `
      + `No se dan los ${cfg.puntos} pts por si es una multicuenta. Si es legítima, dáselos con \`/puntosstaff añadir\`.`);
  }
  const hoy = invitadosPor(inv.por).filter((x) => x.puntosVerificado && Date.now() - x.verificado < DIA).length;
  if (hoy >= cfg.maxPorDia) {
    return avisoStaff(client, '📨 Demasiadas invitaciones hoy',
      `<@${inv.por}> ya ha conseguido puntos por **${hoy}** invitaciones en 24 h. No se dan más por <@${member.id}>. Revisa que no sean multicuentas con \`/invitaciones\`.`);
  }
  actualizarInvitacion(member.id, { puntosVerificado: cfg.puntos });
  await premiar(client, inv.por, cfg.puntos, `traer a un nuevo usuario (**${nombre(member.user)}**) a Tmb Studio`, {
    privado: `🎉 **¡Felicidades!** Has conseguido **${cfg.puntos} puntos** en la Liga Tmb por traer a **${nombre(member.user)}** al Tmb Studio. ¡Muchas gracias!\n\n`
      + `🎮 Si **${nombre(member.user)}** participa en un evento, te llevarás **${cfg.puntosEvento} puntos** más.`,
  });
}

// Lo llama el registro de jugadores cuando apunta a alguien por primera vez en un evento
export async function alParticiparEvento(guild, userId, evento) {
  const inv = invitacionDe(userId);
  if (!inv || inv.evento) return;
  actualizarInvitacion(userId, { evento: Date.now(), eventoNombre: evento.name });
  if (!(await sigueEnServidor(guild, inv.por))) return;
  const user = await guild.client.users.fetch(userId).catch(() => null);
  const quien = user ? nombre(user) : 'tu invitado';
  await premiar(guild.client, inv.por, cfg.puntosEvento, `traer a **${quien}** a Tmb Studio y que haya participado en un evento`, {
    privado: `🎉 **¡Felicidades!** Has conseguido **${cfg.puntosEvento} puntos** en la Liga Tmb porque **${quien}**, el usuario que trajiste al Tmb Studio, `
      + `ha participado en el evento **${evento.name}**. ¡Muchas gracias!`,
  });
}

// Si se va pronto, se quitan los puntos de la invitación (evita entrar, verificarse y salir)
async function alSalir(member) {
  const inv = invitacionDe(member.id);
  if (!inv || inv.seFue) return;
  actualizarInvitacion(member.id, { seFue: Date.now() });
  if (!inv.puntosVerificado || Date.now() - inv.verificado > cfg.diasPermanencia * DIA) return;
  const puntos = inv.puntosVerificado; // se guarda antes: actualizarInvitacion cambia el mismo objeto
  actualizarInvitacion(member.id, { puntosVerificado: 0 });
  sumarPuntos(inv.por, -puntos);
  actualizarTop(member.client);
  const quien = nombre(member.user);
  const user = await member.client.users.fetch(inv.por).catch(() => null);
  await user?.send(`➖ Se te han retirado **${puntos} puntos** de la Liga Tmb porque **${quien}** se ha ido del servidor antes de ${cfg.diasPermanencia} días.`).catch(() => {});
  await avisoStaff(member.client, '📨 Puntos de invitación retirados',
    `<@${member.id}> se ha ido ${duracion(Date.now() - inv.verificado)} después de verificarse. Se le quitan **${puntos} pts** a <@${inv.por}>, que lo invitó.`);
}

// ─── /invitaciones: quién invitó a quién (para detectar multicuentas) ────────
export async function comandoInvitaciones(i) {
  if (nivelDe(i.member) < ligaPuntos.nivelVer) {
    return i.reply({ content: `⛔ Solo el nivel de autoridad ${ligaPuntos.nivelVer} o superior puede usar este comando.`, flags: MessageFlags.Ephemeral });
  }
  const usuario = i.options.getUser('usuario', true);
  const propia = invitacionDe(usuario.id);
  const lista = invitadosPor(usuario.id).sort((a, b) => b.cuando - a.cuando);
  const estado = (x) => [
    x.seFue ? '🚪 se fue' : null,
    x.evento ? `🎮 jugó (+${cfg.puntosEvento})` : null,
    x.puntosVerificado ? `✅ verificado (+${x.puntosVerificado})` : x.verificado ? '✅ verificado (sin puntos)' : '⏳ sin verificar',
    x.cuentaCreada && x.cuando - x.cuentaCreada < cfg.diasCuentaMinimo * DIA ? '⚠️ cuenta nueva' : null,
  ].filter(Boolean).join(' · ');
  const lineas = lista.slice(0, 25).map((x) => `<@${x.invitadoId}> · ${ts(x.cuando, 'd')} · ${estado(x)}`);
  const puntos = lista.reduce((s, x) => s + (x.puntosVerificado || 0) + (x.evento ? cfg.puntosEvento : 0), 0);
  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`📨 Invitaciones de ${usuario.displayName ?? usuario.username}`)
    .setDescription(`${propia ? `Entró invitado por <@${propia.por}> (${ts(propia.cuando, 'd')})` : 'No consta quién le invitó.'}\n\n`
      + `**${lista.length}** invitado(s) · **${puntos} pts** ganados invitando\n\n${lineas.join('\n') || '_No ha invitado a nadie (desde que existe el sistema)._'}`.slice(0, 4000))
    .setFooter({ text: lista.length > 25 ? `Mostrando los 25 más recientes de ${lista.length}` : 'Solo cuenta a los que entraron desde que el bot vigila las invitaciones' });
  return i.reply({ embeds: [embed], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
}

export function registrarInvitaciones(client) {
  client.once(Events.ClientReady, async () => {
    for (const g of client.guilds.cache.values()) {
      const m = await leerInvitaciones(g);
      if (m) usos.set(g.id, m);
    }
  });
  client.on(Events.InviteCreate, (inv) => {
    usos.get(inv.guild?.id)?.set(inv.code, { usos: inv.uses ?? 0, por: inv.inviterId ?? inv.inviter?.id ?? null, max: inv.maxUses ?? 0, canal: inv.channelId ?? inv.channel?.id ?? null });
  });
  client.on(Events.GuildMemberAdd, (member) => {
    cola = cola.then(() => alEntrar(member)).catch((e) => console.error('Invitaciones:', e.message));
  });
  client.on(Events.GuildMemberRemove, (member) => {
    alSalir(member).catch((e) => console.error('Invitaciones (salida):', e.message));
  });
}
