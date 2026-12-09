import { describe, it, expect } from 'vitest';
import Game, { DECK, JOKER, legalCards, trickWinner, pointsOf, sortCards, handPoints } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { players, makeGame, setup, playCards, snapshot } from './helpers.js';

describe('配り', () => {
    it('4枚ずつ配り、残りを山札にする。ジョーカーを含めて53枚', () => {
        const game = makeGame(3);
        expect(game.players.every(p => p.hand.length === 4)).toBe(true);
        expect(game.stock.length).toBe(53 - 16);
        expect([...game.players.flatMap(p => p.hand), ...game.stock].sort()).toEqual([...DECK, JOKER].sort());
        expect(game.turn).toBe(0);
        expect(game.actors()).toEqual([0]);
    });

    it('ジョーカーなしの設定では、52枚', () => {
        const game = makeGame(3, 3, { joker: false });
        expect(game.stock.length).toBe(52 - 12);
        expect([...game.players.flatMap(p => p.hand), ...game.stock]).not.toContain(JOKER);
    });

    it('人数は2〜5人', () => {
        expect(() => new Game(players(1))).toThrow();
        expect(() => new Game(players(6))).toThrow();
        [2, 3, 5].forEach(n => expect(makeGame(1, n).players.length).toBe(n));
    });

    it('ラウンド数の設定は1・3・5のどれか（それ以外は3）', () => {
        expect(makeGame(1, 4, { rounds: 5 }).options.rounds).toBe(5);
        expect(makeGame(1, 4, { rounds: 4 }).options.rounds).toBe(3);
    });
});

describe('出せる札', () => {
    it('親は何でも出せる', () => {
        expect(legalCards(['2C', '9H', 'JK'], [])).toEqual(['2C', '9H', 'JK']);
    });

    it('親と同じスートの札を出す。ジョーカーはいつでも出せる', () => {
        const trick = [{ seat: 0, card: '7C' }];
        expect(legalCards(['2C', '9H', 'JK', 'KC'], trick)).toEqual(['2C', 'JK', 'KC']);
        expect(legalCards(['9H', 'JK'], trick)).toEqual(['JK']);
        expect(legalCards(['9H', 'KD'], trick)).toEqual([]);
    });

    it('親がジョーカーなら、何でも出せる', () => {
        expect(legalCards(['9H', 'KD'], [{ seat: 0, card: 'JK' }])).toEqual(['9H', 'KD']);
    });

    it('同じスートがあるのに、別のスートは出せない（状態は変わらない）', () => {
        const game = makeGame(1);
        setup(game, { hands: [['7C', '2D'], ['3C', '9H', 'KD'], ['4C', '5D'], ['6C', '8D']] });
        playCards(game, ['7C']);
        const before = snapshot(game);
        expect(game.applyCommand(1, { type: 'play', card: '9H', declare: true })).toBe(false);
        expect(game.lastError).toBeTruthy();
        expect(game.applyCommand(1, { type: 'play', card: '3C' })).toBe(true);
        expect(snapshot(game)).not.toBe(before);
    });

    it('番でない人・持っていない札・知らない操作は断る', () => {
        const game = makeGame(2);
        const hand = game.players[0].hand;
        expect(game.applyCommand(1, { type: 'play', card: game.players[1].hand[0] })).toBe(false);
        expect(game.applyCommand(0, { type: 'play', card: game.players[1].hand[0] })).toBe(false);
        expect(game.applyCommand(0, { type: 'draw' })).toBe(false);
        expect(game.applyCommand(0, { type: 'pass', cards: hand })).toBe(false);
        expect(game.applyCommand(9, { type: 'play', card: hand[0] })).toBe(false);
    });
});

describe('場の札を取る人', () => {
    const trick = (...cards) => cards.map((card, seat) => ({ seat, card }));
    it('最初のスートの一番高い札。A が最強で、別のスートは弱い', () => {
        expect(trickWinner(trick('7C', 'JC', '3C', 'AD'))).toBe(1);
        expect(trickWinner(trick('7C', 'AH', 'KC', 'TC'))).toBe(2);
        expect(trickWinner(trick('2C', 'AC'))).toBe(1);
    });

    it('ジョーカーが最強', () => {
        expect(trickWinner(trick('7C', 'AC', 'JK', 'KC'))).toBe(2);
        expect(trickWinner(trick('JK', 'AC'))).toBe(0);
    });

    it('取った人が次の親になり、場は空になる', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7C', '2D', '3D'], ['9C', '2H', '3H'], ['3C', '2S', '3S']] });
        playCards(game, ['7C', '9C', '3C']);
        expect(game.trick).toEqual([]);
        expect(game.turn).toBe(1);
        expect(game.leader).toBe(1);
        expect(game.discard).toEqual(['7C', '9C', '3C']);
        expect(game.events.at(-1).type).toBe('trick');
    });
});

describe('山札から引く', () => {
    it('出せる札がなければ、出せる札が出るまで引いて、出せる札はそのまま場に出る', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7C', '2D', '3D'], ['9H', '5S'], ['3C', '2S', '3S']], stock: ['4D', '8H', 'JC', 'QS'] });
        playCards(game, ['7C']);
        expect(game.mustDraw(1)).toBe(true);
        expect(game.legalFor(1)).toEqual([]);
        expect(game.applyCommand(1, { type: 'draw' })).toBe(true);
        // 4D・8H は手札に入り、JC が出る
        expect(game.players[1].hand).toEqual(sortCards(['9H', '5S', '4D', '8H']));
        expect(game.trick.map(t => t.card)).toEqual(['7C', 'JC']);
        expect(game.stock).toEqual(['QS']);
        expect(game.turn).toBe(2);
        expect(game.events.filter(e => e.type === 'draw').at(-1).cards).toEqual(['4D', '8H', 'JC']);
    });

    it('ジョーカーが出たら、それで出す。出せる札があるのに引くことはできない', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7C', '2D', '3D'], ['9H', '5S'], ['3C', '2S', '3S']], stock: ['4D', 'JK', '2H'] });
        playCards(game, ['7C']);
        game.applyCommand(1, { type: 'draw' });
        expect(game.trick.at(-1).card).toBe('JK');
        const other = makeGame(1, 3);
        setup(other, { hands: [['7C', '2D', '3D'], ['9C', '5S'], ['3C', '2S', '3S']] });
        playCards(other, ['7C']);
        expect(other.applyCommand(1, { type: 'draw' })).toBe(false);
    });

    it('山札がなくなったら、使い終わった札を混ぜ直して引く', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7C', '2D', '3D'], ['9H', '5S'], ['3C', '2S', '3S']], stock: ['4D'], discard: ['5C', '6C', '8H'] });
        playCards(game, ['7C']);
        game.applyCommand(1, { type: 'draw' });
        expect(game.events.some(e => e.type === 'reshuffle')).toBe(true);
        expect(game.trick.at(-1).card).toMatch(/C$/);
        expect(game.stock.length + game.discard.length + game.players[1].hand.length).toBe(1 + 3 + 2 - 1);
    });

    it('引く札が全くなければ、その人は飛ばされる', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7C', '2D', '3D'], ['9H', '5S'], ['3C', '2S', '3S']], stock: [] });
        playCards(game, ['7C']);
        expect(game.applyCommand(1, { type: 'draw' })).toBe(true);
        expect(game.events.some(e => e.type === 'skip')).toBe(true);
        expect(game.turn).toBe(2);
        expect(game.trick.length).toBe(1);
    });
});

describe('ページワンとストップ', () => {
    it('2枚から1枚出すときの宣言を忘れると、山札から2枚引く', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7C', '2D'], ['9C', '5S', '6S'], ['3C', '2S', '3S']], stock: ['4D', '8H', 'QS'] });
        expect(game.applyCommand(0, { type: 'play', card: '7C', declare: false })).toBe(true);
        expect(game.players[0].hand.length).toBe(1 + 2);
        expect(game.stock).toEqual(['QS']);
        const penalty = game.events.find(e => e.type === 'penalty');
        expect(penalty.kind).toBe('pageone');
        expect(game.events.find(e => e.type === 'play').call).toBe(null);
    });

    it('宣言すれば罰はない', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7C', '2D'], ['9C', '5S', '6S'], ['3C', '2S', '3S']], stock: ['4D', '8H', 'QS'] });
        game.applyCommand(0, { type: 'play', card: '7C', declare: true });
        expect(game.players[0].hand.length).toBe(1);
        expect(game.events.find(e => e.type === 'play').call).toBe('pageone');
        expect(game.events.some(e => e.type === 'penalty')).toBe(false);
    });

    it('最後の1枚はストップを宣言して出すと上がり。そのラウンドはすぐ終わる', () => {
        const game = makeGame(1, 3, { rounds: 3 });
        setup(game, { hands: [['7C'], ['9C', '5S', '6S'], ['3C', '2S', '3S']] });
        game.applyCommand(0, { type: 'play', card: '7C', declare: true });
        const end = game.events.find(e => e.type === 'roundEnd');
        expect(end.winner).toBe(0);
        expect(end.added).toEqual([0, 9 + 5 + 6, 3 + 2 + 3]);
        expect(game.round).toBe(2);
        expect(game.players.every(p => p.hand.length === 4)).toBe(true);
        expect(game.players.map(p => p.score)).toEqual([0, 20, 8]);
    });

    it('ストップを忘れたら、札は場に出たまま、2枚引いて続ける', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7C'], ['9C', '5S', '6S'], ['3C', '2S', '3S']], stock: ['4D', '8H', 'QS'] });
        game.applyCommand(0, { type: 'play', card: '7C', declare: false });
        expect(game.round).toBe(1);
        expect(game.players[0].hand).toEqual(sortCards(['4D', '8H']));
        expect(game.trick.map(t => t.card)).toEqual(['7C']);
        expect(game.turn).toBe(1);
    });

    it('山札から引いて出した札には、宣言はいらない', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7C', '2D', '3D'], ['9H', '5S'], ['3C', '2S', '3S']], stock: ['JC', '4D'] });
        playCards(game, ['7C']);
        game.applyCommand(1, { type: 'draw' });
        expect(game.players[1].hand.length).toBe(2); // 3枚から1枚出して2枚（残り1枚でないので罰もない）
        expect(game.events.some(e => e.type === 'penalty')).toBe(false);
    });
});

describe('得点と終わり', () => {
    it('残った手札の点：A は1点、2〜10 はその数、J・Q・K は11・12・13、ジョーカーは15', () => {
        expect(['AS', '2C', 'TD', 'JH', 'QH', 'KH', 'JK'].map(pointsOf)).toEqual([1, 2, 10, 11, 12, 13, 15]);
        expect(handPoints(['AS', 'JK'])).toBe(16);
    });

    it('決めたラウンドが終わったら、合計が一番少ない人の勝ち（同点は全員）', () => {
        const game = makeGame(1, 3, { rounds: 1 });
        setup(game, { hands: [['7C'], ['9C', '5S'], ['3C', '2S', '3S']] });
        game.applyCommand(0, { type: 'play', card: '7C', declare: true });
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(game.applyCommand(1, { type: 'draw' })).toBe(false);

        const tie = makeGame(1, 3, { rounds: 1 });
        setup(tie, { hands: [['7C'], ['9C', '5S'], ['3C', '2S']] });
        tie.players[0].hand = ['7C'];
        tie.applyCommand(0, { type: 'play', card: '7C', declare: true });
        expect(tie.winners).toEqual([0]);
        // 上がった人なし（長引いたとき）は、全員が手札の点を足す
        const stuck = makeGame(1, 3, { rounds: 1 });
        stuck.finishRound(null);
        expect(stuck.isOver()).toBe(true);
        expect(stuck.events.find(e => e.type === 'roundEnd').winner).toBe(null);
    });

    it('次のラウンドの親は、席の順に回る', () => {
        const game = makeGame(1, 3, { rounds: 5 });
        expect(game.leader).toBe(0);
        game.finishRound(0);
        expect(game.leader).toBe(1);
        game.finishRound(1);
        expect(game.leader).toBe(2);
        game.finishRound(2);
        expect(game.leader).toBe(0);
    });
});

describe('ビュー', () => {
    it('手札は本人だけ。引いた札も本人にだけ見せる', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7C', '2D', '3D'], ['9H', '5S'], ['3C', '2S', '3S']], stock: ['4D', 'JC'] });
        playCards(game, ['7C']);
        game.applyCommand(1, { type: 'draw' });
        const mine = createGameView(game, 1);
        const others = createGameView(game, 0);
        expect(mine.hand).toEqual(game.players[1].hand);
        expect(others.hand).toEqual(game.players[0].hand);
        expect(others.players[1].count).toBe(game.players[1].hand.length);
        expect(mine.events.find(e => e.type === 'draw').cards).toEqual(['4D', 'JC']);
        expect(others.events.find(e => e.type === 'draw').cards).toEqual([]);
        expect(JSON.stringify(others)).not.toContain('"hands"');
        expect(createGameView(game, null).hand).toEqual([]);
    });
});

describe('記録からの再現', () => {
    it('途中までの記録から、同じ状態に戻せる', () => {
        const game = makeGame(11, 4);
        for (let i = 0; i < 30 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const command = game.mustDraw(seat) ? { type: 'draw' } : { type: 'play', card: game.legalFor(seat)[0], declare: i % 3 !== 0 };
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
    });

    it('同じシードからは同じ配りになる', () => {
        expect(makeGame(5).players.map(p => p.hand)).toEqual(makeGame(5).players.map(p => p.hand));
        expect(makeGame(5).players[0].hand).not.toEqual(makeGame(6).players[0].hand);
    });
});
