/** プラコト（打たずに押さえる） */
import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createBoard, startOf, target, applyStep, legalPlays, motherResult, winKind } from '../public/js/rules.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';

// mine・theirs：それぞれから見た { ポイント: 数 }
const board = (mine, theirs) => {
    const b = createBoard({}, true);
    for (const [i, n] of Object.entries(mine)) b[0][i] = n;
    for (const [i, n] of Object.entries(theirs)) b[1][i] = n;
    return b;
};

describe('プラコト', () => {
    it('全部を 24 に積んで始め、キューブはない', () => {
        const game = new Game([{ name: 'a' }, { name: 'b' }], { plakoto: true, seed: 1 });
        const view = createGameView(game, 0);
        expect(view.options.plakoto).toBe(true);
        expect(view.options.cube).toBe(false);
        expect(view.board).toHaveLength(3);
        expect(createBoard(startOf(false, true), true)[0][24]).toBe(15);
    });

    it('1個の駒は押さえて動けなくし、上の駒がいなくなると戻る', () => {
        const start = board({ 8: 2 }, { 20: 1 });   // 相手の 20 は自分の 5
        const { board: pinned, hit, pin } = applyStep(start, 0, 8, 3);
        expect(hit).toBe(false);
        expect(pin).toBe(true);
        expect(pinned[1][25]).toBe(0);
        expect(target(pinned, 1, 20, 1)).toBe(-1);
        expect(target(pinned, 0, 8, 3)).toBe(5);    // 押さえた側は重ねられる
        const { board: freed } = applyStep(pinned, 0, 5, 1);
        expect(target(freed, 1, 20, 1)).toBe(19);
    });

    it('2個の所と、自分が押さえられている所には入れない', () => {
        expect(target(board({ 8: 1 }, { 20: 2 }), 0, 8, 3)).toBe(-1);
        const start = board({ 5: 1, 8: 1 }, { 21: 2 });
        const { board: pinned } = applyStep(start, 1, 21, 1);   // 相手が自分の 5 を押さえる
        expect(target(pinned, 0, 8, 3)).toBe(-1);
        expect(target(pinned, 0, 5, 1)).toBe(-1);
    });

    it('元の駒を押さえたら2点。相手の 24 に駒があれば続き、両方なら引き分け', () => {
        const only = board({ 24: 1, 3: 2 }, {});
        only[2][24] = 1;
        expect(motherResult(only)).toBe(1);
        const waiting = board({ 24: 1 }, { 24: 3 });
        waiting[2][24] = 1;
        expect(motherResult(waiting)).toBeNull();
        const both = board({ 24: 1 }, { 24: 1 });
        both[2][24] = 1;
        both[2][1] = 2;
        expect(motherResult(both)).toBe('draw');
    });

    it('上がりの点は2点まで', () => {
        expect(winKind(board({ 0: 15 }, { 24: 15 }), 0)).toBe(2);
        expect(winKind(board({ 0: 15 }, { 0: 1 }), 0)).toBe(1);
        expect(legalPlays(createBoard(startOf(false, true), true), 0, [3, 3]).max).toBe(4);
    });

    it('CPU どうしで最後まで進み、記録から再現できる', () => {
        for (let seed = 1; seed <= 4; seed++) {
            const game = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { plakoto: true, seed, matchLength: 3 });
            for (let i = 0; i < 2000 && !game.isOver(); i++) expect(runCpuStep(game, game.actors()[0], PROFILES.normal)).toBe(true);
            expect(game.isOver()).toBe(true);
            const { players, options, commands } = game.persist();
            expect(Game.replay(players, options, commands).state.board).toEqual(game.state.board);
        }
    });

    it('部屋の設定は、後から選んだ遊び方だけになる', () => {
        const current = definition.settings.defaults();
        const nardi = definition.settings.validate({ nardi: true }, current);
        const next = definition.settings.validate({ plakoto: true }, nardi);
        expect([next.nardi, next.acey, next.plakoto]).toEqual([false, false, true]);
        const back = definition.settings.validate({ acey: true }, next);
        expect([back.nardi, back.acey, back.plakoto]).toEqual([false, true, false]);
    });
});
