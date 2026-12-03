<!-- srth-docs -->
# Proyecto Scratch en `.srth`

Esta carpeta es un proyecto de Scratch 3 escrito como texto. Puedes editarla con VS Code y verla al instante en el editor de scratch.mit.edu.

## Qué hay aquí

| Archivo | Para qué sirve |
|---|---|
| `stage.srth` | código del Stage |
| `NombreSprite/code.srth` | código de cada sprite |
| `data.json`, `NombreSprite/data.json` | propiedades, variables, listas, mensajes, monitores |
| `*.svg *.png *.jpg`, `*.wav *.mp3` | disfraces y sonidos (se detectan solos en la carpeta del objeto) |
| `README.md` | este archivo (se copia suelto, sin carpeta `docs/`) |
| `LOGICA.md` | **toda la lógica**: formato de las carpetas, `data.json`, lenguaje, comentarios, catálogo completo de bloques |

## Empezar rápido

1. En VS Code abre esta carpeta (debe contener `stage.srth`). El servidor arranca solo (puerto 8765).
2. Abre scratch.mit.edu/projects/editor con el addon **SRTH Sync** activo: el punto junto a "SRTH" se pone verde.
3. Edita un `.srth` y guarda: se envía al editor. Si hay errores se ven en el panel *Problemas* y no se envía nada.
4. En el navegador, clic en **SRTH** → *Pull desde VS Code* para traer el código (o el proyecto completo) cuando quieras.

Ejemplo (`Sprite1/code.srth`):

```srth
# comentario que viaja a Scratch como comentario suelto
when_green_flag_clicked
    go_to_x(0)y(0)
    repeat(10):
        move(10)steps  # comentario enlazado a este bloque
        wait(0.1)seconds
```

## Comandos de VS Code (`Ctrl+Shift+P` → "Scratch:")

Start/Stop Server · Push · Push Full Project · Pull from Browser · Green Flag · Stop All · Check Project · Import/Export .sb3 ·
Check for Updates · Versions (instalar / retroceder) · Ignore Unrecognized Blocks · Open Debugger.

## Actualizaciones

La extensión avisa (VS Code y navegador) cuando hay un commit nuevo en `JuanCrakYT/Scratch-Conversor`. Desde *Versions* puedes instalar la última o volver a una versión anterior.

Más detalles en [`LOGICA.md`](LOGICA.md).
