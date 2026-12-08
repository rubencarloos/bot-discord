import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelFlags, ChannelType, EmbedBuilder, Events, MessageFlags,
} from 'discord.js';
import { verificacion as cfg } from '../config.js';
import { normas } from '../textos.js';
import { asegurarMensaje, crearModal, duracion, leerRespuestas, todosLosMiembros, ts } from '../util.js';
import { alVerificarse } from './invitaciones.js';

const NORMAS_ID = 'verificacion:normas';
const ABRIR_ID = 'verificacion:abrir'; // + ':<hora en que aceptó las normas>'
const MODAL_ID = 'verificacion:formulario'; // + ':<hora en que aceptó las normas>'

function mensajePublico() {
  const embed = new EmbedBuilder()
    .setTitle(normas.titulo)
    .setDescription(`${normas.texto}\n\n**Para poder acceder al servidor tienes que aceptar las normas y rellenar el formulario.**`)
    .setColor(0x5865f2);
  const boton = new ButtonBuilder()
    .setCustomId(NORMAS_ID)
    .setLabel('He leído y acepto todas las normas y sus consecuencias.')
    .setEmoji('✅')
    .setStyle(ButtonStyle.Success);
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(boton)] };
}

async function registrarEnForo(client, member, respuestas, aceptoNormas) {
  const foro = await client.channels.fetch(cfg.foroRegistroId).catch(() => null);
  if (foro?.type !== ChannelType.GuildForum) {
    return console.error('⚠️ Verificación: el canal de registro no es un foro', cfg.foroRegistroId);
  }
  const ahora = Date.now();
  const entro = member.joinedTimestamp ?? ahora;
  const creada = member.user.createdTimestamp;

  const embed = new EmbedBuilder()
    .setAuthor({ name: member.user.tag, iconURL: member.user.displayAvatarURL() })
    .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
    .setColor(0x57f287)
    .addFields(
      { name: '👤 Usuario', value: `${member} · \`${member.id}\`` },
      { name: '🚪 Hora a la que entró al servidor', value: ts(entro), inline: true },
      { name: '📜 Aceptó las normas', value: aceptoNormas ? ts(aceptoNormas) : '—', inline: true },
      { name: '📝 Hora a la que hizo el formulario', value: `${ts(ahora)}\n(tardó ${duracion(ahora - entro)})`, inline: true },
      { name: '📅 Tiempo en Discord', value: `${duracion(ahora - creada)}\n(cuenta creada el ${ts(creada, 'D')})` },
      ...respuestas.map((r) => ({ name: `❓ ${r.pregunta}`, value: r.respuesta.slice(0, 1024) || '—' })),
    )
    .setTimestamp(ahora);

  const obligaEtiqueta = foro.flags?.has(ChannelFlags.RequireTag) && foro.availableTags.length > 0;
  await foro.threads.create({
    name: `${member.user.username} (${member.id})`.slice(0, 100),
    message: { embeds: [embed] },
    appliedTags: obligaEtiqueta ? [foro.availableTags[0].id] : [],
  });
}

// ─── El rol de entrada sobra en cuanto tienen el de verificado ───────────────
// Da igual quién se lo haya dado (el formulario, el staff a mano u otro bot).
const tieneLosDos = (m) => m.roles.cache.has(cfg.rolVerificadoId) && m.roles.cache.has(cfg.rolSinVerificarId);
const MAX_INTENTOS = 3; // por persona y hora: si otro bot se lo vuelve a poner, no se pelean sin fin
const intentos = new Map(); // userId -> [horas]
const enMarcha = new Map(); // userId -> promesa

function quitarRolEntrada(member) {
  if (enMarcha.has(member.id)) return enMarcha.get(member.id);
  const recientes = (intentos.get(member.id) ?? []).filter((t) => Date.now() - t < 3600_000);
  if (recientes.length >= MAX_INTENTOS) {
    console.warn(`⚠️ Verificación: a ${member.user.username} le vuelven a poner el rol de entrada. ¿Lo da otro bot?`);
    return Promise.resolve(false);
  }
  intentos.set(member.id, [...recientes, Date.now()]);
  const promesa = member.roles.remove(cfg.rolSinVerificarId, 'Ya está verificado')
    .then(() => true)
    .catch((e) => {
      console.error(`⚠️ Verificación: no pude quitar el rol de entrada a ${member.user.username}: ${e.message}${e.code === 50013 ? ' (el rol del bot tiene que estar por encima de ese rol y tener «Gestionar roles»)' : ''}`);
      return false;
    })
    .finally(() => enMarcha.delete(member.id));
  enMarcha.set(member.id, promesa);
  return promesa;
}

// Al arrancar: los que ya se habían quedado con los dos roles
async function limpiarRoles(client) {
  const canal = await client.channels.fetch(cfg.canalId);
  const pendientes = [...(await todosLosMiembros(canal.guild)).values()].filter((m) => !m.user.bot && tieneLosDos(m));
  let quitados = 0;
  for (const m of pendientes) if (await quitarRolEntrada(m)) quitados++;
  console.log(`Verificación: ${pendientes.length} verificado(s) tenían aún el rol de entrada, quitado a ${quitados}`);
}

export function registrar(client) {
  client.once(Events.ClientReady, (c) =>
    asegurarMensaje(c, cfg.canalId, NORMAS_ID, mensajePublico(), [ABRIR_ID])
      .catch((e) => console.error('Verificación:', e)));
  client.once(Events.ClientReady, (c) => limpiarRoles(c).catch((e) => console.error('Verificación (roles):', e.message)));
  client.on(Events.GuildMemberUpdate, (_, member) => {
    if (!member.user.bot && tieneLosDos(member)) quitarRolEntrada(member);
  });

  // Al entrar: rol de "sin verificar"
  client.on(Events.GuildMemberAdd, async (member) => {
    if (member.user.bot) return;
    await member.roles.add(cfg.rolSinVerificarId)
      .catch((e) => console.error('No pude dar el rol sin verificar:', e.message));
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    try {
      // 1) Acepta las normas -> le aparece (solo a él) el botón del formulario
      if (interaction.isButton() && interaction.customId === NORMAS_ID) {
        if (interaction.member.roles.cache.has(cfg.rolVerificadoId)) {
          return interaction.reply({ content: '✅ Ya estás verificado.', flags: MessageFlags.Ephemeral });
        }
        const boton = new ButtonBuilder()
          .setCustomId(`${ABRIR_ID}:${Date.now()}`)
          .setLabel('Rellenar formulario').setEmoji('📝').setStyle(ButtonStyle.Primary);
        return interaction.reply({
          content: '✅ **Has aceptado las normas.** Ahora rellena el formulario para acceder al servidor:',
          components: [new ActionRowBuilder().addComponents(boton)],
          flags: MessageFlags.Ephemeral,
        });
      }

      // 2) Botón del formulario
      if (interaction.isButton() && interaction.customId.startsWith(ABRIR_ID)) {
        if (interaction.member.roles.cache.has(cfg.rolVerificadoId)) {
          return interaction.reply({ content: '✅ Ya estás verificado.', flags: MessageFlags.Ephemeral });
        }
        const acepto = interaction.customId.split(':')[2];
        if (!acepto) {
          return interaction.reply({ content: 'Primero tienes que aceptar las normas.', flags: MessageFlags.Ephemeral });
        }
        return interaction.showModal(crearModal(`${MODAL_ID}:${acepto}`, 'Formulario de acceso', cfg.preguntas));
      }

      // 3) Envía el formulario
      if (interaction.isModalSubmit() && interaction.customId.startsWith(MODAL_ID)) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const member = interaction.member;
        const aceptoNormas = Number(interaction.customId.split(':')[2]) || null;
        const respuestas = leerRespuestas(interaction, cfg.preguntas);

        await member.roles.add(cfg.rolVerificadoId);
        await quitarRolEntrada(member);
        await registrarEnForo(interaction.client, member, respuestas, aceptoNormas)
          .catch((e) => console.error('No pude registrar en el foro:', e));

        await interaction.editReply('🎉 ¡Formulario completado! Ya tienes acceso al servidor.');
        alVerificarse(member).catch((e) => console.error('Puntos por invitación:', e.message));
      }
    } catch (err) {
      console.error('Verificación:', err);
      const msg = '❌ Algo ha fallado. Avisa a un administrador.';
      if (interaction.deferred || interaction.replied) await interaction.editReply(msg).catch(() => {});
      else if (interaction.isRepliable()) await interaction.reply({ content: msg, flags: MessageFlags.Ephemeral }).catch(() => {});
    }
  });
}

export const _test = { limpiarRoles };
