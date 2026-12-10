import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { makeGame, players, playToEnd, snapshot } from './helpers.js';

describe('記録からの再現', () => {
    it('保存した記録から、同じゲームに戻る（途中でも、終わりでも）', () => {
        for (const options of [{ rounds: 10 }, { rounds: 30 }, { rounds: 20, startChips: 200 }]) {
            const midway = makeGame(21, options, 4);
            midway.players.forEach(p => { p.isCPU = true; });
            for (let i = 0; i < 40; i++) runCpuStep(midway, cpuActors(midway)[0], PROFILES.strong);
            const saved = JSON.parse(JSON.stringify(midway.persist()));
            expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(midway));

            const game = playToEnd(makeGame(21, options, 4), ['easy', 'normal', 'strong', 'normal']);
            const done = JSON.parse(JSON.stringify(game.persist()));
            const again = Game.replay(done.players, done.options, done.commands);
            expect(snapshot(again)).toBe(snapshot(game));
            expect(again.isOver()).toBe(true);
        }
    });

    it('遊び放題も、記録から戻る（やめるで終わる）', () => {
        const game = new Game(players(1), { seed: 5, mode: 'free' });
        for (let i = 0; i < 6; i++) {
            game.applyCommand(0, { type: 'bet', bets: [{ key: 'n:7', amount: 5 }, { key: 'red', amount: 10 }] });
            game.applyCommand(0, { type: 'next' });
        }
        game.applyCommand(0, { type: 'quit' });
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
        expect(again.options.mode).toBe('free');
        expect(again.history).toEqual(game.history);
    });

    it('途中の状態も、記録から同じに戻る。時刻の付いた操作（オンライン）も再現できる', () => {
        const game = makeGame(22, { rounds: 10 }, 3);
        let t = 1000;
        for (let i = 0; i < 25 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const legal = game.legalFor(seat);
            const command = legal.bet ? { type: 'bet', bets: [{ key: 'doz:2', amount: 20 }] } : { type: 'next' };
            expect(game.applyCommand(seat, command, t += 500)).toBe(true);
        }
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(saved.commands.every(c => Number.isFinite(c.t))).toBe(true);
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
        expect(again.phaseSince).toBe(game.phaseSince);
    });

    it('同じシードなら、同じ順で同じ目が出る', () => {
        const run = (seed) => {
            const game = makeGame(seed, { rounds: 10 }, 2);
            playToEnd(game);
            return game.history;
        };
        expect(run(5)).toEqual(run(5));
        expect(run(5)).not.toEqual(run(6));
    });

    it('ビューにシードは入らない。ほかの席のベットは、玉が回るまで入らない。観戦者にも同じ', () => {
        const game = makeGame(23, {}, 3);
        game.applyCommand(0, { type: 'bet', bets: [{ key: 'n:3', amount: 50 }] });
        for (const view of [createGameView(game, 1), createGameView(game, null)]) {
            const text = JSON.stringify(view);
            expect(text).not.toContain('seed');
            expect(text).not.toContain('"level"');
            expect(view.players[0].bets).toEqual([]);
            expect(view.players[0].betPlaced).toBe(true);
            expect(view.myBets).toEqual([]);
        }
        expect(createGameView(game, 0).myBets).toEqual([{ key: 'n:3', amount: 50, hit: null }]);   // 自分の賭けは見える
        expect(createGameView(game, null).legal.bet).toBe(null);
        [1, 2].forEach(seat => game.applyCommand(seat, { type: 'bet', bets: [] }));
        expect(createGameView(game, 1).players[0].bets).toHaveLength(1);   // 玉が回ったら全員に見える
        expect(createGameView(game, 1).lastBets).toEqual([]);
        expect(createGameView(game, 0).lastBets).toEqual([{ key: 'n:3', amount: 50 }]);
    });
});
