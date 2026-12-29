import { describe, it, expect } from 'vitest';
import Game, { cardValue } from '../public/js/game.js';
import { PROFILES, LEVELS, normalizeLevel, chooseCpuCommand, runCpuStep, suggest, cpuActors } from '../public/js/cpu-player.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { makeGame, setupPlay, snapshot } from './helpers.js';

describe('CPU', () => {
    it('どの強さも、全員 CPU で最後まで進む（止まらない）', () => {
        for (const level of ['easy', 'normal', 'strong', 'random']) {
            const result = runMatches({ games: 4, profiles: [level, level], target: 61 });
            expect(result.stuck, level).toBe(0);
        }
    });

    it('選ぶのは見えている情報だけ：相手の手札と山札を入れ替えても、同じ手を選ぶ', () => {
        const make = () => new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed: 7 });
        const a = make();
        const b = make();
        // 席1の手札の中身を、山札の札と入れ替える（席0には見えない）
        [b.players[1].hand, b.deck] = [b.deck.slice(0, 6), [...b.deck.slice(6), ...b.players[1].hand]];
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(a, 0, profile)).toEqual(chooseCpuCommand(b, 0, profile));
    });

    it('ペギングの先読みも、相手の手札・山札・乱数を変えても同じ手になる', () => {
        const make = (other) => {
            const game = makeGame(3);
            setupPlay(game, { hands: [['5S', '4H', '9D', '8C'], other], dealer: 1 });
            return game;
        };
        const a = make(['8S', 'QS', '3H', '4C']);
        const b = make(['KH', '2S', 'JD', '7C']);
        b.deck = [...b.deck].reverse();
        b.random = () => 0;
        expect(chooseCpuCommand(a, 0, PROFILES.strong)).toEqual(chooseCpuCommand(b, 0, PROFILES.strong));
    });

    it('選ぶだけでは状態を変えない', () => {
        const game = makeGame(4);
        const before = snapshot(game);
        chooseCpuCommand(game, 0, PROFILES.strong);
        suggest(game, 0);
        expect(snapshot(game)).toBe(before);
    });

    it('強さは3段階で、古い名前は読み替える（知らない名前はふつう）', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(Object.values(LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
        expect(['hard', 'expert', 'master', 'easy', 'practice', 'novice', 'normal', undefined, 'zzz'].map(normalizeLevel))
            .toEqual(['strong', 'strong', 'strong', 'easy', 'easy', 'easy', 'normal', 'normal', 'normal']);
    });

    it('ふつう・つよい：クリブには、残す4枚の点が高くなる2枚を出す', () => {
        const game = makeGame(3);
        // 残すなら 5 5 5 J（スターターなしで14点）。出すのは 8 と 2
        game.players[0].hand = ['2H', '5H', '5S', '5D', 'JC', '8S'];
        for (const profile of [PROFILES.normal, PROFILES.strong]) {
            const command = chooseCpuCommand(game, 0, profile);
            expect(command.type).toBe('crib');
            expect([...command.cards].sort()).toEqual(['2H', '8S']);
        }
    });

    it('つよい：親でないときは、相手のクリブが増えるペアや5を渡さない', () => {
        const game = makeGame(3);
        game.dealer = 1;
        // 手札の点が同じ組み合わせなら、5 と 5（相手のクリブに入ると大きい）を避ける
        game.players[0].hand = ['AS', 'AH', '5D', '5C', 'KD', '9S'];
        const command = chooseCpuCommand(game, 0, PROFILES.strong);
        expect(command.cards).not.toEqual(expect.arrayContaining(['5D', '5C']));
    });

    it('ペギング：ふつう・つよいは、15 や31、ペア、ランで点が入る札を出す', () => {
        const game = makeGame(3);
        setupPlay(game, { hands: [['7S', '2H', 'KD', '9C'], ['8S', 'QS', '3H', '4C']], dealer: 1 });
        game.sequence = [{ seat: 1, card: '8D' }];
        game.count = 8;
        game.turn = 0;
        for (const profile of [PROFILES.normal, PROFILES.strong]) expect(chooseCpuCommand(game, 0, profile)).toEqual({ type: 'play', card: '7S' });
    });

    it('ペギング：出せる札が1枚だけなら、その札を出す', () => {
        const game = makeGame(3);
        setupPlay(game, { hands: [['KS', '2H', 'KD', '9C'], ['8S', 'QS', '3H', '4C']], dealer: 1 });
        game.sequence = [{ seat: 1, card: 'KC' }, { seat: 0, card: 'QD' }, { seat: 1, card: 'JD' }];
        game.count = 30;
        game.turn = 0;
        expect(() => game.canPlay(0)).not.toThrow();
        game.players[0].hand = ['KS', 'AH'];
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(game, 0, profile)).toEqual({ type: 'play', card: 'AH' });
    });

    it('つよい：相手が15を取りやすい5を、先に出さない', () => {
        const game = makeGame(3);
        setupPlay(game, { hands: [['5S', '4H', '9D', '8C'], ['8S', 'QS', '3H', '4C']], dealer: 1 });
        const command = chooseCpuCommand(game, 0, PROFILES.strong);
        expect(command.card).not.toBe('5S');
    });

    it('runCpuStep：番でない席は動かない。決めた手が断られても、必ず前に進める', () => {
        const game = makeGame(5);
        expect(cpuActors(game)).toEqual([]);
        game.players.forEach(p => { p.isCPU = true; });
        expect(cpuActors(game).sort()).toEqual([0, 1]);
        expect(runCpuStep(game, 0, { name: 'broken', crib: 'zzz', play: 'zzz' })).toBe(true);
        expect(runCpuStep(game, 0, PROFILES.normal)).toBe(false);   // もう出した
        expect(runCpuStep(game, 1, PROFILES.normal)).toBe(true);
        expect(game.phase).toBe('play');
        expect(game.players[game.turn].hand.some(c => cardValue(c) <= 31)).toBe(true);
    });

    it('強さの差：つよい は ふつう に、ふつう は やさしい に、勝ち越す（小さな見本で、結果は固定）', () => {
        const strongVsNormal = runMatches({ games: 24, profiles: ['strong', 'normal'], target: 61 });
        const normalVsEasy = runMatches({ games: 40, profiles: ['normal', 'easy'], target: 61 });
        expect(strongVsNormal.wins[0]).toBeGreaterThan(strongVsNormal.wins[1]);
        expect(normalVsEasy.wins[0]).toBeGreaterThan(normalVsEasy.wins[1] * 2);
        expect(strongVsNormal.stuck + normalVsEasy.stuck).toBe(0);
    });
});
