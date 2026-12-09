import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { normalizeLevel, LEVELS, PROFILES, cpuActors, runCpuStep, suggest } from '../public/js/cpu-player.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { createGameView } from '../public/js/game-view.js';
import { makeGame, rig, act, snapshot } from './helpers.js';

const mean = (list) => list.reduce((s, v) => s + v, 0) / list.length;

describe('強さ', () => {
    it('3段階で、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(Object.values(LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
        expect(['easy', 'practice', 'normal', 'hard', 'expert', 'strong', 'x', undefined].map(normalizeLevel))
            .toEqual(['easy', 'easy', 'normal', 'strong', 'strong', 'strong', 'normal', 'normal']);
    });

    it('やさしい < ふつう < つよい（最後のチップで比べる。同じシードなので毎回同じ）', () => {
        const games = 240;
        // ゼロサムなので、公平なら最後のチップは平均 1000。つよいは、ふつう2人より増える。ふつうは、やさしい2人より増える
        const strong = runMatches({ games, profiles: ['strong', 'normal', 'normal'], hands: 20 });
        const normal = runMatches({ games, profiles: ['normal', 'easy', 'easy'], hands: 20 });
        expect(strong.stuck + normal.stuck).toBe(0);
        expect(mean(strong.chips[0])).toBeGreaterThan(1030);
        expect(mean(strong.chips[0])).toBeGreaterThan(mean(strong.chips[1]));
        expect(mean(normal.chips[0])).toBeGreaterThan(1030);
        expect(mean(normal.chips[0])).toBeGreaterThan(mean(normal.chips[1]));
        expect(mean(normal.chips[0])).toBeGreaterThan(mean(normal.chips[2]));
    }, 60000);

    it.each(['easy', 'normal', 'strong', 'random'])('%s：どの局面でも、通る手だけを選び、止まらずに終局まで進む', (level) => {
        [[1, 2], [2, 4], [3, 6]].forEach(([seed, count]) => {
            const game = new Game(Array.from({ length: count }, (_, i) => ({ name: `C${i}`, isCPU: true })), { seed, hands: 10 });
            for (let i = 0; i < 6000 && !game.isOver(); i++) {
                const seat = cpuActors(game)[0];
                expect(seat, '動く CPU がいない').not.toBeUndefined();
                expect(runCpuStep(game, seat, PROFILES[level]), game.lastError).toBe(true);
            }
            expect(game.isOver()).toBe(true);
        });
    });

    it('同じ局面なら、同じ手を選ぶ（再現がずれない）。ゲームの乱数も、状態も使わない', () => {
        const a = makeGame(4, 4);
        const b = makeGame(4, 4);
        a.random();
        const before = snapshot(b);
        Object.keys(PROFILES).forEach(key => {
            const level = PROFILES[key];
            const x = new Game(a.persist().players, a.persist().options, []);
            const y = new Game(b.persist().players, b.persist().options, []);
            const sa = x.turn;
            expect(runCpuStep(x, sa, level)).toBe(true);
            expect(runCpuStep(y, y.turn, level)).toBe(true);
            expect(x.commands).toEqual(y.commands);
        });
        expect(snapshot(b)).toBe(before);
    });

    it('相手の手札をのぞかない：相手の手札が違っても、同じ手を選ぶ', () => {
        Object.keys(PROFILES).forEach(key => {
            const a = makeGame(6, 3);
            const b = makeGame(6, 3);
            const seat = a.turn;
            // 席 seat 以外の手札を、別の札に替える（自分の手札と場は同じ）
            const others = ['2C', '3D', '4C', '5D'];
            b.players.forEach(p => { if (p.id !== seat) p.hole = [others.shift(), others.shift()]; });
            expect(runCpuStep(a, seat, PROFILES[key])).toBe(true);
            expect(runCpuStep(b, seat, PROFILES[key])).toBe(true);
            expect(b.commands[0].command).toEqual(a.commands[0].command);
        });
    });

    it('強い手札は上げ、弱い手札は大きなベットに降りる（ふつう）', () => {
        const strongHand = makeGame(7, 3);
        const first = strongHand.turn;
        rig(strongHand, { holes: [] });
        strongHand.players[first].hole = ['AS', 'AH'];
        expect(['raise', 'allin']).toContain(suggest(strongHand, first).type);

        const weak = makeGame(7, 3);
        const w = weak.turn;
        weak.players[w].hole = ['7S', '2H'];
        act(weak, 'call', undefined, w); // 別の人に回す
        const next = weak.turn;
        weak.players[next].hole = ['7D', '2C'];
        act(weak, 'raise', 400);
        const victim = weak.turn;
        weak.players[victim].hole = ['8S', '3H'];
        expect(runCpuStep(weak, victim, PROFILES.normal)).toBe(true);
        expect(weak.commands.at(-1).command.type).toBe('fold');
    });

    it('ビューだけで決められる（CPU は、見える範囲の外を使わない）', () => {
        const game = makeGame(8, 3);
        const view = createGameView(game, game.turn);
        const text = JSON.stringify(view);
        game.players.forEach(p => {
            if (p.id !== game.turn) p.hole.forEach(card => expect(text.includes(`"${card}"`)).toBe(false));
        });
    });
});
