// Textos en los tres idiomas de Funky Maker (mismo orden que la app: en, es, pt).
// Los usan la web y el núcleo; sin elegir nada (línea de comandos) queda en español.

export const LANGS = ['en', 'es', 'pt'];
let current = 'es';

export const getLang = () => current;
export function setLang(lang) {
  if (LANGS.includes(lang)) current = lang;
}

/** Texto de [key] en el idioma actual, con {variables} sustituidas. */
export function t(key, vars = {}) {
  const e = TEXTS[key];
  if (!e) return key;
  return e[LANGS.indexOf(current)].replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

// clave: [inglés, español, portugués]
export const TEXTS = {
  // Página
  'page.title': ['Funky Maker → FNF · Turn your levels into mods', 'Funky Maker → FNF · Convierte tus niveles en mods', 'Funky Maker → FNF · Transforme seus níveis em mods'],
  'back': ['Back', 'Atrás', 'Voltar'],
  'next': ['Next', 'Siguiente', 'Próximo'],
  'lang': ['Language', 'Idioma', 'Idioma'],

  // Inicio
  'home.to': ['to', 'a', 'para'],
  'home.lead': [
    'Turn your levels into an FNF mod in a minute. Everything happens on your device: nothing is uploaded.',
    'Convierte tus niveles en un mod para FNF en un minuto. Todo pasa en tu dispositivo: no se sube nada.',
    'Transforme seus níveis em um mod para FNF em um minuto. Tudo acontece no seu dispositivo: nada é enviado.',
  ],
  'home.start': ['Start', 'Empezar', 'Começar'],
  'home.compat': ['Works with FNF V-Slice 0.8 on PC and mobile', 'Compatible con FNF V-Slice 0.8 en PC y móvil', 'Compatível com FNF V-Slice 0.8 no PC e no celular'],

  // Pasos
  'step1': ['Step 1 of 6', 'Paso 1 de 6', 'Passo 1 de 6'],
  'step2': ['Step 2 of 6', 'Paso 2 de 6', 'Passo 2 de 6'],
  'step3': ['Step 3 of 6', 'Paso 3 de 6', 'Passo 3 de 6'],
  'step4': ['Step 4 of 6', 'Paso 4 de 6', 'Passo 4 de 6'],
  'step5': ['Step 5 of 6', 'Paso 5 de 6', 'Passo 5 de 6'],
  'step6': ['Step 6 of 6', 'Paso 6 de 6', 'Passo 6 de 6'],

  // Paso 1
  'name.title': ['Name your mod', 'Ponle nombre a tu mod', 'Dê um nome ao seu mod'],
  'name.mod': ['Mod name', 'Nombre del mod', 'Nome do mod'],
  'name.modPh': ['My Funky Maker mod', 'Mi mod de Funky Maker', 'Meu mod do Funky Maker'],
  'name.author': ['Author', 'Autor', 'Autor'],
  'name.optional': ['(optional)', '(opcional)', '(opcional)'],
  'name.authorPh': ['Your name', 'Tu nombre', 'Seu nome'],

  // Paso 2
  'mode.title': ['How do you want to export it?', '¿Cómo quieres exportarlo?', 'Como você quer exportar?'],
  'mode.week': ['WEEK', 'SEMANA', 'SEMANA'],
  'mode.weekDesc': [
    'Shows up in Story Mode as a new week with all your levels in a row, and also in Freeplay.',
    'Sale en el Modo Historia como una semana nueva con todos tus niveles seguidos, y también en Freeplay.',
    'Aparece no Modo História como uma nova semana com todos os seus níveis em sequência, e também no Freeplay.',
  ],
  'mode.freeplay': ['FREEPLAY ONLY', 'SOLO FREEPLAY', 'SÓ FREEPLAY'],
  'mode.freeplayDesc': [
    'Songs appear separately in Freeplay so you can play them whenever you like. Adds nothing to Story Mode.',
    'Las canciones aparecen sueltas en Freeplay para jugarlas cuando quieras. No añade nada al Modo Historia.',
    'As músicas aparecem separadas no Freeplay para jogar quando quiser. Não adiciona nada ao Modo História.',
  ],

  // Paso 3: dificultad
  'diff.title': ['Choose the difficulty', 'Elige la dificultad', 'Escolha a dificuldade'],
  'diff.easy': ['EASY', 'FÁCIL', 'FÁCIL'],
  'diff.easyDesc': ['Relaxed, for anyone.', 'Tranquilo, para cualquiera.', 'Tranquilo, para qualquer um.'],
  'diff.normal': ['NORMAL', 'NORMAL', 'NORMAL'],
  'diff.normalDesc': ['Balanced. The usual choice.', 'Equilibrado. Lo más habitual.', 'Equilibrado. O mais comum.'],
  'diff.hard': ['HARD', 'DIFÍCIL', 'DIFÍCIL'],
  'diff.hardDesc': ['Lots of notes, for skilled players.', 'Muchas notas, para gente con práctica.', 'Muitas notas, para quem tem prática.'],
  'diff.erect': ['ERECT', 'ERECT', 'ERECT'],
  'diff.erectDesc': ['A step above Hard. Freeplay only.', 'Un paso más que Difícil. Solo en Freeplay.', 'Um passo além do Difícil. Só no Freeplay.'],
  'diff.nightmare': ['NIGHTMARE', 'NIGHTMARE', 'NIGHTMARE'],
  'diff.nightmareDesc': ['The hardest of all. Freeplay only.', 'La más difícil de todas. Solo en Freeplay.', 'A mais difícil de todas. Só no Freeplay.'],
  'diff.easyName': ['Easy', 'Fácil', 'Fácil'],
  'diff.normalName': ['Normal', 'Normal', 'Normal'],
  'diff.hardName': ['Hard', 'Difícil', 'Difícil'],
  'diff.erectName': ['Erect', 'Erect', 'Erect'],
  'diff.nightmareName': ['Nightmare', 'Nightmare', 'Nightmare'],
  'diff.hint': [
    'This is only the label shown in FNF: your notes don\'t change. In Freeplay, songs show up when this difficulty is selected.',
    'Es solo la etiqueta que sale en FNF: tus notas no cambian. En Freeplay, las canciones aparecen al poner esta dificultad.',
    'É só a etiqueta que aparece no FNF: suas notas não mudam. No Freeplay, as músicas aparecem ao selecionar esta dificuldade.',
  ],

  // Paso 4: niveles
  'levels.title': ['Your levels', 'Tus niveles', 'Seus níveis'],
  'levels.folder': ['My mod', 'Mi mod', 'Meu mod'],
  'levels.empty': ['Empty folder', 'Carpeta vacía', 'Pasta vazia'],
  'levels.emptyHint': ['Add a Funky Maker level (.fml, .fmp or .fnmm)', 'Añade un nivel de Funky Maker (.fml, .fmp o .fnmm)', 'Adicione um nível do Funky Maker (.fml, .fmp ou .fnmm)'],
  'levels.add': ['Add level', 'Añadir nivel', 'Adicionar'],
  'levels.addMore': ['Add another', 'Añadir otro', 'Adicionar outro'],
  'levels.up': ['Move up', 'Subir', 'Mover para cima'],
  'levels.down': ['Move down', 'Bajar', 'Mover para baixo'],
  'levels.del': ['Remove', 'Quitar', 'Remover'],
  'levels.removed': ['"{title}" removed', '"{title}" quitado', '"{title}" removido'],
  'levels.badFile': ['That file isn\'t a Funky Maker level (.fml, .fmp or .fnmm)', 'Ese archivo no es un nivel de Funky Maker (.fml, .fmp o .fnmm)', 'Esse arquivo não é um nível do Funky Maker (.fml, .fmp ou .fnmm)'],
  'levels.readFail': ['Couldn\'t read the file', 'No se pudo leer el archivo', 'Não foi possível ler o arquivo'],

  // Canción y velocidad
  'song.new': ['Level {n}', 'Nivel {n}', 'Nível {n}'],
  'song.edit': ['Edit level {n}', 'Editar nivel {n}', 'Editar nível {n}'],
  'song.title': ['What\'s the song called?', '¿Cómo se llama la canción?', 'Qual é o nome da música?'],
  'song.name': ['Name in FNF', 'Nombre en FNF', 'Nome no FNF'],
  'speed.title': ['Note speed', 'Velocidad de las notas', 'Velocidade das notas'],
  'speed.preview': ['Speed preview', 'Vista previa de la velocidad', 'Prévia da velocidade'],
  'speed.fnf': ['FNF speed', 'velocidad FNF', 'velocidade FNF'],
  'speed.slow': ['Slow', 'Lento', 'Lento'],
  'speed.normal': ['Normal', 'Normal', 'Normal'],
  'speed.fast': ['Fast', 'Rápido', 'Rápido'],
  'speed.veryFast': ['Very fast', 'Muy rápido', 'Muito rápido'],
  'speed.custom': ['Speed {v}', 'Velocidad {v}', 'Velocidade {v}'],
  'speed.fine': ['Fine adjustment', 'Ajuste fino', 'Ajuste fino'],
  'speed.hint': ['The presets are Funky Maker\'s own speeds.', 'Los ajustes son las velocidades de Funky Maker.', 'Os ajustes são as velocidades do Funky Maker.'],
  'speed.add': ['Add to folder', 'Añadir a la carpeta', 'Adicionar à pasta'],
  'speed.save': ['Save changes', 'Guardar cambios', 'Salvar alterações'],

  'song.more': ['Credits and stars', 'Créditos y estrellas', 'Créditos e estrelas'],
  'song.moreDesc': ['Optional: already filled in', 'Opcional: ya está relleno', 'Opcional: já está preenchido'],
  'song.artist': ['Song artist', 'Artista de la canción', 'Artista da música'],
  'song.charter': ['Who made the level', 'Quién hizo el nivel', 'Quem fez o nível'],
  'song.stars': ['Difficulty shown in Freeplay', 'Dificultad que sale en Freeplay', 'Dificuldade que aparece no Freeplay'],
  'song.starsLess': ['Fewer stars', 'Menos estrellas', 'Menos estrelas'],
  'song.starsMore': ['More stars', 'Más estrellas', 'Mais estrelas'],
  'song.starsAuto': ['Worked out from your notes', 'Calculada con tus notas', 'Calculada com suas notas'],
  'song.starsOwn': ['Chosen by you', 'Elegida por ti', 'Escolhida por você'],

  // Paso 5: aspecto
  'look.title': ['How it will look in FNF', 'Así se verá en FNF', 'Assim vai aparecer no FNF'],
  'look.titleFree': ['Your mod\'s icon', 'El icono de tu mod', 'O ícone do seu mod'],
  'look.preview': ['Menu preview', 'Vista previa del menú', 'Prévia do menu'],
  'look.hint': ['Made from your level. Like it? Tap Next. If not, change whatever you want.', 'Hecho a partir de tu nivel. ¿Te gusta? Pulsa Siguiente. Si no, cambia lo que quieras.', 'Feito a partir do seu nível. Gostou? Toque em Próximo. Se não, mude o que quiser.'],
  'look.level': ['Level on the cover', 'Nivel de portada', 'Nível da capa'],
  'look.bg': ['Background', 'Fondo', 'Fundo'],
  'look.auto': ['Automatic', 'Automático', 'Automático'],
  'look.color': ['Color', 'Color', 'Cor'],
  'look.image': ['My image', 'Mi imagen', 'Minha imagem'],
  'look.drag': ['Drag the preview to frame your image.', 'Arrastra la vista previa para encuadrar tu imagen.', 'Arraste a prévia para enquadrar sua imagem.'],
  'look.chars': ['Characters', 'Personajes', 'Personagens'],
  'look.charsHint': ['Tap to show or hide them (up to {n}).', 'Toca para mostrarlos u ocultarlos (hasta {n}).', 'Toque para mostrar ou esconder (até {n}).'],
  'look.charsNone': ['This level has no characters that follow the notes.', 'Este nivel no tiene personajes que sigan las notas.', 'Este nível não tem personagens que seguem as notas.'],
  'look.charsMax': ['Up to {n} characters: remove one first', 'Hasta {n} personajes: quita uno antes', 'Até {n} personagens: remova um antes'],
  'look.none': ['None', 'Ninguno', 'Nenhum'],
  'look.char': ['Character {n}', 'Personaje {n}', 'Personagem {n}'],
  'look.name': ['Title', 'Título', 'Título'],
  'look.logo': ['My logo', 'Mi logo', 'Meu logo'],
  'look.icon': ['Mod icon', 'Icono del mod', 'Ícone do mod'],
  'look.iconHint': ['Shown in FNF\'s mods menu.', 'Sale en el menú de mods de FNF.', 'Aparece no menu de mods do FNF.'],
  'look.badImage': ['That image can\'t be opened. Try a PNG or JPG.', 'No se puede abrir esa imagen. Prueba con un PNG o JPG.', 'Não é possível abrir essa imagem. Tente um PNG ou JPG.'],
  'look.custom': ['Customized', 'Personalizado', 'Personalizado'],

  // Paso 6
  'export.title': ['All set', 'Todo listo', 'Tudo pronto'],
  'export.mod': ['Mod', 'Mod', 'Mod'],
  'export.type': ['Type', 'Tipo', 'Tipo'],
  'export.diff': ['Difficulty', 'Dificultad', 'Dificuldade'],
  'export.levels': ['Levels', 'Niveles', 'Níveis'],
  'export.look': ['Look', 'Aspecto', 'Aparência'],
  'export.week': ['Week', 'Semana', 'Semana'],
  'export.freeplay': ['Freeplay only', 'Solo Freeplay', 'Só Freeplay'],
  'export.nLevels': ['{n} levels', '{n} niveles', '{n} níveis'],
  'export.adv': ['Advanced options', 'Opciones avanzadas', 'Opções avançadas'],
  'export.bars': ['Black bars on vertical levels', 'Bandas negras en niveles verticales', 'Barras pretas em níveis verticais'],
  'export.barsDesc': ['The stage is shown at 2:3, like Funky Maker on PC.', 'El escenario se ve a 2:3, como Funky Maker en PC.', 'O cenário aparece em 2:3, como o Funky Maker no PC.'],
  'export.arrows': ['Funky Maker arrows on every note', 'Flechas de Funky Maker en todas las notas', 'Setas do Funky Maker em todas as notas'],
  'export.arrowsDesc': ['Otherwise, only special notes use their style.', 'Si no, solo las notas especiales usan su estilo.', 'Senão, só as notas especiais usam o estilo delas.'],
  'export.build': ['Create mod', 'Crear mod', 'Criar mod'],

  // Creando / hecho / error
  'work.title': ['Creating your mod…', 'Creando tu mod…', 'Criando seu mod…'],
  'work.start': ['Starting', 'Empezando', 'Começando'],
  'work.keep': ['Don\'t close this page.', 'No cierres esta página.', 'Não feche esta página.'],
  'work.levelOf': ['Level {i} of {n}: ', 'Nivel {i} de {n}: ', 'Nível {i} de {n}: '],
  'work.levelDone': ['Level finished', 'Nivel terminado', 'Nível concluído'],
  'work.done': ['Done', 'Listo', 'Pronto'],
  'work.warn': ['Warning: ', 'Aviso: ', 'Aviso: '],
  'work.error': ['Error: ', 'Error: ', 'Erro: '],
  'done.title': ['Your mod is ready!', '¡Tu mod está listo!', 'Seu mod está pronto!'],
  'done.download': ['Download mod ({size})', 'Descargar mod ({size})', 'Baixar mod ({size})'],
  'done.info1': ['1 song in {s} s.', '1 canción en {s} s.', '1 música em {s} s.'],
  'done.infoN': ['{n} songs in {s} s.', '{n} canciones en {s} s.', '{n} músicas em {s} s.'],
  'done.warns': ['Warnings: {n}. See "Details" below.', 'Avisos: {n}. Mira "Detalles" abajo.', 'Avisos: {n}. Veja "Detalhes" abaixo.'],
  'done.howto': ['How to install it', 'Cómo instalarlo', 'Como instalar'],
  'done.how1': [
    'Unzip the file. Inside there\'s a folder with the mod\'s name.',
    'Descomprime el ZIP. Dentro hay una carpeta con el nombre del mod.',
    'Descompacte o ZIP. Dentro há uma pasta com o nome do mod.',
  ],
  'done.how2': [
    'Copy that folder into the <code>mods</code> folder of Friday Night Funkin\' (on mobile, the game\'s <code>mods</code> folder in your storage).',
    'Copia esa carpeta dentro de la carpeta <code>mods</code> de Friday Night Funkin\' (en móvil, la carpeta <code>mods</code> del juego en el almacenamiento).',
    'Copie essa pasta para dentro da pasta <code>mods</code> do Friday Night Funkin\' (no celular, a pasta <code>mods</code> do jogo no armazenamento).',
  ],
  'done.how3week': [
    'Open the game and enable the mod in the mods menu. The songs appear in Story Mode and Freeplay.',
    'Abre el juego y activa el mod en el menú de mods. Las canciones salen en el Modo Historia y en Freeplay.',
    'Abra o jogo e ative o mod no menu de mods. As músicas aparecem no Modo História e no Freeplay.',
  ],
  'done.how3freeplay': [
    'Open the game and enable the mod in the mods menu. The songs appear in Freeplay.',
    'Abre el juego y activa el mod en el menú de mods. Las canciones salen en Freeplay.',
    'Abra o jogo e ative o mod no menu de mods. As músicas aparecem no Freeplay.',
  ],
  'done.again': ['Create another mod', 'Crear otro mod', 'Criar outro mod'],
  'error.title': ['Something went wrong', 'Algo ha fallado', 'Algo deu errado'],
  'error.back': ['Go back', 'Volver', 'Voltar'],
  'details': ['Details', 'Detalles', 'Detalhes'],

  // Núcleo: registro y avisos
  'core.open': ['Opening level', 'Abriendo nivel', 'Abrindo nível'],
  'core.upgraded': ['Old format updated: {steps}', 'Formato antiguo actualizado: {steps}', 'Formato antigo atualizado: {steps}'],
  'core.newer': [
    'This level is from a newer version of Funky Maker (format {v}); some things may not convert properly',
    'El nivel es de una versión de Funky Maker más nueva (formato {v}); puede que algo no se convierta bien',
    'O nível é de uma versão mais recente do Funky Maker (formato {v}); algo pode não ser convertido direito',
  ],
  'core.untitled': ['Level', 'Nivel', 'Nível'],
  'core.sprites': ['Processing sprites', 'Procesando sprites', 'Processando sprites'],
  'core.badSprite': ['Object {i} uses the sprite "{spr}", which doesn\'t exist', 'El objeto {i} usa el sprite "{spr}", que no existe', 'O objeto {i} usa o sprite "{spr}", que não existe'],
  'core.badAction': ['Unknown action "{type}" ignored', 'Acción desconocida "{type}" ignorada', 'Ação desconhecida "{type}" ignorada'],
  'core.extraLines': [
    'Extra note lines: {n} (they only animate characters, as in Funky Maker)',
    'Líneas de notas extra: {n} (solo animan personajes, como en Funky Maker)',
    'Linhas de notas extras: {n} (só animam personagens, como no Funky Maker)',
  ],
  'core.music': ['Converting the music ({ext}) to Ogg Vorbis', 'Convirtiendo la música ({ext}) a Ogg Vorbis', 'Convertendo a música ({ext}) para Ogg Vorbis'],
  'core.noEncoder': ['The {ext} music can\'t be converted to Ogg here', 'Este entorno no puede convertir la música {ext} a Ogg', 'Não é possível converter a música {ext} para Ogg aqui'],
  'core.noMusic': ['The level has no music', 'El nivel no tiene música', 'O nível não tem música'],
  'core.levelDone': [
    'Done: {objs} objects, {cams} cameras, {ev} events, {notes} notes, {pages} sprite page(s)',
    'Listo: {objs} objetos, {cams} cámaras, {ev} eventos, {notes} notas, {pages} página(s) de sprites',
    'Pronto: {objs} objetos, {cams} câmeras, {ev} eventos, {notes} notas, {pages} página(s) de sprites',
  ],
  'core.imgFail': ['Couldn\'t read {file}: {e}', 'No se pudo leer {file}: {e}', 'Não foi possível ler {file}: {e}'],
  'core.imgMissing': ['Image {file} is missing', 'Falta la imagen {file}', 'Falta a imagem {file}'],

  'core.artFail': ['The menu art couldn\'t be made from the level ({e}); a simple one is used', 'No se pudo sacar el aspecto del menú del nivel ({e}); se usa uno sencillo', 'Não foi possível criar a aparência do menu a partir do nível ({e}); foi usada uma simples'],

  // Núcleo: errores
  'err.asset': ['Couldn\'t load {path}', 'No se pudo cargar {path}', 'Não foi possível carregar {path}'],
  'err.noLevels': ['There are no levels to convert', 'No hay niveles que convertir', 'Não há níveis para converter'],
  'err.diff': ['Unknown difficulty: {d}', 'Dificultad desconocida: {d}', 'Dificuldade desconhecida: {d}'],
  'err.diffWeek': ['Story Mode doesn\'t support the {d} difficulty: use Freeplay only', 'El Modo Historia no admite la dificultad {d}: usa solo Freeplay', 'O Modo História não aceita a dificuldade {d}: use só Freeplay'],
  'err.atlas': ['Atlas page {file} is missing', 'Falta la página del atlas {file}', 'Falta a página do atlas {file}'],
  'err.notWav': ['Not a WAV file', 'No es un WAV', 'Não é um WAV'],
  'err.wavCut': ['Incomplete WAV', 'WAV incompleto', 'WAV incompleto'],
  'err.wavBits': ['{bits}-bit WAV is not supported', 'WAV de {bits} bits no soportado', 'WAV de {bits} bits não suportado'],
  'err.imgFormat': ['Unsupported image format', 'Formato de imagen no soportado', 'Formato de imagem não suportado'],
  'err.levelState': ['Unknown level state: {st}', 'Estado de nivel desconocido: {st}', 'Estado de nível desconhecido: {st}'],
  'err.data': ['The level has no valid data.json', 'El nivel no tiene data.json válido', 'O nível não tem um data.json válido'],
  'err.sprites': ['sprites/sprites.json is not valid', 'sprites/sprites.json no es válido', 'sprites/sprites.json não é válido'],
  'err.notPng': ['Not a PNG file', 'No es un PNG', 'Não é um PNG'],
  'err.pngHeader': ['PNG without a valid header', 'PNG sin cabecera válida', 'PNG sem cabeçalho válido'],
  'err.pngColor': ['Unsupported PNG color type: {c}', 'Tipo de color PNG no soportado: {c}', 'Tipo de cor PNG não suportado: {c}'],
  'err.pngFilter': ['Invalid PNG filter {f}', 'Filtro PNG inválido {f}', 'Filtro PNG inválido {f}'],

  // Dentro del mod
  'mod.desc': ['Converted Funky Maker levels: {songs}', 'Niveles de Funky Maker convertidos: {songs}', 'Níveis do Funky Maker convertidos: {songs}'],
  'mod.author': ['Author', 'Autor', 'Autor'],
  'mod.readmeFile': ['README.txt', 'LEEME.txt', 'LEIA-ME.txt'],
  'mod.readmeHead': [
    '{title} — mod generated by the Funky Maker -> FNF converter ({v}).',
    '{title} — mod generado por el conversor Funky Maker -> FNF ({v}).',
    '{title} — mod gerado pelo conversor Funky Maker -> FNF ({v}).',
  ],
  'mod.readmeInstall': [
    'Installation: copy the "{id}" folder into the "mods" folder of Friday Night Funkin\' (v0.8.x)\nand enable it in the mods menu.',
    'Instalación: copia la carpeta "{id}" dentro de la carpeta "mods" de Friday Night Funkin\' (v0.8.x)\ny actívala en el menú de mods.',
    'Instalação: copie a pasta "{id}" para dentro da pasta "mods" do Friday Night Funkin\' (v0.8.x)\ne ative-a no menu de mods.',
  ],
  'mod.whereWeek': ['The songs appear in Story Mode and Freeplay.', 'Las canciones aparecen en el Modo Historia y en Freeplay.', 'As músicas aparecem no Modo História e no Freeplay.'],
  'mod.whereFreeplay': ['The songs appear in Freeplay.', 'Las canciones aparecen en Freeplay.', 'As músicas aparecem no Freeplay.'],
  'mod.diff': ['Difficulty: {d}', 'Dificultad: {d}', 'Dificuldade: {d}'],
  'mod.songs': ['Songs:', 'Canciones:', 'Músicas:'],
};
