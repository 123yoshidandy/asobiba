import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCommand, runCpuStep, isCpuToAct, arrangeColonists, normalizeLevel, unusualRival, LEVELS } from '../public/js/cpu-player.js';
import { newGame, setCity, setIsland } from './helpers.js';

const cpus = n => Array.from({ length: n }, (_, i) => ({ name: `C${i}`, isCPU: true }));

function playOut(game, levelOf) {
    let rejected = 0;
    const apply = game.applyCommand.bind(game);
    game.applyCommand = (seat, command) => {
        const result = apply(seat, command);
        if (!result) rejected++;
        return result;
    };
    let steps = 0;
    while (!game.isOver()) {
        if (!isCpuToAct(game) || ++steps > 5000) throw new Error('止まった');
        expect(runCpuStep(game, levelOf)).toBe(true);
    }
    return rejected;
}

// 3人戦を games 回（席を回しながら）CPU 同士で打たせ、levels の並びの強さごとの席あたり勝ち数を返す
function winRates(levels, games, seedBase) {
    const wins = Object.fromEntries(levels.map(l => [l, 0]));
    const seats = Object.fromEntries(levels.map(l => [l, 0]));
    for (let g = 0; g < games; g++) {
        const order = levels.map((_, i) => levels[(i + g) % levels.length]);
        const game = new Game(cpus(levels.length), { seed: seedBase + g });
        for (let steps = 0; !game.isOver() && steps < 5000; steps++) runCpuStep(game, s => order[s]);
        order.forEach((l, i) => { seats[l]++; if (game.winners.includes(i)) wins[l] += 1 / game.winners.length; });
    }
    return Object.fromEntries(Object.keys(wins).map(l => [l, wins[l] / seats[l]]));
}

describe('CPU', () => {
    it('強さの順：やさしい < ふつう < つよい（3人戦の席あたり勝率）', () => {
        const a = winRates(['normal', 'easy', 'easy'], 45, 1000);
        expect(a.normal).toBeGreaterThan(0.8);
        expect(a.easy).toBeLessThan(0.1);
        const b = winRates(['strong', 'normal', 'normal'], 30, 1000);
        expect(b.strong).toBeGreaterThan(0.6);
        expect(b.strong).toBeGreaterThan(b.normal * 2);
    });

    it('normalizeLevel：旧い id を読み替える', () => {
        expect(['hard', 'expert', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect(['practice', 'novice', '見習い'].map(normalizeLevel)).toEqual(['easy', 'easy', 'easy']);
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect([undefined, null, 'x', 'random', '__proto__'].map(normalizeLevel)).toEqual(Array(5).fill('normal'));
    });

    it('3〜5 人で、CPU だけで最後まで進み、手を断られない', () => {
        for (const n of [3, 4, 5]) {
            for (const seed of [1, 2]) {
                const game = new Game(cpus(n), { seed });
                expect(playOut(game, s => (['easy', 'normal', 'strong'][s % 3]))).toBe(0);
                expect(game.scores.length).toBe(n);
            }
        }
    });

    it('ビューだけを見て選ぶ（同じビューなら同じ手）', () => {
        const game = newGame(3);
        const view = createGameView(game, game.decision.seat);
        expect(JSON.stringify(chooseCommand(view, LEVELS.normal))).toBe(JSON.stringify(chooseCommand(structuredClone(view), LEVELS.normal)));
    });

    it('つよいは、農園の山の並びとゲームの乱数を見ない（変えても同じ手）', () => {
        for (const seed of [1, 2, 3, 4]) {
            const a = new Game(cpus(3), { seed });
            const b = new Game(cpus(3), { seed });
            b.deck.reverse();
            b.random = () => 0.123;
            for (let steps = 0; !a.isOver() && steps < 12; steps++) {
                runCpuStep(a, () => 'strong');
                runCpuStep(b, () => 'strong');
                expect(b.commands.at(-1)).toEqual(a.commands.at(-1));
                if (a.commands.some(c => c.command.type === 'settle' || c.command.type === 'hacienda')) break;
            }
        }
    });

    it('つよいは、ふつうの CPU と違う役割を選ぶ相手を見分ける（ふつうの CPU どうしでは当たらない）', () => {
        const game = new Game(cpus(3), { seed: 5 });
        for (let steps = 0; steps < 40 && !game.isOver(); steps++) runCpuStep(game, () => 'normal');
        expect([0, 1, 2].map(seat => unusualRival(game, seat))).toEqual([false, false, false]);
        const other = new Game(cpus(3), { seed: 5 });
        const seat = other.decision.seat;
        const usual = chooseCommand(createGameView(other, seat), LEVELS.normal).role;
        other.applyCommand(seat, { type: 'role', role: other.roles.find(r => r.id !== usual).id });
        expect(unusualRival(other, seat)).toBe(false);
        expect(unusualRival(other, (seat + 1) % 3)).toBe(true);
    });

    it('入植者は、生産の組（農園と建物）を先に埋める', () => {
        const game = newGame(3);
        setIsland(game, 0, [['coffee', false], ['corn', false], ['indigo', false]]);
        setCity(game, 0, [['coffeeRoaster', 0], ['smallMarket', 0]]);
        const command = arrangeColonists(game.players[0], 2);
        expect(command.island).toEqual([true, false, false]);
        expect(command.city).toEqual([1, 0]);
    });

    it('ふつうは無作為に選ぶ相手に大きく勝ち越す', () => {
        let wins = 0;
        for (let seed = 0; seed < 12; seed++) {
            const game = new Game(cpus(3), { seed });
            const me = seed % 3;
            playOut(game, s => (s === me ? 'normal' : 'random'));
            if (game.winners.includes(me)) wins++;
        }
        expect(wins).toBeGreaterThanOrEqual(10);
    });
});
