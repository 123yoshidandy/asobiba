import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { normalizeLevel, LEVELS, PROFILES, chooseCpuCommand, coverProbability, findCover, cpuActors, runCpuStep, STALL_TAKES } from '../public/js/cpu-player.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { players, makeGame, setup, attack, defend, HANDS, snapshot } from './helpers.js';

const viewOf = (game, seat) => createGameView(game, seat, { events: false });

describe('引き取りの繰り返し', () => {
    it('山札がないときの引き取りを数え、捨て札になったら数え直す（ビューには入れない）', () => {
        const game = new Game(players(3, true), { seed: 1 });
        const takeOnce = () => {
            expect(game.applyCommand(game.attacker, { type: 'attack', indices: [0] })).toBe(true);
            expect(game.applyCommand(game.defender, { type: 'take' })).toBe(true);
        };
        takeOnce();
        expect(game.takeStreak).toBe(0);
        game.stock = [];
        takeOnce();
        takeOnce();
        expect(game.takeStreak).toBe(2);
        expect(viewOf(game, 0).takeStreak).toBeUndefined();
        game.takeStreak = STALL_TAKES;
        expect(game.applyCommand(game.attacker, chooseCpuCommand(game, game.attacker, PROFILES.strong))).toBe(true);
    });
});

describe('強さ', () => {
    it('3段階で、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(Object.values(LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
        expect(['easy', 'practice', 'normal', 'hard', 'expert', 'strong', 'x', undefined].map(normalizeLevel))
            .toEqual(['easy', 'easy', 'normal', 'strong', 'strong', 'strong', 'normal', 'normal']);
    });

    it('やさしい < ふつう < つよい（負けの割合で比べる。同じシードなので毎回同じ）', () => {
        const games = 300;
        // 公平なら 1 ÷ 人数。少ないほど強い
        const strong = runMatches({ games, profiles: ['hint', 'normal', 'normal'] });
        const normal = runMatches({ games, profiles: ['normal', 'easy', 'easy'] });
        const duel = runMatches({ games, profiles: ['hint', 'normal'] });
        expect(strong.stuck + normal.stuck + duel.stuck).toBe(0);
        expect(strong.losses[0] / games).toBeLessThan(0.25);
        expect(normal.losses[0] / games).toBeLessThan(0.15);
        expect(duel.losses[0]).toBeLessThan(duel.losses[1] * 0.7);
    });
});

describe('試し打ち', () => {
    // 試し打ちの回数を減らした、つよい
    const light = { ...PROFILES.strong, search: { ...PROFILES.strong.search, rollouts: 100 } };

    it('2〜4人・受け流しあり／なしで、最後まで進む', () => {
        for (const [seed, count, transfer] of [[1, 2, 'off'], [2, 3, 'on'], [3, 4, 'on'], [4, 4, 'off']]) {
            const game = new Game(players(count, true), { seed, transfer });
            for (let i = 0; i < 4000 && !game.isOver(); i++) {
                const seat = cpuActors(game)[0];
                expect(game.applyCommand(seat, chooseCpuCommand(game, seat, light)), game.lastError).toBe(true);
            }
            expect(game.isOver()).toBe(true);
        }
    });

    it('試し打ちをしない決め方より、負けにくい', () => {
        let strong = 0;
        let others = 0;
        for (let i = 0; i < 120; i++) {
            const game = new Game(players(3, true), { seed: 100 + Math.floor(i / 3) });
            const seat = i % 3;
            for (let n = 0; n < 4000 && !game.isOver(); n++) {
                const turn = cpuActors(game)[0];
                runCpuStep(game, turn, turn === seat ? light : PROFILES.hint);
            }
            if (game.loser === seat) strong++;
            else if (game.loser !== null) others++;
        }
        expect(strong).toBeLessThan(others / 2);
    });
});

describe('CPU の手は、いつも通る', () => {
    it.each(['easy', 'normal', 'hint', 'random'])('%s：2〜4人・受け流しあり／なしで、最後まで進む', (profile) => {
        for (const [seed, count, transfer] of [[1, 2, 'off'], [2, 3, 'on'], [3, 4, 'on'], [4, 4, 'off'], [5, 3, 'off']]) {
            const game = new Game(players(count, true), { seed, transfer });
            for (let i = 0; i < 4000 && !game.isOver(); i++) {
                const seat = cpuActors(game)[0];
                expect(chooseCpuCommand(game, seat, PROFILES[profile]), `${profile} ${seed}`).toBeTruthy();
                const command = chooseCpuCommand(game, seat, PROFILES[profile]);
                expect(game.applyCommand(seat, command), `${JSON.stringify(command)} ${game.lastError}`).toBe(true);
            }
            expect(game.isOver()).toBe(true);
        }
    });

    it('動かす席は、手番（攻める・守る）の CPU だけ。人の番では動かさない', () => {
        const game = new Game([{ name: 'A', isCPU: false }, { name: 'B', isCPU: true }, { name: 'C', isCPU: true }], { seed: 3 });
        const human = game.attacker === 0;
        expect(cpuActors(game)).toEqual(human ? [] : [game.attacker]);
        expect(runCpuStep(game, 0)).toBe(false); // 手番ではない（か人）
    });

    it('同じ局面なら、同じ手（乱数は、シードと手数と席から決まる）', () => {
        const a = new Game(players(3, true), { seed: 11 });
        const b = new Game(players(3, true), { seed: 11 });
        ['easy', 'normal', 'strong'].forEach(level => {
            expect(chooseCpuCommand(a, a.attacker, PROFILES[level])).toEqual(chooseCpuCommand(b, b.attacker, PROFILES[level]));
        });
    });
});

describe('見えている札だけで考える', () => {
    it('ほかの人の手札を入れ替えても、手は変わらない（のぞいていない）', () => {
        ['normal', 'strong'].forEach(level => {
            const a = new Game(players(3, true), { seed: 21 });
            const b = new Game(players(3, true), { seed: 21 });
            const seat = a.attacker;
            const others = [0, 1, 2].filter(s => s !== seat);
            [b.players[others[0]].hand, b.players[others[1]].hand] = [b.players[others[1]].hand, b.players[others[0]].hand];
            expect(chooseCpuCommand(b, seat, PROFILES[level])).toEqual(chooseCpuCommand(a, seat, PROFILES[level]));
        });
    });

    it('受けられる確率：持っているとわかっている札で受けられれば 1。見えていない札に、受けられる札がなければ 0', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: HANDS, stock: ['6S', '7S', '8S', '9S'] });
        attack(game, '7H');
        // 席1が持っているとわかっている 9H（記録）
        game.known[1] = ['9H'];
        expect(coverProbability(viewOf(game, 2), 1, '7H')).toBe(1);
        game.known[1] = [];
        const p = coverProbability(viewOf(game, 2), 1, '7H');
        expect(p).toBeGreaterThan(0);
        expect(p).toBeLessThan(1);
        // 切り札を全部見たあと、自分の手札と捨て札にも受けられる札がなければ受けられない
        game.discard = ['8H', '9H', 'TH', 'JH', 'QH', 'KH', 'AH', '6S', '7S', '8S', '9S', 'TS', 'JS', 'QS', 'KS', 'AS'];
        expect(coverProbability(viewOf(game, 2), 1, '7H')).toBe(0);
    });

    it('受ける札の組み合わせ：切り札を使わずに済む組み合わせを探す', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7H', '7D', 'TC', 'AD', '8D', '6D'], ['9H', 'JD', '6S', 'KC', '6H', '7C'], HANDS[2]] });
        attack(game, '7H', '7D');
        const plan = findCover(viewOf(game, 1));
        expect(plan).toHaveLength(2);
        const used = plan.map(step => game.players[1].hand[step.index]).sort();
        expect(used).toEqual(['9H', 'JD']);
        // 受けきれない攻め
        const hard = makeGame(1, 3);
        setup(hard, { hands: [['AH', 'AD', 'TC', '8D', '6D', '7D'], ['9H', 'JD', '6C', 'KC', '6H', '7C'], HANDS[2]] });
        attack(hard, 'AH', 'AD');
        expect(findCover(viewOf(hard, 1))).toBe(null);
    });

    it('受けられないときは、引き取る', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = makeGame(1, 3);
            setup(game, { hands: [['AH', 'AD', 'TC', '8D', '6D', '7D'], ['9H', 'JD', '6C', 'KC', '6H', '7C'], HANDS[2]] });
            game.players[0].isCPU = true;
            game.players[1].isCPU = true;
            attack(game, 'AH', 'AD');
            expect(chooseCpuCommand(game, 1, PROFILES[level])).toEqual({ type: 'take' });
        }
    });

    it('つよいは、切り札でない札で受けられるなら、切り札を使わない', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7H', '7D', 'TC', 'AD', '8D', '6D'], ['9H', 'JD', '6S', 'KC', '6H', '7C'], HANDS[2]] });
        game.players[1].isCPU = true;
        attack(game, '7H');
        const command = chooseCpuCommand(game, 1, PROFILES.strong);
        expect(command.type).toBe('defend');
        expect(game.players[1].hand[command.index]).toBe('9H');
    });

    it('つよいは、足す札で切り札を温存する（山札があるうち）', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7H', '7S', 'TC', 'AD', '8D', '6D'], ['9H', 'JD', 'QC', 'KC', '6H', '7C'], HANDS[2]], stock: ['6S', '8S', '9S'] });
        game.players[0].isCPU = true;
        attack(game, '7H');
        defend(game, 0, '9H');
        expect(chooseCpuCommand(game, 0, PROFILES.strong)).toEqual({ type: 'done' });
    });

    it('攻めは、弱い札から。切り札は温存する', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['9H', 'KD', '6S', 'AS', 'TC', 'QC'], HANDS[1], HANDS[2]] });
        game.players[0].isCPU = true;
        ['normal', 'strong'].forEach(level => {
            const command = chooseCpuCommand(game, 0, PROFILES[level]);
            expect(command.type).toBe('attack');
            expect(command.indices.map(i => game.players[0].hand[i])).toEqual(['9H']);
        });
    });
});

describe('決まった手を打つ', () => {
    it('runCpuStep は、決めた手を打って true を返す', () => {
        const game = new Game(players(2, true), { seed: 2 });
        const before = snapshot(game);
        expect(runCpuStep(game, game.attacker, PROFILES.normal)).toBe(true);
        expect(snapshot(game)).not.toBe(before);
    });
});
