import { describe, it, expect } from 'vitest';
import Game, { normalizeLevel } from '../public/js/game.js';
import { cpuPlay, nextEvent, runUntil, suggest, CPU_LEVELS } from '../public/js/cpu-player.js';
import { CPU_PLAYERS, newGame, setField, card, snapshot } from './helpers.js';

describe('CPU', () => {
    it('旧い強さの名前を読み替える', () => {
        expect(normalizeLevel('expert')).toBe('strong');
        expect(normalizeLevel('novice')).toBe('easy');
        expect(normalizeLevel(undefined)).toBe('normal');
    });

    it('出せる手があれば出す時刻を決め、同じ場なら同じ手・同じ時刻。出せなければ null', () => {
        const game = setField(newGame(5), { tops: [card(5), card(10)], tableau: [[card(6)], [card(1)]], stock: [3, 3] });
        const a = cpuPlay(game, 0);
        expect(a).toMatchObject({ slot: 0, pile: 0 });
        expect(cpuPlay(game, 0)).toEqual(a);
        expect(a.due).toBeGreaterThanOrEqual(CPU_LEVELS.normal.min);
        expect(cpuPlay(game, 1)).toBeNull();
    });

    it('強いほど早く出す（同じ場の出す時刻の平均が、やさしい > ふつう > つよい）', () => {
        const mean = (level) => {
            let sum = 0;
            for (let seed = 1; seed <= 60; seed++) {
                const game = setField(newGame(seed), { tops: [card(5), card(10)], tableau: [[card(6)], [card(1)]], stock: [3, 3] });
                sum += cpuPlay(game, 0, level).due;
            }
            return sum / 60;
        };
        expect(mean('easy')).toBeGreaterThan(mean('normal'));
        expect(mean('normal')).toBeGreaterThan(mean('strong'));
    });

    it('強い CPU は、ふつうの CPU に勝ち越し、ふつうはやさしいに勝ち越す（シード付きの小さな試合）', () => {
        const wins = (a, b) => {
            let first = 0;
            let second = 0;
            for (let i = 0; i < 24; i++) {
                const levels = i % 2 ? [b, a] : [a, b];
                const game = new Game(CPU_PLAYERS(), { seed: 500 + i });
                runUntil(game, Infinity, 5000, levels);
                const winner = game.result.winners.length === 1 ? game.result.winners[0] : -1;
                if (winner < 0) continue;
                if (levels[winner] === a) first++;
                else second++;
            }
            return [first, second];
        };
        const [strong, normal] = wins('strong', 'normal');
        expect(strong).toBeGreaterThan(normal + 4);
        const [normal2, easy] = wins('normal', 'easy');
        expect(normal2).toBeGreaterThan(easy + 4);
    });

    it('時刻が来るまでは起こさず、来たら起きる時刻そのもので記録する', () => {
        const game = new Game([{ name: 'あなた', isCPU: false }, { name: 'C', isCPU: true }], { seed: 9 });
        expect(runUntil(game, 100)).toBe(0);
        const next = nextEvent(game);
        expect(next.command.type).toBe('flip');
        expect(runUntil(game, next.due)).toBe(1);
        expect(game.commands[0]).toEqual({ seat: 0, type: 'flip', t: next.due });
    });

    it('CPU だけの試合が、どの強さ・ジョーカーの有無でも止まらずに終わる', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            for (const joker of [false, true]) {
                const game = new Game(CPU_PLAYERS(), { seed: 77, level, joker });
                runUntil(game, Infinity, 5000);
                expect(game.isOver, `${level} ${joker}`).toBe(true);
            }
        }
    });

    it('どの試合も、記録から再現すると同じ状態になる', () => {
        const game = new Game(CPU_PLAYERS(), { seed: 31, level: 'easy' });
        runUntil(game, Infinity, 5000);
        const copy = Game.replay(CPU_PLAYERS(), { seed: 31, level: 'easy' }, game.commands);
        expect(snapshot(copy)).toBe(snapshot(game));
    });
});

describe('suggest（オンラインの試験用。画面にヒントは出さない）', () => {
    it('出せるカードがあれば出し、どちらも出せなければめくり直す', () => {
        const game = setField(newGame(), { tops: [card(5), card(10)], tableau: [[card(6)], [card(1)]], stock: [3, 3] });
        expect(suggest(game, 0)).toEqual({ type: 'play', slot: 0, pile: 0 });
        expect(suggest(game, 1)).toBeNull();
        expect(suggest(newGame(), 0)).toEqual({ type: 'flip' });
    });
});
