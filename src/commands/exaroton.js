import { EmbedBuilder, InteractionContextType, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { diagnosticar } from '../exaroton.js';
import { nivelDe } from '../util.js';

const NIVEL = 5;

// /exaroton: comprueba paso a paso la conexión con el servidor de Minecraft (clave, ID, servidor, whitelist)
export default {
  data: new SlashCommandBuilder()
    .setName('exaroton')
    .setDescription(`Comprueba la conexión con el servidor de Minecraft (nivel ${NIVEL})`)
    .setContexts(InteractionContextType.Guild),
  async execute(i) {
    if (nivelDe(i.member) < NIVEL) {
      return i.reply({ content: `⛔ Solo el nivel de autoridad ${NIVEL} puede usar este comando.`, flags: MessageFlags.Ephemeral });
    }
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const pasos = await diagnosticar().catch((e) => [{ paso: '❌ Error', ok: false, texto: e.message }]);
    const todoOk = pasos.every((p) => p.ok);
    return i.editReply({
      embeds: [new EmbedBuilder()
        .setTitle(todoOk ? '🟢 Conexión con exaroton correcta' : '🔴 Hay un problema con exaroton')
        .setColor(todoOk ? 0x57f287 : 0xed4245)
        .addFields(pasos.map((p) => ({ name: `${p.ok ? '✅' : '❌'} ${p.paso}`, value: p.texto.slice(0, 1024) })))
        .setFooter({ text: 'La clave nunca se muestra · si cambias variables en Railway, el bot se reinicia solo' })],
    });
  },
};
