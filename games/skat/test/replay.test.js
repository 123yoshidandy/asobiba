import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { makeGame, players, snapshot } from './helpers.js';

const cpuGame = (seed, options) => new Game(players(true), { seed, ...options });

function play(game, steps, level = 'strong') {
    for (let i = 0; i < steps && !game.isOver(); i++) runCpuStep(game, cpuActors(game)[0], PROFILES[level]);
    return game;
}

describe('記録からの再現', () => {
    it('保存した記録から、同じゲームに戻る（途中でも、終わりでも）', () => {
        for (const rounds of [6, 12]) {
            const midway = play(cpuGame(21, { rounds }), 70);
            const saved = JSON.parse(JSON.stringify(midway.persist()));
            expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(midway));

            const done = play(cpuGame(21, { rounds }), 6000, 'normal');
            expect(done.isOver()).toBe(true);
            const again = Game.replay(...Object.values(JSON.parse(JSON.stringify(done.persist()))));
            expect(snapshot(again)).toBe(snapshot(done));
            expect(again.winners).toEqual(done.winners);
        }
    });

    it('断られた操作は記録に残らず、状態も変わらない', () => {
        const game = makeGame(3);
        const before = snapshot(game);
        expect(game.applyCommand(0, { type: 'bid', value: 18 })).toBe(false);     // 自分の番ではない
        expect(game.applyCommand(1, { type: 'bid', value: 19 })).toBe(false);
        expect(game.applyCommand(1, { type: 'play', card: '7C' })).toBe(false);   // 今は出す場面ではない
        expect(game.applyCommand(1, { type: 'take' })).toBe(false);
        expect(snapshot(game)).toBe(before);
        expect(game.commands.length).toBe(0);
    });

    it('余計な項目は記録しない', () => {
        const game = makeGame(3);
        game.applyCommand(1, { type: 'bid', value: 18, extra: 'x'.repeat(100) });
        expect(game.commands.at(-1).command).toEqual({ type: 'bid', value: 18 });
    });

    it('記録が壊れていたら、再現は例外を投げる（画面は保存を消してタイトルに戻る）', () => {
        const game = makeGame(3);
        const saved = game.persist();
        expect(() => Game.replay(saved.players, saved.options, [{ playerId: 0, command: { type: 'play', card: 'ZZ' } }])).toThrow();
    });
});
