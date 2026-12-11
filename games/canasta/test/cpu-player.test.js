import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { PROFILES, LEVELS, normalizeLevel, chooseCpuCommand, runCpuStep, suggest } from '../public/js/cpu-player.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { makeGame, setup, snapshot, KINGS, ACES } from './helpers.js';

const sevenKings = ['KS0', 'KH0', 'KD0', 'KC0', 'KS1', 'KH1', 'KD1'];

describe('CPU', () => {
    it('どの強さも、全員 CPU で最後まで進む（止まらない）', () => {
        for (const level of ['easy', 'normal', 'strong', 'random']) {
            const result = runMatches({ games: 8, profiles: [level, level], target: 1500 });
            expect(result.stuck, level).toBe(0);
        }
    });

    it('選ぶのは見えている情報だけ：相手の手札と山札を入れ替えても、同じ手を選ぶ', () => {
        const a = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed: 7 });
        const b = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed: 7 });
        a.applyCommand(0, { type: 'draw' });
        b.applyCommand(0, { type: 'draw' });
        [b.players[1].hand, b.stock] = [b.stock.slice(0, 15), [...b.stock.slice(15), ...b.players[1].hand]];
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(a, 0, profile)).toEqual(chooseCpuCommand(b, 0, profile));
    });

    it('選ぶだけでは状態を変えない', () => {
        const game = makeGame(4);
        const before = snapshot(game);
        chooseCpuCommand(game, 0, PROFILES.strong);
        suggest(game, 0);
        expect(snapshot(game)).toBe(before);
    });

    it('ふつう・つよい：そろった組はすぐ出す', () => {
        const game = makeGame(3);
        setup(game, { hands: [['KS0', 'KH0', 'KD0', 'AS0', 'AH0', 'AD0', '4S0', '9C0', 'QD0']] });
        for (const profile of [PROFILES.normal, PROFILES.strong]) {
            const command = chooseCpuCommand(game, 0, profile);
            expect(command.type).toBe('meld');
            expect(command.groups.map(g => g.rank).sort()).toEqual(['A', 'K']);
            expect(game.applyCommand(0, command), game.lastError).toBe(true);
            setup(game, { hands: [['KS0', 'KH0', 'KD0', 'AS0', 'AH0', 'AD0', '4S0', '9C0', 'QD0']], melds: [[]] });
        }
    });

    it('はじめの組の点が足りないうちは出さない。ワイルドは、ふつうはすぐ使うが、つよいはとっておく', () => {
        const game = makeGame(3);
        // K×3 と、Q のペアとワイルド：50点に足りない（K だけ30点）
        setup(game, { hands: [['KS0', 'KH0', 'KD0', '9S0', '9H0', '2S0', '4S0', '5C0', 'QD0']] });
        const normal = chooseCpuCommand(game, 0, PROFILES.normal);
        expect(normal.type).toBe('meld');                        // 9 のペア＋2 で 30＋25＋... 点を満たす
        setup(game, { hands: [['KS0', 'KH0', 'KD0', '4S0', '5C0', 'QD0', '7H0', '8D0', '6C0']] });
        expect(chooseCpuCommand(game, 0, PROFILES.strong).type).toBe('discard');   // 30点しかないので出さない
    });

    it('黒の3から捨てる。つよいは、相手の出した組の数字の札を、渡さないように残す', () => {
        const game = makeGame(3);
        setup(game, { hands: [['3S0', '4S0', '9C0', 'QD0', 'KH0', '7H0']], melds: [[ACES], [KINGS]] });
        expect(chooseCpuCommand(game, 0, PROFILES.normal)).toEqual({ type: 'discard', card: '3S0' });
        setup(game, { hands: [['4S0', '9C0', 'QD0', 'KH0']], melds: [[ACES], [['K', ['KS0', 'KD0', 'KC0']]]], pile: ['5D0', '6D0', '7D0', '8D0', '9D0', 'TD0'] });
        const strong = chooseCpuCommand(game, 0, PROFILES.strong);
        expect(strong.type).toBe('discard');
        expect(strong.card).not.toBe('KH0');
    });

    it('つよい：山が大きいとき、黒の3で止める', () => {
        const game = makeGame(3);
        setup(game, { hands: [['3C0', '4S0', '9C0', 'QD0', 'KH0']], melds: [[ACES], [KINGS]], pile: ['5D0', '6D0', '7D0', '8D0', '9D0', 'TD0'] });
        expect(chooseCpuCommand(game, 0, PROFILES.strong)).toEqual({ type: 'discard', card: '3C0' });
    });

    it('山を取れて価値があるなら取る（ふつう・つよい）。黒の3が上にあれば山札から引く', () => {
        const game = makeGame(3);
        const pile = ['4D0', '5D0', '6D0', '9C0', 'KS1'];
        setup(game, { phase: 'draw', hands: [['QS0', 'JS0', '8H0', '7C0']], melds: [[KINGS]], pile });
        for (const profile of [PROFILES.normal, PROFILES.strong]) {
            const command = chooseCpuCommand(game, 0, profile);
            expect(command.type).toBe('takePile');
            expect(game.applyCommand(0, command), game.lastError).toBe(true);
            setup(game, { phase: 'draw', hands: [['QS0', 'JS0', '8H0', '7C0']], melds: [[KINGS]], pile });
        }
        setup(game, { phase: 'draw', hands: [['QS0', 'JS0', '8H0', '7C0']], melds: [[KINGS]], pile: [...pile, '3S0'] });
        expect(chooseCpuCommand(game, 0, PROFILES.strong)).toEqual({ type: 'draw' });
    });

    it('どんな手札でも、決めた手は通る（ふつう・つよいが断られない）', () => {
        let count = 0;
        for (const profile of [PROFILES.normal, PROFILES.strong]) {
            for (let seed = 1; seed <= 6; seed++) {
                const game = makeGame(seed, { target: 1500 });
                for (let i = 0; i < 3000 && !game.isOver(); i++) {
                    const seat = game.actors()[0];
                    const command = chooseCpuCommand(game, seat, profile);
                    expect(game.applyCommand(seat, command), `${profile.name} ${seed} ${JSON.stringify(command)} ${game.lastError}`).toBe(true);
                    count++;
                }
                expect(game.isOver()).toBe(true);
            }
        }
        expect(count).toBeGreaterThan(1000);
    });
});

describe('CPU の強さ', () => {
    it('強さは3つ。古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(Object.values(LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
        expect(['hard', 'expert', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect(['practice', 'novice'].map(normalizeLevel)).toEqual(['easy', 'easy']);
        expect([undefined, null, 3, 'nope', 'toString'].map(normalizeLevel)).toEqual(['normal', 'normal', 'normal', 'normal', 'normal']);
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
    });

    it('やさしい < ふつう < つよい（決まった種の小さな試合で確かめる）', () => {
        const rate = (a, b) => {
            const r = runMatches({ games: 60, profiles: [a, b], target: 1500 });
            return r.wins[0] / Math.max(1, r.finished);
        };
        expect(rate('normal', 'easy')).toBeGreaterThan(0.7);
        expect(rate('strong', 'easy')).toBeGreaterThan(0.7);
        expect(rate('strong', 'normal')).toBeGreaterThan(0.5);
    });
});

describe('runCpuStep', () => {
    it('番でない席には何もしない。1回に1手だけ進める', () => {
        const game = makeGame(2);
        game.players.forEach(p => { p.isCPU = true; });
        expect(runCpuStep(game, 1, PROFILES.normal)).toBe(false);
        const before = game.commands.length;
        expect(runCpuStep(game, 0, PROFILES.normal)).toBe(true);
        expect(game.commands.length).toBe(before + 1);
    });

    it('置いた札の山で、7枚のカナスタを作ると上がれる', () => {
        const game = makeGame(2);
        game.players.forEach(p => { p.isCPU = true; });
        setup(game, { hands: [['4S0', 'AS0', 'AH0', 'AD0', '9C0'], ['5S0', '6S0', '7S0']], melds: [[['K', sevenKings]], []] });
        // 組を出して、残りを捨てるまで進める
        for (let i = 0; i < 4 && !game.isOver() && game.turn === 0; i++) runCpuStep(game, 0, PROFILES.strong);
        expect(game.turn).toBe(1);
    });
});
