# Scratch SRTH

**Scratch SRTH** es una extensión para Visual Studio Code diseñada para trabajar con archivos `.srth` y facilitar su integración con Scratch.

Su objetivo es ofrecer herramientas de edición, sincronización y depuración dentro del entorno de desarrollo, haciendo más cómodo trabajar con proyectos de Scratch.

## Características

### Edición de archivos `.srth`
- Reconocimiento de archivos con extensión `.srth`.
- Resaltado de sintaxis.
- Autocompletado.
- Diagnósticos para detectar posibles errores.

### Integración con Scratch
- Sincronización con el navegador mediante el complemento **SRTH Sync**.
- Envío de contenido desde Visual Studio Code hacia Scratch (*Push*).
- Obtención de contenido desde Scratch hacia Visual Studio Code (*Pull*).

### Importación y exportación
- Importación de proyectos de Scratch desde archivos `.sb3`.
- Exportación de contenido a archivos `.sb3`.

### Depuración
- Herramientas de depuración para facilitar la revisión del contenido de los proyectos.

### Actualizaciones
- Comprobación de nuevas versiones y actualizaciones.
- Notificaciones cuando se detectan cambios publicados en GitHub.
- Intervalo de comprobación configurable desde los ajustes de Visual Studio Code.

## Configuración

Las opciones de Scratch SRTH se encuentran en los ajustes de Visual Studio Code.

| Ajuste                    | Descripción                                                                       |
| ------------------------- | --------------------------------------------------------------------------------- |
| `srth.checkUpdates`       | Activa o desactiva la comprobación de actualizaciones.                            |
| `srth.updateCheckMinutes` | Define cada cuántos minutos se consulta GitHub. El mínimo permitido es 5 minutos. |

## Requisitos

- Visual Studio Code.
- La extensión Scratch SRTH.
- El complemento SRTH Sync para las funciones de sincronización con Scratch.

## Archivos compatibles

| Extensión | Uso                                            |
| --------- | ---------------------------------------------- |
| `.srth`   | Archivos de Scratch SRTH.                      |
| `.sb3`    | Proyectos de Scratch para importar y exportar. |

## Proyecto

Scratch SRTH forma parte del proyecto **Scratch-Conversor**.

- [Repositorio de Scratch-Conversor](https://github.com/JuanCrakYT/Scratch-Conversor)

---

*Scratch SRTH — Herramientas de desarrollo para Scratch desde Visual Studio Code.*