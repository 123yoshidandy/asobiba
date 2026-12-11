import { describe, it, expect } from 'vitest';
import Game, { DECK, HAND_SIZE, TARGETS, DEFAULT_TARGET, legalCards, trickWinner, pointsOf, normalizeTarget, matches } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { players, makeGame, setup, playCards, snapshot } from './helpers.js';

describe('配りと準備', () => {
    it.each([2, 3, 4])('%i人：7枚ずつ配り、残りは山札', (count) => {
        const game = makeGame(3, count);
        expect(game.players.every(p => p.hand.length === HAND_SIZE)).toBe(true);
        expect(game.stock.length).toBe(52 - HAND_SIZE * count);
        expect([...game.players.flatMap(p => p.hand), ...game.stock].sort()).toEqual([...DECK].sort());
        expect(game.actors()).toEqual([0]);
    });

    it('人数は2〜4人', () => {
        expect(() => new Game(players(1))).toThrow();
        expect(() => new Game(players(5))).toThrow();
    });

    it('始める人はラウンドごとに1席ずつ回る', () => {
        const game = makeGame(2, 3);
        const leaders = [game.leader];
        for (let i = 0; i < 3; i++) {
            game.deal();
            leaders.push(game.leader);
        }
        expect(leaders).toEqual([0, 1, 2, 0]);
        expect(game.turn).toBe(game.leader);
    });

    it('目標の点数は50・100・150。知らない値は100', () => {
        expect(TARGETS).toEqual([50, 100, 150]);
        expect(normalizeTarget(150)).toBe(150);
        expect(normalizeTarget('50')).toBe(50);
        [undefined, 'x', 70, null].forEach(v => expect(normalizeTarget(v)).toBe(DEFAULT_TARGET));
        expect(makeGame(1, 4, { target: 50 }).target).toBe(50);
    });
});

describe('札の点数と、出せる札', () => {
    it('A＝1点、2〜10＝その数、J・Q・K＝10点', () => {
        expect(pointsOf('AS')).toBe(1);
        expect(pointsOf('2C')).toBe(2);
        expect(pointsOf('9D')).toBe(9);
        expect(pointsOf('TH')).toBe(10);
        ['JS', 'QH', 'KC'].forEach(c => expect(pointsOf(c)).toBe(10));
        expect(DECK.reduce((s, c) => s + pointsOf(c), 0)).toBe(4 * (1 + 54 + 30));
    });

    it('始める人は、どの札でも出せる', () => {
        expect(legalCards(['2C', 'KH'], [])).toEqual(['2C', 'KH']);
    });

    it('続ける人は、最初の札と同じスートか同じ数字の札だけ', () => {
        const trick = [{ seat: 0, card: '7C' }];
        expect(legalCards(['3C', '7H', 'KD', '8H'], trick)).toEqual(['3C', '7H']);
        expect(legalCards(['KD', '8H'], trick)).toEqual([]);
        expect(matches('7S', '7C')).toBe(true);
        expect(matches('8S', '7C')).toBe(false);
    });
});

describe('トリックを取る人', () => {
    it('最初の札と同じスートで、一番高い札（A が最強）', () => {
        expect(trickWinner([{ seat: 0, card: '7C' }, { seat: 1, card: 'JC' }, { seat: 2, card: '3C' }])).toBe(1);
        expect(trickWinner([{ seat: 2, card: '7C' }, { seat: 3, card: 'AC' }, { seat: 0, card: 'KC' }])).toBe(3);
    });

    it('同じ数字でもスートが違えば、取れない', () => {
        expect(trickWinner([{ seat: 0, card: '7C' }, { seat: 1, card: '7H' }, { seat: 2, card: '9D' }])).toBe(0);
    });
});

describe('出す', () => {
    it('手番でない人・持っていない札・出せない札は断り、状態を変えない', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7C', '2D'], ['3C', 'KH', '5S'], ['4C', '4H']], stock: ['9S'], turn: 0 });
        playCards(game, ['7C']);
        const before = snapshot(game);
        expect(game.applyCommand(2, { type: 'play', card: '4C' })).toBe(false);
        expect(game.lastError).toContain('番');
        expect(game.applyCommand(1, { type: 'play', card: '2S' })).toBe(false);
        expect(game.applyCommand(1, { type: 'play', card: 'KH' })).toBe(false);
        expect(game.lastError).toContain('同じ');
        expect(game.applyCommand(1, { type: 'play', card: '3C', x: 1 })).toBe(true);
        expect(Object.keys(game.commands.at(-1).command)).toEqual(['type', 'card']);
        expect(snapshot(game)).not.toBe(before);
    });

    it('知らない操作と、終わったあとの操作は断る', () => {
        const game = makeGame(1);
        expect(game.applyCommand(0, { type: 'pass' })).toBe(false);
        expect(game.applyCommand(0, null)).toBe(false);
        expect(game.applyCommand(9, { type: 'draw' })).toBe(false);
        game.phase = 'end';
        expect(game.applyCommand(0, { type: 'play', card: game.players[0].hand[0] })).toBe(false);
    });

    it('一巡したら、取った人が次を始める', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7C', '2D', '3D'], ['JC', '5S', '6S'], ['3C', '4H', '4S']], stock: ['9S'], turn: 0 });
        playCards(game, ['7C', 'JC', '3C']);
        expect(game.trick).toEqual([]);
        expect(game.turn).toBe(1);
        expect(game.leader).toBe(1);
        expect(game.trickNo).toBe(2);
        expect(game.events.some(e => e.type === 'trick' && e.winner === 1)).toBe(true);
        expect(game.legalFor(1)).toEqual(['5S', '6S']);
    });
});

describe('引く・パス', () => {
    it('出せる札がないときだけ、山札から1枚ずつ引き、出せる札が来たら出せる', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7C', '2D'], ['KH', '5S'], ['4C', '4H']], stock: ['8S', '9H', '3C'], turn: 0 });
        expect(game.canDraw(0)).toBe(false); // 始める人は引けない
        expect(game.applyCommand(0, { type: 'draw' })).toBe(false);
        playCards(game, ['7C']);
        expect(game.canDraw(1)).toBe(true);
        expect(game.applyCommand(1, { type: 'draw' })).toBe(true); // 3C が出る
        expect(game.players[1].hand).toContain('3C');
        expect(game.stock).toEqual(['8S', '9H']);
        expect(game.canDraw(1)).toBe(false);
        expect(game.applyCommand(1, { type: 'draw' })).toBe(false);
        expect(game.lastError).toContain('出せる札');
        expect(game.applyCommand(1, { type: 'play', card: '3C' })).toBe(true);
        expect(game.turn).toBe(2);
    });

    it('出せない間は引き続ける', () => {
        const game = makeGame(1, 2);
        setup(game, { hands: [['7C', '2D'], ['KH', '5S']], stock: ['QD', '6S', '7D'], turn: 0 });
        playCards(game, ['7C']);
        expect(game.applyCommand(1, { type: 'draw' })).toBe(true); // 7D（同じ数字）
        expect(game.legalFor(1)).toEqual(['7D']);
        game.stock = ['QD', '6S', '2H'];
        game.players[1].hand = ['KH', '5S'];
        game.turn = 1;
        expect(game.applyCommand(1, { type: 'draw' })).toBe(true);
        expect(game.canDraw(1)).toBe(true); // 2H は出せない
        expect(game.applyCommand(1, { type: 'draw' })).toBe(true);
        expect(game.applyCommand(1, { type: 'draw' })).toBe(true);
        expect(game.stock).toEqual([]);
    });

    it('山札がなければ、出せない人は自動でパスする。全員がパスなら、始めた人がトリックを取って続ける', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7C', '2D'], ['KH', '5S'], ['QH', '5D']], stock: [], turn: 0 });
        playCards(game, ['7C']);
        expect(game.events.filter(e => e.type === 'pass').map(e => e.seat)).toEqual([1, 2]);
        expect(game.trick).toEqual([]);
        expect(game.turn).toBe(0);
        expect(game.trickNo).toBe(2);
        expect(game.players.map(p => p.hand.length)).toEqual([1, 2, 2]);
    });

    it('引いたあとも出せなければ、山札が尽きた時点でパスする', () => {
        const game = makeGame(1, 2);
        setup(game, { hands: [['7C', '2D'], ['KH', '5S']], stock: ['QD'], turn: 0 });
        playCards(game, ['7C']);
        expect(game.applyCommand(1, { type: 'draw' })).toBe(true);
        expect(game.players[1].hand.length).toBe(3);
        expect(game.events.some(e => e.type === 'pass' && e.seat === 1)).toBe(true);
        expect(game.turn).toBe(0);
    });

    it('持っていない札の種類（lacks）を覚える。引いたあとは、最初の札の分だけ。配り直せば消える', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7C', '2D'], ['KH', '5S'], ['4C', '4H']], stock: ['QD', 'AS'], turn: 0 });
        game.players[1].lacks = { suits: ['D'], ranks: ['9'] };
        playCards(game, ['7C']);
        game.applyCommand(1, { type: 'draw' });
        expect(game.players[1].lacks).toEqual({ suits: ['C'], ranks: ['7'] });
        game.deal();
        expect(game.players.every(p => p.lacks.suits.length === 0)).toBe(true);
    });
});

describe('ラウンドと終わり', () => {
    it('手札を先になくした人が0点。ほかの人は、残りの札の点数を足す。そのまま次のラウンドへ', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7C'], ['3C', 'KH', 'AS'], ['4C', '5D']], stock: ['9S'], turn: 0, round: 1 });
        playCards(game, ['7C']);
        expect(game.players.map(p => p.score)).toEqual([0, 14, 9]);
        expect(game.round).toBe(2);
        expect(game.players.every(p => p.hand.length === HAND_SIZE)).toBe(true);
        expect(game.leader).toBe(1);
        const end = game.events.find(e => e.type === 'roundEnd');
        expect(end).toMatchObject({ winner: 0, added: [0, 14, 9], scores: [0, 14, 9] });
        expect([...end.left[1]].sort()).toEqual(['3C', 'AS', 'KH']);
    });

    it('トリックの途中でも、手札がなくなった時点で終わる', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7C', '2D'], ['3C', '4S', '5S'], ['2C']], stock: [], turn: 0, round: 1 });
        playCards(game, ['7C', '3C', '2C']);
        // 2C を出した席2が上がる。席0の2D（2点）と席1の4S・5S（9点）が失点
        expect(game.players.map(p => p.score)).toEqual([2, 9, 0]);
    });

    it('だれかが目標に達したら終わり。失点が一番少ない人の勝ち', () => {
        const game = makeGame(1, 3, { target: 50 });
        setup(game, { hands: [['7C'], ['KH', 'QS'], ['4C', '5D']], stock: [], turn: 0, round: 3, scores: [10, 35, 20] });
        playCards(game, ['7C']);
        expect(game.phase).toBe('end');
        expect(game.isOver()).toBe(true);
        expect(game.players.map(p => p.score)).toEqual([10, 55, 29]);
        expect(game.winners).toEqual([0]);
        expect(game.actors()).toEqual([]);
        expect(game.applyCommand(0, { type: 'draw' })).toBe(false);
    });

    it('失点が同じなら、全員が勝ち', () => {
        const game = makeGame(1, 3, { target: 50 });
        setup(game, { hands: [['7C'], ['KH'], ['KS']], stock: [], turn: 0, round: 3, scores: [0, 45, 45] });
        playCards(game, ['7C']);
        expect(game.winners).toEqual([0]);
        const tie = makeGame(1, 3, { target: 50 });
        setup(tie, { hands: [['7C', '2C'], ['KH'], ['KS']], stock: [], turn: 0, round: 3, scores: [0, 45, 40] });
        tie.players[0].hand = ['7C'];
        tie.players[1].hand = ['AH'];
        tie.players[2].hand = ['TC', 'AC'];
        playCards(tie, ['7C']);
        expect(tie.phase).toBe('end');
        expect(tie.players.map(p => p.score)).toEqual([0, 46, 51]);
    });
});

describe('記録からの再現', () => {
    it.each([2, 3, 4])('%i人：記録から同じ状態を再現できる', (count) => {
        const game = makeGame(9, count);
        for (let i = 0; i < 60 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const command = game.canDraw(seat) ? { type: 'draw' } : { type: 'play', card: game.legalFor(seat)[0] };
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
        expect(saved.options.target).toBe(DEFAULT_TARGET);
    });

    it('再現できない記録は、例外にする', () => {
        const game = makeGame(9);
        const saved = game.persist();
        expect(() => Game.replay(saved.players, saved.options, [{ playerId: 1, command: { type: 'draw' } }])).toThrow();
    });
});

describe('ビュー', () => {
    it('自分の手札だけを入れ、山札の中身は入れない。引いた札は、引いた人にだけ見せる', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7C', '2D'], ['KH', '5S'], ['4C', '4H']], stock: ['9S', '3C'], turn: 0 });
        playCards(game, ['7C']);
        game.applyCommand(1, { type: 'draw' });
        const view = createGameView(game, 0);
        expect(view.hand).toEqual(['2D']);
        expect(view.drawCount).toBe(1);
        const text = JSON.stringify(createGameView(game, 0, { events: false }));
        ['KH', '5S', '4H', '9S'].forEach(c => expect(text.includes(`"${c}"`)).toBe(false));
        expect(view.events.find(e => e.type === 'draw').card).toBeUndefined();
        expect(createGameView(game, 1).events.find(e => e.type === 'draw').card).toBe('3C');
        expect(createGameView(game, null).hand).toEqual([]);
    });

    it('出せる札と、引けるかを伝える', () => {
        const game = makeGame(1, 2);
        setup(game, { hands: [['7C', '2D'], ['KH', '5S']], stock: ['QD'], turn: 0 });
        expect([...createGameView(game, 0).legal].sort()).toEqual(['2D', '7C']);
        playCards(game, ['7C']);
        const view = createGameView(game, 1);
        expect(view.legal).toEqual([]);
        expect(view.canDraw).toBe(true);
        expect(createGameView(game, 0).canDraw).toBe(false);
    });
});
