import { InteractionContextType, SlashCommandBuilder } from 'discord.js';
import { ranking } from '../config.js';
import { comandoPuntos } from '../features/ranking.js';

const cantidad = (o) => o.setName('cantidad').setDescription('Cuántos puntos (por defecto 1)').setMinValue(1).setMaxValue(ranking.maxPuntos);

export default {
  data: new SlashCommandBuilder()
    .setName('puntos')
    .setDescription(`Puntos del ranking y top 10 (nivel ${ranking.nivel})`)
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('añadir').setDescription('Da puntos a un usuario')
      .addUserOption((o) => o.setName('usuario').setDescription('A quién').setRequired(true))
      .addIntegerOption(cantidad))
    .addSubcommand((s) => s.setName('remover').setDescription('Quita puntos a un usuario')
      .addUserOption((o) => o.setName('usuario').setDescription('A quién').setRequired(true))
      .addIntegerOption(cantidad))
    .addSubcommand((s) => s.setName('reiniciar').setDescription('Borra los puntos de todos (pide confirmación)')),
  execute: (interaction) => comandoPuntos(interaction),
};
