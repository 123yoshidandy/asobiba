import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { makeGame, playToEnd, snapshot } from './helpers.js';

describe('記録からの再現', () => {
    it('保存した記録から、同じゲームに戻る（途中でも、終わりでも）', () => {
        for (const options of [{ decks: 6 }, { decks: 1, soft17: 'hit' }, { decks: 2, rounds: 10 }]) {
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

    it('途中の状態も、記録から同じに戻る。時刻の付いた操作（オンライン）も再現できる', () => {
        const game = makeGame(22, { rounds: 10 }, 3);
        let t = 1000;
        game.players.forEach(p => { p.isCPU = false; });
        for (let i = 0; i < 25 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const legal = game.legalFor(seat);
            const command = legal.bet ? { type: 'bet', amount: 20 } : legal.next ? { type: 'next' } : { type: 'stand' };
            expect(game.applyCommand(seat, command, t += 500)).toBe(true);
        }
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(saved.commands.every(c => Number.isFinite(c.t))).toBe(true);
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
        expect(again.phaseSince).toBe(game.phaseSince);
    });

    it('同じシードなら、同じシューから同じ札が配られる', () => {
        const a = makeGame(5, {}, 2);
        const b = makeGame(5, {}, 2);
        const c = makeGame(6, {}, 2);
        expect(a.shoe).toEqual(b.shoe);
        expect(a.shoe).not.toEqual(c.shoe);
    });

    it('ビューにシード・シュー・伏せ札は入らない。観戦者にも同じ', () => {
        const game = makeGame(23, {}, 3);
        [0, 1, 2].forEach(seat => game.applyCommand(seat, { type: 'bet', amount: 20 }));
        for (const view of [createGameView(game, 0), createGameView(game, null)]) {
            const text = JSON.stringify(view);
            expect(text).not.toContain('seed');
            expect(text).not.toContain('shoe"');
            expect(text).not.toContain('"level"');
            if (game.phase === 'play') expect(view.dealer.cards[1]).toBe(null);
        }
        expect(createGameView(game, null).legal.hit).toBe(false);
    });
});
