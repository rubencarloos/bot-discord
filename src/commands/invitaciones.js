import { InteractionContextType, SlashCommandBuilder } from 'discord.js';
import { ligaPuntos } from '../config.js';
import { comandoInvitaciones } from '../features/invitaciones.js';

export default {
  data: new SlashCommandBuilder()
    .setName('invitaciones')
    .setDescription(`Quién invitó a quién y los puntos ganados invitando (nivel ${ligaPuntos.nivelVer})`)
    .setContexts(InteractionContextType.Guild)
    .addUserOption((o) => o.setName('usuario').setDescription('Usuario a revisar').setRequired(true)),
  execute: (interaction) => comandoInvitaciones(interaction),
};
