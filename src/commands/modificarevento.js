import { InteractionContextType, SlashCommandBuilder } from 'discord.js';
import { autocompletar, comandoModificarEvento } from '../features/modificarEvento.js';

const puntos = (nombre, texto) => (o) => o.setName(nombre).setDescription(texto).setMinValue(1).setMaxValue(100000);

// Igual que /crearevento, pero todo opcional: solo cambia lo que rellenes
export default {
  data: new SlashCommandBuilder()
    .setName('modificarevento')
    .setDescription('Cambia un evento publicado y avisa a los aceptados (nivel 5)')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('evento').setDescription('Evento que quieres modificar').setRequired(true).setAutocomplete(true))
    .addStringOption((o) => o.setName('nombre').setDescription('Nuevo nombre del evento').setMaxLength(100))
    .addStringOption((o) => o.setName('descripcion').setDescription('Nueva descripción').setMaxLength(800))
    .addIntegerOption((o) => o.setName('jugadores_min').setDescription('Jugadores mínimos aproximados').setMinValue(1).setMaxValue(1000))
    .addIntegerOption((o) => o.setName('jugadores_max').setDescription('Jugadores máximos aproximados').setMinValue(1).setMaxValue(1000))
    .addStringOption((o) => o.setName('duracion').setDescription('Tiempo aproximado. Ej: 1h-1h 30m').setMaxLength(50))
    .addStringOption((o) => o.setName('fecha').setDescription('Nueva fecha DD/MM/AAAA (elige de la lista)').setAutocomplete(true))
    .addStringOption((o) => o.setName('hora').setDescription('Nueva hora española HH:MM, de 00:00 a 23:59 (elige o escribe)').setAutocomplete(true))
    .addStringOption((o) => o.setName('premio').setDescription('¿Tiene premio?')
      .addChoices({ name: '🏆 Con premio', value: 'si' }, { name: '❌ Sin premio', value: 'no' }))
    .addStringOption((o) => o.setName('cantidad_premio').setDescription('Cantidad del premio. Ej: 5$-15$').setMaxLength(50))
    .addIntegerOption(puntos('puntos_participar', 'Puntos por participar'))
    .addIntegerOption(puntos('puntos_1', 'Puntos por quedar 1º (sin 2º ni 3º: solo el ganador)'))
    .addIntegerOption(puntos('puntos_2', 'Puntos por quedar 2º'))
    .addIntegerOption(puntos('puntos_3', 'Puntos por quedar 3º'))
    .addIntegerOption(puntos('puntos_main', 'Puntos por ser main character del evento'))
    .addBooleanOption((o) => o.setName('quitar_puntos').setDescription('Borra los puntos que tenía (y deja solo los que pongas ahora)'))
    .addAttachmentOption((o) => o.setName('portada').setDescription('Nueva imagen de portada'))
    .addBooleanOption((o) => o.setName('notificar').setDescription('Avisar por MD a los aceptados (por defecto sí)')),
  execute: (interaction) => comandoModificarEvento(interaction),
  autocomplete: (interaction) => autocompletar(interaction),
};
