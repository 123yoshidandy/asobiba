import { describe, it, expect } from 'vitest';
import { createTestServer } from 'netplay-kit/server/testing.js';
import game from '../server/src/game-definition.js';
import { expandDeck } from '../public/js/decks.js';
import { TEST_DECKS } from './test-decks.js';
import { C } from './helpers.js';

const DECK_A = expandDeck(TEST_DECKS[0]);
const DECK_B = expandDeck(TEST_DECKS[1]);

const matchIdOf = client => client.last('lobby').matchId;
const viewOf = client => client.last('state').view;
const command = (client, cmd) => client.send('command', { matchId: matchIdOf(client), command: cmd });

// ビューだけを見て1手打つ人間の役：選択には最小の答え、自分の番はすぐ終える
async function stepHuman(client) {
    const view = viewOf(client);
    if (view.phase === 'end') return false;
    const prompt = view.prompt;
    if (prompt && !prompt.waiting && prompt.player === view.viewerId) {
        const answer = prompt.type === 'confirm' ? false : Array.from({ length: prompt.min }, (_, i) => i);
        await command(client, { type: 'answer', answer });
        return true;
    }
    if (!prompt && view.phase === 'main' && view.current === view.viewerId) {
        await command(client, { type: 'endTurn' });
        return true;
    }
    return false;
}

async function startRoom() {
    const server = createTestServer(game);
    const [a, b] = await server.createRoom(['あお', 'みどり']);
    await a.send('start');
    return { server, a, b };
}

describe('オンライン対戦', () => {
    it('両者がデッキを送ると準備が始まり、決着まで進む', async () => {
        const { a, b } = await startRoom();
        expect(viewOf(a).phase).toBe('deck');
        await command(a, { type: 'deck', cards: DECK_A });
        expect(viewOf(b).decksSubmitted).toEqual([true, false]);
        await command(b, { type: 'deck', cards: DECK_B });
        expect(viewOf(a).phase).toBe('setup');

        for (let i = 0; i < 2000 && viewOf(a).phase !== 'end'; i++) {
            const moved = (await stepHuman(a)) || (await stepHuman(b));
            expect(moved).toBe(true);
        }
        expect(viewOf(a).phase).toBe('end');
        expect(viewOf(b).winner).toBe(viewOf(a).winner);
        expect(a.last('lobby').status).toBe('ended');
    });

    it('決まりに合わないデッキは断られる', async () => {
        const { a } = await startRoom();
        await command(a, { type: 'deck', cards: DECK_A.slice(1) });
        expect(a.last('error').message).toContain('60枚');
        const tooMany = [...DECK_A.slice(0, 55), ...Array(5).fill(C.potion)];
        await command(a, { type: 'deck', cards: tooMany });
        expect(a.last('error').message).toContain('4枚まで');
        expect(viewOf(a).decksSubmitted).toEqual([false, false]);
    });

    it('相手の手札・山札・サイドのカードは、どのメッセージにも入らない', async () => {
        const server = createTestServer(game);
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('start');
        await command(a, { type: 'deck', cards: DECK_A });
        await command(b, { type: 'deck', cards: DECK_B });
        for (let i = 0; i < 120 && viewOf(a).phase !== 'end'; i++) {
            if (!((await stepHuman(a)) || (await stepHuman(b)))) break;
        }
        // サーバーの状態から、b の隠れたカードを調べる
        const saved = await server.store.getRoom(a.last('joined').roomCode);
        const restored = game.restore(saved.game);
        const hidden = restored.players[1];
        const ids = [...hidden.hand, ...hidden.deck, ...hidden.prizes].map(inst => inst.uid);
        const own = [...restored.players[0].deck, ...restored.players[0].prizes].map(inst => inst.uid);
        expect(ids.length).toBeGreaterThan(0);
        const text = JSON.stringify(a.messages);
        // 手札に来たあとに見えたカードもあるので、今の隠れたカードだけを、最後のビューで確かめる
        const last = JSON.stringify(a.last('state'));
        ids.forEach(uid => expect(last.includes(`"${uid}"`)).toBe(false));
        own.forEach(uid => expect(last.includes(`"${uid}"`)).toBe(false));
        expect(text).not.toContain('"seed"');
    });

    it('自分で部屋を出た人は負けになる。端末から proxy は送れない', async () => {
        const { a, b } = await startRoom();
        await command(a, { type: 'proxy' });
        expect(a.last('error')).toBeTruthy();
        await command(a, { type: 'deck', cards: DECK_A });
        await b.send('leave');
        expect(a.last('lobby')).toMatchObject({ status: 'ended', forfeit: { seat: 1 } });
    });

    it('切断したまま戻らない席は、猶予のあと残った人が CPU に替えられ（共通の画面の通知）、その席を CPU が代わりに打って決着まで進む', async () => {
        const { server, a, b } = await startRoom();
        await command(a, { type: 'deck', cards: DECK_A });
        await b.disconnect();
        const grace = a.last('lobby').disconnectGraceMs;
        await a.send('takeoverSeat', { seat: 1 });
        expect(a.last('error').code).toBe('takeover_too_early');

        server.clock.now += grace;
        await a.send('takeoverSeat', { seat: 1 });
        expect(a.last('lobby').players[1].left).toBe(true);
        // b はデッキを決めないまま抜けたので、CPU が代わりに決めて準備が進む
        expect(viewOf(a).decksSubmitted).toEqual([true, true]);
        expect(viewOf(a).players[1].isCPU).toBe(true);
        for (let i = 0; i < 2000 && viewOf(a).phase !== 'end'; i++) {
            if (!(await stepHuman(a))) break;
        }
        expect(viewOf(a).phase).toBe('end');
    });

    it('CPU を足しても、人間1人では始められない（オンラインは人間同士。CPU は人数合わせ）', async () => {
        const server = createTestServer(game);
        const [a] = await server.createRoom(['あお']);
        await a.send('addCpu');
        await a.send('start');
        expect(a.last('error').code).toBe('need_humans');
        expect(a.last('lobby').status).toBe('lobby');
        expect(a.last('lobby').minHumans).toBe(2);
    });
});

describe('操作の種類の確かめ', () => {
    it('Object.prototype の名前の種類は、不明な操作として断る', () => {
        for (const type of ['constructor', '__proto__', 'toString']) {
            const reject = (message) => { throw new Error(`reject: ${message}`); };
            expect(() => game.actions.command({ game: {}, seat: 0, message: { command: { type } }, reject })).toThrow('reject: 不明な操作です');
        }
    });
});

describe('観戦', () => {
    it('観戦者には手札と山札の中身が入らないビューが届き、操作は断られる', async () => {
        const server = createTestServer(game);
        const clients = await server.createRoom(['あき', 'はる']);
        await clients[0].send('start');
        await command(clients[0], { type: 'deck', cards: DECK_A });
        await command(clients[1], { type: 'deck', cards: DECK_B });
        const watcher = server.connect();
        await watcher.send('join', { roomCode: clients[0].last('joined').roomCode, name: '見る人', spectate: true });
        const view = viewOf(watcher);
        expect(view.viewerId).toBeNull();
        expect(view.legal).toBeNull();
        expect(view.players.every(p => p.hand === null && p.deck === undefined)).toBe(true);
        expect(view.prompt?.cards).toBeUndefined();
        await watcher.send('command', { command: { type: 'endTurn' } });
        expect(watcher.last('error').code).toBe('spectator');
    });
});
