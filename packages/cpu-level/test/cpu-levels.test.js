import { describe, expect, it } from 'vitest';
import { CPU_LEVELS, STANDARD_ALIASES, createNormalizeLevel, createStallGuard } from '../src/cpu-levels.js';

// 各ゲームの cpu-player.js が持っていた normalizeLevel の入出力（変種ごと）を固定する。
// ゲームの本数は、置き換え前に全ゲームの normalizeLevel を実際に呼んで数えたもの（sokoban を除く、puzzle-kit の写しを除く）
const PROBES = ['easy', 'normal', 'strong', 'hard', 'expert', 'master', 'practice', 'novice', 'beginner', 'casual', '見習い', '', 'x', 'random', 'greedy', 'grow', undefined, null, 0, 1, true, {}, []];

const VARIANTS = {
    '標準（hard・expert・master → strong、practice・novice・見習い → easy）': {
        make: () => createNormalizeLevel(),
        expected: { easy: 'easy', normal: 'normal', strong: 'strong', hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy', '見習い': 'easy' }
    },
    '見習いなし': {
        make: () => createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' } }),
        expected: { easy: 'easy', normal: 'normal', strong: 'strong', hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' }
    },
    'strong だけ（hard・expert・master）': {
        make: () => createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong' } }),
        expected: { easy: 'easy', normal: 'normal', strong: 'strong', hard: 'strong', expert: 'strong', master: 'strong' }
    },
    'strong だけ（hard・expert）': {
        make: () => createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong' } }),
        expected: { easy: 'easy', normal: 'normal', strong: 'strong', hard: 'strong', expert: 'strong' }
    },
    'beginner あり（見習いなし）': {
        make: () => createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy', beginner: 'easy' } }),
        expected: { easy: 'easy', normal: 'normal', strong: 'strong', hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy', beginner: 'easy' }
    },
    '標準 + greedy（hey-thats-my-fish）': {
        make: () => createNormalizeLevel({ extraIds: ['greedy'] }),
        expected: { easy: 'easy', normal: 'normal', strong: 'strong', hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy', '見習い': 'easy', greedy: 'greedy' }
    },
    '標準 + grow（ingenious）': {
        make: () => createNormalizeLevel({ extraIds: ['grow'] }),
        expected: { easy: 'easy', normal: 'normal', strong: 'strong', hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy', '見習い': 'easy', grow: 'grow' }
    }
};

describe('normalizeLevel の変種ごとの入出力', () => {
    for (const [name, { make, expected }] of Object.entries(VARIANTS)) {
        it(name, () => {
            const normalizeLevel = make();
            for (const probe of PROBES) {
                const want = typeof probe === 'string' && Object.hasOwn(expected, probe) ? expected[probe] : 'normal';
                expect(normalizeLevel(probe), `入力 ${JSON.stringify(probe)}`).toBe(want);
            }
        });
    }
});

describe('createNormalizeLevel', () => {
    it('Object.prototype の名前や、関数・シンボルを入れても normal', () => {
        const normalizeLevel = createNormalizeLevel();
        for (const id of ['toString', 'constructor', '__proto__', 'hasOwnProperty', 'valueOf', () => {}, Symbol('x'), NaN]) {
            expect(normalizeLevel(id)).toBe('normal');
        }
    });

    it('読み替え表は空でもよい（今の3つだけ通る）', () => {
        const normalizeLevel = createNormalizeLevel({ aliases: {} });
        expect(normalizeLevel('strong')).toBe('strong');
        expect(normalizeLevel('hard')).toBe('normal');
    });

    it('読み替え先が知らない id なら、作るときに止める', () => {
        expect(() => createNormalizeLevel({ aliases: { hard: 'super' } })).toThrow();
        expect(() => createNormalizeLevel({ aliases: { hard: 'greedy' }, extraIds: ['greedy'] })).not.toThrow();
    });

    it('CPU_LEVELS は easy・normal・strong の順、標準の読み替え表は凍結されている', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        expect(Object.isFrozen(STANDARD_ALIASES)).toBe(true);
    });
});

describe('createStallGuard', () => {
    const game = () => ({ commands: [] });
    const miss = (guard, g) => guard.record(g, g.commands.length);

    it('同じ局面で3回進まなければ、3回目だけ知らせて止める', () => {
        const guard = createStallGuard();
        const g = game();
        expect([miss(guard, g), miss(guard, g)]).toEqual([false, false]);
        expect(guard.stopped(g)).toBe(false);
        expect(miss(guard, g)).toBe(true);
        expect(guard.stopped(g)).toBe(true);
        expect(miss(guard, g)).toBe(false);
    });

    it('局面が進む・別の game になると数え直す', () => {
        const guard = createStallGuard();
        const g = game();
        [1, 2, 3].forEach(() => miss(guard, g));
        g.commands.push('人の操作');
        expect(guard.stopped(g)).toBe(false);
        expect(miss(guard, g)).toBe(false);
        expect(guard.stopped(game())).toBe(false);
    });
});
