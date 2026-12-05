<!-- srth-docs -->
# Logic of a `.srth` folder

What each file in a project folder means, how it is converted into a Scratch 3 project, and how it syncs with the browser.
(These two files, `README.md` and `LOGIC.md`, are copied **loose** into the root of every project you create, import or pull from the browser; no `docs/` folder is created, so it cannot be confused with an object of that name. They carry the `<!-- srth-docs -->` marker on the first line: only files that have it are ever updated, so a `README.md` of your own is never overwritten.)

## 1. Overview

* One folder = one Scratch project. The root folder is the **Stage**; every subfolder that contains a `data.json` is a **Sprite**.
* The code of each object lives in a `.srth` file (`stage.srth` at the root, `code.srth` in each sprite). The logic is **exactly that of the Scratch 3 blocks, in English**.
* Everything that is not code lives in `data.json` (properties, variables, lists, messages, monitors) and in the costume and sound files.
* The conversion is round-trip: `.sb3` → folder → `.sb3` preserves the code (blocks, comments), variables, lists, monitors and assets. Block IDs and script positions are regenerated.
* `README.md`, `LOGIC.md` and any file that is not one of the types described below are ignored when compiling.

## 2. Folder structure

```
Project/
├─ data.json         # Stage: global variables, lists, messages, monitors, extensions, tempo, current_costume...
├─ stage.srth        # Stage code
├─ backdrop1.svg     # Stage backdrops and sounds live in the root (detected automatically)
├─ pop.wav
├─ README.md / LOGIC.md   # this documentation (automatic copy, loose files)
└─ Sprite1/
   ├─ code.srth
   ├─ data.json      # position, size, direction, rotation_style, show, local variables... (does NOT list costumes/sounds)
   ├─ costume1.svg
   ├─ Meow.wav
```

## 3. `data.json`

Stage (`stage` in `type`):

| Field | Meaning |
|---|---|
| `type` | `"stage"` |
| `name` | name (normally `Stage`) |
| `volume`, `tempo` | volume (0-100) and music tempo |
| `current_costume` | index (starting at 0) of the current backdrop |
| `video_transparency`, `video_state`, `text_to_speech_language` | options of the video sensing / text to speech extensions |
| `variables` | `{ "name": value }` **global** variables |
| `cloud_variables` | list with the names of the variables that are cloud variables |
| `lists` | `{ "name": [items] }` global lists |
| `broadcasts` | list of message names |
| `extensions` | extensions in use (`"pen"`...) |
| `monitors` | visible monitors; `id` is written as `{ "var": name, "target": sprite or null }` |

Sprite (`"type": "sprite"`): `name`, `position {x,y}`, `size`, `direction`, `rotation_style` (`all_around` / `left-right` / `dont_rotate`), `show`, `draggable`, `layer` (layer order), `volume`, `current_costume`, `variables` (local), `cloud_variables`, `lists` (local).

Variables or lists that are used in the code but not declared are **declared automatically** (value 0 / empty list) the first time you Push.

## 4. Costumes and sounds (auto-detected)

`data.json` does not store `costumes` or `sounds`, and **no JSON file** describes them: on Push Full / Pack / Export they are detected in the object's folder
(`svg png jpg jpeg` = costumes, `wav mp3` = sounds) and copied as they are.

* **Name** = file name without the extension. Characters that a file system does not allow (`/ ? : * " < > |`) are written as `%XX` (`a%3Fb.svg` = `a?b`).
* **Order** = natural order (`costume2` before `costume10`). If the real order is different, the file gets a `[n] ` prefix (`[1] cat.svg`, `[2] bird.svg`); files without a prefix come afterwards.
* **Rotation center / resolution**: stored inside the file itself. SVG: a `<!--rotationCenter:x:y-->` comment at the end. PNG: a `tEXt` chunk named `srth`. JPG: a `srth:x:y:res` comment. If there is no marker, the center is the middle of the image.
* **rate / sampleCount** of sounds are read from the audio file.
* Names that differ only in letter case (`sb` and `SB`) collide on Windows/macOS: the second file gets ` (2)` appended and a warning is shown.
* An old `assets.json`, or an old `data.json` with `costumes`/`sounds`, is still read but is no longer written.

A normal Push (on save) only sends code; if you change asset files, the extension warns you and offers **Push Full Project**.

## 5. Synchronization

* **Push** (on saving a `.srth` or `data.json`): compiles and applies the blocks, comments and variables to the browser editor without reloading it.
* **Push Full Project**: packs the whole folder as an `.sb3` and reloads the project (includes costumes and sounds).
* **Pull from Browser** (VS Code): brings the browser project into the folder; a `.srth` whose code is equivalent is left untouched (your formatting is kept). With the `srth.diffOnPull` setting (on by default), the list of files that would change is shown before anything is written, with a **diff** (Local ↔ Browser) for each one, and you can apply or cancel.
* **Pull from VS Code** (from the browser): click the **SRTH** indicator → *Pull code* (no reload) or *Pull full project* (reloads).
* If the code has a syntax error, nothing is sent and the error is shown in the Problems panel.

## 6. Updates (GitHub)

The extension watches the commits of the `JuanCrakYT/Scratch-Conversor` repository and notifies you in VS Code and in the browser. From the menu you can **install any version**
(the latest, or an older one to roll back). A backup is saved before any file is replaced. If `srth.programFolder` is set, installing a version also updates the program folder (browser addon, CLI, docs).

Each `.srth` file is the code of **one object** (a sprite or the Stage). The logic is exactly that of the Scratch 3 blocks (English).

## 7. Language: basic rules

* **Block names contain no spaces**: `move(10)steps`, `go_to_x(0)y(0)`.
* `( )` = value (number, quoted text, variable, another block). `[ ]` = dropdown / field.
* Underscores attached to an argument are optional: `add("x")_to_[list]` ≡ `add("x")to[list]`.
* Python-style indentation for blocks that open a body (hats, `repeat`, `forever`, `if`, `def`...). A trailing `:` is optional.
* A **loose** block (without a hat) in column 0 is a loose script. A blank line separates scripts.
* Comments that **are shared with Scratch**: `# ...` (colors are written `#ff0000` and are not comments). See "Comments" below.
* **Private** comments (they stay in your file only and do not travel to Scratch): `// ...`
* Text with spaces or symbols goes in quotes: `var."my variable"`, `[ "my variable" ]`.
* After `forever`, `stop[all]`, `stop[this_script]` and `delete_this_clone` **nothing else can be written** (compile error).
* Variables/lists are declared in `data.json` (if you use a new one, it is declared automatically with value 0 / empty list).

## 8. References (`category.name`)

Variables: `var.x` · lists: `list.x` · function parameters: `functionName.p` or `arg.p`.
Category reporters: `motion.x_position`, `looks.size`, `sensing.answer`...
The category prefix can be the full name or the first 3 letters (`mot.`, `loo.`, `sou.`, `eve.`, `con.`, `sen.`, `ope.`, `var.`, `lis.`) and is **optional** except to disambiguate
(`change[color]effect_by(1)` belongs to *looks*; `sound.change[pitch]effect_by(1)` forces *sound*; `sensing.[x_position]_of_["Sprite2"]` vs. `[abs]of(5)`).

## 9. Operators (as in Python)

`+ - * / %` · `== < >` (plus `!= <= >=`, which are translated to `not (...)`) · `and or not` · `-x` · parentheses.
`true`/`false` are the text "true"/"false" (for comparing with boolean parameters).

## 10. Functions (custom blocks)

```srth
@warp                                  # "run without screen refresh"
def funtion(a: str, b: str, c: boolean):
    if funtion.c == true:
        add(join(funtion.a)(funtion.b))_to_[kitchen]

funtion("chesse", var.add_to_chesse, ((var.in_kitchen == 1) and (var.have_chesse == "yes")))
```

Types: `str`/`int`/`float` (→ `%s`), `boolean` (→ `%b`). Default value: `a: str = "x"`.
When the custom block has text between its arguments, the block style is used:
`def "go to:"(x: str)(y: str)costume(c: str):` and it is called as `"go to:"(1)(2)costume("a")`.
Names with spaces or symbols go in quotes: `"Player Skin - Scroll bar 2"()`.
`@proc("text %s exact")` sets the exact proccode when it cannot be deduced (the decompiler emits it only when needed).

## 11. Notes and aliases

* Typos accepted as aliases (the decompiler writes the correct form): `clear_grpahic_effects`→`clear_graphic_effects`, `when_i_recive`→`when_i_receive`, `detele_this_clone`→`delete_this_clone`, `sensing_online`→`sensing.online`.
* `when_this_sprite_clicked` on the **Stage** is generated/read as `when_stage_clicked` (it is a different block in Scratch).
* `mouse_pointer` and `mouse-pointer` are equivalent; so are `In` and `ln`.
* Extras: the **Pen** extension (`erase_all`, `stamp`, `pen_down`, `pen_up`, `set_pen_color_to(#rrggbb)`, `change_pen[color]by()`, `set_pen[color]to()`, `change_pen_size_by()`, `set_pen_size_to()`), `round(x)` and `%` (mod).
* Any other block (other extensions, hidden blocks) is emitted as `raw.opcode(INPUT=value, FIELD:"x")` (no bodies).

## 12. Keys

`space up_arrow down_arrow right_arrow left_arrow any a-z 0-9 enter`

## 13. Comments

| Where | Result in Scratch |
|---|---|
| At the end of a line: `switch_costume_to("none") # text` | comment attached to that block (also on `if`, `repeat`, `def`, hats, calls...) |
| On its own line inside a script: `# text` | custom `note` block (no definition, does nothing) with the comment attached |
| On its own line outside any script (column 0) | loose comment in the workspace |

* Line breaks inside a comment: `\n` (and `\\` for a backslash). Example: `# this does:\n- Changes the costume\n- Hides the Sprite`.
* Several consecutive `#` lines, each on its own line, are merged into a single comment (separated by line breaks).
* `note()` is a normal block: `note` has no definition, so Scratch ignores it when running.
* `//` is private and is lost when the project passes through Scratch.

## 13.1 Scratch extensions

Blocks of the native extensions are written like all the others: `name(arg)name(arg)`. Extensions: `music`, `pen`, `video_sensing`, `face_sensing`, `text2speech`, `translate`, `makey_makey`, `micro:bit`, `force_and_acceleration`, `lego_ev3`, `lego_boost`, `wedo_2:0` and `debugger`. Their blocks are in the catalog (section 14), grouped by extension.

* **Prefix**: `music.play_note(...)`, or with the first 3 letters `mus.play_note(...)`. If two extensions share the first 3 letters, use the full name.
* **Functions with the same first name** in two categories (for example `set` for variables and for WeDo): prepend `<category>;`, as in `var;set(i)to(0)` or `wedo_2:0;set(motor A)power_to(5)`.
* `(list)` = a slot that accepts reporters in addition to the option; `[list]` = only an option of the dropdown can be chosen.
* Options are written **exactly as in Scratch** (`(1) Snare Drum`, `A`, `tilted any way`...). An invalid one is flagged as an error and the message lists all the options; VS Code autocompletion offers that list.
* `note` (a `music` note): 0–132 (a warning is shown when out of range). micro:bit's `display(screen)` is a 5x5 matrix (`"01010..."`).
* **Monitors** of extension reporters (`music_getTempo`, `faceSensing_faceTilt`, `ev3_*`...) are stored in `monitors` in `data.json`.

### Debugger addon blocks

`breakpoint()`, `log(x)`, `warn(x)`, `error(x)`, `start_timer(x)`, `stop_timer(x)` (full name `debugger.log(...)`). These are Scratch Addons custom blocks without a definition, with the name surrounded by two U+200B characters.

## 13.2 Unofficial blocks

* `raw.opcode(INPUT=..., FIELD:"value")` creates a block with any opcode (for anything that is not in this language).
* A block that is not recognized is flagged as an error. To accept it, use the command **Scratch: Ignore Unrecognized Blocks (toggle, this object)** (or the error's quick fix): it writes `"unofficial_functions": true` into the **object's** `data.json`, and from then on unknown blocks are saved as unofficial functions (calls to a custom block without a definition) with no error.

## 13.3 Debugger in VS Code

A **Debugger** button in the status bar and in the `.srth` editor toolbar (also `Scratch: Open Debugger`). It opens a panel with the same interface as the `debugger` addon (Logs, Threads, Performance, Timing). Data arrives from the browser **only while the debugger addon is enabled** in Scratch Addons and the panel is open: `log/warn/error/breakpoint/start_timer/stop_timer`, FPS, clones, threads and green flag. `Resume` and `Step` act on the browser's debugger.
* **Export**: logs (`.txt`; with Shift held you are asked for the format `{sprite}: {content} ({type})`), performance (`.csv`) and timing (`.csv`).
* **Performance** adds a third chart: the browser ↔ VS Code **ping** (ms).
* Clicking a sprite name opens its `code.srth`.

## 14. Block catalog

<!-- BLOCKS:START -->
### motion

| You write | Kind | Scratch opcode |
|---|---|---|
| `move(STEPS)steps` | stack block | `motion_movesteps` |
| `turn_right(DEGREES)degrees` | stack block | `motion_turnright` |
| `turn_left(DEGREES)degrees` | stack block | `motion_turnleft` |
| `go_to(TO)` | stack block | `motion_goto` |
| `go_to_x(X)y(Y)` | stack block | `motion_gotoxy` |
| `glide(SECS)secs_to(TO)` | stack block | `motion_glideto` |
| `glide(SECS)secs_to_x(X)y(Y)` | stack block | `motion_glidesecstoxy` |
| `point_in_direction(DIRECTION)` | stack block | `motion_pointindirection` |
| `point_towards(TOWARDS)` | stack block | `motion_pointtowards` |
| `change_x_by(DX)` | stack block | `motion_changexby` |
| `set_x_to(X)` | stack block | `motion_setx` |
| `change_y_by(DY)` | stack block | `motion_changeyby` |
| `set_y_to(Y)` | stack block | `motion_sety` |
| `if_on_edge_bounce` | stack block | `motion_ifonedgebounce` |
| `set_rotation_style[STYLE]` | stack block | `motion_setrotationstyle` |
| `motion.x_position` | reporter | `motion_xposition` |
| `motion.y_position` | reporter | `motion_yposition` |
| `motion.direction` | reporter | `motion_direction` |

### looks

| You write | Kind | Scratch opcode |
|---|---|---|
| `say(MESSAGE)for(SECS)seconds` | stack block | `looks_sayforsecs` |
| `say(MESSAGE)` | stack block | `looks_say` |
| `think(MESSAGE)for(SECS)seconds` | stack block | `looks_thinkforsecs` |
| `think(MESSAGE)` | stack block | `looks_think` |
| `switch_costume_to(COSTUME)` | stack block | `looks_switchcostumeto` |
| `next_costume` | stack block | `looks_nextcostume` |
| `switch_backdrop_to(BACKDROP)` | stack block | `looks_switchbackdropto` |
| `next_backdrop` | stack block | `looks_nextbackdrop` |
| `change_size_by(CHANGE)` | stack block | `looks_changesizeby` |
| `set_size_to(SIZE)percent` | stack block | `looks_setsizeto` |
| `change[EFFECT]effect_by(CHANGE)` | stack block | `looks_changeeffectby` |
| `set[EFFECT]effect_to(VALUE)` | stack block | `looks_seteffectto` |
| `clear_graphic_effects` | stack block | `looks_cleargraphiceffects` |
| `show` | stack block | `looks_show` |
| `hide` | stack block | `looks_hide` |
| `go_to[FRONT_BACK]layer` | stack block | `looks_gotofrontback` |
| `go[FORWARD_BACKWARD](NUM)layers` | stack block | `looks_goforwardbackwardlayers` |
| `looks.costume[NUMBER_NAME]` | reporter | `looks_costumenumbername` |
| `looks.backdrop[NUMBER_NAME]` | reporter | `looks_backdropnumbername` |
| `looks.size` | reporter | `looks_size` |

### sound

| You write | Kind | Scratch opcode |
|---|---|---|
| `play_sound(SOUND_MENU)until_done` | stack block | `sound_playuntildone` |
| `play_sound(SOUND_MENU)` | stack block | `sound_play` |
| `stop_all_sounds` | stack block | `sound_stopallsounds` |
| `change[EFFECT]effect_by(VALUE)` | stack block | `sound_changeeffectby` |
| `set[EFFECT]effect_to(VALUE)` | stack block | `sound_seteffectto` |
| `clear_sound_effects` | stack block | `sound_cleareffects` |
| `change_volume_by(VOLUME)` | stack block | `sound_changevolumeby` |
| `set_volume_to(VOLUME)percent` | stack block | `sound_setvolumeto` |
| `sound.volume` | reporter | `sound_volume` |

### events

| You write | Kind | Scratch opcode |
|---|---|---|
| `when_green_flag_clicked` | hat | `event_whenflagclicked` |
| `when[KEY_OPTION]key_pressed` | hat | `event_whenkeypressed` |
| `when_this_sprite_clicked` | hat | `event_whenthisspriteclicked` |
| `when_stage_clicked` | hat | `event_whenstageclicked` |
| `when_backdrop_switches_to[BACKDROP]` | hat | `event_whenbackdropswitchesto` |
| `when[WHENGREATERTHANMENU]_>_(VALUE)` | hat | `event_whengreaterthan` |
| `when_i_receive[BROADCAST_OPTION]` | hat | `event_whenbroadcastreceived` |
| `broadcast(BROADCAST_INPUT)` | stack block | `event_broadcast` |
| `broadcast(BROADCAST_INPUT)_and_wait` | stack block | `event_broadcastandwait` |

### control

| You write | Kind | Scratch opcode |
|---|---|---|
| `wait(DURATION)seconds` | stack block | `control_wait` |
| `repeat(TIMES)` | C block | `control_repeat` |
| `forever` | C block (cap) | `control_forever` |
| `stop[STOP_OPTION]` | cap | `control_stop` |
| `when_i_start_as_a_clone` | hat | `control_start_as_clone` |
| `create_clone_of[CLONE_OPTION]` | stack block | `control_create_clone_of` |
| `delete_this_clone` | cap | `control_delete_this_clone` |

### sensing

| You write | Kind | Scratch opcode |
|---|---|---|
| `sensing.touching[TOUCHINGOBJECTMENU]` | boolean | `sensing_touchingobject` |
| `sensing.touching_color(COLOR)` | boolean | `sensing_touchingcolor` |
| `sensing.color(COLOR)is_touching(COLOR2)` | boolean | `sensing_coloristouchingcolor` |
| `sensing.distance_to[DISTANCETOMENU]` | reporter | `sensing_distanceto` |
| `ask(QUESTION)and_wait` | stack block | `sensing_askandwait` |
| `sensing.answer` | reporter | `sensing_answer` |
| `sensing.key[KEY_OPTION]pressed` | boolean | `sensing_keypressed` |
| `sensing.mouse_down` | boolean | `sensing_mousedown` |
| `sensing.mouse_x` | reporter | `sensing_mousex` |
| `sensing.mouse_y` | reporter | `sensing_mousey` |
| `set_drag_mode[DRAG_MODE]` | stack block | `sensing_setdragmode` |
| `sensing.loudness` | reporter | `sensing_loudness` |
| `sensing.timer` | reporter | `sensing_timer` |
| `reset_timer` | stack block | `sensing_resettimer` |
| `sensing.[PROPERTY]_of_[OBJECT]` | reporter | `sensing_of` |
| `sensing.current[CURRENTMENU]` | reporter | `sensing_current` |
| `sensing.days_since_2000` | reporter | `sensing_dayssince2000` |
| `sensing.online` | boolean | `sensing_online` |
| `sensing.username` | reporter | `sensing_username` |

### operators

| You write | Kind | Scratch opcode |
|---|---|---|
| `operators.pick_random(FROM)_to_(TO)` | reporter | `operator_random` |
| `join(STRING1)(STRING2)` | reporter | `operator_join` |
| `letter(LETTER)_of_(STRING)` | reporter | `operator_letter_of` |
| `length_of(STRING)` | reporter | `operator_length` |
| `operators.(STRING1)_contains_(STRING2)` | boolean | `operator_contains` |
| `[OPERATOR]_of_(NUM)` | reporter | `operator_mathop` |
| `round(NUM)` | reporter | `operator_round` |

### variables

| You write | Kind | Scratch opcode |
|---|---|---|
| `set[VARIABLE]to(VALUE)` | stack block | `data_setvariableto` |
| `change[VARIABLE]by(VALUE)` | stack block | `data_changevariableby` |
| `show_variable[VARIABLE]` | stack block | `data_showvariable` |
| `hide_variable[VARIABLE]` | stack block | `data_hidevariable` |

### list

| You write | Kind | Scratch opcode |
|---|---|---|
| `add(ITEM)_to_[LIST]` | stack block | `data_addtolist` |
| `delete(INDEX)_of_[LIST]` | stack block | `data_deleteoflist` |
| `delete_all_of[LIST]` | stack block | `data_deletealloflist` |
| `insert(ITEM)_at_(INDEX)_of_[LIST]` | stack block | `data_insertatlist` |
| `replace_item(INDEX)_of_[LIST]_with_(ITEM)` | stack block | `data_replaceitemoflist` |
| `list.item(INDEX)_of_[LIST]` | reporter | `data_itemoflist` |
| `list.item_#_of_(ITEM)_in_[LIST]` | reporter | `data_itemnumoflist` |
| `list.length_of_[LIST]` | reporter | `data_lengthoflist` |
| `list.[LIST]_contains(ITEM)` | boolean | `data_listcontainsitem` |
| `show_list[LIST]` | stack block | `data_showlist` |
| `hide_list[LIST]` | stack block | `data_hidelist` |

### pen

| You write | Kind | Scratch opcode |
|---|---|---|
| `erase_all` | stack block | `pen_clear` |
| `stamp` | stack block | `pen_stamp` |
| `pen_down` | stack block | `pen_penDown` |
| `pen_up` | stack block | `pen_penUp` |
| `set_pen_color_to(COLOR)` | stack block | `pen_setPenColorToColor` |
| `change_pen[COLOR_PARAM]by(VALUE)` | stack block | `pen_changePenColorParamBy` |
| `set_pen[COLOR_PARAM]to(VALUE)` | stack block | `pen_setPenColorParamTo` |
| `change_pen_size_by(SIZE)` | stack block | `pen_changePenSizeBy` |
| `set_pen_size_to(SIZE)` | stack block | `pen_setPenSizeTo` |

### music

| You write | Kind | Scratch opcode |
|---|---|---|
| `play_drum(DRUM)for(BEATS)beats` | stack block | `music_playDrumForBeats` |
| `rest_for(BEATS)beats` | stack block | `music_restForBeats` |
| `play_note(NOTE)for(BEATS)beats` | stack block | `music_playNoteForBeats` |
| `set_instrument_to(INSTRUMENT)` | stack block | `music_setInstrument` |
| `set_tempo_to(TEMPO)` | stack block | `music_setTempo` |
| `change_tempo_by(TEMPO)` | stack block | `music_changeTempo` |
| `music.tempo` | reporter | `music_getTempo` |

### video_sensing

| You write | Kind | Scratch opcode |
|---|---|---|
| `when_video_motion_greater_than(REFERENCE)` | hat | `videoSensing_whenMotionGreaterThan` |
| `video_sensing.video(ATTRIBUTE)on(SUBJECT)` | reporter | `videoSensing_videoOn` |
| `turn_video(VIDEO_STATE)` | stack block | `videoSensing_videoToggle` |
| `set_video_transparency_to(TRANSPARENCY)` | stack block | `videoSensing_setVideoTransparency` |

### face_sensing

| You write | Kind | Scratch opcode |
|---|---|---|
| `go_to[PART]` | stack block | `faceSensing_goToPart` |
| `point_in_direction_of_face_tilt` | stack block | `faceSensing_pointInFaceTiltDirection` |
| `set_size_to_face_size` | stack block | `faceSensing_setSizeToFaceSize` |
| `when_face_tilts[DIRECTION]` | hat | `faceSensing_whenTilted` |
| `when_this_sprite_touches[PART]` | hat | `faceSensing_whenSpriteTouchesPart` |
| `when_a_face_is_detected` | hat | `faceSensing_whenFaceDetected` |
| `face_sensing.a_face_is_detected` | boolean | `faceSensing_faceIsDetected` |
| `face_sensing.face_tilt_angle` | reporter | `faceSensing_faceTilt` |
| `face_sensing.face_size` | reporter | `faceSensing_faceSize` |

### text2speech

| You write | Kind | Scratch opcode |
|---|---|---|
| `speak(WORDS)` | stack block | `text2speech_speakAndWait` |
| `set_voice_to(VOICE)` | stack block | `text2speech_setVoice` |
| `set_language_to(LANGUAGE)` | stack block | `text2speech_setLanguage` |

### translate

| You write | Kind | Scratch opcode |
|---|---|---|
| `translate.translate(WORDS)to(LANGUAGE)` | reporter | `translate_getTranslate` |
| `translate.language` | reporter | `translate_getViewerLanguage` |

### makey_makey

| You write | Kind | Scratch opcode |
|---|---|---|
| `when(KEY)key_pressed` | hat | `makeymakey_whenMakeyKeyPressed` |
| `when(SEQUENCE)pressed_in_order` | hat | `makeymakey_whenCodePressed` |

### micro_bit

| You write | Kind | Scratch opcode |
|---|---|---|
| `when(BTN)button_pressed` | hat | `microbit_whenButtonPressed` |
| `micro:bit.(BTN)button_pressed` | boolean | `microbit_isButtonPressed` |
| `when(GESTURE)` | hat | `microbit_whenGesture` |
| `display(MATRIX)` | stack block | `microbit_displaySymbol` |
| `display_text(TEXT)` | stack block | `microbit_displayText` |
| `clear_display` | stack block | `microbit_displayClear` |
| `when_tilted(DIRECTION)` | hat | `microbit_whenTilted` |
| `micro:bit.tilted(DIRECTION)` | boolean | `microbit_isTilted` |
| `micro:bit.tilt_angle(DIRECTION)` | reporter | `microbit_getTiltAngle` |
| `when_pin(PIN)connected` | hat | `microbit_whenPinConnected` |

### force_and_acceleration

| You write | Kind | Scratch opcode |
|---|---|---|
| `when(GESTURE)` | hat | `gdxfor_whenGesture` |
| `when_force_sensor(PUSH_PULL)` | hat | `gdxfor_whenForcePushedOrPulled` |
| `force_and_acceleration.force` | reporter | `gdxfor_getForce` |
| `when_tilted(TILT)` | hat | `gdxfor_whenTilted` |
| `force_and_acceleration.tilted(TILT)` | boolean | `gdxfor_isTilted` |
| `force_and_acceleration.tilt_angle(TILT)` | reporter | `gdxfor_getTilt` |
| `force_and_acceleration.falling` | boolean | `gdxfor_isFreeFalling` |
| `force_and_acceleration.spin_speed(DIRECTION)` | reporter | `gdxfor_getSpinSpeed` |
| `force_and_acceleration.acceleration(DIRECTION)` | reporter | `gdxfor_getAcceleration` |

### lego_ev3

| You write | Kind | Scratch opcode |
|---|---|---|
| `motor(PORT)turn_this_way_for(TIME)seconds` | stack block | `ev3_motorTurnClockwise` |
| `motor(PORT)turn_that_way_for(TIME)seconds` | stack block | `ev3_motorTurnCounterClockwise` |
| `motor(PORT)set_power(POWER)percent` | stack block | `ev3_motorSetPower` |
| `lego_ev3.motor(PORT)position` | reporter | `ev3_getMotorPosition` |
| `when_button(PORT)pressed` | hat | `ev3_whenButtonPressed` |
| `beep_note(NOTE)for(TIME)secs` | stack block | `ev3_beep` |
| `when_distance_<_(DISTANCE)` | hat | `ev3_whenDistanceLessThan` |
| `lego_ev3.button(PORT)pressed` | boolean | `ev3_buttonPressed` |
| `lego_ev3.distance` | reporter | `ev3_getDistance` |
| `lego_ev3.brightness` | reporter | `ev3_getBrightness` |
| `when_brightness_<_(DISTANCE)` | hat | `ev3_whenBrightnessLessThan` |

### lego_boost

| You write | Kind | Scratch opcode |
|---|---|---|
| `lego_boost.seeing(COLOR)brick` | boolean | `boost_seeingColor` |
| `lego_boost.motor(MOTOR_REPORTER_ID)position` | reporter | `boost_getMotorPosition` |
| `lego_boost.tilt_angle(TILT_DIRECTION)` | reporter | `boost_getTiltAngle` |
| `when(COLOR)brick_seen` | hat | `boost_whenColor` |
| `turn_motor(MOTOR_ID)for(DURATION)seconds` | stack block | `boost_motorOnFor` |
| `turn_motor(MOTOR_ID)for(ROTATION)rotations` | stack block | `boost_motorOnForRotation` |
| `turn_motor(MOTOR_ID)on` | stack block | `boost_motorOn` |
| `turn_motor(MOTOR_ID)off` | stack block | `boost_motorOff` |
| `set_motor(MOTOR_ID)speed_to(POWER)percent` | stack block | `boost_setMotorPower` |
| `set_motor(MOTOR_ID)direction(MOTOR_DIRECTION)` | stack block | `boost_setMotorDirection` |
| `when_tilted(TILT_DIRECTION)` | hat | `boost_whenTilted` |
| `set_light_color_to(HUE)` | stack block | `boost_setLightHue` |

### wedo_2_0

| You write | Kind | Scratch opcode |
|---|---|---|
| `turn(MOTOR_ID)on_for(DURATION)seconds` | stack block | `wedo2_motorOnFor` |
| `turn(MOTOR_ID)on` | stack block | `wedo2_motorOn` |
| `turn(MOTOR_ID)off` | stack block | `wedo2_motorOff` |
| `set(MOTOR_ID)power_to(POWER)` | stack block | `wedo2_startMotorPower` |
| `set(MOTOR_ID)direction_to(MOTOR_DIRECTION)` | stack block | `wedo2_setMotorDirection` |
| `when_tilted(TILT_DIRECTION_ANY)` | hat | `wedo2_whenTilted` |
| `set_light_color_to(HUE)` | stack block | `wedo2_setLightHue` |
| `when_distance(OP)(REFERENCE)` | hat | `wedo2_whenDistance` |
| `wedo_2:0.distance` | reporter | `wedo2_getDistance` |
| `wedo_2:0.tilted(TILT_DIRECTION_ANY)` | boolean | `wedo2_isTilted` |
| `wedo_2:0.tilt_angle(TILT_DIRECTION)` | reporter | `wedo2_getTiltAngle` |

### Dropdown values `[ ]`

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

Special operators and structures: `if` / `else`, `repeat_until`, `wait_until`, `def`, the operators `+ - * / % == < > != <= >= and or not`, and `note()`.
<!-- BLOCKS:END -->

## 15. Known limits

The exact position of each script (scripts are re-arranged in columns), and block/variable IDs (they are regenerated deterministically).
