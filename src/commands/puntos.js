import { InteractionContextType, SlashCommandBuilder } from 'discord.js';
import { comandoPuntos } from '../features/ranking.js';

// Para todo el mundo. Los de staff (añadir, remover, reiniciar) están en /puntosstaff,
// así se pueden restringir en Ajustes del servidor → Integraciones sin ocultar este.
export default {
  data: new SlashCommandBuilder()
    .setName('puntos')
    .setDescription('Puntos de la Liga Tmb')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('ver').setDescription('Mira los puntos de un usuario (o los tuyos)')
      .addUserOption((o) => o.setName('usuario').setDescription('De quién (vacío = tú)'))),
  execute: (interaction) => comandoPuntos(interaction),
};
