import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import Game from '../public/js/game.js';
import { HANDICAPS, chess960Fen, handicapFen } from '../public/js/rules.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, suggest } from '../public/js/cpu-player.js';
import LocalGameController, { loadSavedGame } from '../public/js/game-controller.js';
import definition from '../server/src/game-definition.js';

const players = (cpu = [false, false], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: level }));
const back = (game, seat) => game.startFen.split(' ')[0].split('/')[seat === 0 ? 7 : 0];
const castling = (game) => game.startFen.split(' ')[2];
const play = (game, ...moves) => moves.forEach(m => expect(game.applyCommand(game.current, { type: 'move', from: m.slice(0, 2), to: m.slice(2) }), m).toBe(true));

describe('駒落ちの最初の局面', () => {
    it.each([
        ['knight', 0, 'R1BQKBNR', 'KQkq'],
        ['knight', 1, 'r1bqkbnr', 'KQkq'],
        ['rook', 0, '1NBQKBNR', 'Kkq'],
        ['rook', 1, '1nbqkbnr', 'KQk'],
        ['queen', 0, 'RNB1KBNR', 'KQkq'],
        ['queen', 1, 'rnb1kbnr', 'KQkq']
    ])('%s（席%i）', (handicap, seat, rank, rights) => {
        const game = new Game(players(), { handicap, handicapSeat: seat });
        expect(back(game, seat)).toBe(rank);
        expect(castling(game)).toBe(rights);
        expect(game.current).toBe(0);
        expect(game.pos.chess960).toBe(false);
        expect(createGameView(game, 0)).toMatchObject({ handicap, handicapSeat: seat, startFen: game.startFen });
    });

    it('ルーク落ちでは、外した側へのキャスリングができない（反対側はできる）', () => {
        const game = new Game(players(), { handicap: 'rook', handicapSeat: 0 });
        play(game, 'd2d4', 'a7a6', 'd1d3', 'a6a5', 'c1d2', 'a5a4', 'b1c3', 'h7h6', 'e2e4', 'h6h5', 'f1e2', 'h5h4', 'g1f3', 'g7g6');
        const kingMoves = game.moves().filter(m => m.from === 'e1').map(m => m.to);
        expect(kingMoves).toContain('g1');
        expect(kingMoves).not.toContain('c1');
    });

    it('指定がなければ平手で、記録に項目を足さない', () => {
        const game = new Game(players(), { handicap: 'none' });
        expect(game.persist().options).toEqual({});
        expect(game.startFen).toBe(new Game(players()).startFen);
    });

    it('知らない手合や、席のない指定は断る', () => {
        expect(() => new Game(players(), { handicap: 'pawn', handicapSeat: 0 })).toThrow();
        expect(() => new Game(players(), { handicap: 'queen' })).toThrow();
    });

    it('チェス960 でも、どの並びからでも1つだけ外れ、キャスリングの権利がルークと合う', () => {
        for (let n = 0; n < 960; n += 7) {
            for (const id of Object.keys(HANDICAPS)) {
                const fen = handicapFen(chess960Fen(n), id, 1);
                const game = new Game(players(), { fen });
                expect(game.pos.toArray().filter(Boolean)).toHaveLength(31);
                expect(game.startFen.split(' ')[2]).toBe(id === 'rook' ? 'KQk' : 'KQkq');
            }
        }
        const game = new Game(players([true, true], 'easy'), { variant: 'chess960', startPos: 0, handicap: 'rook', handicapSeat: 0 });
        for (let i = 0; i < 10; i++) expect(runCpuStep(game)).toBe(true);
        expect(Game.replay(...Object.values(game.persist())).pos.fen()).toBe(game.pos.fen());
    });

    it('CPU どうしで終わりまで進み、記録から再現でき、ヒントが出る', () => {
        for (const handicap of Object.keys(HANDICAPS)) {
            const game = new Game(players([true, true], 'easy'), { handicap, handicapSeat: 1 });
            expect(suggest(createGameView(game, 0))).toBeTruthy();
            for (let i = 0; i < 1000 && !game.isOver(); i++) expect(runCpuStep(game)).toBe(true);
            expect(game.isOver(), handicap).toBe(true);
            expect(Game.replay(...Object.values(game.persist())).result).toEqual(game.result);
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

    it('続きからでも駒落ちのまま', () => {
        const controller = new LocalGameController({ players: players(), options: { handicap: 'queen', handicapSeat: 0 } });
        expect(controller.send({ type: 'move', from: 'e2', to: 'e4' })).toBe(true);
        controller.stop();
        const saved = loadSavedGame();
        expect(saved.options).toMatchObject({ handicap: 'queen', handicapSeat: 0 });
        expect(Game.replay(saved.players, saved.options, saved.commands).pos.fen()).toBe(controller.game.pos.fen());
    });

    it('部屋の設定は、知らない値を受け付けない', () => {
        const { settings } = definition;
        const set = settings.validate({ handicap: 'rook', giver: 'guest' }, settings.defaults());
        expect(set).toEqual({ clock: 'none', variant: 'standard', goal: 'standard', army: 'random', fog: 'off', drops: 'off', handicap: 'rook', giver: 'guest', level: 'normal' });
        expect(settings.validate({ handicap: 'king', giver: 'x' }, set)).toEqual(set);
        expect(settings.validate({ handicap: 'none' }, set).handicap).toBe('none');
    });

    it('部屋の駒を落とす側の色から駒が外れ、保存から戻せる', () => {
        for (const [giver, seat] of [['host', 0], ['guest', 1]]) {
            const game = definition.create({ players: players(), settings: { handicap: 'knight', giver }, now: 5 });
            expect(game.options).toEqual({ handicap: 'knight', handicapSeat: seat });
            expect(definition.restore(definition.persist(game)).startFen).toBe(game.startFen);
        }
        expect(definition.create({ players: players(), settings: {} }).options).toEqual({});
    });
});
