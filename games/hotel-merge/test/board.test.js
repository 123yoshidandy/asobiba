import { test, expect } from 'vitest';
import { message, resultRows } from '../public/js/board.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

test('置ける土地がなく買うだけの番は、そう知らせる', () => {
    const view = { phase: 'buy', turn: 1, last: { seat: 0 } };
    expect(message({ view, can: true, sel: {} })).toContain('置ける土地がない');
    expect(message({ view: { ...view, last: { seat: 1 } }, can: true, sel: {} })).toContain('株を3枚まで');
});

test('結果の内訳を足すと、最後のお金になる', () => {
    const game = makeGame(3);
    for (let i = 0; i < 2000 && !game.isOver(); i++) runCpuStep(game, game.actors()[0], PROFILES.normal);
    expect(game.isOver()).toBe(true);
    const view = createGameView(game, 0);
    for (const p of view.players) expect(p.final.cash + p.final.bonus + p.final.stock).toBe(p.total);
    expect(resultRows(view)[0].detail).toContain('配当');
});
