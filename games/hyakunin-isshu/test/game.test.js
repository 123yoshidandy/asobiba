import { describe, it, expect } from 'vitest';
import Game, { MAX_READS } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runUntil, suggest, planOf } from '../public/js/cpu-player.js';
import { updateWeak } from '../public/js/storage.js';
import LocalGameController from '../public/js/game-controller.js';
import definition from '../server/src/game-definition.js';

const two = [{ name: 'A' }, { name: 'B' }];
const reveal = (game, chars) => { while (game.reading.shown < chars) { const n = game.timeEvent(); game.applyCommand(n.seat, { ...n.command, t: n.due }); } };
const onField = (game) => { while (!game.cardOf(game.reading.no)) { const id = game.reading.id; for (const seat of [0, 1]) if (game.reading.id === id) game.applyCommand(seat, { type: 'pass', reading: id, t: game.lastT }); } };

describe('ルール', () => {
    it('読まれた札を取ると1枚、ちがう札はお手つきで −1 点', () => {
        const game = new Game(two, { seed: 3 });
        onField(game);
        reveal(game, 1);
        const { no, id } = game.reading;
        const other = game.field.find((c) => c.owner === null && c.no !== no).no;
        expect(game.applyCommand(0, { type: 'take', card: other, reading: id, t: game.lastT })).toBe(true);
        expect(game.score(0)).toBe(-1);
        expect(game.applyCommand(0, { type: 'take', card: no, reading: id, t: game.lastT })).toBe(false);
        expect(game.applyCommand(1, { type: 'take', card: no, reading: id, t: game.lastT })).toBe(true);
        expect(game.score(1)).toBe(1);
        expect(game.applyCommand(1, { type: 'take', card: other, reading: id, t: game.lastT })).toBe(false);
    });

    it('取られない場の札は、決まった回数だけ読んで流し、必ず終わる', () => {
        const game = new Game(two, { seed: 4, size: 10 });
        let guard = 0;
        while (!game.isOver && guard++ < 200) {
            const id = game.reading.id;
            for (const seat of [0, 1]) if (!game.isOver && game.reading.id === id) game.applyCommand(seat, { type: 'pass', reading: id, t: game.lastT });
        }
        expect(game.isOver).toBe(true);
        expect(game.field.every((c) => c.owner === -1)).toBe(true);
        expect(Object.values(game.reads).every((n) => n === MAX_READS)).toBe(true);
    });

    it('CPU を混ぜた対局は最後まで進み、記録から同じ局面になる', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const players = [{ name: 'h' }, { name: 'c', isCPU: true }, { name: 'd', isCPU: true }];
            const options = { seed: 11, level, size: 16 };
            const game = new Game(players, options);
            runUntil(game, 1e9);
            expect(game.isOver).toBe(true);
            expect(createGameView(Game.replay(players, options, game.commands), 0)).toEqual(createGameView(game, 0));
        }
    });

    it('ビューに、読んでいる歌の番号・まだ出ていない字・シードは入らない', () => {
        const game = new Game(two, { seed: 5 });
        reveal(game, 2);
        const view = createGameView(game, null);
        expect(view.reading.text.replace(/ /g, '')).toHaveLength(2);
        expect(view.reading).not.toHaveProperty('no');
        expect(JSON.stringify(view)).not.toMatch(/"seed"|"queue"|"focus"/);
    });

    it('おすすめは、1首に決まるまでは札を指さない', () => {
        const game = new Game(two, { seed: 6 });
        onField(game);
        expect(suggest(game, 0).type).toBe('pass');
        reveal(game, 8);
        while (!game.decided()) reveal(game, game.reading.shown + 1);
        expect(suggest(game, 0)).toMatchObject({ type: 'take', card: game.reading.no });
    });

    it('苦手な札は場に多く出る。お手つきや取られた歌は重くなり、取れれば軽くなる', () => {
        const focus = [1, 2, 3, 4, 5, 6];
        const game = new Game([{ name: 'A' }], { seed: 7, mode: 'practice', size: 12, focus });
        expect(focus.every((no) => game.field.some((c) => c.no === no))).toBe(true);
        expect(updateWeak({}, [{ type: 'take', seat: 1, no: 8, read: 1 }], 0)).toEqual({ 8: 1 });
        expect(updateWeak({ 8: 1 }, [{ type: 'take', seat: 0, no: 8, read: 2 }], 0)).toEqual({});
    });
});

describe('選んだ強さと枚数が効く', () => {
    const players = [{ name: 'h' }, { name: 'c', isCPU: true }];

    it('タイトルで選んだ設定が対局に入り、CPU は強いほど早く手を出す', () => {
        const gap = {};
        for (const level of ['easy', 'normal', 'strong']) {
            const { game } = new LocalGameController({ players, level, size: 16, speed: 'fast' }, {}, { autoStart: false });
            expect([game.level, game.size, game.speed]).toEqual([level, 16, 'fast']);
            gap[level] = Array.from({ length: 20 }, (_, i) => planOf(new Game(players, { seed: i + 1, level }), 1))
                .reduce((sum, plan) => sum + plan.at * 1000 + plan.delay, 0);
        }
        expect(gap.strong).toBeLessThan(gap.normal);
        expect(gap.normal).toBeLessThan(gap.easy);
    });

    it('ロビーで選んだ設定が、部屋の対局と保存から戻した対局に入る', () => {
        const settings = definition.settings.validate({ level: 'strong', size: 10, speed: 'slow' }, definition.settings.defaults());
        const game = definition.create({ players, settings, random: () => 0.5, now: 0 });
        const back = definition.restore(definition.persist(game));
        expect([back.level, back.size, back.speed, back.field.length]).toEqual(['strong', 10, 'slow', 10]);
    });
});
