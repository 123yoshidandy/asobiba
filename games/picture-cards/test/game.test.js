import { describe, it, expect } from 'vitest';
import Game, { DECK, matches, matchesOn, pointsOf, handPoints, isFace, sortCards } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { players, makeGame, setup, playCards, snapshot } from './helpers.js';

describe('札の決まり', () => {
    it('同じ数字か、絵札どうしなら取り合える', () => {
        expect(matches('7C', '7H')).toBe(true);
        expect(matches('7C', '8C')).toBe(false);
        expect(matches('JC', 'KH')).toBe(true);
        expect(matches('QD', 'QS')).toBe(true);
        expect(matches('TC', 'JC')).toBe(false);
        expect(matches('AC', 'KC')).toBe(false);
        expect(matchesOn(['7H', 'JS', 'KD', '3C'], 'QC')).toEqual(['JS', 'KD']);
    });

    it('点は J=2・Q=3・K=4、A〜10=1。52枚で76点', () => {
        expect(['JS', 'QS', 'KS', 'AS', 'TS', '5S'].map(pointsOf)).toEqual([2, 3, 4, 1, 1, 1]);
        expect(handPoints(DECK)).toBe(76);
        expect(DECK.length).toBe(52);
        expect(DECK.filter(isFace).length).toBe(12);
    });

    it('手札は、スートの順に、小さい順に並ぶ', () => {
        expect(sortCards(['KH', '2C', 'AD', '9C'])).toEqual(['2C', '9C', 'AD', 'KH']);
    });
});

describe('配り', () => {
    it.each([[2, 38], [3, 33], [4, 28]])('%i人：場に4枚、手札5枚ずつ、残り %i枚が山札', (n, stock) => {
        const game = makeGame(3, n);
        expect(game.field.length).toBe(4);
        expect(game.players.every(p => p.hand.length === 5)).toBe(true);
        expect(game.stock.length).toBe(stock);
        expect([...game.players.flatMap(p => p.hand), ...game.field, ...game.stock].sort()).toEqual([...DECK].sort());
        expect(game.actors()).toEqual([game.turn]);
    });

    it('人数は2〜4人', () => {
        expect(() => new Game(players(1))).toThrow();
        expect(() => new Game(players(5))).toThrow();
    });

    it('最初に出す人はシードで決まる', () => {
        const turns = new Set(Array.from({ length: 30 }, (_, i) => makeGame(i + 1, 4).turn));
        expect(turns.size).toBeGreaterThan(1);
        expect(makeGame(9, 4).turn).toBe(makeGame(9, 4).turn);
    });
});

describe('出す・取る', () => {
    it('同じ数字の場札があれば取り、出した札といっしょに取り札になる（点が入る）', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7C', '2D'], ['3S'], ['4H']], field: ['7H', '9D'], stock: [] });
        playCards(game, [['7C']]);
        expect(game.field).toEqual(['9D']);
        expect(game.players[0].captured).toEqual(['7C', '7H']);
        expect(game.players[0].score).toBe(2);
        expect(game.lastCapture).toBe(0);
        expect(game.turn).toBe(1);
    });

    it('絵札は、数字がちがっても絵札どうしで取れる。取った札の点が入る', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['QC', '2D'], ['3S'], ['4H']], field: ['KH', '9D'], stock: [] });
        playCards(game, [['QC']]);
        expect(game.players[0].score).toBe(3 + 4);
    });

    it('取れる場札がなければ、場に置く', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7C', '2D'], ['3S'], ['4H']], field: ['8H', '9D'], stock: [] });
        playCards(game, [['7C']]);
        expect(game.field).toEqual(['8H', '9D', '7C']);
        expect(game.players[0].captured).toEqual([]);
        expect(game.lastCapture).toBe(null);
    });

    it('取れる場札が1枚なら、取る札は自動で決まる（記録にも入る）', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7C', '2D'], ['3S'], ['4H']], field: ['7H', '9D'], stock: [] });
        expect(game.applyCommand(0, { type: 'play', card: '7C', target: '9D' })).toBe(true);
        expect(game.commands[0].command.target).toBe('7H');
    });

    it('取れる場札が何枚かあるときは、取る札を選ぶ。選ばなければ断る', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['QC', '2D'], ['3S'], ['4H']], field: ['KH', 'JD', '9D'], stock: [] });
        const before = snapshot(game);
        expect(game.applyCommand(0, { type: 'play', card: 'QC' })).toBe(false);
        expect(game.lastError).toBe('取る札を選んでください');
        expect(game.applyCommand(0, { type: 'play', card: 'QC', target: '9D' })).toBe(false);
        expect(snapshot(game)).toBe(before);
        expect(game.applyCommand(0, { type: 'play', card: 'QC', target: 'JD' })).toBe(true);
        expect(game.players[0].captured).toEqual(['QC', 'JD']);
        expect(game.field).toEqual(['KH', '9D']);
    });

    it('取れるときは、必ず取る（取れる札を場に置く操作はない）', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7C', '2D'], ['3S'], ['4H']], field: ['7H', '2S'] });
        expect(game.legalFor(0)).toEqual(expect.arrayContaining([{ type: 'play', card: '7C', target: '7H' }, { type: 'play', card: '2D', target: '2S' }]));
        expect(game.legalFor(0).every(m => m.target !== null)).toBe(true);
        expect(game.legalFor(0).length).toBe(2);
    });

    it('手札にない札・自分の番でない操作・知らない操作は断り、状態を変えない', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7C', '2D'], ['3S', '4S'], ['4H']], field: ['8H'] });
        const before = snapshot(game);
        expect(game.applyCommand(0, { type: 'play', card: '3S' })).toBe(false);
        expect(game.applyCommand(0, { type: 'play', card: 'ZZ' })).toBe(false);
        expect(game.applyCommand(1, { type: 'play', card: '3S' })).toBe(false);
        expect(game.lastError).toBe('相手の番です');
        expect(game.applyCommand(0, { type: 'draw' })).toBe(false);
        expect(game.applyCommand(0, null)).toBe(false);
        expect(game.applyCommand(0, 'play')).toBe(false);
        expect(snapshot(game)).toBe(before);
    });
});

describe('補充と終わり', () => {
    it('出したあと、山札があれば1枚引いて手札に入れる（手札は5枚のまま）', () => {
        const game = makeGame(1, 3);
        const first = game.turn;
        const top = game.stock.at(-1);
        playCards(game, [[game.players[first].hand[0], game.legalFor(first)[0].target]]);
        expect(game.players[first].hand.length).toBe(5);
        expect(game.players[first].hand).toContain(top);
        expect(game.stock.length).toBe(32);
    });

    it('山札がなければ引かず、手札が減っていく', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7C', '2D'], ['3S'], ['4H']], field: ['8H'], stock: [] });
        playCards(game, [['7C']]);
        expect(game.players[0].hand).toEqual(['2D']);
        expect(game.events.some(e => e.type === 'draw')).toBe(false);
    });

    it('全員の手札がなくなったら終わり。場に残った札は、最後に取った人のもの', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7C'], ['3S'], ['4H']], field: ['7H', 'KD', '9D'], stock: [] });
        playCards(game, [['7C'], ['3S'], ['4H']]);
        expect(game.isOver()).toBe(true);
        expect(game.actors()).toEqual([]);
        // P1 が 7 を取り（2点）、残りの KD・9D と、置かれた 3S・4H は、最後に取った P1 のもの
        expect(game.players[0].score).toBe(2 + pointsOf('KD') + 1 + 1 + 1);
        expect(game.field).toEqual([]);
        expect(game.events.at(-2).type).toBe('sweep');
        expect(game.winners).toEqual([0]);
    });

    it('だれも札を取らなければ、場の札はだれのものでもない。点が同じなら引き分け', () => {
        const game = makeGame(1, 2);
        setup(game, { hands: [['7C'], ['3S']], field: ['9H'], stock: [] });
        playCards(game, [['7C'], ['3S']]);
        expect(game.isOver()).toBe(true);
        expect(game.field.length).toBe(3);
        expect(game.winners).toEqual([0, 1]);
        expect(game.events.some(e => e.type === 'sweep')).toBe(false);
    });

    it('点の多い人が勝つ', () => {
        const game = makeGame(1, 2);
        setup(game, { hands: [['7C'], ['KS']], field: ['9H', 'KD'], stock: [] });
        playCards(game, [['7C'], ['KS']]);
        // P2 は KS で KD を取って 8点。残った 9H と、置かれた 7C は、最後に取った P2 のもの（+2）
        expect(game.players.map(p => p.score)).toEqual([0, 10]);
        expect(game.winners).toEqual([1]);
    });

    it('終わったあとは操作できない', () => {
        const game = makeGame(1, 2);
        setup(game, { hands: [['7C'], ['3S']], field: ['9H'], stock: [] });
        playCards(game, [['7C'], ['3S']]);
        expect(game.applyCommand(0, { type: 'play', card: '7C' })).toBe(false);
        expect(game.legalFor(0)).toEqual([]);
    });

    it('どの人数でも、ふつうに遊ぶと、全員が同じ回数（48÷人数）出して終わる', () => {
        for (const n of [2, 3, 4]) {
            const game = makeGame(5, n);
            let steps = 0;
            while (!game.isOver() && steps++ < 100) expect(game.applyCommand(game.turn, game.legalFor(game.turn)[0])).toBe(true);
            expect(game.commands.length).toBe(48);
            const per = Array(n).fill(0);
            game.commands.forEach(c => per[c.seat]++);
            expect(per.every(count => count === 48 / n)).toBe(true);
            expect(game.players.reduce((sum, p) => sum + p.score, 0) + handPoints(game.field)).toBe(76);
        }
    });
});

describe('記録からの再現', () => {
    it('同じシードと操作で、同じ状態になる', () => {
        for (const n of [2, 3, 4]) {
            const game = makeGame(7, n);
            while (!game.isOver()) game.applyCommand(game.turn, game.legalFor(game.turn)[game.commands.length % game.legalFor(game.turn).length]);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
        }
    });

    it('再現できない記録は、例外にする', () => {
        const game = makeGame(7, 3);
        const saved = game.persist();
        expect(() => Game.replay(saved.players, saved.options, [{ seat: 2, command: { type: 'play', card: 'AS', target: null } }])).toThrow();
    });
});

describe('ビュー', () => {
    it('自分の手札だけが入り、ほかの人の手札と山札の中身は入らない', () => {
        const game = makeGame(3, 3);
        const view = createGameView(game, 1);
        expect(view.you).toBe(1);
        expect(view.hand).toEqual(game.players[1].hand);
        expect(view.players.map(p => p.count)).toEqual([5, 5, 5]);
        expect(view.stock).toBe(33);
        const json = JSON.stringify(view);
        expect(json).not.toContain('"hands"');
        game.players.filter(p => p.id !== 1).forEach(p => expect(view.hand).not.toEqual(p.hand));
        expect(view.events.every(e => !('hands' in e))).toBe(true);
    });

    it('引いた札は、引いた本人にだけ見える', () => {
        const game = makeGame(3, 3);
        const seat = game.turn;
        game.applyCommand(seat, game.legalFor(seat)[0]);
        const draw = game.events.find(e => e.type === 'draw');
        expect(createGameView(game, seat).events.find(e => e.type === 'draw').card).toBe(draw.card);
        expect(createGameView(game, (seat + 1) % 3).events.find(e => e.type === 'draw').card).toBe(null);
        expect(createGameView(game, null).events.find(e => e.type === 'draw').card).toBe(null);
    });

    it('観戦者には手札も操作もない', () => {
        const view = createGameView(makeGame(3, 3), null);
        expect(view.hand).toEqual([]);
        expect(view.legal).toEqual([]);
    });
});
