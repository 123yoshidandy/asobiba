import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { runCpuStep, normalizeLevel, CPU_STYLES, DEFAULT_TUNING } from '../public/js/cpu-player.js';
import { createCpuFollower } from '../public/js/cpu-follow.js';
import { deckOptions, PLAYERS } from './helpers.js';

const MAX_STEPS = 5000;
const CPU_PLAYERS = PLAYERS.map(player => ({ ...player, isCPU: true }));
const DECK_IDS = ['charizard', 'miraidon'];

function start(seed, level) {
    const options = { ...deckOptions(seed, DECK_IDS), ...(level ? { level } : {}) };
    const game = new Game(CPU_PLAYERS, options);
    game.setup();
    return { game, options };
}

function play(game, steps = MAX_STEPS) {
    let count = 0;
    while (game.phase !== 'end' && count < steps && runCpuStep(game)) count++;
    return count;
}

describe('CPU の強さ', () => {
    it('強さのない保存や知らない値は、ふつう', () => {
        expect(normalizeLevel(undefined)).toBe('normal');
        expect(normalizeLevel('?')).toBe('normal');
        expect(start(1).game.level).toBe('normal');
        expect(CPU_STYLES.normal.tuning).toBe(DEFAULT_TUNING);
    });

    it('強さを書いても書かなくても、ふつうは同じ対戦になる', () => {
        const plain = start(3).game;
        const normal = start(3, 'normal').game;
        play(plain);
        play(normal);
        expect(normal.commands).toEqual(plain.commands);
    });

    it('やさしいは、止まらずに決着し、同じシードで同じ対戦になって、記録から再現できる', () => {
        for (let seed = 1; seed <= 12; seed++) {
            const { game, options } = start(seed, 'easy');
            expect(play(game), `seed ${seed} が止まった`).toBeLessThan(MAX_STEPS);
            expect(game.phase).toBe('end');
            const again = start(seed, 'easy').game;
            play(again);
            expect(again.commands).toEqual(game.commands);
            expect(Game.replay(CPU_PLAYERS, options, game.commands).logs).toEqual(game.logs);
        }
    });

    it('裏のスレッドが決める手は、画面の側で打つ手と同じ', () => {
        // 画面の側を先に進めて、裏の側にはその記録を1手ずつ追わせる（テストは同じモジュールなので、交互には進めない）
        const { game, options } = start(2, 'strong');
        play(game, 24);
        const think = createCpuFollower();
        game.commands.forEach((expected, index) => {
            expect(think({ players: CPU_PLAYERS, options, commands: game.commands.slice(0, index) })).toEqual(expected);
        });
    }, 120000);

    it('持っている対戦と違う記録を渡されたら、作り直す', () => {
        const think = createCpuFollower();
        const first = start(4, 'normal');
        const second = start(5, 'normal');
        play(first.game, 10);
        play(second.game, 6);
        const before = [...second.game.commands];
        runCpuStep(second.game);
        think({ players: CPU_PLAYERS, options: first.options, commands: first.game.commands });
        const entry = think({ players: CPU_PLAYERS, options: second.options, commands: before });
        expect(entry).toEqual(second.game.commands.at(-1));
    });
});
