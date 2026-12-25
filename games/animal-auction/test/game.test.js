import { describe, it, expect } from 'vitest';
import Game, { ANIMALS, START_MONEY, total, payment, scoreOf } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCommand, PROFILES, runCpuStep } from '../public/js/cpu-player.js';
import { players, makeGame, send, snapshot } from './helpers.js';

// 手番の人を 0 にして、持っている動物を決める
function setup(game, animals) {
    game.turn = 0;
    animals.forEach((list, seat) => Object.entries(list).forEach(([kind, n]) => { game.players[seat].animals[kind] = n; }));
}

describe('せり', () => {
    it('最後に残った人の値で、渡すと代金が出した人に移る', () => {
        const game = makeGame(3);
        game.turn = 0;
        send(game, 0, { type: 'auction' });
        const { animal } = game.lot;
        send(game, 1, { type: 'bid', amount: 60 });
        send(game, 2, { type: 'pass' });
        expect(game.phase).toBe('decide');
        send(game, 0, { type: 'sell' });
        expect(game.players[1].animals[animal]).toBe(1);
        expect(total(game.players[0].money)).toBe(total(START_MONEY) + 100);
        expect(total(game.players[1].money)).toBe(total(START_MONEY) - 100);
        expect(game.turn).toBe(1);
    });

    it('同じ額を払えば、出した人が自分のものにできる', () => {
        const game = makeGame(3);
        game.turn = 0;
        send(game, 0, { type: 'auction' });
        const { animal } = game.lot;
        send(game, 1, { type: 'bid', amount: 50 });
        send(game, 2, { type: 'pass' });
        send(game, 0, { type: 'keep' });
        expect(game.players[0].animals[animal]).toBe(1);
        expect(total(game.players[1].money)).toBe(total(START_MONEY) + 50);
    });

    it('誰も値をつけなければ、出した人がただで受け取る', () => {
        const game = makeGame(3);
        game.turn = 2;
        send(game, 2, { type: 'auction' });
        const { animal } = game.lot;
        send(game, 0, { type: 'pass' });
        send(game, 1, { type: 'pass' });
        expect(game.players[2].animals[animal]).toBe(1);
        expect(game.turn).toBe(0);
    });

    it('持っているお金より高い値と、刻みに合わない値は断る', () => {
        const game = makeGame(3);
        game.turn = 0;
        send(game, 0, { type: 'auction' });
        const before = snapshot(game);
        for (const amount of [200, 15, 0, -10, '50']) expect(game.applyCommand(1, { type: 'bid', amount })).toBe(false);
        expect(game.applyCommand(2, { type: 'pass' })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });

    it('支払う札は、超える分がいちばん少ない組', () => {
        expect(payment([0, 10, 10, 50], 60)).toEqual(expect.arrayContaining([50, 10]));
        expect(total(payment([0, 50, 100], 60))).toBe(100);
        expect(payment([10], 20)).toBe(null);
    });
});

describe('持ちかけ', () => {
    it('比べて多い方が全部もらい、伏せた札は入れ替わる', () => {
        const game = makeGame(3);
        setup(game, [{ 2: 1 }, { 2: 2 }, {}]);
        send(game, 0, { type: 'trade', target: 1, animal: 2, money: [10] });
        send(game, 1, { type: 'counter', money: [50] });
        expect(game.players[1].animals[2]).toBe(3);
        expect(game.players[0].animals[2]).toBe(0);
        expect(total(game.players[0].money)).toBe(total(START_MONEY) + 40);
        expect(total(game.players[1].money)).toBe(total(START_MONEY) - 40);
    });

    it('受け入れるか、同じ額なら、持ちかけた人の勝ち', () => {
        for (const answer of [{ type: 'accept' }, { type: 'counter', money: [10] }]) {
            const game = makeGame(3);
            setup(game, [{ 2: 1 }, { 2: 1 }, {}]);
            send(game, 0, { type: 'trade', target: 1, animal: 2, money: [10] });
            send(game, 1, answer);
            expect(game.players[0].animals[2]).toBe(2);
        }
    });

    it('持っていない札と、持ちかけられない相手は断る', () => {
        const game = makeGame(3);
        setup(game, [{ 2: 1 }, { 2: 1 }, {}]);
        const before = snapshot(game);
        expect(game.applyCommand(0, { type: 'trade', target: 1, animal: 2, money: [500] })).toBe(false);
        expect(game.applyCommand(0, { type: 'trade', target: 2, animal: 2, money: [] })).toBe(false);
        expect(game.applyCommand(0, { type: 'trade', target: 1, animal: 3, money: [] })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });

    it('伏せた札の中身は、当事者だけに見せる', () => {
        const game = makeGame(4);
        setup(game, [{ 2: 1 }, { 2: 1 }, {}, {}]);
        send(game, 0, { type: 'trade', target: 1, animal: 2, money: [50] });
        expect(createGameView(game, 0).trade.offer).toEqual([50]);
        for (const seat of [1, 2, null]) expect(createGameView(game, seat).trade.offer).toBeUndefined();
        send(game, 1, { type: 'counter', money: [10] });
        expect(createGameView(game, 1).lastTrade.offer).toEqual([50]);
        for (const seat of [2, 3, null]) {
            const { lastTrade } = createGameView(game, seat);
            expect(lastTrade.offer).toBeUndefined();
            expect(lastTrade.counter).toBeUndefined();
        }
    });
});

describe('終わりと点', () => {
    it('点は、組にした動物の点の合計に、組の数の2乗×50を足す', () => {
        const animals = ANIMALS.map((_, k) => (k < 2 ? 4 : 1));
        expect(scoreOf(animals)).toBe(ANIMALS[0].points + ANIMALS[1].points + 200);
    });

    it('ビューには、ほかの人のお金とシードがない', () => {
        const game = makeGame(3);
        const view = createGameView(game, 0);
        expect(view.players[0].money).toEqual(START_MONEY);
        expect(view.players[1].money).toBeUndefined();
        expect(JSON.stringify(view)).not.toMatch(/"(seed|deck)"/);
    });
});

describe('CPU', () => {
    it.each([3, 4, 5])('%i人のCPUどうしは、どの強さでも終わる', (n) => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = new Game(players(n, true), { seed: n * 11 });
            for (let i = 0; i < 2000 && !game.isOver(); i++) expect(runCpuStep(game, game.actors()[0], PROFILES[level]), game.lastError).toBe(true);
            expect(game.isOver()).toBe(true);
        }
    });

    it('ほかの人のお金と山札の並びを入れ替えても、手は変わらない', () => {
        const game = new Game(players(4, true), { seed: 21 });
        while (!game.isOver()) {
            const seat = game.actors()[0];
            const command = JSON.stringify(chooseCommand(game, seat, PROFILES.strong));
            const others = game.players.filter(p => p.id !== seat);
            const money = others.map(p => [...p.money]);
            const deck = [...game.deck];
            const pool = money.flat().reverse();
            others.forEach((p, i) => { p.money = pool.splice(0, money[i].length); });
            game.deck.reverse();
            expect(JSON.stringify(chooseCommand(game, seat, PROFILES.strong))).toBe(command);
            others.forEach((p, i) => { p.money = money[i]; });
            game.deck.splice(0, game.deck.length, ...deck);
            runCpuStep(game, seat, PROFILES.strong);
        }
    });

    it('つよいは、ふつう3人に公平な割合より多く勝つ', () => {
        let wins = 0;
        for (let i = 0; i < 40; i++) {
            const me = i % 4;
            const game = new Game(players(4, true), { seed: 2000 + i });
            while (!game.isOver()) {
                const seat = game.actors()[0];
                runCpuStep(game, seat, PROFILES[seat === me ? 'strong' : 'normal']);
            }
            if (game.winners.includes(me)) wins++;
        }
        expect(wins).toBeGreaterThanOrEqual(12);
    });
});

describe('記録からの再現', () => {
    it('操作の記録から、同じ状態を作り直せる', () => {
        const game = new Game(players(4, true), { seed: 77 });
        while (!game.isOver()) runCpuStep(game, game.actors()[0], PROFILES.normal);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
    });
});
