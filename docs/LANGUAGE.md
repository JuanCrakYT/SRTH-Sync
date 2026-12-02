# Lenguaje `.srth`

Cada archivo `.srth` es el código de **un objeto** (sprite o Stage). La lógica es exactamente la de los bloques de Scratch 3 (inglés).

## Reglas básicas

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

## Referencias (`categoría.nombre`)

Variables: `var.x` · listas: `list.x` · parámetros de función: `nombreDeLaFuncion.p` o `arg.p`.
Reporteros de categoría: `motion.x_position`, `looks.size`, `sensing.answer`...
El prefijo de categoría puede ser el nombre completo o las 3 primeras letras (`mot.`, `loo.`, `sou.`, `eve.`, `con.`, `sen.`, `ope.`, `var.`, `lis.`) y es **opcional** salvo para desambiguar
(`change[color]effect_by(1)` es de *looks*; `sound.change[pitch]effect_by(1)` fuerza *sound*; `sensing.[x_position]_of_["Sprite2"]` vs. `[abs]of(5)`).

## Operadores (como en Python)

`+ - * / %` · `== < >` (más `!= <= >=`, que se traducen a `not (...)`) · `and or not` · `-x` · paréntesis.
`true`/`false` son el texto "true"/"false" (para comparar con parámetros booleanos).

## Funciones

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

## Notas sobre tu especificación

* Typos aceptados como alias (el decompilador escribe la forma correcta): `clear_grpahic_effects`→`clear_graphic_effects`, `when_i_recive`→`when_i_receive`, `detele_this_clone`→`delete_this_clone`, `sensing_online`→`sensing.online`.
* `when_this_sprite_clicked` en el **Stage** se genera/lee como `when_stage_clicked` (es otro bloque en Scratch).
* `mouse_pointer` y `mouse-pointer` son equivalentes; igual que `In`/`ln`.
* Extra (no estaba en tu lista pero el proyecto de prueba lo usa): extensión **Pen** (`erase_all`, `stamp`, `pen_down`, `pen_up`, `set_pen_color_to(#rrggbb)`, `change_pen[color]by()`, `set_pen[color]to()`, `change_pen_size_by()`, `set_pen_size_to()`), `round(x)` y `%` (mod).
* Cualquier otro bloque (otras extensiones, bloques ocultos) se emite como `raw.opcode(ENTRADA=valor, CAMPO:"x")` (sin cuerpos).

## Teclas

`space up_arrow down_arrow right_arrow left_arrow any a-z 0-9 enter`

## Comentarios

| Dónde | Resultado en Scratch |
|---|---|
| Al final de una línea: `switch_costume_to("none") # texto` | comentario enlazado a ese bloque (también en `if`, `repeat`, `def`, hats, llamadas...) |
| Línea propia dentro de un script: `# texto` | bloque custom `note` (sin definición, no hace nada) con el comentario enlazado |
| Línea propia fuera de todo script (columna 0) | comentario suelto en el espacio de trabajo |

* Saltos de línea dentro del comentario: `\n` (y `\\` para una barra). Ej.: `# esto hace:\n- Cambia el disfraz\n- Oculta el Sprite`.
* Varias líneas `#` seguidas, cada una en su propia línea, se unen en un solo comentario (separadas por salto de línea).
* `note()` es un bloque normal: `note` no se define, así que Scratch lo ignora al ejecutar.
* `//` es privado y se pierde al pasar por Scratch.

## Estructura de carpetas

```
Proyecto/
├─ data.json         # Stage: variables globales, listas, mensajes, monitores, extensiones, tempo, current_costume...
├─ stage.srth        # código del Stage
├─ backdrop1.svg     # fondos y sonidos del Stage en la raíz (se detectan solos)
├─ pop.wav
└─ Sprite1/
   ├─ code.srth
   ├─ data.json      # posición, size, direction, rotation_style, show, variables locales... (NO lista disfraces/sonidos)
   ├─ costume1.svg
   └─ Miau.wav
```

## Disfraces y sonidos (autodetectados)

`data.json` ya no guarda `costumes` ni `sounds`: al hacer Push Full / Pack / Export se leen de la carpeta del objeto
(`svg png jpg jpeg` = disfraces, `wav mp3` = sonidos). Nombre = nombre del archivo sin extensión; orden = orden natural
(`costume2` antes que `costume10`). Centro de rotación, rate y sampleCount se calculan del propio archivo.
Si algo difiere de lo detectable (orden distinto, nombre distinto, centro de rotación), `unpack` crea un `assets.json` junto a los archivos
con **solo esas diferencias**; puedes editarlo o borrarlo. Un `data.json` antiguo que aún tenga `costumes`/`sounds` sigue funcionando.
El Push normal (al guardar) solo envía código; si cambias archivos de assets, la extensión avisa y ofrece **Push Full Project**.

## Pull from VS Code (desde el navegador)

Clic en el indicador **SRTH** (cuando está verde) → menú: *Pull del código desde VS Code* (reemplaza los bloques de cada objeto, sin recargar) o
*Pull del proyecto completo* (recarga todo, incluidos disfraces y sonidos). Aparece un aviso con el resultado.

## Lo que NO se conserva (límites conocidos)

Posición exacta de cada script (se re-ordenan en columnas), IDs de bloques/variables (se regeneran de forma determinista).
