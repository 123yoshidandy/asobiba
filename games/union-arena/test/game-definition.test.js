import { describe, it, expect } from 'vitest';
import { createDefinition } from '../server/src/game-definition.js';
import { DATA } from './fixtures.js';

const definition = createDefinition(DATA);
const create = () => definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings: definition.settings.defaults(), random: () => 0.3 });

describe('オンライン対戦のゲームの定義', () => {
    it('ビューに、シードや相手の手札の中身は入らない', () => {
        const game = create();
        for (const view of [definition.view(game, 0), definition.spectatorView(game)]) {
            const text = JSON.stringify(view);
            expect(text).not.toContain('seed');
            expect(text).not.toContain('rng');
            expect(view.players[1].hand).toBeNull();
        }
    });

    it('知らない操作は断る', () => {
        const game = create();
        let rejected = null;
        definition.actions.command({ game, seat: game.actor(), message: { command: { type: 'proxy' } }, reject: (r) => { rejected = r; } });
        expect(rejected).toBeTruthy();
        expect(game.commands).toEqual([]);
    });

    it('操作の欄が action だった初めの版の記録も、同じ局面に戻る', () => {
        const game = create();
        const seat = game.actor();
        expect(game.applyCommand(seat, { type: 'answer', choice: 1, redraw: false })).toBe(true);
        const saved = JSON.parse(JSON.stringify(definition.persist(game)));
        expect(saved.commands).toEqual([{ seat, command: { type: 'answer', choice: 1, redraw: false } }]);
        const old = { ...saved, commands: saved.commands.map((entry) => ({ seat: entry.seat, action: entry.command })) };
        expect(definition.view(definition.restore(old), 0)).toEqual(definition.view(game, 0));
    });

    it('設定の強さとデッキを読み替える', () => {
        const next = definition.settings.validate({ cpuLevel: 'hard', deck0: 'none' }, definition.settings.defaults());
        expect(next).toMatchObject({ cpuLevel: 'strong', deck0: 'test-a' });
        expect(() => definition.settings.validate({ cpuLevel: 3 }, definition.settings.defaults())).toThrow();
    });
});

describe('オンライン対戦の操作', () => {
    it('受け付ける欄だけを記録し、形のおかしい操作は断る', () => {
        const game = create();
        const seat = game.actor();
        const send = (command) => {
            let rejected = null;
            definition.actions.command({ game, seat, message: { command }, reject: (reason) => { rejected = reason; } });
            return rejected;
        };
        for (const bad of [{ type: 'move', uids: 'a' }, { type: 'move', uids: Array(100).fill(1) }, { type: 'answer', choice: '1' }, { type: 'constructor' }]) {
            expect(send(bad)).toBeTruthy();
        }
        expect(send({ type: 'answer', choice: 1, redraw: false, extra: 'x' })).toBeNull();
        expect(game.commands).toEqual([{ seat, command: { type: 'answer', choice: 1, redraw: false } }]);
        expect(definition.view(definition.restore(JSON.parse(JSON.stringify(definition.persist(game)))), 0)).toEqual(definition.view(game, 0));
    });
});
