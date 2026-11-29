import { InteractionContextType, SlashCommandBuilder } from 'discord.js';
import { moderacion as cfg } from '../config.js';
import { comandoModeracion } from '../features/moderacion.js';

const usuario = (o) => o.setName('usuario').setDescription('Usuario').setRequired(true);

export default {
  data: new SlashCommandBuilder()
    .setName('moderacion')
    .setDescription('Moderación automática con IA')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((s) => s.setName('estado').setDescription(`Cómo está la moderación automática (nivel ${cfg.nivelRevisar})`))
    .addSubcommand((s) => s.setName('probar').setDescription(`Pasa un texto por todos los pasos y dice qué haría (nivel ${cfg.nivelRevisar})`)
      .addStringOption((o) => o.setName('texto').setDescription('Mensaje de prueba. Ej: eres un inútil, tonto').setRequired(true).setMaxLength(1500))
      .addUserOption((o) => o.setName('usuario').setDescription('Opcional: comprueba si a este usuario se le modera')))
    .addSubcommand((s) => s.setName('ultimos').setDescription(`Qué ha decidido con los últimos mensajes y por qué (nivel ${cfg.nivelRevisar})`))
    .addSubcommand((s) => s.setName('historial').setDescription(`Faltas de un usuario (nivel ${cfg.nivelRevisar})`).addUserOption(usuario))
    .addSubcommand((s) => s.setName('perdonar').setDescription(`Borra las faltas de un usuario y le quita el aislamiento (nivel ${cfg.nivelExpulsar})`).addUserOption(usuario))
    .addSubcommand((s) => s.setName('activar').setDescription(`Enciende la moderación automática (nivel ${cfg.nivelConfigurar})`))
    .addSubcommand((s) => s.setName('desactivar').setDescription(`Apaga la moderación automática (nivel ${cfg.nivelConfigurar})`)),
  execute: (interaction) => comandoModeracion(interaction),
};
