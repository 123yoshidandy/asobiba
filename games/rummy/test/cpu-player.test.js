import { describe, it, expect } from 'vitest';
import Game, { canLayoff, meldShape } from '../public/js/game.js';
import { PROFILES, LEVELS, normalizeLevel, chooseCpuCommand, runCpuStep, suggest } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { makeGame, setup, snapshot } from './helpers.js';

describe('CPU', () => {
    it('どの強さも、人数が2〜4人のどれでも、全員 CPU で最後まで進む（止まらない）', () => {
        for (const level of ['easy', 'normal', 'strong', 'random']) {
            for (const count of [2, 3, 4]) {
                const result = runMatches({ games: 3, profiles: Array(count).fill(level), rounds: 3 });
                expect(result.stuck, `${level}・${count}人`).toBe(0);
            }
        }
    });

    it('選ぶのは見えている情報だけ：ほかの人の手札と山札を入れ替えても、同じ手を選ぶ', () => {
        const make = () => new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }, { name: 'c', isCPU: true }], { seed: 7 });
        const a = make();
        const b = make();
        a.applyCommand(0, { type: 'draw', from: 'discard' });
        b.applyCommand(0, { type: 'draw', from: 'discard' });
        [b.players[1].hand, b.stock] = [b.stock.slice(0, 7), [...b.stock.slice(7), ...b.players[1].hand]];
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(a, 0, profile)).toEqual(chooseCpuCommand(b, 0, profile));
    });

    it('選ぶだけでは状態を変えない', () => {
        const game = makeGame(4);
        const before = snapshot(game);
        chooseCpuCommand(game, 0, PROFILES.strong);
        suggest(game, 0);
        expect(snapshot(game)).toBe(before);
    });

    it('ふつう：出せる組があれば出す。つよいは、上がれるときかほかの人の手札が少ないときまで手に持つ（ヒントは出す手を勧める）', () => {
        const game = makeGame(3);
        setup(game, { hands: [['3S', '4S', '5S', '7H', '7D', '9C', 'TC', 'JC', 'KD', '2H', 'AC']] });
        const command = chooseCpuCommand(game, 0, PROFILES.normal);
        expect(command.type).toBe('meld');
        expect(meldShape(command.cards)).not.toBe(null);
        expect(chooseCpuCommand(game, 0, PROFILES.strong).type).toBe('discard');
        expect(suggest(game, 0).type).toBe('meld');
        // ほかの人の手札が4枚以下（3人以上なら2枚以下）になったら、持たずに出す
        game.players[1].hand = game.players[1].hand.slice(0, 4);
        expect(chooseCpuCommand(game, 0, PROFILES.strong).type).toBe('meld');
        expect(['meld', 'discard']).toContain(chooseCpuCommand(game, 0, PROFILES.easy).type);
    });

    it('つよい：出して足して、残りが1枚以下になるなら、組を出して上がりに向かう', () => {
        const game = makeGame(3);
        setup(game, { hands: [['3S', '4S', '5S', '9H']] });
        expect(chooseCpuCommand(game, 0, PROFILES.strong).type).toBe('meld');
    });

    it('ふつう・つよい：場の組に足せる札は足す。やさしいは足さない', () => {
        const game = makeGame(3);
        setup(game, {
            hands: [['6S', '2H', 'KS', 'AC', '5C', '8H', 'TH', 'QD', '4C', '9D']],
            table: [{ id: 'm1', owner: 1, ...meldShape(['3S', '4S', '5S']) }]
        });
        for (const profile of [PROFILES.normal, PROFILES.strong]) expect(chooseCpuCommand(game, 0, profile)).toEqual({ type: 'layoff', card: '6S', meld: 'm1' });
        expect(chooseCpuCommand(game, 0, PROFILES.easy).type).toBe('discard');
    });

    it('点の高い、組にならない札から捨てる（ふつう・つよい）。やさしいも、組を崩さない', () => {
        const game = makeGame(3);
        setup(game, { hands: [['3S', '4S', '5S', '7H', '7D', '7C', 'KC', '9H', '2D', 'AS']], taken: null });
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.strong]) {
            // 組は先に出す（組を出す手）ので、出したあとの手札で捨てる札を選ぶ
            const rest = ['KC', '9H', '2D', 'AS'];
            const afterMelds = makeGame(3);
            setup(afterMelds, { hands: [rest] });
            const command = chooseCpuCommand(afterMelds, 0, profile);
            expect(command.type).toBe('discard');
            expect(rest).toContain(command.card);
        }
        const only = makeGame(3);
        setup(only, { hands: [['KC', '9H', '2D', 'AS']] });
        expect(chooseCpuCommand(only, 0, PROFILES.strong).card).toBe('KC');
    });

    it('つよい：ほかの人が捨て札から取った札と同じ数字は、捨てずに残す', () => {
        const game = makeGame(3, { count: 3 });
        setup(game, { hands: [['4S', '8S', '9C', 'AD', '2C', 'KH', '5D']] });
        game.known[1] = ['8H'];
        expect(chooseCpuCommand(game, 0, PROFILES.strong).card).not.toBe('8S');
    });

    it('捨て札で組ができるなら取る（ふつう・つよい）。役に立たなければ山札から引く', () => {
        const game = makeGame(3);
        setup(game, { phase: 'draw', hands: [['8H', '8D', '2C', '5S', '6D', 'JC', 'KD', '3H', 'QS', '9C'], []], pile: ['8S'] });
        expect(chooseCpuCommand(game, 0, PROFILES.strong)).toEqual({ type: 'draw', from: 'discard' });
        expect(chooseCpuCommand(game, 0, PROFILES.normal)).toEqual({ type: 'draw', from: 'discard' });
        setup(game, { phase: 'draw', hands: [['8H', '8D', '2C', '5S', '6D', 'JC', 'KD', '3H', 'QS', '9C'], []], pile: ['AH'] });
        expect(chooseCpuCommand(game, 0, PROFILES.normal)).toEqual({ type: 'draw', from: 'stock' });
    });

    it('取った捨て札を捨てようとして止まらない（決めた手が断られても、前に進む）', () => {
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.strong]) {
            const game = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed: 9 });
            expect(runCpuStep(game, 0, profile)).toBe(true);
            for (let i = 0; i < 8 && game.turn === 0 && game.phase !== 'end'; i++) expect(runCpuStep(game, 0, profile)).toBe(true);
            expect(game.turn).toBe(1);
        }
    });

    it('強さの3段階：古い名前を読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('practice')).toBe('easy');
        expect(normalizeLevel('?')).toBe('normal');
        expect(normalizeLevel(undefined)).toBe('normal');
    });

    it('強さの順（やさしい < ふつう < つよい）が、決まった少ない試合で出る', () => {
        const e = runMatches({ games: 24, profiles: ['normal', 'easy'], rounds: 3 });
        expect(e.stuck).toBe(0);
        expect(e.wins[0]).toBeGreaterThan(e.wins[1]);
        const s = runMatches({ games: 80, profiles: ['strong', 'normal'], rounds: 3 });
        expect(s.stuck).toBe(0);
        expect(s.wins[0]).toBeGreaterThan(s.wins[1]);
    });

    it('ビューから、ほかの人の手札と山札の中身は漏れない', () => {
        const game = makeGame(4, { count: 3 });
        const view = createGameView(game, 0);
        expect(JSON.stringify(view)).not.toContain('"stock"');
        expect(view.stockCount).toBe(game.stock.length);
        expect(view.hand).toEqual(game.players[0].hand);
        expect(view.players[1].count).toBe(7);
        expect(JSON.stringify(view)).not.toContain(game.players[1].hand.join('","'));
        expect(canLayoff).toBeTypeOf('function');
    });
});
