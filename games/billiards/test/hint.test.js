import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, suggestDetail, chooseCpuCommand, PROFILES } from '../public/js/cpu-player.js';

const newGame = (seed) => new Game([{ name: 'P0' }, { name: 'P1' }], { seed });
const snapshot = (game) => JSON.stringify({ state: game.state, commands: game.commands });

describe('ヒント（おすすめの手）', () => {
    it('自分の番に、通る手を返す。状態は変えない。ブレイクは手球の置き場所つき', () => {
        const game = newGame(1);
        const before = snapshot(game);
        const command = suggest(game, game.current);
        expect(snapshot(game)).toBe(before);
        expect(command.type).toBe('shoot');
        expect(command.cue).toBeTruthy();
        expect(game.applyCommand(game.current, command), game.lastError).toBe(true);
    });

    it('おすすめの手だけを打っても、最後まで進む', () => {
        for (const seed of [2, 3]) {
            const game = newGame(seed);
            for (let i = 0; i < 300 && !game.isOver(); i++) {
                const seat = game.current;
                const before = snapshot(game);
                const command = suggest(game, seat);
                expect(snapshot(game)).toBe(before); // 求めるだけでは状態を変えない
                expect(game.applyCommand(seat, command), game.lastError).toBe(true);
            }
            expect(game.isOver(), `シード ${seed}`).toBe(true);
        }
    });

    it('手番でない人・終わったゲームには出さない', () => {
        const game = newGame(3);
        expect(suggest(game, 1 - game.current)).toBe(null);
        expect(suggestDetail(game, 1 - game.current)).toBe(null);
        game.state.winner = 0;
        expect(suggest(game, 0)).toBe(null);
    });

    it('CPU の強さによらない（つよいと同じ読みで、ぶれなしに選ぶ）', () => {
        const game = newGame(4);
        game.applyCommand(game.current, suggest(game, game.current));
        const seat = game.current;
        const first = suggest(game, seat);
        game.level = 'easy'; // ゲームに持たせた強さは、ヒントに関わらない
        expect(suggest(game, seat)).toEqual(first);
        // つよいの CPU の手は、ぶれを足しただけ（向きがほぼ同じ）
        const cpu = chooseCpuCommand(game, seat, PROFILES.strong);
        expect(Math.abs(cpu.dx - first.dx) + Math.abs(cpu.dy - first.dy)).toBeLessThan(0.01);
        expect(cpu.spin).toBe(first.spin);
    });

    it('狙うボール・ポケット・強さの目安を返す', () => {
        const game = newGame(5);
        game.applyCommand(game.current, suggest(game, game.current));
        for (let i = 0; i < 6 && !game.isOver(); i++) {
            const seat = game.current;
            const detail = suggestDetail(game, seat);
            expect(detail.power).toBe(detail.command.power);
            if (detail.pocket !== null) {
                expect(detail.pocket).toBeGreaterThanOrEqual(0);
                expect(detail.pocket).toBeLessThan(6);
                expect(detail.ball).toBeGreaterThanOrEqual(1);
            }
            game.applyCommand(seat, detail.command);
        }
    });
});
