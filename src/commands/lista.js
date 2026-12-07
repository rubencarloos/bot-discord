import { InteractionContextType, SlashCommandBuilder } from 'discord.js';
import { autocompletar, comandoLista } from '../features/lista.js';

export default {
  data: new SlashCommandBuilder()
    .setName('lista')
    .setDescription('Te manda por privado el @ de todos los que participaron en un evento (nivel 5)')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('evento').setDescription('Evento del registro de asistencia (elige de la lista)').setRequired(true).setAutocomplete(true)),
  execute: (interaction) => comandoLista(interaction),
  autocomplete: (interaction) => autocompletar(interaction),
};
