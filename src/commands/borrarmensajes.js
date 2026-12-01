import { InteractionContextType, SlashCommandBuilder } from 'discord.js';
import { comandoBorrarMensajes, NIVEL } from '../features/borrarMensajes.js';

export default {
  data: new SlashCommandBuilder()
    .setName('borrarmensajes')
    .setDescription(`Limpia los mensajes de este canal (nivel ${NIVEL})`)
    .setContexts(InteractionContextType.Guild)
    .addIntegerOption((o) => o.setName('cantidad').setDescription('Cuántos de los últimos mensajes. Si lo dejas vacío: TODOS').setMinValue(1).setMaxValue(10000))
    .addUserOption((o) => o.setName('usuario').setDescription('Borrar solo los mensajes de este usuario'))
    .addBooleanOption((o) => o.setName('mantener_fijados').setDescription('No borrar los mensajes fijados (por defecto sí se mantienen)'))
    .addBooleanOption((o) => o.setName('mantener_paneles').setDescription('No borrar los paneles del bot con botones: menús, formularios... (por defecto sí)')),
  execute: (interaction) => comandoBorrarMensajes(interaction),
};
