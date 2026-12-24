import { describe, it, expect } from 'vitest';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors } from '../public/js/cpu-player.js';
import { handWaits } from '../public/js/seventeen.js';

const create = (seed, length = 'east') => new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed, length, seventeen: true });

function play(game, until = (g) => g.isOver()) {
    for (let i = 0; i < 1000 && !until(game); i++) expect(runCpuStep(game, cpuActors(game)[0])).toBe(true);
    return game;
}

describe('17歩', () => {
    it('34枚ずつ配り、CPU どうしで終局まで進み、記録から同じ対局になる', () => {
        const game = create(11);
        expect(game.h.hands.map(h => h.length)).toEqual([34, 34]);
        play(game);
        expect(game.final).toHaveLength(2);
        const saved = game.persist();
        const back = Game.replay(saved.players, saved.options, saved.commands);
        expect(createGameView(back, 0)).toEqual(createGameView(game, 0));
    });

    it('テンパイしていない13枚と、手元にない牌は断る', () => {
        const game = create(3);
        const pool = game.h.hands[0];
        const noten = pool.filter((_, i) => i % 2 === 0).slice(0, 13);
        if (handWaits(noten).length === 0) {
            expect(game.applyCommand(0, { type: 'select', tiles: noten })).toBe(false);
            expect(game.lastError).toContain('テンパイ');
        }
        expect(game.applyCommand(0, { type: 'select', tiles: game.h.hands[1].slice(0, 13) })).toBe(false);
        expect(game.applyCommand(0, { type: 'discard', tile: pool[0] })).toBe(false);
    });

    it('相手の34枚と選んだ手が違っても、局が終わるまでビューは変わらない', () => {
        const a = create(21);
        const b = create(21);
        // 相手（席1）の手元を、席0と王牌に使っていない牌に入れ替える
        const used = new Set([...b.h.hands.flat(), b.h.dora, b.h.ura]);
        const others = Array.from({ length: 136 }, (_, i) => i).filter(id => !used.has(id));
        b.h.hands[1] = others.slice(0, 34);
        expect(createGameView(b, 0)).toEqual(createGameView(a, 0));
        expect(createGameView(b, null)).toEqual(createGameView(a, null));
        runCpuStep(a, 1);
        runCpuStep(b, 1, 'easy');
        if (a.h.chosen[1]) {
            expect(createGameView(b, 0)).toEqual(createGameView(a, 0));
            expect(createGameView(b, null)).toEqual(createGameView(a, null));
        }
    });

    it('自分の捨て牌に待ちがあるとロンできない', () => {
        const game = play(create(5), g => g.phase === 'discard');
        const wait = handWaits(game.h.chosen[0])[0];
        game.h.discards[0].push(wait * 4);
        expect(game.isFuriten(0)).toBe(true);
        expect(game.ronValue(0, wait * 4 + 1, { ippatsu: false, houtei: false })).toBe(null);
    });

    it('オンラインの部屋は、設定で17歩を選ぶと2人で始まる', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('start');
        expect(a.last('error').message).toContain('17歩');
        await a.send('setSettings', { settings: { count: '2', tiles: 'clear' } });
        await a.send('start');
        expect(a.last('error').message).toContain('透ける牌');
        await a.send('setSettings', { settings: { tiles: 'normal' } });
        await a.send('start');
        const view = b.last('state').view;
        expect(view.seventeen).toBe(true);
        expect(view.players[0].pool).toBe(null);
        expect(view.players[1].pool).toHaveLength(34);
    });
});
