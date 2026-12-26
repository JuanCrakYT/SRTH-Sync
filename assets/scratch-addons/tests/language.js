'use strict';
const assert = require('assert');
const { compileTarget } = require('../src/core/compiler');
const { decompile } = require('../src/core/decompiler');
const { canonical } = require('../src/core/canonical');

const base = { name: 'S', isStage: false, autoDeclare: false,
  vars: { x: { id: 'vx' }, 'mi variable': { id: 'vm' }, add_to_chesse: { id: 'a' }, in_kitchen: { id: 'b' }, have_chesse: { id: 'c' } },
  lists: { kitchen: { id: 'lk' } }, broadcasts: { msg1: 'bm' } };
const comp = (src, o) => compileTarget(src, Object.assign({}, base, o));
let n = 0;
const ok = (name, src, expectOps) => {
  const r = comp(src);
  assert.deepStrictEqual(r.errors, [], `${name}: ${JSON.stringify(r.errors)}`);
  const ops = Object.values(r.blocks).map(b => b.opcode);
  for (const o of expectOps || []) assert(ops.includes(o), `${name}: missing ${o}`);
  // round trip text -> blocks -> text -> blocks
  const t2 = decompile(r.blocks, { comments: r.comments }).text;
  const r2 = comp(t2);
  assert.deepStrictEqual(r2.errors, [], `${name} (re-compilado): ${JSON.stringify(r2.errors)}\n${t2}`);
  assert.deepStrictEqual(canonical(r.blocks, r.comments), canonical(r2.blocks, r2.comments), `${name}: canonical form differs\n${t2}`);
  n++;
};
const bad = (name, src, re) => {
  const r = comp(src);
  assert(r.errors.length > 0, `${name}: should have failed`);
  assert(re.test(r.errors[0].msg), `${name}: unexpected message: ${r.errors[0].msg}`);
  n++;
};

// ejemplos del usuario
ok('ejemplo-def', `def funtion(a: str, b: str, c: boolean):
    if funtion.c == true:
        add(join(funtion.a)(funtion.b))_to_[kitchen]

funtion("chesse", var.add_to_chesse, ((var.in_kitchen == 1) and (var.have_chesse == "yes")))
`, ['procedures_definition', 'procedures_call', 'data_addtolist', 'operator_join', 'operator_and']);
ok('ejemplo-flag', `when_green_flag_clicked
    go_to_x(0)y(0)
    forever
        move(var."mi variable")steps
        change["mi variable"]by(1)

when[space]key_pressed
    go_to_x(0)y(0)
    set["mi variable"]to(0)
`, ['event_whenflagclicked', 'control_forever', 'event_whenkeypressed']);

// one pass per category
ok('motion', `when_green_flag_clicked
    move(10)steps
    turn_right(15)degrees
    turn_left(15)degrees
    go_to(random_position)
    go_to(mouse_pointer)
    go_to("Sprite2")
    go_to_x(1)y(2)
    glide(1)secs_to(random_position)
    glide(1)secs_to_x(5)y(6)
    point_in_direction(90)
    point_towards(mouse_pointer)
    change_x_by(1)
    set_x_to(1)
    change_y_by(1)
    set_y_to(1)
    if_on_edge_bounce
    set_rotation_style[left-right]
    set_rotation_style[dont_rotate]
    set_rotation_style[all_around]
    set["mi variable"]to(motion.x_position + motion.y_position * motion.direction)
`, ['motion_goto', 'motion_glidesecstoxy', 'motion_setrotationstyle', 'motion_xposition']);
ok('looks', `when_green_flag_clicked
    say("Hola")for(2)seconds
    say("Hola")
    think("hm")for(2)seconds
    think("hm")
    switch_costume_to(costume1)
    next_costume
    switch_backdrop_to(backdrop1)
    next_backdrop
    change_size_by(10)
    set_size_to(100)percent
    change[color]effect_by(25)
    set[fisheye]effect_to(0)
    clear_graphic_effects
    show
    hide
    go_to[front]layer
    go[backward](2)layers
    set["mi variable"]to(looks.costume[number])
    set["mi variable"]to(looks.backdrop[name])
    set["mi variable"]to(looks.size)
`, ['looks_goforwardbackwardlayers', 'looks_costumenumbername', 'looks_seteffectto']);
ok('sound', `when_green_flag_clicked
    play_sound(pop)until_done
    play_sound(pop)
    stop_all_sounds
    change[pitch]effect_by(10)
    set[pan_left/right]effect_to(0)
    clear_sound_effects
    change_volume_by(-10)
    set_volume_to(100)percent
    set["mi variable"]to(sound.volume)
`, ['sound_changeeffectby', 'sound_seteffectto', 'sound_volume']);
ok('events', `when_green_flag_clicked
    broadcast(msg1)
    broadcast(msg1)_and_wait
    broadcast(join("a")("b"))

when[a]key_pressed
    pass

when_this_sprite_clicked
    pass

when_backdrop_switches_to[backdrop1]
    pass

when[loudness]_>_(10)
    pass

when[timer]_>_(var.x)
    pass

when_i_receive[msg1]
    pass
`, ['event_whenbroadcastreceived', 'event_whengreaterthan', 'event_broadcastandwait']);
ok('control', `when_green_flag_clicked
    wait(1)seconds
    repeat(10):
        move(1)steps
    if var.x > 1 then
        say("a")
    if var.x > 1:
        say("a")
    else:
        say("b")
    wait_until var.x == 3
    repeat_until sensing.mouse_down:
        pass
    create_clone_of[myself]
    create_clone_of["Sprite2"]
    stop[other_scripts_in_sprite]
    forever:
        stop[this_script]

when_i_start_as_a_clone
    delete_this_clone
`, ['control_if_else', 'control_repeat_until', 'control_start_as_clone', 'control_delete_this_clone']);
ok('sensing', `when_green_flag_clicked
    if sensing.touching[mouse-pointer]:
        pass
    if sensing.touching[edge]:
        pass
    if sensing.touching_color(#ff0000):
        pass
    if sensing.color(#ff0000)is_touching(#00ff00):
        pass
    set["mi variable"]to(sensing.distance_to[mouse-pointer])
    ask("name?")and_wait
    set["mi variable"]to(sensing.answer)
    if sensing.key[space]pressed:
        pass
    if sensing.key[up_arrow]pressed or sensing.mouse_down:
        pass
    set["mi variable"]to(sensing.mouse_x + sensing.mouse_y)
    set_drag_mode[draggable]
    set["mi variable"]to(sensing.loudness + sensing.timer)
    reset_timer
    set["mi variable"]to(sensing.[backdrop_#]_of_[Stage])
    set["mi variable"]to(sensing.["x_position"]_of_["Sprite2"])
    set["mi variable"]to(sensing.current[day_of_week])
    set["mi variable"]to(sensing.days_since_2000)
    if sensing.online:
        pass
    set["mi variable"]to(sensing.username)
`, ['sensing_of', 'sensing_current', 'sensing_online', 'sensing_coloristouchingcolor']);
ok('operators', `when_green_flag_clicked
    set["mi variable"]to(operators.pick_random(1)_to_(10))
    set["mi variable"]to(join("a")("b"))
    set["mi variable"]to(letter(1)_of_("abc"))
    set["mi variable"]to(length_of("abc"))
    if operators.("abc")_contains_("a"):
        pass
    set["mi variable"]to([abs]of(-5))
    set["mi variable"]to([sqrt]of(9) + [e]of(1) + [10]of(2) + [ln]of(3))
    set["mi variable"]to(((1 + 2) * 3 - 4 / 5) % 6)
    set["mi variable"]to(1 - (2 - 3))
    set["mi variable"]to(round(1.5))
    if not (var.x < 3) and (var.x > 1 or var.x == 2):
        pass
    if var.x != 3:
        pass
    if var.x <= 3:
        pass
`, ['operator_mathop', 'operator_round', 'operator_mod', 'operator_contains']);
ok('variables-listas', `when_green_flag_clicked
    set["mi variable"]to(0)
    change["mi variable"]by(1)
    show_variable["mi variable"]
    hide_variable["mi variable"]
    add("x")_to_[kitchen]
    delete(1)_of_[kitchen]
    delete_all_of[kitchen]
    insert("x")_at_(1)_of_[kitchen]
    replace_item(1)_of_[kitchen]_with_("y")
    set["mi variable"]to(list.item(1)_of_[kitchen])
    set["mi variable"]to(list.item_#_of_("x")_in_[kitchen])
    set["mi variable"]to(list.length_of_[kitchen])
    if list.[kitchen]_contains("x"):
        pass
    show_list[kitchen]
    hide_list[kitchen]
    set["mi variable"]to(list.kitchen)
    set["mi variable"]to(var.x)
`, ['data_itemnumoflist', 'data_listcontainsitem', 'data_listcontents', 'data_variable']);
ok('pen', `when_green_flag_clicked
    erase_all
    stamp
    pen_down
    pen_up
    set_pen_color_to(#ff0000)
    change_pen[color]by(10)
    set_pen[transparency]to(50)
    change_pen_size_by(1)
    set_pen_size_to(5)
`, ['pen_clear', 'pen_setPenColorParamTo']);
ok('prefijos', `when_green_flag_clicked
    mot.move(10)steps
    looks.say("hi")
    con.wait(1)seconds
    looks.change[color]effect_by(1)
    sound.change[pitch]effect_by(1)
    set["mi variable"]to(mot.x_position + sen.mouse_x + variables.x)
    set["mi variable"]to(ope.round(1.5))
`, ['sound_changeeffectby', 'looks_changeeffectby']);
ok('typos del spec', `when_i_recive[msg1]
    clear_grpahic_effects
    detele_this_clone
`, ['event_whenbroadcastreceived', 'looks_cleargraphiceffects']);
ok('block-style-functions', `@warp
def "go to:"(a: str)(b: str)costume(c: str = "x"):
    move(arg.a)steps

def "Mi funcion - x"(flag: boolean):
    if arg.flag:
        say(arg.flag)

"go to:"(1)(2)costume("z")
"Mi funcion - x"(var.x > 1)
`, ['procedures_call']);
ok('suelto', `move(10)steps
turn_right(15)degrees

operators.pick_random(1)_to_(10)
`, ['motion_movesteps']);
ok('comentarios', `# comentario
when_green_flag_clicked  // otro
    say("# not a comment")  # yes
    set["mi variable"]to("a // b")
`);

ok('comentarios2', `# loose arriba
when_green_flag_clicked  # header\\nsecond line
    switch_costume_to("none")  # cambiar a none\\n- evita verse
    # nota dentro
    # two lines
    if true:  # cond
        move(10)steps
    else:
        move(-10)steps
    forever:
        wait(1)seconds  # espera
`, ['procedures_call']);
{
  const r = comp('when_green_flag_clicked\n    # hola\\nmundo\n    move(1)steps  # m');
  const cs = Object.values(r.comments);
  assert(cs.some(c => c.text === 'hola\nmundo') && cs.some(c => c.text === 'm'), 'comentarios: textos');
  assert(Object.values(r.blocks).some(b => b.opcode === 'procedures_call' && b.mutation.proccode === 'note'), 'note');
}

// errores
bad('cap-forever', `when_green_flag_clicked\n    forever\n        pass\n    say("x")\n`.replace('forever\n        pass', 'forever:\n        say("a")'), /ends the script/);
bad('cap-stop', `when_green_flag_clicked\n    stop[all]\n    say("x")\n`, /ends the script/);
bad('cap-delete', `when_i_start_as_a_clone\n    delete_this_clone\n    say("x")\n`, /ends the script/);
bad('undeclared-var', `when_green_flag_clicked\n    set[nope]to(1)\n`, /not declared/);
bad('unknown-block', `when_green_flag_clicked\n    fly(3)times\n`, /Unrecognized block/);
bad('invalid-enum', `when_green_flag_clicked\n    set_rotation_style[xx]\n`, /Invalid/);
bad('nested-hat', `when_green_flag_clicked\n    when_green_flag_clicked\n`, /only be at the start/);
bad('arg-outside', `when_green_flag_clicked\n    say(arg.z)\n`, /outside a function/);
bad('open-string', `when_green_flag_clicked\n    say("hello)\n`, /Unterminated string/);
bad('stray-else', `when_green_flag_clicked\n    else:\n        pass\n`.replace('else:\n        pass', 'else:'), /else/);
bad('function-arity', `def f(a: str):\n    pass\n\nf(1, 2)\n`, /Unrecognized block|expects/);
// el stop "other_scripts" NO cierra
ok('stop-other', `when_green_flag_clicked\n    stop[other_scripts_in_sprite]\n    say("x")\n`);
// --- extensiones ---
ok('ext-music', `when_green_flag_clicked\n    play_drum("(1) Snare Drum")for(0.25)beats\n    set_instrument_to("(1) Piano")\n`, ['music_playDrumForBeats', 'music_setInstrument']);
ok('ext-prefijo', `when_green_flag_clicked\n    music.play_drum("(1) Snare Drum")for(0.25)beats\n    mus.play_drum("(2) Bass Drum")for(1)beats\n`, ['music_playDrumForBeats']);
ok('ext-pen', `when_green_flag_clicked\n    pen_down\n    erase_all\n    stamp\n    pen_up\n`, ['pen_penDown', 'pen_clear', 'pen_stamp', 'pen_penUp']);
bad('ext-invalid-option', `when_green_flag_clicked\n    play_drum("(99) Nothing")for(1)beats\n`, /Snare Drum|Options|Invalid/i);
ok('debugger-blocks', `when_green_flag_clicked\n    log("hello")\n    warn("x")\n    start_timer("t")\n    stop_timer("t")\n`);
// --- unofficial blocks ---
{
  const f = comp(`when_green_flag_clicked\n    fly(3)times\n`, { unofficial: true });
  assert.deepStrictEqual(f.errors, [], 'unofficial must accept unknown blocks'); n++;
}
// statements that continue on following lines while ( or [ is open
{
  const multi = 'when_green_flag_clicked\n    set[x]to(\n        list.item(1)_of_[kitchen]\n    )\n    set[x]to(("a b" +\n        3) * (2))\n';
  const single = 'when_green_flag_clicked\n    set[x]to(list.item(1)_of_[kitchen])\n    set[x]to(("a b" + 3) * (2))\n';
  const a = comp(multi), b = comp(single);
  assert.deepStrictEqual(a.errors, [], JSON.stringify(a.errors));
  assert.deepStrictEqual(canonical(a.blocks, a.comments), canonical(b.blocks, b.comments), 'multi-line == single-line');
  assert.strictEqual(a.lineOps[3], a.lineOps[2], 'continuation lines keep the statement colour');
  bad('unclosed bracket reports its own line', 'when_green_flag_clicked\n    set[x]to(1\n', /./);
  assert.strictEqual(comp('when_green_flag_clicked\n    set[x]to(1\n').errors[0].line, 2);
  n++;
}

console.log(`${n} language tests OK`);
