import { test, expect } from 'vitest';
import Game, { ROUNDS } from '../public/js/game.js';
import { SPECIES, refusal, showOf } from '../public/js/fish.js';
import { createGameView } from '../public/js/game-view.js';
import { makeGame } from './helpers.js';

const id = (name) => SPECIES.findIndex(s => s.name === name);
const tank = (...names) => ({ size: 8, widened: true, fish: names.map(id) });

test('一緒に入れられない組と、水の量', () => {
    expect(refusal(tank('メダカ'), id('クマノミ'))).toMatch('川');
    expect(refusal(tank('クラゲ'), id('クマノミ'))).toMatch('クラゲ');
    expect(refusal(tank('クマノミ'), id('ウツボ'))).toMatch('肉食');
    expect(refusal(tank('ウツボ'), id('サメ'))).toBeNull();
    expect(refusal(tank('サメ', 'ウツボ'), id('ナンヨウハギ'))).toMatch('水');
});

test('人気の高い魚から食べ、食べられない魚は数えない。群れは+3', () => {
    expect(showOf([tank('メダカ', 'メダカ', 'メダカ')], 3, 'salt').appeal).toBe(6);
    const short = showOf([tank('ニシキゴイ', 'メダカ')], 2, 'salt');
    expect([short.appeal, short.hungry.length]).toEqual([5, 1]);
});

test('2回行動すると次の人へ。断った操作は状態を変えない', () => {
    const game = makeGame(2, 2);
    const seat = game.turn;
    expect(game.applyCommand(seat, { type: 'release', tank: 0, index: 0 })).toBe(false);
    expect(game.left).toBe(2);
    game.applyCommand(seat, { type: 'poster' });
    game.applyCommand(seat, { type: 'poster' });
    expect(game.turn).toBe(1 - seat);
});

test('1人でも8回の営業で終わる', () => {
    const game = new Game([{ name: 'a' }], { seed: 4 });
    for (let i = 0; i < ROUNDS * 2; i++) expect(game.applyCommand(0, { type: 'poster' })).toBe(true);
    expect(game.isOver()).toBe(true);
    expect(game.winners).toEqual([]);
});

test('ビューに、山札・シード・先の流行は入らない', () => {
    const view = createGameView(makeGame(3, 3), 0);
    expect(view.deck).toBeUndefined();
    expect(view.themes).toBeUndefined();
    expect(JSON.stringify(view)).not.toContain('seed');
});
