import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import Game from '../public/js/game.js';
import { Position, randomSetup, moveTo, isDrop, KY, KE, GI, KI, OU, FU } from '../public/js/rules.js';
import { createGameView } from '../public/js/game-view.js';
import LocalGameController, { loadSavedGame } from '../public/js/game-controller.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';
import { players } from './helpers.js';

const random = (layoutSeed, extra = {}) => new Game(players(), { layout: 'random', layoutSeed, ...extra });
const SEEDS = Array.from({ length: 300 }, (_, i) => i * 7919 + 1);

describe('ランダムな初期配置', () => {
    it('駒の枚数は同じで、点対称。歩は動かない', () => {
        const standard = Position.initial().board;
        for (const seed of SEEDS) {
            const { board } = random(seed).pos;
            expect([...board].sort()).toEqual([...standard].sort());
            board.forEach((p, sq) => {
                const mirrored = board[80 - sq];
                expect(Boolean(mirrored)).toBe(Boolean(p));
                if (p) expect(mirrored).toBe(p ^ 16);
                if ((standard[sq] & 15) === FU) expect(p).toBe(standard[sq]);
            });
        }
    });

    it('玉は3〜7筋で、角と飛の位置は入れ替わることがある', () => {
        const setups = SEEDS.map(randomSetup);
        for (const { back } of setups) {
            expect([...back].sort()).toEqual([KY, KY, KE, KE, GI, GI, KI, KI, OU].sort());
            expect(back.indexOf(OU)).toBeGreaterThanOrEqual(2);
            expect(back.indexOf(OU)).toBeLessThanOrEqual(6);
        }
        expect(new Set(setups.map(s => s.swapped)).size).toBe(2);
        expect(new Set(setups.map(s => s.back.join())).size).toBeGreaterThan(200);
    });

    // 最初の手（先手・後手・先手）で、王手のかからないうちに詰みが出る配置はない
    it('3手以内に詰みがない', () => {
        for (const seed of SEEDS.slice(0, 40)) {
            const pos = random(seed).pos;
            for (const a of pos.legalMoves()) {
                pos.make(a);
                expect(pos.inCheck()).toBe(false);
                for (const b of pos.legalMoves()) {
                    expect(!isDrop(b) && pos.board[moveTo(b)] !== 0).toBe(false);   // 2手目は何も取れない
                    pos.make(b);
                    for (const c of pos.legalMoves()) {
                        pos.make(c);
                        const mate = pos.inCheck() && !pos.hasLegalMove();
                        pos.unmake(c);
                        expect(mate).toBe(false);
                    }
                    pos.unmake(b);
                }
                pos.unmake(a);
            }
        }
    }, 60000);

    it('同じ seed は同じ配置で、記録から再現できる', () => {
        const game = random(12345);
        const cpu = new Game(players([true, true], 'easy'), { layout: 'random', layoutSeed: 12345 });
        for (let i = 0; i < 6; i++) expect(runCpuStep(cpu)).toBe(true);
        const { players: saved, options, commands } = cpu.persist();
        expect(options).toMatchObject({ layout: 'random', layoutSeed: 12345 });
        const again = Game.replay(saved, options, commands);
        expect(again.pos.toSfen()).toBe(cpu.pos.toSfen());
        expect(game.pos.toSfen()).toBe(random(12345).pos.toSfen());
        expect(createGameView(cpu, 0).layoutSeed).toBe(12345);
    });

    it('指定がない古い記録は通常の配置。駒落ちと併用や、おかしい seed は断る', () => {
        const old = Game.replay(players(), {}, []);
        expect(old.pos.toSfen()).toBe(Position.initial().toSfen());
        expect(createGameView(old, 0).layoutSeed).toBe(null);
        expect(() => random(1, { handicap: 'rook', upper: 1 })).toThrow();
        expect(() => random(-1)).toThrow();
        expect(() => new Game(players(), { layout: 'random' })).toThrow();
    });

    describe('保存と「続きから」', () => {
        let store;
        beforeEach(() => {
            store = new Map();
            vi.stubGlobal('localStorage', { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) });
        });
        afterEach(() => vi.unstubAllGlobals());

        it('同じ配置で再開する', () => {
            const first = new LocalGameController({ players: players([false, false]), options: { layout: 'random', layoutSeed: 99 } });
            first.stop();
            const again = new LocalGameController(loadSavedGame());
            expect(again.game.pos.toSfen()).toBe(random(99).pos.toSfen());
            again.stop();
        });
    });

    describe('オンラインの部屋', () => {
        const room = (settings) => definition.create({ players: players([false, false]).map(p => ({ name: p.name, isCPU: false })), settings, now: 0 });

        it('設定を検証する', () => {
            const { defaults, validate } = definition.settings;
            expect(defaults().layout).toBe('standard');
            expect(validate({ layout: 'random' }, defaults()).layout).toBe('random');
            expect(validate({ layout: 'x' }, { layout: 'random' }).layout).toBe('random');
            expect(validate({}, undefined).layout).toBe('standard');
        });

        it('ランダムなら seed を決めて記録に残し、復元しても同じ配置。駒落ちなら使わない', () => {
            const game = room({ layout: 'random', handicap: 'none' });
            expect(game.options.layoutSeed).toEqual(expect.any(Number));
            expect(definition.restore(definition.persist(game)).pos.toSfen()).toBe(game.pos.toSfen());
            expect(room({ layout: 'random', handicap: 'rook', giver: 'host' }).layoutSeed).toBe(null);
            expect(room({}).pos.toSfen()).toBe(Position.initial().toSfen());
        });
    });
});
