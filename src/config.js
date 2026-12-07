// IDs del servidor. Cámbialos aquí si algún día cambian.

// Niveles de autoridad: un nivel incluye a todos los superiores (nivel 2 = roles de nivel 2, 3, 4 y 5)
export const niveles = {
  1: ['1569447061886341191'],
  2: ['1573624899069677588'],
  3: ['1573624806505455736'],
  4: ['1573625233678663740'],
  5: ['1573625386351202456', '1558370548105351248'],
};

export const canales = {
  convocatorias: '1558370951756914789',
  foroTmb: '1558371250986950666',
  infoSoporte: '1573610235430441121', // canal con el menú de Información / Soporte
};

export const verificacion = {
  canalId: '1573609725785014376', // canal donde están las normas y el formulario
  rolSinVerificarId: '1558370515389784114', // rol que recibe al entrar
  rolVerificadoId: '1558370481948725308', // rol que recibe al terminar
  foroRegistroId: '1573611695010746459', // foro privado donde se guardan los formularios

  // Preguntas del formulario (máximo 5).
  // tipo: 'casillas' (varias), 'unica' (solo una) o texto (por defecto; estilo 'corto' o 'largo')
  preguntas: [
    {
      id: 'conociste', tipo: 'casillas', texto: '¿Cómo nos has conocido?', descripcion: 'Puedes marcar varias',
      opciones: ['Invitación de conocido', 'YouTube', 'TikTok', 'Otras redes sociales', 'Otro'],
    },
    {
      id: 'actividad', tipo: 'unica', texto: '¿Cuánta será tu actividad en el servidor?', descripcion: 'Elige solo una',
      opciones: ['Baja', 'Media', 'Alta', 'Siempre que pueda'],
    },
    { id: 'motivo', texto: '¿Por qué quieres unirte?', estilo: 'largo', max: 500 },
  ],
};

export const eventos = {
  registroId: '1573610493988311100', // donde llegan los formularios completados
  nivelPublicar: 5, // /formulario
  nivelAceptar: 5, // botón "Aceptar usuario"
  minutosParaCompletar: 30, // si no lo termina en este tiempo, el canal se borra
  rolMencionarId: '1558370481948725308', // rol "Miembro" que se menciona al publicar con /crearevento
  ubicacion: 'Minecraft · Tmb Studio', // lugar que aparece en el evento de Discord
  asistenciaId: '1573814148763222037', // canal donde se apunta quién se conecta durante cada evento
  margenFinMin: 60, // se sigue apuntando gente hasta X minutos después de la hora de fin del evento
  introAutomaticoMin: 20, // si nadie pone /intro en X minutos desde la hora de inicio, el registro empieza solo
};

export const casos = {
  categoriaId: '1573624085005738085', // categoría donde se crean los canales caso-...
  registros: { // dónde se guarda cada tipo de caso al cerrarse
    reporte: '1573610405979361310',
    ayuda: '1573620362636300328',
    postu: '1573620408341504081',
  },
  nivelVer: 1, // desde qué nivel ven los casos y reciben el aviso
  nivelGestionar: 2, // /caso cerrar, unir, expulsar
  nivelReabrir: 3, // /caso reabrir
};

const P_USUARIO = [
  { id: 'usuario', texto: 'Usuario que quieres reportar', estilo: 'corto', max: 100 },
  { id: 'motivo', texto: 'Motivo', estilo: 'largo', max: 1500 },
];
const P_OCURRIDO = [{ id: 'ocurrido', texto: '¿Qué ha ocurrido?', estilo: 'largo', max: 1500 }];
const P_POSTU = [
  { id: 'porque', texto: 'Explica por qué quieres postularte', estilo: 'largo', max: 1000 },
  { id: 'aportar', texto: '¿Cómo podrías aportar?', estilo: 'largo', max: 1000 },
  { id: 'estudio', texto: '¿Por qué te gustaría estar en este estudio?', estilo: 'largo', max: 1000 },
];

// Cada tipo de caso: tipo = reporte | ayuda | postu (decide el nombre del canal y el registro)
export const tiposCaso = {
  'reporte-usuario-mc': { tipo: 'reporte', etiqueta: 'Reporte de usuario en Minecraft', volver: 'nav:reportar-usuario', preguntas: P_USUARIO },
  'reporte-usuario-dc': { tipo: 'reporte', etiqueta: 'Reporte de usuario en Discord', volver: 'nav:reportar-usuario', preguntas: P_USUARIO },
  'reporte-discord': { tipo: 'reporte', etiqueta: 'Reporte de Discord', volver: 'nav:reportar', preguntas: P_OCURRIDO },
  'reporte-evento': { tipo: 'reporte', etiqueta: 'Reporte de un evento', volver: 'nav:reportar', preguntas: P_OCURRIDO },
  'ayuda-evento': { tipo: 'ayuda', etiqueta: 'Ayuda de Evento', volver: 'nav:ayuda', preguntas: P_OCURRIDO },
  'ayuda-discord': { tipo: 'ayuda', etiqueta: 'Ayuda de Discord', volver: 'nav:ayuda', preguntas: P_OCURRIDO },
  'ayuda-general': { tipo: 'ayuda', etiqueta: 'Ayuda General', volver: 'nav:ayuda', preguntas: P_OCURRIDO },
  postulacion: { tipo: 'postu', etiqueta: 'Postulación Estudio', volver: 'nav:soporte', preguntas: P_POSTU },

  // Casos abiertos por el staff con /abrircaso
  'staff-reporte': { tipo: 'reporte', etiqueta: 'Reporte (abierto por el staff)' },
  'staff-ayuda': { tipo: 'ayuda', etiqueta: 'Ayuda (abierto por el staff)' },
  'staff-postu': { tipo: 'postu', etiqueta: 'Postulación Estudio (abierto por el staff)' },
};

// Verificación en Minecraft con el código que se envía al aceptar el formulario del evento
export const verificacionMc = {
  // Lo hace el plugin TmbVerificacion del servidor (su config.yml). Este valor solo se usa para el texto del MD:
  segundos: 90, // tiempo para poner /verificacion CODIGO antes del ban-ip (igual que en el config.yml del plugin)
  rutaCodigos: 'plugins/TmbVerificacion/codigos.json', // archivo del servidor donde el bot deja los códigos
  nivelDesbloquear: 3, // botón «Permitir nueva IP» cuando un jugador verificado entra desde otra conexión
  nivelMiCodigo: 1, // /micodigo (código fijo del staff)
  // Nametags del staff que nadie puede usar en los formularios aunque su dueño todavía no haya usado /micodigo
  // (los que usan /micodigo quedan protegidos solos). Ejemplo: ['NombreAdmin', 'OtroStaff']
  nametagsProtegidos: [],
  seguridadId: '1573814148763222037', // foro donde se avisa de verificaciones y baneos (publicación «🔐 Seguridad»)
};

// Ranking de puntos (/puntos) y mensaje del top 10
export const ranking = {
  canalId: '1576364024080113714', // canal donde está el top 10 (el bot lo edita solo)
  nivel: 5, // /puntosstaff (añadir, remover, multitud y reiniciar)
  maxPuntos: 100000, // lo máximo que se puede añadir o quitar de una vez
};

// ─── IA (Claude) ─────────────────────────────────────────────────────────────
// Necesita la variable ANTHROPIC_API_KEY en Railway. Sin ella, la moderación y el asistente de casos están apagados.
export const ia = {
  modeloRapido: 'claude-haiku-5-5', // mira todos los mensajes y separa los dudosos (muy barato)
  modeloFino: 'claude-opus-5-5', // decide las infracciones dudosas y atiende los casos
  esfuerzo: 'low', // low | medium | high (Opus): más alto = más fino, más lento y más caro
};

// Moderación automática: filtro gratis → Haiku (todos los mensajes) → Opus (solo los dudosos, y es el único que sanciona)
export const moderacion = {
  registroId: '1576515301263278120', // canal donde se apunta cada sanción y los avisos de la IA (si es un foro: publicación «🛡️ Moderación»)
  nivelExento: 1, // desde este nivel de autoridad no se modera (el staff)
  nivelRevisar: 2, // botón «Revertir», /moderacion historial
  nivelExpulsar: 3, // botón «Expulsar», /moderacion perdonar
  nivelConfigurar: 5, // /moderacion activar | desactivar
  // Si hay alguno, SOLO se moderan estos canales o foros (y sus publicaciones). Vacío = todo el servidor.
  soloCanales: ['1558371250986950666'], // foro de la comunidad
  canalesIgnorados: [], // IDs de canales que no se moderan
  categoriasIgnoradas: ['1573624085005738085'], // categoría de los casos (allí citan lo que dijo otro)
  mensajesContexto: 6, // mensajes anteriores del canal que lee la IA para entender la conversación
  // Palabras que se borran al momento sin preguntar a la IA (sanción «grave»). Se detectan aunque las escriban
  // con números o símbolos (p3rr0, p.e.r.r.o). Ejemplo: ['palabra1', 'palabra2']
  palabrasProhibidas: [],
  // Aislamiento según cuántas faltas lleva en los últimos 30 días (minutos; 0 = solo aviso).
  // Si ya pasó del último paso, se repite el último. 40320 = 28 días (lo máximo que permite Discord).
  sanciones: {
    leve: [0, 10, 60, 1440],
    grave: [60, 1440, 10080],
    muy_grave: [1440, 10080, 40320],
  },
  flood: { mensajes: 6, segundos: 8 }, // más de X mensajes en Y segundos = flood (sin gastar IA)
};

// Asistente de los casos (ayuda, reportes...): responde, pide pruebas y las analiza
export const asistenteCasos = {
  activado: true,
  esfuerzo: 'medium', // cuánto razona Opus en los casos (low | medium | high). Hay pocos casos: sale barato
  esperaSegundos: 8, // espera a que el usuario termine de escribir (varios mensajes o fotos seguidos) antes de responder
  maxImagenes: 6, // fotos que mira por respuesta (las más recientes)
  // En reportes con enlaces a mensajes de este servidor, el bot lee el mensaje real y, si incumple las normas,
  // puede sancionar a su autor. Las capturas de pantalla nunca sancionan solas (se pueden falsificar): pasan al staff.
  sancionarConEnlaces: true,
};

// ─── Formas extra de ganar puntos en la liga ─────────────────────────────────
export const ligaPuntos = {
  anunciosId: '1558370951756914792', // canal donde el bot dice «El usuario X ha recibido N pts por...»
  nivelVer: 2, // /invitaciones (ver quién invitó a quién)
  invitar: {
    puntos: 5, // cuando el invitado se verifica
    puntosEvento: 30, // cuando el invitado aparece en el registro de jugadores de un evento (una sola vez)
    diasCuentaMinimo: 7, // cuentas de Discord más nuevas no dan los 5 pts (multicuentas). Sí los 30, porque el staff acepta la inscripción
    diasPermanencia: 7, // si el invitado se va antes de estos días desde que se verificó, se quitan los 5 pts
    maxPorDia: 10, // invitaciones con puntos por persona y día; las demás se avisan al staff
  },
  actividad: {
    canalId: '1558371250986950666', // foro de la comunidad: solo cuentan los mensajes de aquí
    puntos: 10, // lo que se gana cada vez
    mensajes: 30, // mensajes válidos que hacen falta para que la IA valore la conversación
    maxPremiosDia: 2, // veces al día como mucho (2 × 10 = 20 pts al día como máximo)
    segundosEntreMensajes: 20, // mensajes más seguidos que esto no cuentan (evita farmear)
    minLetras: 12, // mensajes más cortos no cuentan («jaja», «xd», «ok»...)
    minPalabras: 3,
    minutosConversacion: 15, // solo cuenta si otra persona ha escrito en esa publicación en estos minutos (conversación, no monólogo)
  },
};

// ─── TEMPORAL: quién ha entrado con los enlaces de una persona ───────────────
// Lista en un mensaje (siempre al final del canal) + un aviso cada vez que alguien entra o se va.
// Para quitarlo: activado: false
export const seguimientoEnlaces = {
  activado: true,
  origenId: '1377013002783686788', // quien creó los enlaces (también vale el ID del canal al que lleva el enlace)
  canalId: '1578770439780565052', // donde sale la lista y los avisos
  // Quien sale en el registro de asistencia de un evento cuenta como que ha participado: un apartado y puntos por cada uno.
  // id: el del evento o el de su publicación en el foro de asistencia · nombre: opcional, si no se saca del registro
  eventos: [
    { id: '1578898905695912037', nombre: 'El círculo' },
    { id: '1579232096206069861' },
  ],
  extras: ['1352400434232430673', '1268721735818022923', '1523842481198989344'], // añadidos a mano a la lista
  puntos: { participado: 3, discord: 1, sinVerificar: 0 }, // participado: por cada evento
};
