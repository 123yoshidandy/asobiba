import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';
import { chooseCommand, runCpuStep } from '../public/js/cpu-player.js';
import Game, { JACK, DETECTIVE } from '../public/js/game.js';
import { SUSPECTS } from '../public/js/data.js';
import { snapshot, newGame, setFaces } from './helpers.js';

const ctxFor = (game, seat, command) => {
    const ctx = { game, seat, message: { command }, rejected: null, ignored: false };
    ctx.reject = (reason) => { ctx.rejected = reason; };
    ctx.ignore = () => { ctx.ignored = true; };
    return ctx;
};

describe('オンライン対戦のゲームの定義', () => {
    const create = () => definition.create({ players: [{ name: 'J' }, { name: 'D', isCPU: true }], random: createRandom(5) });

    it('操作を受け付け、余計な項目は記録せず、記録から同じ状態を再現できる', () => {
        const game = create();
        const command = chooseCommand(definition.view(game, DETECTIVE), 'normal', () => 0.5);
        const ctx = ctxFor(game, DETECTIVE, { ...command, extra: 'x'.repeat(100) });
        definition.actions.command(ctx);
        expect(ctx.rejected).toBe(null);
        expect(game.commands.at(-1).command).toEqual(command);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(snapshot(definition.restore(saved))).toBe(snapshot(game));
    });

    it('通らない操作・知らない種類・番でない人の操作は断り、状態を変えない', () => {
        const game = create();
        const before = snapshot(game);
        [{ type: 'peek' }, null, 'alibi', { type: 'move', who: 'holmes', steps: 5 }].forEach(command => {
            const ctx = ctxFor(game, DETECTIVE, command);
            definition.actions.command(ctx);
            expect(ctx.rejected).toBeTruthy();
        });
        const ctx = ctxFor(game, JACK, chooseCommand({ ...definition.view(game, DETECTIVE), you: JACK, answering: [JACK] }, 'easy', () => 0));
        definition.actions.command(ctx);
        expect(ctx.rejected).toBeTruthy();
        expect(snapshot(game)).toBe(before);
    });

    it('CPU の番を最後まで進められる', () => {
        const game = create();
        game.players.forEach(p => { p.isCPU = true; });
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 100) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
        expect(definition.view(game, DETECTIVE).winner).toBe(game.winner);
    });

    it('対戦中に部屋を出た人の席は CPU が続ける', () => {
        const game = create();
        definition.onPlayerGone(ctxFor(game, null, null), { seat: 0, reason: 'left' });
        expect(game.players[0].isCPU).toBe(true);
        const ctx = ctxFor(game, null, null);
        definition.onPlayerGone(ctx, { seat: 1, reason: 'disconnected' });
        expect(ctx.ignored).toBe(true);
    });
});

describe('席1がジャックの対局', () => {
    const play = (jackSeat) => {
        const players = [{ name: 'J', isCPU: true, cpuLevel: 'normal' }, { name: 'D', isCPU: true, cpuLevel: 'normal' }];
        const game = new Game(jackSeat ? [players[1], players[0]] : players, { seed: 11, jackSeat });
        const views = [];
        while (!game.isOver() && views.length < 100) {
            runCpuStep(game);
            views.push([JACK, DETECTIVE, null].map(role => definition.view(game, role === null ? null : game.seatOfRole(role))));
        }
        return { game, views };
    };

    it('役が同じ側のビューは全手で同じになり、勝った席は役の席で、記録から再現できる', () => {
        const a = play(0);
        const b = play(1);
        expect(b.views).toEqual(a.views);
        expect(b.game.winner).toBe(1 - a.game.winner);
        const saved = JSON.parse(JSON.stringify(definition.persist(b.game)));
        expect(saved.options.jackSeat).toBe(1);
        expect(snapshot(definition.restore(saved))).toBe(snapshot(b.game));
        expect(a.game.persist().options).not.toHaveProperty('jackSeat');
    });
});

describe('ビューで隠すもの', () => {
    it('ジャックの正体・アリバイの山・ジャック側の札は、刑事側と観戦者に入らない', () => {
        const game = newGame(9);
        // 偶数ラウンドにして、ジャック側にアリバイを引かせる
        setFaces(game, ['holmes', 'watson', 'rotate', 'joker']);
        game.applyCommand(DETECTIVE, { type: 'move', who: 'holmes', steps: 1 });
        game.applyCommand(JACK, { type: 'move', who: 'watson', steps: 1 });
        game.applyCommand(JACK, { type: 'joker', who: 'toby', steps: 0 });
        game.applyCommand(DETECTIVE, { type: 'rotate', tile: 4, rot: (game.tiles[4].rot + 1) % 4 });
        if (!game.isOver()) expect(game.applyCommand(JACK, { type: 'alibi' })).toBe(true);
        const card = game.jackCards[0];
        for (const view of [definition.view(game, DETECTIVE), definition.spectatorView(game)]) {
            expect(view.jack).toBe(null);
            expect(view.jackCards).toBe(null);
            expect(view.totalHourglasses).toBe(null);
            expect(view.jackCardCount).toBe(1);
            const json = JSON.stringify(view);
            expect(json).not.toContain('"deck"');
            expect(json).not.toContain('seed');
            expect(json).not.toContain('cpuSalt');
            // ジャック側の札の名前は、出来事にもログにも入らない
            // （回した・入れ替えたタイルと目撃は、盤の上で全員に見えているので、同じ名前が出ることがある）
            const hidden = view.events.filter(e => !['rotate', 'exchange', 'witness'].includes(e.type));
            expect(JSON.stringify(hidden)).not.toContain(card);
            const drawn = view.events.filter(e => e.type === 'alibi');
            expect(drawn.map(e => Object.keys(e).sort())).toEqual([['seat', 'seq', 'type']]);
            const logs = view.logs.filter(l => !/タイルを|目撃/.test(l));
            expect(logs.some(l => l.includes('アリバイ'))).toBe(true);
            expect(logs.join('')).not.toContain(SUSPECTS.find(x => x.key === card).name);
        }
        const mine = definition.view(game, JACK);
        expect(mine.jack).toBe(game.jack);
        expect(mine.jackCards).toEqual([card]);
        expect(mine.deckCount).toBe(game.deck.length);
    });

    it('終わったら、正体と札を全員に見せる', () => {
        const game = newGame(10);
        game.players.forEach(p => { p.isCPU = true; });
        let steps = 0;
        while (!game.isOver() && steps++ < 100) runCpuStep(game);
        const view = definition.view(game, DETECTIVE);
        expect(view.jack).toBe(game.jack);
        expect(view.jackCards).toEqual(game.jackCards);
    });
});
