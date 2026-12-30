import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { chooseCommand, runCpuStep, simplestCommand, atLeast, probability, normalizeLevel } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { STAR } from '../public/js/bids.js';
import { kindWeights } from '../public/js/search.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { newGame, setDice } from './helpers.js';

describe('CPU', () => {
    it('二項分布の確率', () => {
        expect(atLeast(3, 0.5, 0)).toBe(1);
        expect(atLeast(3, 0.5, 4)).toBe(0);
        expect(atLeast(3, 0.5, 3)).toBeCloseTo(0.125);
        expect(atLeast(2, 1 / 3, 1)).toBeCloseTo(5 / 9);
    });

    it('宣言が当たる確率：自分のダイスと見えているダイスは確か、カップの中は 1/3（星は 1/6）', () => {
        const game = newGame(2, 1);
        setDice(game, 0, [3, 3, STAR, 1, 2]);
        const view = createGameView(game, 0);
        expect(probability(view, { qty: 3, face: 3 })).toBe(1);
        expect(probability(view, { qty: 4, face: 3 })).toBeCloseTo(atLeast(5, 1 / 3, 1));
        expect(probability(view, { qty: 2, face: STAR })).toBeCloseTo(atLeast(5, 1 / 6, 1));
    });

    it('CPU どうしの試合が、人数（2〜6）・強さ・設定・シードを変えても止まらずに終わる', () => {
        for (const n of [2, 3, 4, 5, 6]) {
            for (const levels of [Array(n).fill('normal'), Array(n).fill('easy'), Array.from({ length: n }, (_, i) => ['easy', 'normal'][i % 2])]) {
                for (const lossOne of [false, true]) {
                    const r = runMatches({ games: 5, levels, seedBase: n * 100, lossOne });
                    expect(r.stuck).toBe(0);
                    expect(r.finished).toBe(5);
                }
            }
        }
    });

    // つよいは試し打ちで時間がかかるので、1局ずつ確かめる
    it.each([2, 3, 4, 5, 6])('つよいを含む%i人戦が止まらずに終わる', (n) => {
        for (const levels of [Array(n).fill('strong'), Array.from({ length: n }, (_, i) => ['strong', 'easy', 'normal'][i % 3])]) {
            const r = runMatches({ games: 1, levels, seedBase: n * 100, lossOne: n % 2 === 0 });
            expect(r.stuck).toBe(0);
        }
    });

    it('相手の疑いやすさ：見る前はふだんの打ち方、当たりそうな宣言を何度も疑う相手は疑いやすいと見る', () => {
        expect(kindWeights([])[0]).toBeCloseTo(0.8);
        expect(kindWeights([[0.6, true], [0.55, true], [0.6, true]])[0]).toBeLessThan(0.1);
        expect(kindWeights([[0.6, false], [0.55, false], [0.6, false]])[0]).toBeGreaterThan(0.9);
    });

    it('相手の疑い方の記録は、伏せたダイスによらない', () => {
        const run = (hidden) => {
            const game = newGame(2, 1);
            game.turn = 0;
            setDice(game, 0, hidden);
            game.applyCommand(0, { type: 'bid', qty: 3, face: 3 });
            game.applyCommand(1, { type: 'challenge' });
            return game.reads;
        };
        expect(run([3, 3, 3, 3, 3])).toEqual(run([1, 1, 1, 1, 1]));
    });

    it('normalizeLevel：古い名前を3つへ読み替える', () => {
        for (const [id, want] of [['easy', 'easy'], ['practice', 'easy'], ['novice', 'easy'], ['見習い', 'easy'], ['normal', 'normal'], ['strong', 'strong'], ['hard', 'strong'], ['expert', 'strong'], ['master', 'strong'], [undefined, 'normal'], ['x', 'normal']]) {
            expect(normalizeLevel(id)).toBe(want);
        }
    });

    it('やさしい < ふつう（2人・4人。席を回して勝率を比べる）', () => {
        const two = runMatches({ games: 100, levels: ['normal', 'easy'], seedBase: 7 });
        expect(two.byLevel.normal / two.finished).toBeGreaterThan(0.9);
        const four = runMatches({ games: 80, levels: ['normal', 'easy', 'easy', 'easy'], seedBase: 7 });
        expect(four.byLevel.normal / four.finished).toBeGreaterThan(0.9);
    });

    it('ふつう < つよい（2人戦。公平なら 50%）', () => {
        const r = runMatches({ games: 24, levels: ['strong', 'normal'], seedBase: 77 });
        expect(r.byLevel.strong / r.finished).toBeGreaterThan(0.55);
    });

    it('人がみな脱落したあとのつよいは、試し打ちをせずに決める', () => {
        const game = newGame(3, 3);
        game.players.forEach((p, i) => { p.isCPU = i > 0; });
        game.players[0].dice = [];
        game.turn = 1;
        game.bid = { qty: 10, face: 2, seat: 2 };
        expect(chooseCommand(game, 1, 'strong')).toEqual({ type: 'challenge' });
    });

    it('CPU の手は、そのままゲームに受け付けられる', () => {
        let rerolls = 0;
        for (const seed of [1, 2, 3]) {
            const game = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true, cpuLevel: 'easy' }, { name: 'c', isCPU: true }], { seed });
            let steps = 0;
            while (!game.isOver() && steps++ < 5000) {
                const seat = game.actors()[0];
                const command = chooseCommand(game, seat);
                if (command.reveal) rerolls++;
                expect(game.applyCommand(seat, command), JSON.stringify(command) + game.lastError).toBe(true);
            }
            expect(game.isOver()).toBe(true);
        }
        // ふつうは、ときどき振り直す（3試合のどこかで）
        expect(rerolls).toBeGreaterThan(0);
    });

    it('CPU はビューだけを見て決める（ほかの人のカップの中を入れ替えても、手が変わらない）', () => {
        const game = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }, { name: 'c', isCPU: true, cpuLevel: 'easy' }], { seed: 21 });
        let steps = 0;
        while (!game.isOver() && steps++ < 5000) {
            const seat = game.actors()[0];
            const command = chooseCommand(game, seat);
            const saved = game.players.map(p => p.dice.map(d => ({ ...d })));
            game.players.forEach(p => { if (p.id !== seat) p.dice.forEach(d => { if (!d.shown) d.value = (d.value % 6) + 1; }); });
            expect(chooseCommand(game, seat)).toEqual(command);
            game.players.forEach((p, i) => { p.dice = saved[i]; });
            expect(game.applyCommand(seat, command)).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('ありえない宣言は疑う', () => {
        const game = newGame(2, 3);
        game.players.forEach(p => { p.isCPU = true; });
        game.turn = 0;
        game.bid = { qty: 10, face: 2, seat: 1 };
        expect(chooseCommand(game, 0)).toEqual({ type: 'challenge' });
    });

    it('いちばん単純な答えでも、必ず受け付けられる', () => {
        const game = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed: 4 });
        let steps = 0;
        while (!game.isOver() && steps++ < 5000) {
            const seat = game.actors()[0];
            expect(game.applyCommand(seat, simplestCommand(game))).toBe(true);
        }
        expect(game.isOver()).toBe(true);
        expect(runCpuStep(game)).toBe(null);
    });
});
