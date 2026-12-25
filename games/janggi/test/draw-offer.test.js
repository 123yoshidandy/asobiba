import { describe, it, expect, vi } from 'vitest';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import Game from '../public/js/game.js';
import { bindDrawOffer, paintDrawOffer } from '../public/js/draw-offer-ui.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, isCpuTurn, wantsDraw, DRAW_MIN_PLY } from '../public/js/cpu-player.js';

const HUMANS = [{ name: 'A', isCPU: false }, { name: 'B', isCPU: false }];
// 同じ手の繰り返しで終局しないように、手数で選ぶ手を変える
const move = (game) => {
    const moves = game.moves();
    const m = moves[(game.ply * 7 + 3) % moves.length];
    return game.applyCommand(game.current, { type: 'move', from: m.from, to: m.to });
};
const start = (players = HUMANS) => {
    const game = new Game(players);
    game.applyCommand(game.actors()[0], { type: 'setup', formation: 0 });
    game.applyCommand(game.actors()[0], { type: 'setup', formation: 0 });
    return game;
};
const type = (name) => ({ type: name });

describe('引き分けの提案と投了', () => {
    it('受けると合意の引き分けになり、記録から再現できる', () => {
        const game = start();
        const offerer = game.current;
        expect(game.applyCommand(offerer, type('offerDraw'))).toBe(true);
        expect(game.actors()).toEqual([1 - offerer]);
        expect(createGameView(game, null).drawOffer).toBe(offerer);
        expect(createGameView(game, offerer).moves).toEqual([]);
        expect(game.applyCommand(1 - offerer, type('acceptDraw'))).toBe(true);
        expect([game.isOver(), game.winner]).toEqual([true, null]);
        const { players, options, commands } = game.persist();
        expect(createGameView(Game.replay(players, options, commands), 0)).toEqual(createGameView(game, 0));
    });

    it('答えるまで指せず、自分の提案や手番でない提案は断る', () => {
        const game = start();
        const offerer = game.current;
        expect(game.applyCommand(1 - offerer, type('offerDraw'))).toBe(false);
        expect(game.applyCommand(offerer, type('acceptDraw'))).toBe(false);
        game.applyCommand(offerer, type('offerDraw'));
        const length = game.commands.length;
        expect(game.applyCommand(offerer, type('acceptDraw'))).toBe(false);
        expect(game.applyCommand(offerer, type('declineDraw'))).toBe(false);
        expect(move(game)).toBe(false);
        expect(game.commands.length).toBe(length);
    });

    it('断られたら、自分が10手指すまで提案できない', () => {
        const game = start();
        const offerer = game.current;
        game.applyCommand(offerer, type('offerDraw'));
        expect(game.applyCommand(1 - offerer, type('declineDraw'))).toBe(true);
        expect(createGameView(game, offerer).drawOffer).toBeUndefined();
        for (let i = 0; i < 10; i++) {
            expect(game.applyCommand(offerer, type('offerDraw'))).toBe(false);
            expect(move(game)).toBe(true);
            expect(move(game)).toBe(true);
        }
        expect(game.applyCommand(offerer, type('offerDraw'))).toBe(true);
    });

    it('投了は手番でなくてもでき、相手の勝ちになる', () => {
        const game = start();
        const seat = 1 - game.current;
        expect(game.applyCommand(seat, type('resign'))).toBe(true);
        expect([game.isOver(), game.winner]).toEqual([true, 1 - seat]);
        const { players, options, commands } = game.persist();
        expect(Game.replay(players, options, commands).winner).toBe(1 - seat);
    });

    it('CPU は序盤の提案を断り、同じ局面なら同じ答えを返す', () => {
        const game = start([HUMANS[0], { name: 'CPU', isCPU: true, cpuLevel: 'easy' }]);
        if (game.current !== 0) move(game);
        game.applyCommand(0, type('offerDraw'));
        expect(isCpuTurn(game)).toBe(true);
        expect(runCpuStep(game)).toBe(true);
        expect([game.drawOffer, game.isOver()]).toEqual([null, false]);
        const view = { ...createGameView(start(), 0), ply: DRAW_MIN_PLY };
        expect(wantsDraw(view)).toBe(true);
        expect(wantsDraw({ ...view, ply: DRAW_MIN_PLY - 1 })).toBe(false);
    });

    it('持ち時間があっても、提案と返事を含めて再現できる', () => {
        const game = new Game(HUMANS, { clock: { main: 600000 } });
    game.applyCommand(game.actors()[0], { type: 'setup', formation: 0 });
    game.applyCommand(game.actors()[0], { type: 'setup', formation: 0 });
        game.applyCommand(game.current, type('offerDraw'), 3000);
        game.applyCommand(game.actors()[0], type('declineDraw'), 2000);
        move(game);
        const { players, options, commands } = game.persist();
        expect(Game.replay(players, options, commands).clock).toEqual(game.clock);
    });

    it('オンラインでは、答える席の返事だけを受け付ける', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['A', 'B']);
        await a.send('start');
        const seats = [a, b];
        for (let i = 0; i < 2; i++) await seats[a.last('state').view.current].send('command', { command: { type: 'setup', formation: 0 } });
        const offerer = a.last('state').view.current;
        await seats[offerer].send('command', { command: type('offerDraw') });
        await seats[offerer].send('command', { command: type('acceptDraw') });
        expect(a.last('state').view.over).toBe(false);
        expect(a.last('state').view.drawOffer).toBe(offerer);
        await seats[1 - offerer].send('command', { command: type('acceptDraw') });
        expect([a.last('state').view.over, a.last('state').view.winner]).toEqual([true, null]);
    });
});

describe('並びを選んでいる間の、提案のボタン', () => {
    it('押せて、理由を出し、提案は送らない', () => {
        const elements = new Map();
        const element = (selector) => {
            if (!elements.has(selector)) {
                const listeners = {};
                elements.set(selector, { listeners, addEventListener: (name, fn) => { listeners[name] = fn; }, close() {}, showModal() {} });
            }
            return elements.get(selector);
        };
        vi.stubGlobal('document', { querySelector: element });
        try {
            const view = createGameView(new Game(HUMANS), 0);
            const toasts = [];
            const sent = [];
            const ui = { view, controller: { send: (c) => sent.push(c) }, hotseat: () => false, nameOf: () => 'A', toast: (m) => toasts.push(m) };
            bindDrawOffer(ui);
            paintDrawOffer(ui, view);
            expect(element('#offer-draw').disabled).toBe(false);
            element('#offer-draw').listeners.click();
            expect(toasts).toEqual(['並びを決めてから提案できます']);
            expect(sent).toEqual([]);
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
