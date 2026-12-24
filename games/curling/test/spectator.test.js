import { describe, it, expect } from 'vitest';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';

// 画面のコードを読むための、最小の代わり（id ごとに同じ部品を返す）
const el = () => ({ hidden: false, textContent: '', innerHTML: '', style: {}, showModal() {}, addEventListener() {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, querySelector: () => null, querySelectorAll: () => [] });
const parts = new Map();
const byId = (id) => parts.get(id) ?? parts.set(id, el()).get(id);
globalThis.MutationObserver = class { observe() {} };
globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }) };
globalThis.document = { addEventListener() {}, getElementById: byId, querySelector: () => null, querySelectorAll: () => [], documentElement: el(), head: el(), body: el(), createElement: el };
const { default: UI } = await import('../public/js/ui.js');

describe('観戦（カーリング）', () => {
    it('席のないビューで手が届き、操作は断られる', async () => {
        const server = createTestServer(definition);
        const clients = await server.createRoom(['あお', 'あか']);
        await clients[0].send('start');
        const watcher = server.connect();
        await watcher.send('join', { roomCode: clients[0].last('joined').roomCode, name: 'みる', spectate: true });
        expect(watcher.last('state').view.seat).toBeNull();
        const current = watcher.last('state').view.current;
        await watcher.send('command', { command: { type: 'throw', aim: 0, power: 0.52, curl: 'in', sweeps: [] } });
        expect(watcher.last('error')?.code).toBe('spectator');
        await clients[current].send('command', { command: { type: 'throw', aim: 0, power: 0.52, curl: 'in', sweeps: [] } });
        expect(watcher.last('state').view.events.some(e => e.type === 'throw')).toBe(true);
    });

    it('終局の結果が出て、「もう一度」は出ない', () => {
        const ui = Object.assign(Object.create(UI.prototype), { controller: { lobby: { spectator: true } }, view: { seat: null, over: true, winner: 1, end: 3, hammer: 0, scores: [[0, 1]], players: [{ id: 0, name: 'あお', total: 0, stonesLeft: 0 }, { id: 1, name: 'あか', total: 1, stonesLeft: 0 }] } });
        ui.showResult();
        expect(byId('result-title').textContent).toBe('あかの勝ち');
        expect(byId('again').hidden).toBe(true);
    });
});
