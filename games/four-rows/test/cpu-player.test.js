import { describe, it, expect } from 'vitest';
import { normalizeLevel, runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import Game from '../public/js/game.js';
import { runMatches, playMatch } from '../scripts/cpu-match.mjs';

describe('CPU', () => {
    it('知らない強さは、ふつうに読み替える', () => {
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('?')).toBe('normal');
    });

    it.each(['easy', 'normal', 'strong'])('%s どうしで最後まで進み、記録から同じ局面になる', (level) => {
        const { game } = playMatch({ profiles: [level, level, level], seed: 7 });
        expect(game.isOver()).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const back = Game.replay(saved.players, saved.options, saved.commands);
        expect(back.winners).toEqual(game.winners);
        expect(back.logs).toEqual(game.logs);
    }, 60000);

    it('同じ局面では、同じ手を選ぶ', () => {
        const make = () => new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed: 3 });
        const a = make();
        const b = make();
        for (let i = 0; i < 20; i++) {
            runCpuStep(a, a.actors()[0], PROFILES.strong);
            runCpuStep(b, b.actors()[0], PROFILES.strong);
        }
        expect(a.commands).toEqual(b.commands);
    });

    it('つよい > ふつう > やさしい', () => {
        const strong = runMatches({ games: 20, profiles: ['strong', 'normal'] });
        const normal = runMatches({ games: 20, profiles: ['normal', 'easy'] });
        expect(strong.wins[0]).toBeGreaterThan(strong.wins[1]);
        expect(normal.wins[0]).toBeGreaterThan(normal.wins[1]);
    }, 60000);
});

describe('試し打ち', () => {
    it('つよいは試し打ちで選び、ヒントは紙の見込みだけで選ぶ', () => {
        expect(PROFILES.strong.search.rollouts).toBeGreaterThan(0);
        expect(PROFILES.hint.search).toBeUndefined();
    });

    it('つよいは、ほかの人の公開前の白の選択で手が変わらない', () => {
        const game = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }, { name: 'c', isCPU: true }], { seed: 5 });
        let checked = 0;
        for (let i = 0; i < 80 && !game.isOver(); i++) {
            const actors = game.actors();
            if (game.phase === 'white' && actors.length === 3) {
                const choose = (other) => {
                    const copy = Game.replay(game.persist().players, game.persist().options, game.persist().commands);
                    if (other) copy.applyCommand(1, other);
                    const before = copy.commands.length;
                    runCpuStep(copy, 0, PROFILES.strong);
                    return copy.commands[before].command;
                };
                const move = game.moves(1)[0];
                expect(choose(move && { type: 'mark', row: move.row, num: move.num })).toEqual(choose({ type: 'pass' }));
                checked++;
            }
            runCpuStep(game, actors[0], PROFILES.normal);
        }
        expect(checked).toBeGreaterThan(0);
    });
});
