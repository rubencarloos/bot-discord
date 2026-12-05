import { InteractionContextType, SlashCommandBuilder } from 'discord.js';
import { ranking } from '../config.js';
import { comandoPuntos } from '../features/ranking.js';

const cantidad = (o) => o.setName('cantidad').setDescription('Cuántos puntos (por defecto 1)').setMinValue(1).setMaxValue(ranking.maxPuntos);

// Gestión de la liga para el staff (el bot comprueba el nivel igualmente)
export default {
  data: new SlashCommandBuilder()
    .setName('puntosstaff')
    .setDescription(`Gestiona los puntos de la liga (nivel ${ranking.nivel})`)
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('añadir').setDescription(`Da puntos a un usuario (nivel ${ranking.nivel})`)
      .addUserOption((o) => o.setName('usuario').setDescription('A quién').setRequired(true))
      .addIntegerOption(cantidad))
    .addSubcommand((s) => s.setName('remover').setDescription(`Quita puntos a un usuario (nivel ${ranking.nivel})`)
      .addUserOption((o) => o.setName('usuario').setDescription('A quién').setRequired(true))
      .addIntegerOption(cantidad))
    .addSubcommand((s) => s.setName('reiniciar').setDescription(`Borra los puntos de todos (nivel ${ranking.nivel}, pide confirmación)`)),
  execute: (interaction) => comandoPuntos(interaction),
};
