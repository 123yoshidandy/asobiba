import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { makeGame, playToEnd, snapshot } from './helpers.js';

describe('記録からの再現', () => {
    it('保存した記録から、同じゲームに戻る（途中でも、終わりでも）', () => {
        for (const options of [{ rounds: 5 }, { rounds: 10 }, { rounds: 20 }]) {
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

    it('時刻の付いた操作（オンライン）も再現できる', () => {
        const game = makeGame(22, { rounds: 5 }, 3);
        let t = 1000;
        for (let i = 0; i < 25 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const command = game.legalFor(seat).next ? { type: 'next' } : { type: 'stand' };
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

describe('ビューに入れてよい情報', () => {
    it('自分の札だけが見える。ほかの席の札は、勝負で開くまで null（枚数だけ分かる）。観戦者は全部 null', () => {
        const game = makeGame(23, {}, 3);
        const mine = createGameView(game, 1);
        expect(mine.players[1].cards.every(Boolean)).toBe(true);
        expect(mine.players[0].cards).toEqual([null, null]);
        expect(mine.players[2].cards).toEqual([null, null]);
        const spectator = createGameView(game, null);
        expect(spectator.players.every(p => p.cards.every(card => card === null))).toBe(true);
        expect(spectator.legal).toEqual({ hit: false, stand: false, next: false });
    });

    it('イベントも同じに絞る。配った札・引いた札は本人にだけ。開いたあとは全員に見える', () => {
        const game = makeGame(24, {}, 3);
        const view = createGameView(game, 2);
        const deal = view.events.find(e => e.type === 'deal');
        expect(deal.order.filter(o => o.card).every(o => o.to === 2)).toBe(true);
        expect(deal.state.players[0].cards).toEqual([null, null]);
        while (game.phase === 'play') game.applyCommand(game.actors()[0], { type: 'stand' });
        const after = createGameView(game, 2);
        expect(after.players.every(p => p.cards.every(Boolean))).toBe(true);
        expect(after.seen.length).toBe(6);
    });

    it('ビューにシード・山札・CPU の強さは入らない。ログに札の中身は出ない（勝負のときまで）', () => {
        const game = makeGame(25, { level: 'strong' }, 3);
        game.applyCommand(1, { type: 'hit' });
        const view = createGameView(game, 0);
        const text = JSON.stringify(view);
        expect(text).not.toContain('seed');
        expect(text).not.toContain('"deck"');
        expect(text).not.toContain('"level"');
        expect(view.logs.join('\n')).not.toMatch(/[♠♥♦♣]/);
    });
});
