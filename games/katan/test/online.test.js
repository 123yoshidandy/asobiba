import { describe, it, expect } from 'vitest';
import { createTestServer } from 'netplay-kit/server/testing.js';
import game from '../server/src/game-definition.js';
import Game from '../public/js/game.js';
import { chooseCommand, cpuActor, runCpuStep } from '../public/js/cpu-player.js';

// 手番の人の接続
const currentOf = (clients) => clients[clients[0].last('state').view.currentPlayerId];

// 初期配置を、各自の候補の先頭に置いて済ませる（リアルタイムモードでは、置くものが残っている人から）
async function finishSetup(clients) {
    for (let i = 0; i < clients.length * 4; i++) {
        const view = clients[0].last('state').view;
        if (view.phase !== 'setup') break;
        const current = view.mode === 'realtime' ? clients.find(c => c.last('state').view.setup.step) : currentOf(clients);
        const { options, setup } = current.last('state').view;
        const piece = setup.step;
        const at = piece === 'settlement' ? options.settlementSpots[0] : options.roadSpots[0];
        await current.send('command', { command: { type: 'build', piece, at } });
    }
}

describe('オンライン対戦（ゲームの定義）', () => {
    it('部屋を作ると部屋番号が届き、参加者はロビーで互いを見られる', async () => {
        const server = createTestServer(game);
        const [a, b] = await server.createRoom(['あき', 'はる']);
        expect(a.last('joined').roomCode).toMatch(/^\d{4}$/);
        expect(b.last('joined').seat).toBe(1);
        expect(a.last('lobby').players.map(p => p.name)).toEqual(['あき', 'はる']);
    });

    it('ホストがリアルタイムモードを選ぶと、そのモードで始まり、全員が同時に動ける', async () => {
        const server = createTestServer(game);
        const clients = await server.createRoom(['あき', 'はる']);
        expect(clients[0].last('lobby').settings.mode).toBe('classic');
        await clients[1].send('setSettings', { settings: { mode: 'realtime' } });
        expect(clients[1].last('error')).toBeTruthy();
        await clients[0].send('setSettings', { settings: { mode: 'realtime' } });
        expect(clients[1].last('lobby').settings.mode).toBe('realtime');
        await clients[0].send('start');
        await finishSetup(clients);
        const view = clients[0].last('state').view;
        expect(view.mode).toBe('realtime');
        expect(view.phase).toBe('play');
        expect(view.rolls.every(Boolean)).toBe(true);
        // 7 で片付ける処理がない人は、相手を待たずに完了できる。全員が完了すると次の巡に進む
        const free = clients.filter(c => !c.last('state').view.pending);
        for (const client of free) await client.send('command', { command: { type: 'endTurn' } });
        const after = clients[0].last('state').view;
        if (free.length === clients.length) expect(after.turnNumber).toBe(2);
        else expect(after.done).toEqual(clients.map(c => free.includes(c)));
    });

    it('1人では始められず、CPU を足しても人間が2人になるまで始められない（CPU は人数合わせ）。2人になればホストが始められる', async () => {
        const server = createTestServer(game);
        const [a] = await server.createRoom(['あき']);
        await a.send('start');
        expect(a.last('error').code).toBe('not_enough_players');
        await a.send('addCpu');
        await a.send('start');
        expect(a.last('error').code).toBe('need_humans');
        expect(a.last('lobby').status).toBe('lobby');
        expect(a.last('lobby').minHumans).toBe(2);
        const b = server.connect();
        await b.send('join', { roomCode: a.last('joined').roomCode, name: 'はる' });
        await a.send('start');
        expect(a.last('lobby').status).toBe('playing');
        expect(a.last('state').view.viewerId).toBe(0);
    });

    it('それぞれに自分から見た状態が届き、他人の手札と発展カードの山の並びは送られない', async () => {
        const server = createTestServer(game);
        const clients = await server.createRoom(['あき', 'はる', 'なつ']);
        await clients[0].send('start');
        await finishSetup(clients);
        const view = clients[0].last('state').view;
        expect(view.phase).toBe('play');
        expect(view.players[0].hand).not.toBeNull();
        expect(view.players[1].hand).toBeNull();
        expect(view.players[1].cardCount).toBe(clients[1].last('state').view.players[1].cardCount);
        expect(view.devDeckCount).toBe(25);
        expect(JSON.stringify(view)).not.toContain('devDeck"');
    });

    it('観戦者には、手札と発展カードの中身が入らないビューが届き、操作は断られる', async () => {
        const server = createTestServer(game);
        const clients = await server.createRoom(['あき', 'はる']);
        await clients[0].send('start');
        await finishSetup(clients);
        const watcher = server.connect();
        await watcher.send('join', { roomCode: clients[0].last('joined').roomCode, name: '見る人', spectate: true });
        const view = watcher.last('state').view;
        expect(view.viewerId).toBeNull();
        expect(view.players.every(p => p.hand === null && p.devCards === null)).toBe(true);
        expect(view.options).toBeUndefined();
        expect(JSON.stringify(view)).not.toContain('devDeck"');
        await watcher.send('command', { command: { type: 'roll' } });
        expect(watcher.last('error').code).toBe('spectator');
    });

    it('観戦者のビューは、終局するまで手札を伏せ、終局すると結果と全員の手札が出る', () => {
        const local = new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }, { name: 'C', isCPU: true }], { seed: 5, short: true });
        for (let i = 0; i < 5000 && local.phase !== 'end'; i++) {
            const view = game.spectatorView(local);
            expect(view.players.some(p => p.hand || p.devCards)).toBe(false);
            expect(view.events.some(e => (e.type === 'buyDev' && e.card) || (e.type === 'steal' && e.resource))).toBe(false);
            runCpuStep(local);
        }
        const view = game.spectatorView(local);
        expect(view.result.winnerId).toBe(local.result.winnerId);
        expect(view.players.every(p => p.hand)).toBe(true);
    });

    it('手番でない人の操作と代行の操作は断られ、手番の人の操作は全員に届く', async () => {
        const server = createTestServer(game);
        const clients = await server.createRoom(['あき', 'はる']);
        await clients[0].send('start');
        await finishSetup(clients);
        const current = currentOf(clients);
        const other = clients.find(c => c !== current);

        await other.send('command', { command: { type: 'roll' } });
        expect(other.last('error').message).toBe('あなたの番ではありません');
        await current.send('command', { command: { type: 'proxy' } });
        expect(current.last('error').code).toBe('rejected');

        await current.send('command', { command: { type: 'roll' } });
        expect(other.last('state').view.dice).toHaveLength(2);
    });

    it('交渉は手番でない人も答えられ、手番の人が相手を選ぶと成立する', async () => {
        const server = createTestServer(game);
        const clients = await server.createRoom(['あき', 'はる']);
        await clients[0].send('start');
        await finishSetup(clients);
        const current = currentOf(clients);
        const other = clients.find(c => c !== current);
        await current.send('command', { command: { type: 'roll' } });
        // 7 が出たら片付けてから交渉する
        for (let i = 0; i < 3 && current.last('state').view.pending; i++) {
            const { pending } = current.last('state').view;
            expect(pending.type).toBe('robber'); // 初期配置の直後に8枚以上持つ人はいない
            if (pending.type === 'robber') {
                const view = current.last('state').view;
                const hex = view.board.hexes.findIndex((_, id) => id !== view.robber);
                await current.send('command', { command: { type: 'moveRobber', hex, victim: null } });
                if (current.last('error')?.message === '奪う相手を選んでください') {
                    await current.send('command', { command: { type: 'moveRobber', hex, victim: clients.indexOf(other) } });
                }
            }
        }
        const mine = current.last('state').view.me ?? current.last('state').view.players[clients.indexOf(current)];
        const giveResource = Object.keys(mine.hand).find(r => mine.hand[r] > 0);
        const theirs = other.last('state').view.players[clients.indexOf(other)].hand;
        const getResource = Object.keys(theirs).find(r => theirs[r] > 0 && r !== giveResource);
        expect(giveResource && getResource).toBeTruthy();

        await current.send('command', { command: { type: 'offerTrade', give: { [giveResource]: 1 }, get: { [getResource]: 1 } } });
        expect(other.last('state').view.trade.from).toBe(clients.indexOf(current));
        const tradeId = other.last('state').view.trade.id;
        await other.send('command', { command: { type: 'respondTrade', id: tradeId, accept: true } });
        expect(current.last('state').view.trade).toBeNull();
        expect(other.last('state').view.trade).toBeNull();
        expect(other.last('state').view.players[clients.indexOf(other)].hand[giveResource]).toBe(theirs[giveResource] + 1);
    });

    it('CPU の手はサーバーが進め、cpu: true で1手ずつ届く', async () => {
        const server = createTestServer(game);
        // 人間は2人必要。始めたあと、はるが抜けて席が CPU に替わる
        const [a, b] = await server.createRoom(['あき', 'はる']);
        await a.send('start');
        await b.send('leave');
        // 人間の番で止まっている（CPU が先手なら、開始時に CPU の初期配置が済んでいる）
        expect(a.last('state').view.currentPlayerId).toBe(0);
        const view = a.last('state').view;
        const cpuFirst = view.buildings.some(b => b?.owner === 1);
        await a.send('command', { command: { type: 'build', piece: 'settlement', at: view.options.settlementSpots[0] } });
        const roadSpots = a.last('state').view.options.roadSpots;
        a.clear();
        await a.send('command', { command: { type: 'build', piece: 'road', at: roadSpots[0] } });
        const states = a.all('state');
        // CPU が先手なら、自分は折り返しで続けて置くので CPU の手は挟まらない
        // 自分が先手なら、CPU が開拓地と道を2組置いて、自分の番に戻る
        expect(states.filter(m => m.cpu)).toHaveLength(cpuFirst ? 0 : 4);
        expect(states.at(-1).view.currentPlayerId).toBe(0);
    });

    it('接続が切れても、トークンで同じ席に戻って続きが届く', async () => {
        const server = createTestServer(game);
        const [a, b] = await server.createRoom(['あき', 'はる']);
        await a.send('start');
        const b2 = await server.reconnect(b);
        expect(b2.last('joined').seat).toBe(1);
        expect(b2.last('state').view.viewerId).toBe(1);
    });

    it('対戦中に部屋を出た人の手番は、CPU が代わりに打つ', async () => {
        const server = createTestServer(game);
        const clients = await server.createRoom(['あき', 'はる']);
        await clients[0].send('start');
        const current = currentOf(clients);
        const other = clients.find(c => c !== current);
        await current.send('leave');
        const view = other.last('state').view;
        expect(view.players[clients.indexOf(current)].proxy).toBe(true);
        expect(view.currentPlayerId).toBe(clients.indexOf(other));
    });

    it('切断したまま戻らない席は、猶予のあと残った人が CPU に替えられ（共通の画面の通知）、定義は変えずにその席を代行が打つ', async () => {
        const server = createTestServer(game);
        const clients = await server.createRoom(['あき', 'はる']);
        await clients[0].send('start');
        const [a, b] = clients;
        await b.disconnect();
        const grace = a.last('lobby').disconnectGraceMs;
        await a.send('takeoverSeat', { seat: 1 });
        expect(a.last('error').code).toBe('takeover_too_early');

        server.clock.now += grace;
        await a.send('takeoverSeat', { seat: 1 });
        expect(a.last('lobby').players[1].left).toBe(true);
        expect(a.last('state').view.players[1].proxy).toBe(true);
    });

    it('リアルタイムモードの初期配置では、CPU は人間が置き終わってから、間を置いて1つずつ置く（届いたメッセージのたびに時刻を確かめる）', async () => {
        const server = createTestServer(game);
        // 人間は2人以上必要。3人で始め、はる・なつが抜けて席が CPU に替わる（席1・2）
        const [a, b, c] = await server.createRoom(['あき', 'はる', 'なつ']);
        await a.send('setSettings', { settings: { mode: 'realtime' } });
        await a.send('start');
        await b.send('leave');
        await c.send('leave');
        const view = () => a.last('state').view;
        const placedBy = (seat) => view().buildings.filter(b => b?.owner === seat).length + view().roads.filter(o => o === seat).length;
        const cpuPlaced = () => placedBy(1) + placedBy(2);
        const ping = () => a.send('ping', { clientTime: 0 });
        // 人間が置き終わるまでは、時間がたっても CPU は置かない
        expect(cpuPlaced()).toBe(0);
        await a.send('command', { command: { type: 'build', piece: 'settlement', at: view().options.settlementSpots[0] } });
        expect(placedBy(0)).toBe(1);
        for (let i = 0; i < 30; i++) {
            server.clock.now += 1000;
            await ping();
        }
        expect(cpuPlaced()).toBe(0);
        // 人間が置き終わったところから、CPU の間を数える（開拓地は 4〜7秒で置く。置いたら、次の道まで間を置く）
        for (const piece of ['road', 'settlement', 'road']) {
            const { options } = view();
            await a.send('command', { command: { type: 'build', piece, at: piece === 'road' ? options.roadSpots[0] : options.settlementSpots[0] } });
        }
        expect(placedBy(0)).toBe(4);
        expect(view().phase).toBe('setup');
        expect(cpuPlaced()).toBe(0);
        server.clock.now += 3900;
        await ping();
        expect(cpuPlaced()).toBe(0);
        server.clock.now += 3200;
        await ping();
        expect([placedBy(1), placedBy(2)]).toEqual([1, 1]);
        await ping();
        expect([placedBy(1), placedBy(2)]).toEqual([1, 1]);
        // 時刻が進めば CPU も置き終わり、プレイが始まる
        for (let i = 0; i < 40 && view().phase === 'setup'; i++) {
            server.clock.now += 1000;
            await ping();
        }
        expect(view().phase).toBe('play');
        expect(placedBy(1)).toBeGreaterThanOrEqual(4);
        expect(placedBy(2)).toBeGreaterThanOrEqual(4);
    });

    it('部屋はすべて公開で、モードと人数つきで一覧に出て、始まると消える', async () => {
        const server = createTestServer(game);
        const host = server.connect();
        await host.send('create', { name: 'あき', public: true });
        await host.send('setSettings', { settings: { mode: 'realtime' } });
        const other = server.connect();
        await other.send('create', { name: 'はる' }); // public を付けなくても公開になる
        const finder = server.connect();
        await finder.send('listRooms');
        const rooms = finder.last('rooms').rooms;
        expect(rooms.map(room => room.hostName).sort()).toEqual(['あき', 'はる'].sort());
        expect(rooms.find(room => room.hostName === 'あき')).toMatchObject({
            roomCode: host.last('joined').roomCode, players: 1, maxPlayers: 4, settings: { mode: 'realtime' }
        });
        await host.send('addCpu');
        // 人間が1人のあいだは始められず、一覧に残る
        await host.send('start');
        expect(host.last('error').code).toBe('need_humans');
        const joiner = server.connect();
        await joiner.send('join', { roomCode: host.last('joined').roomCode, name: 'なつ' });
        await host.send('start');
        await finder.send('listRooms');
        expect(finder.last('rooms').rooms.map(room => room.hostName)).toEqual(['はる']);
    });

    it('対戦後は、ホストが同じ顔ぶれで再戦できる', async () => {
        const server = createTestServer(game);
        // 人間2人と CPU で始める（CPU は人数合わせ）
        const [a, b] = await server.createRoom(['あき', 'はる']);
        const humans = [a, b];
        await a.send('addCpu');
        await a.send('start');
        // 人間の番は最小限の手（初期配置・サイコロ・7の処理・手番を終える）だけで進め、CPU に勝たせる（CPU からの交渉は断る）
        for (let i = 0; i < 6000 && a.last('lobby').status === 'playing'; i++) {
            for (const [seat, client] of humans.entries()) {
                const view = client.last('state').view;
                let command;
                if (view.pending?.type === 'discard' && view.pending.remaining[seat]) {
                    const hand = { ...view.players[seat].hand };
                    const cards = {};
                    for (let n = 0; n < view.pending.remaining[seat]; n++) {
                        const r = Object.keys(hand).find(k => hand[k] > 0);
                        hand[r]--;
                        cards[r] = (cards[r] ?? 0) + 1;
                    }
                    command = { type: 'discard', cards };
                } else if (view.trade && view.trade.from !== seat && !view.trade.responses[seat]) {
                    command = { type: 'respondTrade', id: view.trade.id, accept: false };
                } else if (view.currentPlayerId !== seat) {
                    continue;
                } else if (view.phase === 'setup') {
                    command = { type: 'build', piece: view.setup.step, at: view.setup.step === 'settlement' ? view.options.settlementSpots[0] : view.options.roadSpots[0] };
                } else if (view.pending?.type === 'robber') {
                    const hex = view.board.hexes.findIndex((_, id) => id !== view.robber);
                    command = { type: 'moveRobber', hex, victim: null };
                    await client.send('command', { command });
                    // 奪う相手を選ぶ必要があれば、ほかの席を順に試す
                    for (const victim of [0, 1, 2].filter(v => v !== seat)) {
                        if (!(client.last('error') && client.last('state').view.pending?.type === 'robber')) break;
                        await client.send('command', { command: { type: 'moveRobber', hex, victim } });
                    }
                    continue;
                } else if (view.trade) {
                    command = { type: 'cancelTrade' };
                } else {
                    command = { type: view.rolled ? 'endTurn' : 'roll' };
                }
                await client.send('command', { command });
            }
        }
        expect(a.last('lobby').status).toBe('ended');
        expect(a.last('state').view.result.winnerId).toBe(2);

        const matchId = a.last('lobby').matchId;
        await a.send('start');
        expect(a.last('lobby').status).toBe('playing');
        expect(a.last('lobby').matchId).not.toBe(matchId);
        expect(a.last('state').view.result).toBeNull();
    });

    describe('人間が複数いるときの交渉では、CPU は人間がみな答えてから答える', () => {
        // 人間2人と CPU で始め、手番の人間がサイコロを振って盗賊を片付け、手番でない人間に交渉を持ちかける
        async function offerWithCpu() {
            const server = createTestServer(game);
            const clients = await server.createRoom(['あき', 'はる']);
            await clients[0].send('addCpu');
            await clients[0].send('start');
            await finishSetup(clients);
            const current = currentOf(clients);
            const other = clients.find(c => c !== current);
            await current.send('command', { command: { type: 'roll' } });
            for (let i = 0; i < 3 && current.last('state').view.pending?.type === 'robber'; i++) {
                const view = current.last('state').view;
                const hex = view.board.hexes.findIndex((_, id) => id !== view.robber);
                await current.send('command', { command: { type: 'moveRobber', hex, victim: null } });
                if (current.last('error')?.message === '奪う相手を選んでください') {
                    await current.send('command', { command: { type: 'moveRobber', hex, victim: clients.indexOf(other) } });
                }
            }
            const mine = current.last('state').view.players[clients.indexOf(current)].hand;
            const give = Object.keys(mine).find(r => mine[r] > 0);
            const get = Object.keys(mine).find(r => r !== give);
            await current.send('command', { command: { type: 'offerTrade', give: { [give]: 1 }, get: { [get]: 1 } } });
            const trade = other.last('state').view.trade;
            expect(trade.responses[2]).toBeUndefined();
            return { server, other, trade };
        }

        it('人間が答えるまでは、時間がたっても CPU は答えない', async () => {
            const { server, other } = await offerWithCpu();
            server.clock.now += 60 * 60 * 1000;
            await other.send('ping', { clientTime: 0 });
            expect(other.last('state').view.trade.responses[2]).toBeUndefined();
        });

        it('ほかの人間がみな答えたら、CPU が答える', async () => {
            const { other, trade } = await offerWithCpu();
            await other.send('command', { command: { type: 'respondTrade', id: trade.id, accept: false } });
            const after = other.last('state').view.trade;
            expect(after === null || Boolean(after.responses[2])).toBe(true);
        });
    });
});

// 手番の人が交渉を出したところ（初期配置とサイコロは CPU の手で済ませる）
function offeredTrade() {
    const players = ['P0', 'P1', 'P2'].map(name => ({ name, isCPU: false }));
    const g = new Game(players, { seed: 5 });
    while (g.phase === 'setup') {
        const seat = g.actors()[0];
        g.applyCommand(seat, chooseCommand(g, seat));
    }
    const from = g.currentPlayerIndex;
    g.applyCommand(from, { type: 'roll' });
    while (g.pending) {
        const seat = g.actors()[0];
        g.applyCommand(seat, chooseCommand(g, seat));
    }
    g.players[from].hand.wood = 1;
    expect(g.applyCommand(from, { type: 'offerTrade', give: { wood: 1 }, get: { ore: 1 } })).toBe(true);
    return { g, from, others: [0, 1, 2].filter(id => id !== from) };
}

describe('交渉を出したまま抜けた人', () => {
    it('抜けると交渉は取り下げられる', () => {
        const { g, from } = offeredTrade();
        game.onPlayerGone({ game: g, ignore: () => {}, now: () => 0 }, { seat: from, reason: 'left' });
        expect(g.players[from].proxy).toBe(true);
        expect(g.trade).toBeNull();
        expect(g.commands.slice(-2).map(c => c.type)).toEqual(['proxy', 'cancelTrade']);
        expect(cpuActor(g)).toBe(from);
    });

    it('交渉が残ったまま止まった部屋は、全員が答え終わっていれば CPU が番を進める', () => {
        const { g, from, others } = offeredTrade();
        g.applyCommand(from, { type: 'proxy' }); // 前の版は、交渉を残したまま代わりにした
        expect(game.deadline(g)).toBeNull();
        others.forEach(seat => g.applyCommand(seat, { type: 'respondTrade', id: g.trade.id, accept: false }));
        expect(cpuActor(g)).toBe(from);
        expect(game.deadline(g)).toBe(0);
        for (let i = 0; i < 30 && cpuActor(g) === from; i++) runCpuStep(g);
        expect(g.trade).toBeNull();
        expect(g.currentPlayerIndex).not.toBe(from);
    });
});

describe('CPU が持ちかけた交渉と、切断した人', () => {
    // 席 from を CPU にして、others[0] だけが切断している部屋
    function cpuOffer() {
        const { g, from, others } = offeredTrade();
        g.players[from].isCPU = true;
        const players = g.players.map((_, seat) => ({ connectionId: seat === others[0] ? null : `c${seat}` }));
        return { g, from, others, players };
    }

    it('切断した人は断った扱いにし、操作として記録する。つながっている人の返事は待つ', () => {
        const { g, others, players } = cpuOffer();
        const id = g.trade.id;
        expect(game.cpu.needsStep(g, { players })).toBe(true);
        game.cpu.step(g, { room: { players } });
        expect(g.trade.responses).toEqual({ [others[0]]: 'reject' });
        expect(g.commands.at(-1)).toEqual({ playerId: others[0], type: 'respondTrade', id, accept: false });
        expect(game.cpu.needsStep(g, { players })).toBe(false);
    });

    it('切断の知らせでは、答えていない人がいるときだけ CPU を動かす。人が持ちかけた交渉は変えない', () => {
        const { g, others, players } = cpuOffer();
        let ignored = 0;
        const ctx = { game: g, players, ignore: () => { ignored++; }, now: () => 0 };
        game.onPlayerGone(ctx, { seat: others[0], reason: 'disconnected' });
        expect(ignored).toBe(0);
        g.players[g.trade.from].isCPU = false;
        game.onPlayerGone(ctx, { seat: others[0], reason: 'disconnected' });
        expect(ignored).toBe(1);
        expect(game.cpu.needsStep(g, { players })).toBe(false);
        expect(g.trade.responses).toEqual({});
    });
});
