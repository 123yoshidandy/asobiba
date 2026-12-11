import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（カードゴルフ）', () => {
    it('伏せた札は自分の分も届かず、山札から引いた札は引いた人にだけ届く', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('addCpu');
        await a.send('start');
        // 人2人が、最初の2枚を表にし終え、手番が来たら山札から1枚引く（CPU の席は自動で進む）
        const clients = [a, b];
        const grid = (client, seat) => client.last('state').view.players[seat].grid;
        for (let guard = 0; guard < 40; guard++) {
            const view = a.last('state').view;
            if (view.step === 'draw' && view.turn < 2) break;
            const seat = view.turn;
            if (view.step === 'setup' && seat < 2) {
                const pos = grid(clients[seat], seat).findIndex(card => card === null);
                await clients[seat].send('command', { command: { type: 'reveal', pos } });
            } else {
                await new Promise(resolve => setTimeout(resolve, 5));
            }
        }
        const turn = a.last('state').view.turn;
        const mover = clients[turn];
        const other = clients[1 - turn];
        await mover.send('command', { command: { type: 'draw' } });
        const mine = mover.last('state').view;
        const theirs = other.last('state').view;
        expect(mine.held).toBeTruthy();
        expect(theirs.held).toBe(null);
        expect(theirs.holding).toEqual({ seat: turn, source: 'deck', card: null });
        expect(theirs.events.at(-1)).toMatchObject({ type: 'draw', card: null });
        // 引いた札は、表になった札・捨て札にあるときのほかは、ほかの人の画面のどこにもない
        const seenByOther = new Set([...theirs.discards, ...theirs.players.flatMap(p => p.grid.filter(Boolean))]);
        if (!seenByOther.has(mine.held)) expect(JSON.stringify(theirs).includes(`"${mine.held}"`)).toBe(false);
        // 伏せた札は、自分の分も届かない
        [mine, theirs].forEach(view => view.players.forEach(p => expect(p.grid.filter(Boolean).length).toBeLessThanOrEqual(2)));
        expect(JSON.stringify(theirs)).not.toContain('seed');
    });
});
