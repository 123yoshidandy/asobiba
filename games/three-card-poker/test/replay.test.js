import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { makeGame, playToEnd, snapshot } from './helpers.js';

describe('記録からの再現', () => {
    it('保存した記録から、同じゲームに戻る（途中でも、終わりでも）', () => {
        for (const options of [{ rounds: 20 }, { rounds: 10 }, { rounds: 30, startChips: 300 }]) {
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
        for (let i = 0; i < 25 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const legal = game.legalFor(seat);
            const command = legal.bet ? { type: 'bet', ante: 20, pairPlus: 10 } : legal.next ? { type: 'next' } : { type: i % 2 ? 'play' : 'fold' };
            expect(game.applyCommand(seat, command, t += 500)).toBe(true);
        }
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(saved.commands.every(c => Number.isFinite(c.t))).toBe(true);
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
        expect(again.phaseSince).toBe(game.phaseSince);
    });

    it('同じシードなら、同じ山札から同じ札が配られる', () => {
        const a = makeGame(5, {}, 2);
        const b = makeGame(5, {}, 2);
        const c = makeGame(6, {}, 2);
        expect(a.deck).toEqual(b.deck);
        expect(a.deck).not.toEqual(c.deck);
    });
});

describe('ビューに見せてよいものだけ', () => {
    it('シード・山札・CPU の強さは入らない。観戦者にも同じ', () => {
        const game = makeGame(23, { level: 'strong' }, 3);
        [0, 1, 2].forEach(seat => game.applyCommand(seat, { type: 'bet', ante: 20 }));
        for (const view of [createGameView(game, 0), createGameView(game, null)]) {
            const text = JSON.stringify(view);
            expect(text).not.toContain('seed');
            expect(text).not.toContain('deck');
            expect(text).not.toContain('"level"');
        }
        expect(createGameView(game, null).legal.play).toBe(false);
    });

    it('勝負（showdown）まで、自分の札だけが見える。ディーラーの札は誰にも見えない', () => {
        const game = makeGame(24, {}, 3);
        [0, 1, 2].forEach(seat => game.applyCommand(seat, { type: 'bet', ante: 20 }));
        expect(game.phase).toBe('decide');
        for (const seat of [0, 1, 2]) {
            const view = createGameView(game, seat);
            view.players.forEach(p => expect(p.hand.cards.every(Boolean)).toBe(p.id === seat));
            expect(view.dealer.cards).toEqual([null, null, null]);
            // 出来事にも、ほかの席の札・ディーラーの札は入らない
            for (const event of view.events) {
                event.state.players.forEach(p => {
                    if (p.id !== seat && p.hand) expect(p.hand.cards.every(c => c === null)).toBe(true);
                });
                expect(event.state.dealer.cards.every(c => c === null)).toBe(true);
                if (event.type === 'deal') event.order.forEach(o => expect(o.card === null).toBe(o.to !== seat));
            }
        }
        const spectator = createGameView(game, null);
        expect(spectator.players.every(p => p.hand.cards.every(c => c === null))).toBe(true);
        // 勝負のあとは、全員の手が開く
        game.players.forEach(p => { game.applyCommand(p.id, { type: 'fold' }); });
        const after = createGameView(game, 0);
        expect(after.showdown).toBe(true);
        expect(after.dealer.cards.every(Boolean)).toBe(true);
        expect(after.players.every(p => p.hand.cards.every(Boolean))).toBe(true);
    });
});
