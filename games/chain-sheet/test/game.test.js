import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { emptySheet, mark, targetsOf, totalScore, areaScores } from '../public/js/sheet.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, suggest } from '../public/js/cpu-player.js';
import LocalGameController from '../public/js/game-controller.js';

const cpus = (n) => Array.from({ length: n }, (_, i) => ({ name: `c${i}`, isCPU: true }));
const play = (game, levels = []) => {
    for (let i = 0; i < 3000 && !game.isOver(); i++) runCpuStep(game, levels[game.actor()] ?? game.cpuLevel);
    return game;
};

describe('用紙', () => {
    it('赤の段がそろうと緑に印が付き、緑のボーナスへ続く', () => {
        const sheet = emptySheet();
        sheet.green = 3;
        sheet.red[0] = sheet.red[1] = sheet.red[2] = true;
        const got = [];
        mark(sheet, { area: 'red', cell: 3 }, 6, [], got);
        expect(got).toEqual(['green', 'reroll']);
        expect([sheet.green, sheet.rerolls]).toEqual([4, 1]);
    });

    it('場所を選ぶボーナスは、あとで選ぶ一覧に入る', () => {
        const sheet = emptySheet();
        sheet.green = 5;
        const choices = [];
        mark(sheet, { area: 'green', cell: 5 }, 2, choices);
        expect(choices).toEqual(['blue']);
    });

    it('紫は前より大きい目だけ。6のあとは何でもよい。白はどの色にも使える', () => {
        const sheet = emptySheet();
        sheet.purple = [4];
        const dice = { red: 1, blue: 2, green: 3, orange: 4, purple: 4, white: 5 };
        expect(targetsOf(sheet, 'purple', dice)).toEqual([]);
        sheet.purple = [4, 6];
        expect(targetsOf(sheet, 'purple', dice)).toHaveLength(1);
        expect(new Set(targetsOf(sheet, 'white', dice).map((t) => t.area))).toEqual(new Set(['red', 'blue', 'green', 'orange', 'purple']));
    });

    it('星は、点の一番低い欄の点がもう一度入る', () => {
        const sheet = emptySheet();
        sheet.stars = 2;
        sheet.green = 2;
        sheet.orange = [5];
        sheet.purple = [5];
        sheet.blue[0] = sheet.blue[1] = true;
        sheet.red = sheet.red.map((_, i) => i % 4 === 0);
        expect(areaScores(sheet)).toEqual({ red: 8, blue: 2, green: 3, orange: 5, purple: 5 });
        expect(totalScore(sheet)).toBe(23 + 4);
    });
});

describe('進行', () => {
    it('1〜4人の対局は最後まで進み、記録から同じ用紙になる', () => {
        for (const n of [1, 2, 3, 4]) {
            const game = play(new Game(cpus(n), { seed: 20 + n }));
            expect(game.isOver()).toBe(true);
            const back = Game.replay(cpus(n), game.persist().options, game.commands);
            expect(createGameView(back, 0)).toEqual(createGameView(game, 0));
        }
    });

    it('選んだ目より小さいダイスは盆へ移り、ビューにシードは入らない', () => {
        const game = new Game(cpus(2), { seed: 3 });
        while (game.pending.length) runCpuStep(game);
        game.applyCommand(0, { type: 'roll' });
        const move = game.moves()[0];
        const value = game.dice[move.die];
        const lower = game.rolled.filter((d) => d !== move.die && game.dice[d] < value);
        expect(game.applyCommand(0, { type: 'pick', ...move })).toBe(true);
        expect(game.tray).toEqual(expect.arrayContaining(lower));
        expect(JSON.stringify(createGameView(game, null))).not.toContain('"seed"');
        expect(game.applyCommand(1, { type: 'roll' })).toBe(false);
    });

    it('おすすめは、その席が打てる操作だけ', () => {
        const game = new Game(cpus(2), { seed: 4 });
        expect(suggest(game, 1 - game.actor())).toBeNull();
        expect(game.applyCommand(game.actor(), suggest(game, game.actor()))).toBe(true);
    });
});

describe('番の人が飛ばした回が混ざる盆', () => {
    // 番の人が3回目に付けられずに飛ばし、盆に使える目がない。紫は6のあとで、何でも入る形
    const stuck = () => {
        const game = new Game(cpus(2), { seed: 1 });
        Object.assign(game, { phase: 'passive', queue: [1], pending: [], tray: ['green'], picked: ['orange', 'blue', null] });
        game.dice = { red: 1, blue: 1, green: 1, orange: 2, purple: 1, white: 1 };
        const sheet = game.sheetOf(1);
        sheet.green = 4;
        sheet.orange = Array(10).fill(1);
        sheet.blue = sheet.blue.map(() => true);
        sheet.purple = [6];
        return game;
    };

    it('飛ばした分（空）は候補に入らない', () => {
        const game = stuck();
        expect(game.choices()).toEqual(['orange', 'blue']);
        expect(game.moves()).toEqual([]);
    });

    it('どの強さの CPU も人も、飛ばして先へ進める', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = stuck();
            expect(suggest(game, 1, level)).toEqual({ type: 'skip' });
            expect(runCpuStep(game, level)).toBe(true);
        }
    });
});

describe('強さ', () => {
    it('タイトルで選んだ強さが対局に入り、保存にも残る', () => {
        const controller = new LocalGameController({ players: [{ name: 'h' }, { name: 'c', isCPU: true }], options: { seed: 1, cpuLevel: 'strong' } });
        expect(controller.game.cpuLevel).toBe('strong');
        expect(controller.game.persist().options.cpuLevel).toBe('strong');
        controller.stop();
    });

    it('つよい は ふつう より、ふつう は やさしい より高い点を取る', () => {
        const total = (level) => Array.from({ length: 12 }, (_, i) => play(new Game(cpus(1), { seed: i + 1, cpuLevel: level })).score(0))
            .reduce((a, b) => a + b, 0);
        const [easy, normal, strong] = ['easy', 'normal', 'strong'].map(total);
        expect(normal).toBeGreaterThan(easy);
        expect(strong).toBeGreaterThan(normal);
    }, 60000);
});
