import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createSharedDecks, MemorySharedDeckStore } from '../server/src/shared-decks.js';
import { createSharedDeck } from '../public/js/shared-decks.js';
import { DECKS } from '../public/js/decks.js';

vi.mock('../public/js/online-config.js', () => ({ getServerUrl: () => 'ws://test' }));

const { cards } = DECKS[0];
let handle, sent, mode;
// 偽の通信。lost：サーバーは受けるが返事が届かない、down：届かない
class FakeSocket {
    on = {};
    constructor() { queueMicrotask(() => this.on.open?.()); }
    addEventListener(type, fn) { this.on[type] = fn; }
    async send(text) {
        const message = JSON.parse(text);
        sent.push(message.action);
        const now = mode.shift();
        if (now === 'down') return this.on.error();
        const reply = await handle(message);
        if (now !== 'lost') this.on.message({ data: JSON.stringify(reply) });
    }
    close() {}
}
const made = async () => Object.keys((await handle({ action: 'getSharedDecks' })).decks);
const timeOut = async (deck) => {
    const result = expect(createSharedDeck(deck)).rejects.toThrow('返事がありません');
    await vi.advanceTimersByTimeAsync(8000);
    await result;
};

beforeEach(() => {
    let n = 0;
    handle = createSharedDecks(new MemorySharedDeckStore(), { newId: () => `shared-${++n}` });
    sent = [];
    mode = [];
    vi.useFakeTimers();
    vi.stubGlobal('WebSocket', FakeSocket);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('共有デッキを作る押し直し', () => {
    it('返事がなかったあとの押し直しは、一覧にあれば作らない', async () => {
        const deck = { name: '  返事なし  ', cards };
        mode = ['lost'];
        await timeOut(deck);
        expect((await createSharedDeck(deck)).created).toBe('shared-1');
        expect(await made()).toEqual(['shared-1']);
    });

    it('一覧を取り直せなければ、作らずにもう一度を頼む', async () => {
        const deck = { name: '確かめ不可', cards };
        mode = ['lost'];
        await timeOut(deck);
        mode = ['down'];
        await expect(createSharedDeck(deck)).rejects.toThrow('もう一度お試しください');
        expect(sent).toEqual(['createSharedDeck', 'getSharedDecks']);
        expect((await createSharedDeck(deck)).created).toBe('shared-1');
    });

    it('届いていなければ、押し直しで作る', async () => {
        const deck = { name: '不通', cards };
        mode = ['down'];
        await expect(createSharedDeck(deck)).rejects.toThrow('つながりません');
        expect((await createSharedDeck(deck)).created).toBe('shared-1');
    });

    it('断られたあとは、普通に作る', async () => {
        await expect(createSharedDeck({ name: '不足', cards: {} })).rejects.toThrow();
        await expect(createSharedDeck({ name: '不足', cards: {} })).rejects.toThrow();
        expect(sent).toEqual(['createSharedDeck', 'createSharedDeck']);
    });

    it('わざと同じものを2回作れる', async () => {
        const deck = { name: '二つ', cards };
        await createSharedDeck(deck);
        await createSharedDeck(deck);
        expect(await made()).toEqual(['shared-1', 'shared-2']);
    });
});
