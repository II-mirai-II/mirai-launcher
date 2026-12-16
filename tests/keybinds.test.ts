import { describe, expect, it } from 'vitest'
import { keyContext, normalizeKey, planKeybinds, readKeybinds } from '../src/shared/keybinds'

const rules = { guiOnly: ['key.trade_cycling.', 'key.jei.'], vehicleOnly: ['key.immersive_aircraft.'], shared: ['key.walljump.', 'key.jade.show_details'] }
const K = (k: string) => `key.keyboard.${k}`

describe('leitura das teclas', () => {
  it('lê só as linhas key_ e ignora o modificador vazio', () => {
    const opts = 'lang:pt_br\nkey_key.jump:key.keyboard.space\nkey_key.zoom:key.keyboard.c:NONE\nkey_Toggle Suit Flight:key.keyboard.v\nkey_key.x:key.keyboard.h:SHIFT\n'
    expect(readKeybinds(opts)).toEqual({
      'key.jump': K('space'),
      'key.zoom': K('c'),
      'Toggle Suit Flight': K('v'),
      'key.x': `${K('h')}:SHIFT`
    })
    expect(normalizeKey(' key.mouse.4:NONE ')).toBe('key.mouse.4')
  })

  it('contexto pela ação', () => {
    expect(keyContext('key.trade_cycling.cycle', rules)).toBe('gui')
    expect(keyContext('key.immersive_aircraft.boost', rules)).toBe('vehicle')
    expect(keyContext('key.jump', rules)).toBe('world')
  })
})

describe('mescla do mapa do pack com o do jogador', () => {
  it('jogador não mexeu (P = B): recebe o mapa novo', () => {
    const r = planKeybinds({ 'key.a': K('r') }, { 'key.a': K('j') }, { 'key.a': K('r') }, rules)
    expect(r).toEqual({ set: { 'key.a': K('j') }, kept: [], overridden: [], conflicts: [], unbound: [] })
  })

  it('jogador mexeu e o pack mudou a mesma ação: o mapa novo vence', () => {
    const r = planKeybinds({ 'key.a': K('u') }, { 'key.a': K('j') }, { 'key.a': K('r') }, rules)
    expect(r).toEqual({ set: { 'key.a': K('j') }, kept: [], overridden: ['key.a'], conflicts: [], unbound: [] })
  })

  it('jogador mexeu e o pack não mudou a ação: fica a do jogador', () => {
    const r = planKeybinds(
      { 'key.jump': K('c'), 'key.sneak': K('space'), 'key.zoom': K('z') },
      { 'key.jump': K('space'), 'key.sneak': K('left.shift'), 'key.zoom': K('c') },
      { 'key.jump': K('space'), 'key.sneak': K('left.shift'), 'key.zoom': K('c') },
      rules
    )
    expect(r).toEqual({ set: {}, kept: ['key.jump', 'key.sneak', 'key.zoom'], overridden: [], conflicts: [], unbound: [] })
  })

  it('tecla do jogador que bate com outra ação no mundo volta para a do pack', () => {
    // O jogador pôs o zoom no Z; o mapa novo põe o rolamento no Z.
    const r = planKeybinds(
      { 'key.zoom': K('z'), 'key.dodge': K('r') },
      { 'key.zoom': K('c'), 'key.dodge': K('z') },
      { 'key.zoom': K('c'), 'key.dodge': K('r') },
      rules
    )
    expect(r).toEqual({ set: { 'key.zoom': K('c'), 'key.dodge': K('z') }, kept: [], overridden: [], conflicts: ['key.zoom'], unbound: [] })
  })

  it('a mesma tecla em contextos diferentes (tela aberta × no mundo, veículo × a pé) não é conflito', () => {
    const r = planKeybinds(
      { 'key.trade_cycling.cycle': K('r'), 'key.immersive_aircraft.boost': K('space') },
      { 'key.trade_cycling.cycle': K('o'), 'key.immersive_aircraft.boost': K('b'), 'key.excavate': K('r'), 'key.jump': K('space') },
      { 'key.trade_cycling.cycle': K('o'), 'key.immersive_aircraft.boost': K('b') },
      rules
    )
    expect(r.kept).toEqual(['key.immersive_aircraft.boost', 'key.trade_cycling.cycle'])
    expect(r.conflicts).toEqual([])
    expect(r.set).toEqual({ 'key.excavate': K('r'), 'key.jump': K('space') })
  })

  it('a ação que voltou pode bater com outra do jogador: repete até não sobrar conflito', () => {
    // a (jogador: X) bate com b do pack (X); a volta para Y, que é a tecla que o jogador deu para c.
    const r = planKeybinds(
      { 'key.a': K('x'), 'key.b': K('q'), 'key.c': K('y') },
      { 'key.a': K('y'), 'key.b': K('x'), 'key.c': K('w') },
      { 'key.a': K('y'), 'key.b': K('q'), 'key.c': K('w') },
      rules
    )
    expect(r.set).toEqual({ 'key.b': K('x'), 'key.a': 'key.keyboard.unknown' })
    expect(r).toMatchObject({ kept: ['key.c'], conflicts: [], unbound: ['key.a'] })
  })

  it('o caso deste PC: o layout do jogador fica; só o que bate com o mapa ou o que o pack mudou volta ao pack', () => {
    const current = {
      'key.jump': K('c'), 'key.sneak': K('space'), 'key.sprint': K('left.shift'), 'key.hotbar.1': 'key.mouse.5',
      'justzoom.zoom': K('z'), 'key.dodge_roll': K('world.2'), 'key.push_to_talk': K('v'), 'key.pingwheel.ping_location': K('caps.lock'),
      'key.voice_chat': K('equal'), 'key.cataclysm.ability': K('v'), 'key.walljump.walljump': K('left.shift'), 'key.jade.show_details': K('left.shift')
    }
    // padrão do jogo e dos mods (o push-to-talk do Simple Voice Chat vem sem tecla; o menu de voz vem no V)
    const baseline = {
      'key.jump': K('space'), 'key.sneak': K('left.shift'), 'key.sprint': K('left.control'), 'key.hotbar.1': K('1'),
      'justzoom.zoom': K('c'), 'key.dodge_roll': K('z'), 'key.push_to_talk': 'key.keyboard.unknown', 'key.pingwheel.ping_location': 'key.mouse.5',
      'key.voice_chat': K('v'), 'key.cataclysm.ability': K('v'), 'key.walljump.walljump': K('left.shift'), 'key.jade.show_details': K('left.shift')
    }
    // o pack só tira o menu de voz do V, que é da habilidade do item
    const target = { ...baseline, 'key.voice_chat': K('o') }
    const r = planKeybinds(current, target, baseline, rules)
    expect(r.set).toEqual({ 'key.voice_chat': K('o'), 'key.push_to_talk': 'key.keyboard.unknown' })
    expect(r.kept).toEqual(['justzoom.zoom', 'key.dodge_roll', 'key.hotbar.1', 'key.jump', 'key.pingwheel.ping_location', 'key.sneak', 'key.sprint'])
    expect(r).toMatchObject({ overridden: ['key.voice_chat'], conflicts: ['key.push_to_talk'], unbound: [] })
  })

  it('teclas que dividem a tecla de propósito não contam como conflito', () => {
    const r = planKeybinds(
      { 'key.sprint': K('left.shift') },
      { 'key.sprint': K('left.control'), 'key.walljump.walljump': K('left.shift'), 'key.jade.show_details': K('left.shift') },
      { 'key.sprint': K('left.control') },
      rules
    )
    expect(r.kept).toEqual(['key.sprint'])
  })

  it('ação sem tecla não conta como conflito; primeira vez sem registro recebe o mapa', () => {
    const r = planKeybinds(
      { 'key.a': 'key.keyboard.unknown', 'key.b': 'key.keyboard.unknown', 'key.c': K('p') },
      { 'key.a': 'key.keyboard.unknown', 'key.b': K('k'), 'key.c': K('p') },
      {},
      rules
    )
    expect(r).toEqual({ set: { 'key.b': K('k') }, kept: [], overridden: [], conflicts: [], unbound: [] })
  })

  it('jogador já na tecla nova: nada a gravar', () => {
    const r = planKeybinds({ 'key.a': `${K('j')}:NONE` }, { 'key.a': K('j') }, { 'key.a': K('r') }, rules)
    expect(r).toEqual({ set: {}, kept: [], overridden: [], conflicts: [], unbound: [] })
  })
})
