import { describe, expect, it, vi } from 'vitest';

// パズルの種類と CPU の見積もりはゲームごとのファイルなので、差し替える
vi.mock('../client/js/puzzles/registry.js', () => ({ PUZZLE_TYPE: { id: 'test' }, getType: () => null, DIFFICULTY_IDS: ['normal'] }));
vi.mock('../client/js/cpu-player.js', () => ({ cpuDurations: () => [], cumulative: () => [], normalizeLevel: (level) => level, LEVEL_OPTIONS: [] }));

const { createRaceDefinition } = await import('../client/js/race-definition.js');
const { standings, TIME_LIMIT_MS } = await import('../client/js/race.js');

const MINUTE = 60 * 1000;
const player = (name, isCPU, solvedAt) => ({ name, isCPU, left: false, solvedAt, penaltyMs: 0 });

describe('早解きレースの時間切れ', () => {
    it('CPU が制限時間より後に解く予定の問題は、解いたことにしない', () => {
        const game = {
            startAt: 1000,
            endsAt: 1000 + TIME_LIMIT_MS,
            phase: 'playing',
            players: [
                player('人', false, [5 * MINUTE, 10 * MINUTE, 20 * MINUTE, 25 * MINUTE, null]),
                player('CPU', true, [8 * MINUTE, 35 * MINUTE, 50 * MINUTE, 70 * MINUTE, 90 * MINUTE])
            ]
        };
        createRaceDefinition({ GameError: Error }).onDeadline({ game });
        expect(game.phase).toBe('end');
        expect(game.players[1].solvedAt).toEqual([8 * MINUTE, null, null, null, null]);
        expect(standings(game).map(row => [row.player.name, row.solved, row.total])).toEqual([['人', 4, null], ['CPU', 1, null]]);
    });
});
