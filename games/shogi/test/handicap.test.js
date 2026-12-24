import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import Game from '../public/js/game.js';
import { HANDICAPS, sqOf, KY, KE, KA, HI, OU } from '../public/js/rules.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, suggest } from '../public/js/cpu-player.js';
import LocalGameController, { loadSavedGame } from '../public/js/game-controller.js';
import definition from '../server/src/game-definition.js';
import { players, move } from './helpers.js';

const REMOVED = {
    lance: [[1, 1, KY]],
    bishop: [[2, 2, KA]],
    rook: [[8, 2, HI]],
    two: [[8, 2, HI], [2, 2, KA]],
    four: [[8, 2, HI], [2, 2, KA], [1, 1, KY], [9, 1, KY]],
    six: [[8, 2, HI], [2, 2, KA], [1, 1, KY], [9, 1, KY], [2, 1, KE], [8, 1, KE]]
};
const even = new Game(players(), {}).pos.board;

describe('駒落ちの最初の局面', () => {
    it('手合は6つ', () => expect(Object.keys(HANDICAPS)).toEqual(Object.keys(REMOVED)));

    for (const [id, removed] of Object.entries(REMOVED)) {
        for (const upper of [0, 1]) {
            it(`${HANDICAPS[id].label}（上手は席${upper}）`, () => {
                const game = new Game(players(), { handicap: id, upper });
                const squares = removed.map(([file, rank]) => (upper === 1 ? sqOf(file, rank) : 80 - sqOf(file, rank)));
                even.forEach((piece, sq) => expect(game.pos.board[sq]).toBe(squares.includes(sq) ? 0 : piece));
                removed.forEach(([, , type], i) => expect(even[squares[i]]).toBe(upper * 16 + type));
                expect(game.pos.board.filter(p => (p & 15) === OU)).toHaveLength(2);
                expect(game.current).toBe(upper);
                expect(game.legalMoves().length).toBeGreaterThan(0);
            });
        }
    }

    it('指定がなければ平手で、記録に項目を足さない', () => {
        const game = new Game(players(), { handicap: 'none' });
        expect(game.current).toBe(0);
        expect(game.persist().options).toEqual({});
        expect(game.pos.board).toEqual(even);
    });

    it('知らない手合や、上手の席のない指定は断る', () => {
        expect(() => new Game(players(), { handicap: 'eight', upper: 1 })).toThrow();
        expect(() => new Game(players(), { handicap: 'rook' })).toThrow();
    });

    it('上手から指し、棋譜の印と呼び名は上手が △', () => {
        const game = new Game(players([false, false]), { handicap: 'bishop', upper: 0 });
        expect(game.applyCommand(1, move(sqOf(3, 3), sqOf(3, 4)))).toBe(false);
        expect(game.applyCommand(0, move(sqOf(7, 7), sqOf(7, 6)))).toBe(true);
        expect(game.logs[0]).toBe('△７六歩');
        game.applyCommand(1, { type: 'resign' });
        expect(game.events.at(-1).text).toBe('下手の投了。まで1手で上手の勝ち');
        expect(createGameView(game, 0)).toMatchObject({ handicap: 'bishop', upper: 0 });
    });

    it('記録から同じ局面を再現する', () => {
        const game = new Game(players([true, true], 'easy'), { handicap: 'six', upper: 1 });
        for (let i = 0; i < 20; i++) runCpuStep(game);
        const again = Game.replay(...Object.values(game.persist()));
        expect(again.pos.toSfen()).toBe(game.pos.toSfen());
        expect(again.logs).toEqual(game.logs);
        expect(suggest(again, again.current)).toBeTruthy();
    });

    it('CPU どうしで終わりまで進む', () => {
        for (const id of Object.keys(HANDICAPS)) {
            // 下手（席0）は ふつう、上手（席1）は やさしい。棋力に差を付けて、終わらない長い将棋を避ける
            const seats = players([true, true]);
            seats[1].cpuLevel = 'easy';
            const game = new Game(seats, { handicap: id, upper: 1 });
            for (let i = 0; i < 600 && !game.isOver(); i++) expect(runCpuStep(game)).toBe(true);
            expect(game.isOver(), id).toBe(true);
        }
    }, 60000);
});

describe('駒落ちの保存とオンライン', () => {
    beforeEach(() => {
        const store = new Map();
        globalThis.localStorage = {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k)
        };
    });
    afterEach(() => {
        vi.useRealTimers();
        delete globalThis.localStorage;
    });

    it('CPU が上手なら先に指し、続きからでも駒落ちのまま', () => {
        vi.useFakeTimers();
        const controller = new LocalGameController({ players: players([false, true], 'easy'), options: { handicap: 'two', upper: 1 } });
        controller.scheduleCpu();
        vi.advanceTimersByTime(10000);
        expect(controller.game.commands.map(c => c.playerId)).toEqual([1]);
        controller.stop();
        const saved = loadSavedGame();
        expect(saved.options).toMatchObject({ handicap: 'two', upper: 1 });
        expect(Game.replay(saved.players, saved.options, saved.commands).pos.toSfen()).toBe(controller.game.pos.toSfen());
    });

    it('部屋の設定は、知らない値を受け付けない', () => {
        const { settings } = definition;
        const set = settings.validate({ handicap: 'rook', giver: 'guest' }, settings.defaults());
        expect(set).toEqual({ clock: 'none', handicap: 'rook', giver: 'guest', layout: 'standard', kind: 'standard', level: 'normal' });
        expect(settings.validate({ handicap: 'king', giver: 'x' }, set)).toEqual(set);
        expect(settings.validate({ handicap: 'none' }, set).handicap).toBe('none');
    });

    it('部屋の駒を落とす側が上手になり、保存から戻せる', () => {
        for (const [giver, upper] of [['host', 0], ['guest', 1]]) {
            const game = definition.create({ players: players([false, false]), settings: { handicap: 'lance', giver }, now: 5 });
            expect(game.current).toBe(upper);
            expect(definition.restore(definition.persist(game)).pos.toSfen()).toBe(game.pos.toSfen());
        }
        expect(definition.create({ players: players([false, false]), settings: {} }).options).toEqual({});
    });
});
