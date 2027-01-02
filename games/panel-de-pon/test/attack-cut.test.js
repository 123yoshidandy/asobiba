import { describe, it, expect, vi, beforeEach } from 'vitest';

// 画面のコードを読むための、何を読んでも呼んでも同じものを返す空の部品。window の受け口だけは覚える
const blank = () => new Proxy(function () {}, {
    get: (target, key) => {
        if (key === Symbol.toPrimitive) return () => 0;
        if (key === Symbol.iterator) return function* () {};
        if (key === 'then') return undefined;
        if (key === 'open') return false; // 窓はどれも閉じている
        if (!(key in target) || key === 'length' || key === 'name') target[key] = blank();
        return target[key];
    },
    set: (target, key, value) => { Object.defineProperty(target, key, { value, writable: true, configurable: true }); return true; },
    apply: () => blank(),
    construct: () => blank()
});

const handlers = {};
let next = null;
const emit = (type) => (handlers[type] ?? []).forEach(handler => handler({}));
const window = blank();
window.addEventListener = (type, handler) => { (handlers[type] ??= []).push(handler); };
const document = blank();
document.hidden = false;
document.querySelector = (selector) => (String(selector).includes('[open]') ? null : blank());
document.querySelectorAll = () => [];
document.getElementById = () => blank();
for (const [name, value] of Object.entries({ window, document, navigator: blank(), location: new URL('http://localhost/'), localStorage: blank(), history: blank(),
    matchMedia: () => blank(), getComputedStyle: () => blank(), MutationObserver: blank(), ResizeObserver: blank(), requestAnimationFrame: (callback) => { next = callback; }, cancelAnimationFrame: () => {}, addEventListener: window.addEventListener })) {
    vi.stubGlobal(name, value);
}
const title = {};
vi.mock('../public/js/title.js', () => ({ showTitle: (actions) => Object.assign(title, actions), hideTitle() {} }));
vi.mock('../public/js/lobby.js', () => ({
    showOnlineEntry: ({ onCreate }) => { create = onCreate; }, showRoomList() {}, isRoomListShown: () => false, getInvitedRoomCode: () => '', clearInvite() {},
    showLobby() {}, showWatchList() {}, showWatch: () => [], setOnlineMessage() {}, hideOnline() {}
}));
vi.mock('../public/js/game.js', async (importOriginal) => {
    const actual = await importOriginal();
    return { ...actual, updateGame: () => { actual.gameState.events = events.splice(0); return false; } };
});
const events = [];

// 偽の通信。送ったものを覚え、サーバーからの知らせは receive で届ける
let socket;
const sent = [];
class FakeSocket {
    static OPEN = 1;
    readyState = 1;
    on = {};
    constructor() { socket = this; queueMicrotask(() => this.on.open?.()); }
    addEventListener(type, fn) { this.on[type] = fn; }
    send(text) { sent.push(JSON.parse(text)); }
    close() { this.readyState = 3; this.on.close?.(); }
    receive(message) { this.on.message({ data: JSON.stringify(message) }); }
}
vi.stubGlobal('WebSocket', FakeSocket);
vi.mock('../public/js/online-config.js', () => ({ getServerUrl: () => 'ws://test' }));

await import('../public/js/main.js');
const { DEFAULT_SETTINGS } = await import('../public/js/settings.js');

let now = performance.now();
const advance = (frames) => { for (let i = 0; i < frames; i++) next(now += 1000 / 60); };
const attacks = () => sent.filter(message => message.kind === 'attack' || message.payload?.kind === 'attack');
const lobby = (connected) => ({
    type: 'lobby', status: 'playing', matchId: round, seat: 0, hostSeat: 0, roomCode: '1234',
    players: [{ seat: 0, id: 'a', name: 'a', connected: true }, { seat: 1, id: 'b', name: 'b', connected }]
});
const attack = () => { events.push({ type: 'attack', pieces: [{ width: 6, height: 1 }] }); advance(1); };

let create;
let round = 0; // テストごとに別の対戦にする
const joined = () => socket.receive({ type: 'joined', roomCode: '1234', token: 't', seat: 0 });

// 部屋を作り、対戦が始まって数え終わるまで進める
async function startMatch() {
    title.onOnline({ ...DEFAULT_SETTINGS, sound: 'off', bgm: 'off' });
    round++;
    create('a');
    await vi.waitFor(() => expect(sent.some(message => message.action === 'create')).toBe(true));
    joined();
    socket.receive({ ...lobby(true), status: 'lobby' });
    socket.receive(lobby(true));
    socket.receive({ type: 'state', matchId: round, view: { seed: 1, ids: ['a', 'b'], wins: [0, 0], loser: null } });
    now = performance.now();
    advance(200);
    sent.length = 0;
}

describe('通信が切れたとき（攻撃）', () => {
    beforeEach(startMatch);

    it('自分が切れている間の攻撃は、戻ってから送る', async () => {
        const old = socket;
        old.close();
        attack();
        expect(attacks()).toHaveLength(0);
        await vi.waitFor(() => expect(socket).not.toBe(old), 3000);
        await vi.waitFor(() => expect(sent.some(message => message.action === 'join')).toBe(true));
        joined();
        socket.receive(lobby(true));
        advance(1);
        expect(attacks()).toHaveLength(1);
    }, 4000);

    it('相手が切れている間の攻撃は、相手が戻ってから送る', () => {
        socket.receive(lobby(false));
        attack();
        expect(attacks()).toHaveLength(0);
        socket.receive(lobby(true));
        advance(1);
        expect(attacks()).toHaveLength(1);
    });

    it('相手が長く切れていても、ためるのは盤の半分（6段）まで', () => {
        socket.receive(lobby(false));
        for (let i = 0; i < 10; i++) attack();
        socket.receive(lobby(true));
        advance(1);
        expect(attacks()).toHaveLength(6);
        attack(); // つながっている間は、そのまま送る
        expect(attacks()).toHaveLength(7);
    });
});
