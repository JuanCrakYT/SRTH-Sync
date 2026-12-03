<!-- srth-docs -->
# Lógica de una carpeta `.srth`

Qué significa cada archivo de una carpeta de proyecto, cómo se convierte a un proyecto de Scratch 3 y cómo se sincroniza con el navegador.
(Estos dos archivos, `README.md` y `LOGICA.md`, se copian **sueltos** a la raíz de cada proyecto que crees, importes o traigas del navegador; no se crea ninguna carpeta `docs/`, así no se confunde con un objeto de ese nombre. Llevan la marca `<!-- srth-docs -->` en la primera línea: solo se actualizan los que la tengan, un `README.md` tuyo nunca se pisa.)

## 1. Idea general

* Una carpeta = un proyecto de Scratch. La carpeta raíz es el **Stage**; cada subcarpeta con un `data.json` es un **Sprite**.
* El código de cada objeto está en un archivo `.srth` (`stage.srth` en la raíz, `code.srth` en cada sprite). La lógica es **exactamente la de los bloques de Scratch 3 en inglés**.
* Todo lo que no es código está en `data.json` (propiedades, variables, listas, mensajes, monitores) y en los archivos de disfraces y sonidos.
* La conversión es de ida y vuelta: `.sb3` → carpeta → `.sb3` conserva el código (bloques, comentarios), variables, listas, monitores y assets. Se regeneran los IDs y la posición de los scripts.
* `README.md`, `LOGICA.md` y cualquier archivo que no sea de los tipos descritos abajo se ignoran al compilar.

## 2. Estructura de carpetas

```
Proyecto/
├─ data.json         # Stage: variables globales, listas, mensajes, monitores, extensiones, tempo, current_costume...
├─ stage.srth        # código del Stage
├─ backdrop1.svg     # fondos y sonidos del Stage en la raíz (se detectan solos)
├─ pop.wav
├─ README.md / LOGICA.md   # esta documentación (copia automática, sueltos)
└─ Sprite1/
   ├─ code.srth
   ├─ data.json      # posición, size, direction, rotation_style, show, variables locales... (NO lista disfraces/sonidos)
   ├─ costume1.svg
   ├─ Miau.wav
```

## 3. `data.json`

Stage (`stage` en `type`):

| Campo | Significado |
|---|---|
| `type` | `"stage"` |
| `name` | nombre (normalmente `Stage`) |
| `volume`, `tempo` | volumen (0-100) y tempo de la música |
| `current_costume` | índice (desde 0) del fondo actual |
| `video_transparency`, `video_state`, `text_to_speech_language` | opciones de extensiones de vídeo / texto a voz |
| `variables` | `{ "nombre": valor }` variables **globales** |
| `cloud_variables` | lista con los nombres de variables que son de la nube |
| `lists` | `{ "nombre": [elementos] }` listas globales |
| `broadcasts` | lista de nombres de mensajes |
| `extensions` | extensiones usadas (`"pen"`...) |
| `monitors` | monitores visibles; `id` se escribe como `{ "var": nombre, "target": sprite o null }` |

Sprite (`"type": "sprite"`): `name`, `position {x,y}`, `size`, `direction`, `rotation_style` (`all_around` / `left-right` / `dont_rotate`), `show`, `draggable`, `layer` (orden de capas), `volume`, `current_costume`, `variables` (locales), `cloud_variables`, `lists` (locales).

Variables o listas usadas en el código y no declaradas se **declaran solas** (valor 0 / lista vacía) la primera vez que se hace Push.

## 4. Disfraces y sonidos (autodetectados)

`data.json` no guarda `costumes` ni `sounds`, y **ningún JSON** los describe: al hacer Push Full / Pack / Export se detectan en la carpeta del objeto
(`svg png jpg jpeg` = disfraces, `wav mp3` = sonidos) y se copian tal cual.

* **Nombre** = nombre del archivo sin extensión. Los caracteres que un sistema de archivos no admite (`/ ? : * " < > |`) se escriben `%XX` (`a%3Fb.svg` = `a?b`).
* **Orden** = orden natural (`costume2` antes que `costume10`). Si el orden real es otro, el archivo lleva un prefijo `[n] ` (`[1] gato.svg`, `[2] ave.svg`); los archivos sin prefijo van después.
* **Centro de rotación / resolución**: viajan dentro del propio archivo. SVG: comentario `<!--rotationCenter:x:y-->` al final. PNG: bloque `tEXt` llamado `srth`. JPG: comentario `srth:x:y:res`. Si no hay marca, el centro es el medio de la imagen.
* **rate / sampleCount** de los sonidos se leen del archivo de audio.
* Nombres que solo se diferencian en mayúsculas (`sb` y `SB`) chocan en Windows/macOS: el segundo archivo recibe ` (2)` y se avisa.
* Un `assets.json` o un `data.json` antiguo con `costumes`/`sounds` todavía se leen, pero ya no se escriben.

El Push normal (al guardar) solo envía código; si cambias archivos de assets, la extensión avisa y ofrece **Push Full Project**.

## 5. Sincronización

* **Push** (al guardar un `.srth` o `data.json`): compila y aplica los bloques, comentarios y variables al editor del navegador sin recargarlo.
* **Push Full Project**: empaqueta toda la carpeta como `.sb3` y recarga el proyecto (incluye disfraces y sonidos).
* **Pull from Browser** (VS Code): trae el proyecto del navegador a la carpeta; el `.srth` cuyo código es equivalente no se toca (conserva tu formato). Con el ajuste `srth.diffOnPull` (activo por defecto) antes de escribir se muestra la lista de archivos que cambiarían, con un **diff** (Local ↔ Navegador) de cada uno, y puedes aplicar o cancelar.
* **Pull from VS Code** (desde el navegador): clic en el indicador **SRTH** → *Pull del código* (sin recargar) o *Pull del proyecto completo* (recarga).
* Si el código tiene un error de sintaxis no se envía nada y se muestra en el panel Problemas.

## 6. Actualizaciones (GitHub)

La extensión vigila los commits del repositorio `JuanCrakYT/Scratch-Conversor` y avisa en VS Code y en el navegador. Desde el menú se puede **instalar cualquier versión**
(la última, o una anterior para retroceder). Antes de reemplazar archivos se guarda una copia de seguridad.

Cada archivo `.srth` es el código de **un objeto** (sprite o Stage). La lógica es exactamente la de los bloques de Scratch 3 (inglés).

## 7. Lenguaje: reglas básicas

* **Los nombres de bloque no llevan espacios**: `move(10)steps`, `go_to_x(0)y(0)`.
* `( )` = valor (número, texto entre comillas, variable, otro bloque). `[ ]` = dropdown/campo.
* Los guiones bajos pegados a un argumento son opcionales: `add("x")_to_[lista]` ≡ `add("x")to[lista]`.
* Indentación estilo Python para los bloques que abren (hats, `repeat`, `forever`, `if`, `def`...). `:` al final es opcional.
* Un bloque **suelto** (sin hat) en la columna 0 es un script suelto. Una línea en blanco separa scripts.
* Comentarios que **se comparten con Scratch**: `# ...` (los colores se escriben `#ff0000`, no son comentarios). Ver "Comentarios" abajo.
* Comentarios **privados** (solo quedan en tu archivo, no viajan a Scratch): `// ...`
* Texto con espacios o símbolos → entre comillas: `var."mi variable"`, `[ "mi variable" ]`.
* Tras `forever`, `stop[all]`, `stop[this_script]` y `delete_this_clone` **no se puede escribir nada más** (error de compilación).
* Las variables/listas se declaran en `data.json` (si usas una nueva, se declara sola con valor 0 / lista vacía).

## 8. Referencias (`categoría.nombre`)

Variables: `var.x` · listas: `list.x` · parámetros de función: `nombreDeLaFuncion.p` o `arg.p`.
Reporteros de categoría: `motion.x_position`, `looks.size`, `sensing.answer`...
El prefijo de categoría puede ser el nombre completo o las 3 primeras letras (`mot.`, `loo.`, `sou.`, `eve.`, `con.`, `sen.`, `ope.`, `var.`, `lis.`) y es **opcional** salvo para desambiguar
(`change[color]effect_by(1)` es de *looks*; `sound.change[pitch]effect_by(1)` fuerza *sound*; `sensing.[x_position]_of_["Sprite2"]` vs. `[abs]of(5)`).

## 9. Operadores (como en Python)

`+ - * / %` · `== < >` (más `!= <= >=`, que se traducen a `not (...)`) · `and or not` · `-x` · paréntesis.
`true`/`false` son el texto "true"/"false" (para comparar con parámetros booleanos).

## 10. Funciones (bloques personalizados)

```srth
@warp                                  # "run without screen refresh"
def funtion(a: str, b: str, c: boolean):
    if funtion.c == true:
        add(join(funtion.a)(funtion.b))_to_[kitchen]

funtion("chesse", var.add_to_chesse, ((var.in_kitchen == 1) and (var.have_chesse == "yes")))
```

Tipos: `str`/`int`/`float` (→ `%s`), `boolean` (→ `%b`). Valor por defecto: `a: str = "x"`.
Cuando el bloque personalizado tiene texto entre los argumentos se usa el estilo bloque:
`def "go to:"(x: str)(y: str)costume(c: str):` y se llama `"go to:"(1)(2)costume("a")`.
Los nombres con espacios o símbolos van entre comillas: `"Player Skin - Scroll bar 2"()`.
`@proc("texto %s exacto")` fija el proccode exacto cuando no se puede deducir (lo emite el decompilador solo si hace falta).

## 11. Notas y alias

* Typos aceptados como alias (el decompilador escribe la forma correcta): `clear_grpahic_effects`→`clear_graphic_effects`, `when_i_recive`→`when_i_receive`, `detele_this_clone`→`delete_this_clone`, `sensing_online`→`sensing.online`.
* `when_this_sprite_clicked` en el **Stage** se genera/lee como `when_stage_clicked` (es otro bloque en Scratch).
* `mouse_pointer` y `mouse-pointer` son equivalentes; igual que `In`/`ln`.
* Extra (no estaba en tu lista pero el proyecto de prueba lo usa): extensión **Pen** (`erase_all`, `stamp`, `pen_down`, `pen_up`, `set_pen_color_to(#rrggbb)`, `change_pen[color]by()`, `set_pen[color]to()`, `change_pen_size_by()`, `set_pen_size_to()`), `round(x)` y `%` (mod).
* Cualquier otro bloque (otras extensiones, bloques ocultos) se emite como `raw.opcode(ENTRADA=valor, CAMPO:"x")` (sin cuerpos).

## 12. Teclas

`space up_arrow down_arrow right_arrow left_arrow any a-z 0-9 enter`

## 13. Comentarios

| Dónde | Resultado en Scratch |
|---|---|
| Al final de una línea: `switch_costume_to("none") # texto` | comentario enlazado a ese bloque (también en `if`, `repeat`, `def`, hats, llamadas...) |
| Línea propia dentro de un script: `# texto` | bloque custom `note` (sin definición, no hace nada) con el comentario enlazado |
| Línea propia fuera de todo script (columna 0) | comentario suelto en el espacio de trabajo |

* Saltos de línea dentro del comentario: `\n` (y `\\` para una barra). Ej.: `# esto hace:\n- Cambia el disfraz\n- Oculta el Sprite`.
* Varias líneas `#` seguidas, cada una en su propia línea, se unen en un solo comentario (separadas por salto de línea).
* `note()` es un bloque normal: `note` no se define, así que Scratch lo ignora al ejecutar.
* `//` es privado y se pierde al pasar por Scratch.

## 13.1 Extensiones de Scratch

Los bloques de las extensiones nativas se escriben igual que los demás: `nombre(arg)nombre(arg)`. Extensiones: `music`, `pen`, `video_sensing`, `face_sensing`, `text2speech`, `translate`, `makey_makey`, `micro:bit`, `force_and_acceleration`, `lego_ev3`, `lego_boost`, `wedo_2:0` y `debugger`. Sus bloques están en el catálogo (sección 14), agrupados por extensión.

* **Prefijo**: `music.play_note(...)`, o con las 3 primeras letras `mus.play_note(...)`. Si dos extensiones comparten las 3 primeras letras hay que usar el nombre completo.
* **Funciones con el mismo primer nombre** en dos categorías (por ejemplo `set` de variables y de WeDo): se antepone `<categoría>;`, como en `var;set(i)to(0)` o `wedo_2:0;set(motor A)power_to(5)`.
* `(lista)` = hueco que acepta reporteros además de la opción; `[lista]` = solo se puede elegir una opción del desplegable.
* Las opciones se escriben **exactamente como en Scratch** (`(1) Snare Drum`, `A`, `tilted any way`...). Si pones una inválida, se marca como error y el mensaje lista todas las opciones; el autocompletado de VS Code ofrece esa lista.
* `note` (nota de `music`): 0–132 (avisa fuera de rango). `display(screen)` de micro:bit es una matriz 5x5 (`"01010..."`).
* Los **monitores** de reporteros de extensión (`music_getTempo`, `faceSensing_faceTilt`, `ev3_*`...) se guardan en `monitors` de `data.json`.

### Bloques del addon debugger

`breakpoint()`, `log(x)`, `warn(x)`, `error(x)`, `start_timer(x)`, `stop_timer(x)` (nombre completo `debugger.log(...)`). Son bloques personalizados de Scratch Addons sin definición, con el nombre rodeado de dos U+200B.

## 13.2 Bloques no oficiales

* `raw.opcode(INPUT=..., CAMPO:"valor")` crea un bloque con cualquier opcode (para lo que no esté en este lenguaje).
* Un bloque que no se reconoce se marca como error. Para aceptarlo, usa el comando **Scratch: Ignore Unrecognized Blocks (toggle)** (o la acción rápida del error): escribe `"unofficial_functions": true` en el `data.json` **del objeto** y desde entonces los bloques desconocidos se guardan como funciones no oficiales (llamadas a un bloque personalizado sin definición) sin error.

## 13.3 Depurador en VS Code

Botón **Debugger** en la barra de estado y en la barra del editor `.srth` (también `Scratch: Open Debugger`). Abre un panel con la misma interfaz que el addon `debugger` (Logs, Threads, Performance, Timing). Los datos llegan del navegador **solo mientras el addon debugger esté activo** en Scratch Addons y el panel esté abierto: `log/warn/error/breakpoint/start_timer/stop_timer`, FPS, clones, hilos y bandera verde. `Resume` y `Step` actúan sobre el depurador del navegador.
* **Export**: logs (`.txt`, con Shift se pide el formato `{sprite}: {content} ({type})`), rendimiento (`.csv`) y timing (`.csv`).
* **Performance** añade una tercera gráfica: el **ping** navegador ↔ VS Code (ms).
* Clic en el nombre del sprite abre su `code.srth`.

## 14. Catálogo de bloques

<!-- BLOCKS:START -->
### motion

| Escribes | Tipo | Opcode Scratch |
|---|---|---|
| `move(STEPS)steps` | bloque | `motion_movesteps` |
| `turn_right(DEGREES)degrees` | bloque | `motion_turnright` |
| `turn_left(DEGREES)degrees` | bloque | `motion_turnleft` |
| `go_to(TO)` | bloque | `motion_goto` |
| `go_to_x(X)y(Y)` | bloque | `motion_gotoxy` |
| `glide(SECS)secs_to(TO)` | bloque | `motion_glideto` |
| `glide(SECS)secs_to_x(X)y(Y)` | bloque | `motion_glidesecstoxy` |
| `point_in_direction(DIRECTION)` | bloque | `motion_pointindirection` |
| `point_towards(TOWARDS)` | bloque | `motion_pointtowards` |
| `change_x_by(DX)` | bloque | `motion_changexby` |
| `set_x_to(X)` | bloque | `motion_setx` |
| `change_y_by(DY)` | bloque | `motion_changeyby` |
| `set_y_to(Y)` | bloque | `motion_sety` |
| `if_on_edge_bounce` | bloque | `motion_ifonedgebounce` |
| `set_rotation_style[STYLE]` | bloque | `motion_setrotationstyle` |
| `motion.x_position` | reportero | `motion_xposition` |
| `motion.y_position` | reportero | `motion_yposition` |
| `motion.direction` | reportero | `motion_direction` |

### looks

| Escribes | Tipo | Opcode Scratch |
|---|---|---|
| `say(MESSAGE)for(SECS)seconds` | bloque | `looks_sayforsecs` |
| `say(MESSAGE)` | bloque | `looks_say` |
| `think(MESSAGE)for(SECS)seconds` | bloque | `looks_thinkforsecs` |
| `think(MESSAGE)` | bloque | `looks_think` |
| `switch_costume_to(COSTUME)` | bloque | `looks_switchcostumeto` |
| `next_costume` | bloque | `looks_nextcostume` |
| `switch_backdrop_to(BACKDROP)` | bloque | `looks_switchbackdropto` |
| `next_backdrop` | bloque | `looks_nextbackdrop` |
| `change_size_by(CHANGE)` | bloque | `looks_changesizeby` |
| `set_size_to(SIZE)percent` | bloque | `looks_setsizeto` |
| `change[EFFECT]effect_by(CHANGE)` | bloque | `looks_changeeffectby` |
| `set[EFFECT]effect_to(VALUE)` | bloque | `looks_seteffectto` |
| `clear_graphic_effects` | bloque | `looks_cleargraphiceffects` |
| `show` | bloque | `looks_show` |
| `hide` | bloque | `looks_hide` |
| `go_to[FRONT_BACK]layer` | bloque | `looks_gotofrontback` |
| `go[FORWARD_BACKWARD](NUM)layers` | bloque | `looks_goforwardbackwardlayers` |
| `looks.costume[NUMBER_NAME]` | reportero | `looks_costumenumbername` |
| `looks.backdrop[NUMBER_NAME]` | reportero | `looks_backdropnumbername` |
| `looks.size` | reportero | `looks_size` |

### sound

| Escribes | Tipo | Opcode Scratch |
|---|---|---|
| `play_sound(SOUND_MENU)until_done` | bloque | `sound_playuntildone` |
| `play_sound(SOUND_MENU)` | bloque | `sound_play` |
| `stop_all_sounds` | bloque | `sound_stopallsounds` |
| `change[EFFECT]effect_by(VALUE)` | bloque | `sound_changeeffectby` |
| `set[EFFECT]effect_to(VALUE)` | bloque | `sound_seteffectto` |
| `clear_sound_effects` | bloque | `sound_cleareffects` |
| `change_volume_by(VOLUME)` | bloque | `sound_changevolumeby` |
| `set_volume_to(VOLUME)percent` | bloque | `sound_setvolumeto` |
| `sound.volume` | reportero | `sound_volume` |

### events

| Escribes | Tipo | Opcode Scratch |
|---|---|---|
| `when_green_flag_clicked` | sombrero | `event_whenflagclicked` |
| `when[KEY_OPTION]key_pressed` | sombrero | `event_whenkeypressed` |
| `when_this_sprite_clicked` | sombrero | `event_whenthisspriteclicked` |
| `when_stage_clicked` | sombrero | `event_whenstageclicked` |
| `when_backdrop_switches_to[BACKDROP]` | sombrero | `event_whenbackdropswitchesto` |
| `when[WHENGREATERTHANMENU]_>_(VALUE)` | sombrero | `event_whengreaterthan` |
| `when_i_receive[BROADCAST_OPTION]` | sombrero | `event_whenbroadcastreceived` |
| `broadcast(BROADCAST_INPUT)` | bloque | `event_broadcast` |
| `broadcast(BROADCAST_INPUT)_and_wait` | bloque | `event_broadcastandwait` |

### control

| Escribes | Tipo | Opcode Scratch |
|---|---|---|
| `wait(DURATION)seconds` | bloque | `control_wait` |
| `repeat(TIMES)` | bloque en C | `control_repeat` |
| `forever` | bloque en C (final) | `control_forever` |
| `stop[STOP_OPTION]` | final | `control_stop` |
| `when_i_start_as_a_clone` | sombrero | `control_start_as_clone` |
| `create_clone_of[CLONE_OPTION]` | bloque | `control_create_clone_of` |
| `delete_this_clone` | final | `control_delete_this_clone` |

### sensing

| Escribes | Tipo | Opcode Scratch |
|---|---|---|
| `sensing.touching[TOUCHINGOBJECTMENU]` | booleano | `sensing_touchingobject` |
| `sensing.touching_color(COLOR)` | booleano | `sensing_touchingcolor` |
| `sensing.color(COLOR)is_touching(COLOR2)` | booleano | `sensing_coloristouchingcolor` |
| `sensing.distance_to[DISTANCETOMENU]` | reportero | `sensing_distanceto` |
| `ask(QUESTION)and_wait` | bloque | `sensing_askandwait` |
| `sensing.answer` | reportero | `sensing_answer` |
| `sensing.key[KEY_OPTION]pressed` | booleano | `sensing_keypressed` |
| `sensing.mouse_down` | booleano | `sensing_mousedown` |
| `sensing.mouse_x` | reportero | `sensing_mousex` |
| `sensing.mouse_y` | reportero | `sensing_mousey` |
| `set_drag_mode[DRAG_MODE]` | bloque | `sensing_setdragmode` |
| `sensing.loudness` | reportero | `sensing_loudness` |
| `sensing.timer` | reportero | `sensing_timer` |
| `reset_timer` | bloque | `sensing_resettimer` |
| `sensing.[PROPERTY]_of_[OBJECT]` | reportero | `sensing_of` |
| `sensing.current[CURRENTMENU]` | reportero | `sensing_current` |
| `sensing.days_since_2000` | reportero | `sensing_dayssince2000` |
| `sensing.online` | booleano | `sensing_online` |
| `sensing.username` | reportero | `sensing_username` |

### operators

| Escribes | Tipo | Opcode Scratch |
|---|---|---|
| `operators.pick_random(FROM)_to_(TO)` | reportero | `operator_random` |
| `join(STRING1)(STRING2)` | reportero | `operator_join` |
| `letter(LETTER)_of_(STRING)` | reportero | `operator_letter_of` |
| `length_of(STRING)` | reportero | `operator_length` |
| `operators.(STRING1)_contains_(STRING2)` | booleano | `operator_contains` |
| `[OPERATOR]_of_(NUM)` | reportero | `operator_mathop` |
| `round(NUM)` | reportero | `operator_round` |

### variables

| Escribes | Tipo | Opcode Scratch |
|---|---|---|
| `set[VARIABLE]to(VALUE)` | bloque | `data_setvariableto` |
| `change[VARIABLE]by(VALUE)` | bloque | `data_changevariableby` |
| `show_variable[VARIABLE]` | bloque | `data_showvariable` |
| `hide_variable[VARIABLE]` | bloque | `data_hidevariable` |

### list

| Escribes | Tipo | Opcode Scratch |
|---|---|---|
| `add(ITEM)_to_[LIST]` | bloque | `data_addtolist` |
| `delete(INDEX)_of_[LIST]` | bloque | `data_deleteoflist` |
| `delete_all_of[LIST]` | bloque | `data_deletealloflist` |
| `insert(ITEM)_at_(INDEX)_of_[LIST]` | bloque | `data_insertatlist` |
| `replace_item(INDEX)_of_[LIST]_with_(ITEM)` | bloque | `data_replaceitemoflist` |
| `list.item(INDEX)_of_[LIST]` | reportero | `data_itemoflist` |
| `list.item_#_of_(ITEM)_in_[LIST]` | reportero | `data_itemnumoflist` |
| `list.length_of_[LIST]` | reportero | `data_lengthoflist` |
| `list.[LIST]_contains(ITEM)` | booleano | `data_listcontainsitem` |
| `show_list[LIST]` | bloque | `data_showlist` |
| `hide_list[LIST]` | bloque | `data_hidelist` |

### pen

| Escribes | Tipo | Opcode Scratch |
|---|---|---|
| `erase_all` | bloque | `pen_clear` |
| `stamp` | bloque | `pen_stamp` |
| `pen_down` | bloque | `pen_penDown` |
| `pen_up` | bloque | `pen_penUp` |
| `set_pen_color_to(COLOR)` | bloque | `pen_setPenColorToColor` |
| `change_pen[COLOR_PARAM]by(VALUE)` | bloque | `pen_changePenColorParamBy` |
| `set_pen[COLOR_PARAM]to(VALUE)` | bloque | `pen_setPenColorParamTo` |
| `change_pen_size_by(SIZE)` | bloque | `pen_changePenSizeBy` |
| `set_pen_size_to(SIZE)` | bloque | `pen_setPenSizeTo` |

### music

| Escribes | Tipo | Opcode Scratch |
|---|---|---|
| `play_drum(DRUM)for(BEATS)beats` | bloque | `music_playDrumForBeats` |
| `rest_for(BEATS)beats` | bloque | `music_restForBeats` |
| `play_note(NOTE)for(BEATS)beats` | bloque | `music_playNoteForBeats` |
| `set_instrument_to(INSTRUMENT)` | bloque | `music_setInstrument` |
| `set_tempo_to(TEMPO)` | bloque | `music_setTempo` |
| `change_tempo_by(TEMPO)` | bloque | `music_changeTempo` |
| `music.tempo` | reportero | `music_getTempo` |

### video_sensing

| Escribes | Tipo | Opcode Scratch |
|---|---|---|
| `when_video_motion_greater_than(REFERENCE)` | sombrero | `videoSensing_whenMotionGreaterThan` |
| `video_sensing.video(ATTRIBUTE)on(SUBJECT)` | reportero | `videoSensing_videoOn` |
| `turn_video(VIDEO_STATE)` | bloque | `videoSensing_videoToggle` |
| `set_video_transparency_to(TRANSPARENCY)` | bloque | `videoSensing_setVideoTransparency` |

### face_sensing

| Escribes | Tipo | Opcode Scratch |
|---|---|---|
| `go_to[PART]` | bloque | `faceSensing_goToPart` |
| `point_in_direction_of_face_tilt` | bloque | `faceSensing_pointInFaceTiltDirection` |
| `set_size_to_face_size` | bloque | `faceSensing_setSizeToFaceSize` |
| `when_face_tilts[DIRECTION]` | sombrero | `faceSensing_whenTilted` |
| `when_this_sprite_touches[PART]` | sombrero | `faceSensing_whenSpriteTouchesPart` |
| `when_a_face_is_detected` | sombrero | `faceSensing_whenFaceDetected` |
| `face_sensing.a_face_is_detected` | booleano | `faceSensing_faceIsDetected` |
| `face_sensing.face_tilt_angle` | reportero | `faceSensing_faceTilt` |
| `face_sensing.face_size` | reportero | `faceSensing_faceSize` |

### text2speech

| Escribes | Tipo | Opcode Scratch |
|---|---|---|
| `speak(WORDS)` | bloque | `text2speech_speakAndWait` |
| `set_voice_to(VOICE)` | bloque | `text2speech_setVoice` |
| `set_language_to(LANGUAGE)` | bloque | `text2speech_setLanguage` |

### translate

| Escribes | Tipo | Opcode Scratch |
|---|---|---|
| `translate.translate(WORDS)to(LANGUAGE)` | reportero | `translate_getTranslate` |
| `translate.language` | reportero | `translate_getViewerLanguage` |

### makey_makey

| Escribes | Tipo | Opcode Scratch |
|---|---|---|
| `when(KEY)key_pressed` | sombrero | `makeymakey_whenMakeyKeyPressed` |
| `when(SEQUENCE)pressed_in_order` | sombrero | `makeymakey_whenCodePressed` |

### micro_bit

| Escribes | Tipo | Opcode Scratch |
|---|---|---|
| `when(BTN)button_pressed` | sombrero | `microbit_whenButtonPressed` |
| `micro:bit.(BTN)button_pressed` | booleano | `microbit_isButtonPressed` |
| `when(GESTURE)` | sombrero | `microbit_whenGesture` |
| `display(MATRIX)` | bloque | `microbit_displaySymbol` |
| `display_text(TEXT)` | bloque | `microbit_displayText` |
| `clear_display` | bloque | `microbit_displayClear` |
| `when_tilted(DIRECTION)` | sombrero | `microbit_whenTilted` |
| `micro:bit.tilted(DIRECTION)` | booleano | `microbit_isTilted` |
| `micro:bit.tilt_angle(DIRECTION)` | reportero | `microbit_getTiltAngle` |
| `when_pin(PIN)connected` | sombrero | `microbit_whenPinConnected` |

### force_and_acceleration

| Escribes | Tipo | Opcode Scratch |
|---|---|---|
| `when(GESTURE)` | sombrero | `gdxfor_whenGesture` |
| `when_force_sensor(PUSH_PULL)` | sombrero | `gdxfor_whenForcePushedOrPulled` |
| `force_and_acceleration.force` | reportero | `gdxfor_getForce` |
| `when_tilted(TILT)` | sombrero | `gdxfor_whenTilted` |
| `force_and_acceleration.tilted(TILT)` | booleano | `gdxfor_isTilted` |
| `force_and_acceleration.tilt_angle(TILT)` | reportero | `gdxfor_getTilt` |
| `force_and_acceleration.falling` | booleano | `gdxfor_isFreeFalling` |
| `force_and_acceleration.spin_speed(DIRECTION)` | reportero | `gdxfor_getSpinSpeed` |
| `force_and_acceleration.acceleration(DIRECTION)` | reportero | `gdxfor_getAcceleration` |

### lego_ev3

| Escribes | Tipo | Opcode Scratch |
|---|---|---|
| `motor(PORT)turn_this_way_for(TIME)seconds` | bloque | `ev3_motorTurnClockwise` |
| `motor(PORT)turn_that_way_for(TIME)seconds` | bloque | `ev3_motorTurnCounterClockwise` |
| `motor(PORT)set_power(POWER)percent` | bloque | `ev3_motorSetPower` |
| `lego_ev3.motor(PORT)position` | reportero | `ev3_getMotorPosition` |
| `when_button(PORT)pressed` | sombrero | `ev3_whenButtonPressed` |
| `beep_note(NOTE)for(TIME)secs` | bloque | `ev3_beep` |
| `when_distance_<_(DISTANCE)` | sombrero | `ev3_whenDistanceLessThan` |
| `lego_ev3.button(PORT)pressed` | booleano | `ev3_buttonPressed` |
| `lego_ev3.distance` | reportero | `ev3_getDistance` |
| `lego_ev3.brightness` | reportero | `ev3_getBrightness` |
| `when_brightness_<_(DISTANCE)` | sombrero | `ev3_whenBrightnessLessThan` |

### lego_boost

| Escribes | Tipo | Opcode Scratch |
|---|---|---|
| `lego_boost.seeing(COLOR)brick` | booleano | `boost_seeingColor` |
| `lego_boost.motor(MOTOR_REPORTER_ID)position` | reportero | `boost_getMotorPosition` |
| `lego_boost.tilt_angle(TILT_DIRECTION)` | reportero | `boost_getTiltAngle` |
| `when(COLOR)brick_seen` | sombrero | `boost_whenColor` |
| `turn_motor(MOTOR_ID)for(DURATION)seconds` | bloque | `boost_motorOnFor` |
| `turn_motor(MOTOR_ID)for(ROTATION)rotations` | bloque | `boost_motorOnForRotation` |
| `turn_motor(MOTOR_ID)on` | bloque | `boost_motorOn` |
| `turn_motor(MOTOR_ID)off` | bloque | `boost_motorOff` |
| `set_motor(MOTOR_ID)speed_to(POWER)percent` | bloque | `boost_setMotorPower` |
| `set_motor(MOTOR_ID)direction(MOTOR_DIRECTION)` | bloque | `boost_setMotorDirection` |
| `when_tilted(TILT_DIRECTION)` | sombrero | `boost_whenTilted` |
| `set_light_color_to(HUE)` | bloque | `boost_setLightHue` |

### wedo_2_0

| Escribes | Tipo | Opcode Scratch |
|---|---|---|
| `turn(MOTOR_ID)on_for(DURATION)seconds` | bloque | `wedo2_motorOnFor` |
| `turn(MOTOR_ID)on` | bloque | `wedo2_motorOn` |
| `turn(MOTOR_ID)off` | bloque | `wedo2_motorOff` |
| `set(MOTOR_ID)power_to(POWER)` | bloque | `wedo2_startMotorPower` |
| `set(MOTOR_ID)direction_to(MOTOR_DIRECTION)` | bloque | `wedo2_setMotorDirection` |
| `when_tilted(TILT_DIRECTION_ANY)` | sombrero | `wedo2_whenTilted` |
| `set_light_color_to(HUE)` | bloque | `wedo2_setLightHue` |
| `when_distance(OP)(REFERENCE)` | sombrero | `wedo2_whenDistance` |
| `wedo_2:0.distance` | reportero | `wedo2_getDistance` |
| `wedo_2:0.tilted(TILT_DIRECTION_ANY)` | booleano | `wedo2_isTilted` |
| `wedo_2:0.tilt_angle(TILT_DIRECTION)` | reportero | `wedo2_getTiltAngle` |

### Valores de los desplegables `[ ]`

* **rotstyle**: `left_right`, `dont_rotate`, `all_around`
* **lookfx**: `color`, `fisheye`, `whirl`, `pixelate`, `mosaic`, `brightness`, `ghost`
* **layer**: `front`, `back`
* **fwdbwd**: `forward`, `backward`
* **numname**: `number`, `name`
* **soundfx**: `pitch`, `pan_left/right`
* **gtmenu**: `loudness`, `timer`
* **stopopt**: `this_script`, `all`, `other_scripts_in_sprite`
* **dragmode**: `draggable`, `not_draggable`
* **mathop**: `10`, `abs`, `floor`, `ceiling`, `sqrt`, `sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `ln`, `in`, `log`, `e`
* **current**: `year`, `month`, `date`, `day_of_week`, `hour`, `minute`, `second`
* **key**: `0`, `1`, `2`, `3`, `4`, `5`, `6`, `7`, `8`, `9`, `space`, `up_arrow`, `down_arrow`, `right_arrow`, `left_arrow`, `any`, `a`, `b`, `c`, `d`, `e`, `f`, `g`, `h`, `i`, `j`, `k`, `l`, `m`, `n`, `o`, `p`, `q`, `r`, `s`, `t`, `u`, `v`, `w`, `x`, `y`, `z`, `enter`
* **penparam**: `color`, `saturation`, `brightness`, `transparency`
* **prop**: `backdrop_#`, `backdrop_name`, `volume`, `x_position`, `y_position`, `direction`, `costume_#`, `costume_name`, `size`
* **facepart**: `nose`, `mouth`, `left_eye`, `right_eye`, `between_eyes`, `left_ear`, `right_ear`, `top_of_head`
* **facetilt**: `left`, `right`

Operadores y estructuras especiales: `if` / `else`, `repeat_until`, `wait_until`, `def`, operadores `+ - * / % == < > != <= >= and or not`, `note()`.
<!-- BLOCKS:END -->

## 15. Límites conocidos

Posición exacta de cada script (se re-ordenan en columnas), IDs de bloques/variables (se regeneran de forma determinista).
