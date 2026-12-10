import { describe, it, expect } from 'vitest';
import Game, { DECK, MIN_PLAYERS, MAX_PLAYERS, BOOK_COUNT, handSize } from '../public/js/game.js';
import { PROFILES, runCpuStep, cpuActors } from '../public/js/cpu-player.js';
import { players, makeGame, setup, isWholeDeck, snapshot } from './helpers.js';

const ask = (game, target, rank) => game.applyCommand(game.turn, { type: 'ask', target, rank });

describe('はじめ', () => {
    it('2〜4人。範囲の外は断る', () => {
        expect([MIN_PLAYERS, MAX_PLAYERS]).toEqual([2, 4]);
        [2, 3, 4].forEach(n => expect(() => makeGame(1, n)).not.toThrow());
        expect(() => makeGame(1, 1)).toThrow();
        expect(() => makeGame(1, 5)).toThrow();
    });

    it('2人は7枚ずつ、3〜4人は5枚ずつ配り、残りが山札。52枚（ジョーカーなし）がそろっている', () => {
        expect([2, 3, 4].map(handSize)).toEqual([7, 5, 5]);
        [2, 3, 4].forEach(n => {
            const game = makeGame(3, n);
            const dealt = handSize(n) * n;
            const books = game.players.reduce((sum, p) => sum + p.books.length * 4, 0);
            expect(game.pond.length).toBe(52 - dealt);
            expect(game.players.reduce((sum, p) => sum + p.hand.length, 0) + books).toBe(dealt);
            expect(isWholeDeck(game)).toBe(true);
            expect(game.turn).toBe(0);
        });
    });

    it('シードが同じなら配りも同じ、違えば違う', () => {
        expect(makeGame(5).players[0].hand).toEqual(makeGame(5).players[0].hand);
        expect(makeGame(5).players[0].hand).not.toEqual(makeGame(6).players[0].hand);
    });

    it('手札は数字の順に並ぶ', () => {
        const hand = makeGame(7, 2).players[0].hand;
        const order = 'A23456789TJQK';
        expect(hand.map(c => order.indexOf(c[0]))).toEqual([...hand.map(c => order.indexOf(c[0]))].sort((a, b) => a - b));
    });

    it('配られた手札にそろっている4枚は、最初にブックとして出す', () => {
        const game = makeGame(1, 2);
        game.players[0].hand = ['7S', '7H', '7D', '7C', '2S'];
        game.layBooks(0);
        expect(game.players[0].books).toEqual(['7']);
        expect(game.players[0].hand).toEqual(['2S']);
    });
});

describe('たずねる', () => {
    it('持っていれば全部もらい、もう一度たずねる（席は変わらない）', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['3S', '7H', '9C'], ['7S', '7D', 'KC'], ['AS']], pond: ['2C', '5C'], turn: 0 });
        expect(ask(game, 1, '7')).toBe(true);
        expect(game.players[0].hand).toEqual(['3S', '7S', '7H', '7D', '9C']);
        expect(game.players[1].hand).toEqual(['KC']);
        expect(game.turn).toBe(0);
        expect(game.asks.at(-1)).toMatchObject({ seat: 0, target: 1, rank: '7', given: 2, fished: false });
        expect(game.pond.length).toBe(2);
    });

    it('持っていなければ、山札の末尾から1枚引いて、次の人へ回る', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['3S', '7H'], ['KC'], ['AS']], pond: ['2C', '5C'], turn: 0 });
        expect(ask(game, 1, '7')).toBe(true);
        expect(game.players[0].hand).toEqual(['3S', '5C', '7H']);
        expect(game.pond).toEqual(['2C']);
        expect(game.turn).toBe(1);
        expect(game.asks.at(-1)).toMatchObject({ fished: true, lucky: false });
    });

    it('山札から、たずねた数字を引き当てたら、もう一度たずねる', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['3S', '7H'], ['KC'], ['AS']], pond: ['2C', '7C'], turn: 0 });
        ask(game, 1, '7');
        expect(game.players[0].hand).toEqual(['3S', '7H', '7C']);
        expect(game.turn).toBe(0);
        expect(game.asks.at(-1)).toMatchObject({ fished: true, lucky: true });
    });

    it('山札がないときに持っていないと言われたら、引かずに次の人へ回る', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['3S', '7H'], ['KC'], ['AS']], pond: [], turn: 0 });
        ask(game, 1, '7');
        expect(game.players[0].hand).toEqual(['3S', '7H']);
        expect(game.turn).toBe(1);
        expect(game.events.at(-1)).toMatchObject({ type: 'ask', drew: false, drawn: null });
    });

    it('4枚そろったら、ブックとして出す（もらった・引き当てたときも）', () => {
        const game = makeGame(1, 2);
        setup(game, { hands: [['7S', '7H', '7D', '2S'], ['7C', 'KC', 'AS']], pond: ['4C', '5C'], turn: 0 });
        ask(game, 1, '7');
        expect(game.players[0].books).toEqual(['7']);
        expect(game.players[0].hand).toEqual(['2S']);
        expect(game.turn).toBe(0);
        expect(game.events.find(e => e.type === 'ask').books).toEqual([{ seat: 0, rank: '7' }]);

        const lucky = makeGame(1, 2);
        setup(lucky, { hands: [['7S', '7H', '7D', '2S'], ['KC', 'AS']], pond: ['7C'], turn: 0 });
        ask(lucky, 1, '7');
        expect(lucky.players[0].books).toEqual(['7']);
        expect(lucky.turn).toBe(0);
    });

    it('山札から引いた別の数字で、ブックができることもある', () => {
        const game = makeGame(1, 2);
        setup(game, { hands: [['3S', '3H', '3D', '9S'], ['KC', 'AS']], pond: ['3C'], turn: 0 });
        ask(game, 1, '9');
        expect(game.players[0].books).toEqual(['3']);
        expect(game.turn).toBe(1);
    });
});

describe('断る操作は、状態を変えない', () => {
    it.each([
        ['自分の番ではない', 1, { type: 'ask', target: 0, rank: '3' }],
        ['持っていない数字', 0, { type: 'ask', target: 1, rank: 'K' }],
        ['自分にはたずねられない', 0, { type: 'ask', target: 0, rank: '3' }],
        ['相手がいない', 0, { type: 'ask', target: 9, rank: '3' }],
        ['相手が選ばれていない', 0, { type: 'ask', rank: '3' }],
        ['数字が選ばれていない', 0, { type: 'ask', target: 1 }],
        ['知らない操作', 0, { type: 'flip', slot: 1 }],
        ['操作が空', 0, null]
    ])('%s', (_, seat, command) => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['3S', '7H'], ['KC'], ['AS']], pond: ['2C'], turn: 0 });
        const before = snapshot(game);
        expect(game.applyCommand(seat, command)).toBe(false);
        expect(game.lastError).toBeTruthy();
        expect(snapshot(game)).toBe(before);
    });

    it('手札のない人にはたずねられない', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['3S', '7H'], [], ['AS']], pond: ['2C'], turn: 0 });
        expect(ask(game, 1, '3')).toBe(false);
        expect(game.lastError).toContain('持っていません');
    });
});

describe('手札がなくなったとき', () => {
    it('手札が空の人の番になったら、山札から1枚引いてから始める', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7S', '7H'], ['7D'], ['KC', 'AS']], pond: ['2C', '5C'], turn: 0 });
        // 席0が席1の「7」をもらうと、席1は手札がなくなる。席0はもう一度たずねる（席1の番はまだ先）
        ask(game, 1, '7');
        expect(game.players[1].hand).toEqual([]);
        expect(game.turn).toBe(0);
        // 席0が外すと席1の番。空なので山札から引く
        ask(game, 2, '7');
        expect(game.turn).toBe(1);
        expect(game.players[1].hand.length).toBe(1);
        expect(game.events.at(-1)).toMatchObject({ type: 'refill', seat: 1 });
    });

    it('ブックを出して手札がなくなったら、山札から1枚引いて続ける', () => {
        const game = makeGame(1, 2);
        setup(game, { hands: [['7S', '7H', '7D'], ['7C', 'KC']], pond: ['2C', '5C'], turn: 0 });
        ask(game, 1, '7');
        expect(game.players[0].books).toEqual(['7']);
        expect(game.players[0].hand).toEqual(['5C']);
        expect(game.turn).toBe(0);
    });

    it('山札もなければ、手札のない人の番は飛ばす', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7S', '3H'], [], ['KC', '7H']], pond: [], turn: 0 });
        ask(game, 2, '3');   // 持っていない。山札もない。次は席1だが、手札も山札もないので、席2へ
        expect(game.turn).toBe(2);
    });

    it('聞ける相手がいないときは、山札から1枚引いて次へ回る', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7S', '3H'], ['KC'], []], pond: ['2C', '9D'], turn: 1 });
        // 席1が席0に K をたずねる。席0に K はない → 山札から引く（9D）→ 席2へ。席2は空なので、山札から引いてから始める（2C）
        expect(ask(game, 0, 'K')).toBe(true);
        expect(game.players[1].hand).toEqual(['9D', 'KC']);
        expect(game.turn).toBe(2);
        expect(game.players[2].hand).toEqual(['2C']);
    });

    it('手札のある相手が自分しかいなければ、自動で山札から引く', () => {
        const game = makeGame(1, 2);
        setup(game, { hands: [['7S', '3H'], []], pond: ['2C', '9D'], turn: 0 });
        game.settle();
        expect(game.events.find(e => e.type === 'auto')).toMatchObject({ seat: 0, card: '9D' });
        expect(game.players[0].hand).toEqual(['3H', '7S', '9D']);
        // 次の席1は空なので、山札から引いてから始める
        expect(game.turn).toBe(1);
        expect(game.players[1].hand).toEqual(['2C']);
    });
});

describe('終わり', () => {
    it('13個のブックが出そろったら終わり。いちばん多い人の勝ち', () => {
        const game = makeGame(1, 3);
        const ranks = [...'A23456789TJQK'];
        setup(game, { hands: [['7S', '7H', '7D'], ['7C', 'KC'], []], books: [ranks.filter(r => r !== '7').slice(0, 5), ranks.filter(r => r !== '7').slice(5, 10), ranks.filter(r => r !== '7').slice(10)], pond: [], turn: 0 });
        game.players[1].hand = ['7C'];
        ask(game, 1, '7');
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(game.turn).toBe(null);
        expect(game.players[0].books.length + game.players[1].books.length + game.players[2].books.length).toBe(BOOK_COUNT);
        expect(game.events.at(-1)).toMatchObject({ type: 'end', winners: [0] });
        expect(game.applyCommand(0, { type: 'ask', target: 1, rank: '3' })).toBe(false);
    });

    it('ブックの数が同じなら、みんな勝ち', () => {
        const game = makeGame(1, 3);
        const ranks = [...'A23456789TJQK'].filter(r => r !== '7');   // 7 は、手札の4枚で最後のブックになる
        setup(game, { hands: [['7S', '7H', '7D'], ['7C'], []], books: [ranks.slice(0, 4), ranks.slice(4, 9), ranks.slice(9)], pond: [], turn: 0 });
        ask(game, 1, '7');
        expect(game.isOver()).toBe(true);
        expect(game.players.map(p => p.books.length)).toEqual([5, 5, 3]);
        expect(game.winners).toEqual([0, 1]);
    });
});

describe('通しで遊ぶ', () => {
    it.each([2, 3, 4])('%i人：CPU 同士で最後まで進み、札は増えも減りもしない', (count) => {
        for (let seed = 1; seed <= 25; seed++) {
            const game = makeGame(seed, count);
            game.players.forEach(p => { p.isCPU = true; });
            const levels = ['easy', 'normal', 'strong', 'strong'];
            let steps = 0;
            while (!game.isOver() && steps++ < 2000) {
                const seat = cpuActors(game)[0];
                expect(seat).toBeDefined();
                expect(runCpuStep(game, seat, PROFILES[levels[seat]])).toBe(true);
                expect(isWholeDeck(game)).toBe(true);
            }
            expect(game.isOver()).toBe(true);
            expect(game.bookTotal()).toBe(BOOK_COUNT);
            expect(game.players.every(p => p.hand.length === 0)).toBe(true);
            expect(game.pond.length).toBe(0);
            expect(game.winners.length).toBeGreaterThan(0);
        }
    });
});

describe('記録からの再現', () => {
    it('操作の記録から、同じ状態に戻る（ログ・イベントも同じ）', () => {
        const game = new Game(players(3, true), { seed: 11 });
        for (let i = 0; i < 40 && !game.isOver(); i++) runCpuStep(game, cpuActors(game)[0], PROFILES.normal);
        const { players: ps, options, commands } = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(ps, options, commands);
        expect(snapshot(again)).toBe(snapshot(game));
        expect(again.players.map(p => p.hand)).toEqual(game.players.map(p => p.hand));
    });

    it('記録に余計な項目は入らない。通らない記録は、再現できず投げる', () => {
        const game = makeGame(2, 2);
        const seat = game.turn;
        game.applyCommand(seat, { type: 'ask', target: 1, rank: game.players[seat].hand[0][0], extra: 'x' });
        expect(Object.keys(game.commands[0].command)).toEqual(['type', 'target', 'rank']);
        const bad = [{ playerId: 1, command: { type: 'ask', target: 0, rank: 'A' } }];
        expect(() => Game.replay(players(2), { seed: 2 }, bad)).toThrow();
    });

    it('DECK は52枚', () => {
        expect(DECK.length).toBe(52);
    });
});
