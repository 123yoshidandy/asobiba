import { describe, it, expect } from 'vitest';
import Game, { DECK, HAND_SIZE, IDLE_LIMIT, canBuild, valueOf, normalizeStock, sortHand } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors } from '../public/js/cpu-player.js';
import { players, makeGame, setup, playHand, playStock, playDiscard, discard, pass, snapshot } from './helpers.js';

const allCards = (game) => [
    ...game.players.flatMap(p => [...p.hand, ...p.stock, ...p.discards.flat()]),
    ...game.drawPile, ...game.builds.flat(), ...game.completed
];
const playOut = (game) => {
    for (let i = 0; i < 20000 && !game.isOver(); i++) runCpuStep(game, cpuActors(game)[0] ?? game.turn);
    return game;
};
const cpuGame = (seed, stock = 20) => new Game(players(true), { seed, stock });

describe('配る', () => {
    it.each([[20], [10]])('個人の山札 %i枚と手札5枚を配り、104枚が1枚も欠けず重ならない', (stock) => {
        const game = makeGame(7, stock);
        game.players.forEach(p => {
            expect(p.stock.length).toBe(stock);
            expect(p.hand.length).toBe(HAND_SIZE);
        });
        expect(DECK.length).toBe(104);
        expect(allCards(game).sort()).toEqual([...DECK].sort());
        expect(game.drawPile.length).toBe(104 - 2 * (stock + HAND_SIZE));
    });

    it('人数は2人。個人の山札は10か20（知らない値は20）', () => {
        expect(() => new Game([{ name: 'a' }])).toThrow();
        expect(() => new Game([{ name: 'a' }, { name: 'b' }, { name: 'c' }])).toThrow();
        expect([10, '10', 20, '20', 15, undefined, 'x'].map(normalizeStock)).toEqual([10, 10, 20, 20, 20, 20, 20]);
    });

    it('同じシードなら同じ配り方になる。最初の番はシードで決まる', () => {
        expect(snapshot(makeGame(11))).toBe(snapshot(makeGame(11)));
        expect(snapshot(makeGame(11))).not.toBe(snapshot(makeGame(12)));
        const firsts = new Set(Array.from({ length: 40 }, (_, i) => makeGame(i + 1).turn));
        expect(firsts).toEqual(new Set([0, 1]));
    });

    it('手札は、数の順に並び、K は最後', () => {
        const game = makeGame(3);
        game.players.forEach(p => expect(p.hand).toEqual(sortHand([...p.hand])));
        expect(sortHand(['KS', '3H', 'AD', 'QC'])).toEqual(['AD', '3H', 'QC', 'KS']);
    });
});

describe('組み上げの山', () => {
    it('次の数の札だけが出せる。K はどの数にもなれる', () => {
        expect(canBuild('AS', [])).toBe(true);
        expect(canBuild('2S', [])).toBe(false);
        expect(canBuild('2S', ['AH'])).toBe(true);
        expect(canBuild('AS', ['AH'])).toBe(false);
        expect(canBuild('KS', [])).toBe(true);
        expect(canBuild('KS', ['AH', '2H', '3H'])).toBe(true);
        expect(valueOf('TD')).toBe(10);
        expect(valueOf('QD')).toBe(12);
        expect(valueOf('KD')).toBe(null);
    });

    it('手札から出す。出せない札・持っていない札・番でない人は断り、状態を変えない', () => {
        const game = makeGame(1);
        setup(game, { hands: [['AS', '3H', '5D', 'KC', '9S'], ['AH', '2D', '4D', '6D', '8D']], builds: [['AC']], turn: 0 });
        const before = snapshot(game);
        expect(playHand(game, '3H', 0)).toBe(false);          // 2が要る
        expect(playHand(game, '9S', 3)).toBe(false);          // A が要る
        expect(playHand(game, '2C', 0)).toBe(false);          // 持っていない
        expect(playHand(game, 'AS', 7)).toBe(false);          // 山がない
        expect(game.applyCommand(1, { type: 'play', from: 'hand', card: 'AH', to: 1 })).toBe(false); // 番でない
        expect(game.applyCommand(0, { type: 'play', from: 'sky', card: 'AS', to: 1 })).toBe(false);
        expect(game.applyCommand(0, { type: 'sit' })).toBe(false);
        expect(snapshot(game)).toBe(before);
        expect(game.lastError).toBeTruthy();
        expect(playHand(game, 'AS', 1)).toBe(true);
        expect(game.builds[1]).toEqual(['AS']);
        expect(game.players[0].hand).not.toContain('AS');
        expect(playHand(game, 'KC', 0)).toBe(true);           // K は2の代わり
        expect(game.builds[0]).toEqual(['AC', 'KC']);
    });

    it('個人の山札の一番上と、捨て札の山の一番上を出せる', () => {
        const game = makeGame(1);
        setup(game, {
            hands: [['9S', '9H', '9D', '9C', 'TS'], ['2H', '2D', '4D', '6D', '8D']], stocks: [['5S', '2C', 'AD'], ['3D', '4H']],
            discards: [[['4S', '7H'], [], ['AH'], []], []], builds: [[], ['AC'], [], []], turn: 0
        });
        expect(playDiscard(game, 2, 0)).toBe(true);            // 捨て札の山 3 の A
        expect(game.players[0].discards[2]).toEqual([]);
        expect(playDiscard(game, 2, 0)).toBe(false);           // もう札がない
        expect(playDiscard(game, 0, 3)).toBe(false);           // 7 は出せない
        expect(playStock(game, 2)).toBe(true);                 // 個人の山札の A
        expect(game.players[0].stock).toEqual(['5S', '2C']);
        expect(game.builds[2]).toEqual(['AD']);
        expect(game.builds[0]).toEqual(['AH']);
    });

    it('Q まで積むと山が片づき、札は片づけた札に入る', () => {
        const game = makeGame(1);
        const eleven = ['AS', '2S', '3S', '4S', '5S', '6S', '7S', '8S', '9S', 'TS', 'JS'];
        setup(game, { hands: [['QS', '9H', '9D', '9C', 'TH'], ['AH', '2D', '4D', '6D', '8D']], builds: [eleven], turn: 0 });
        const total = allCards(game).length;
        expect(playHand(game, 'QS', 0)).toBe(true);
        expect(game.builds[0]).toEqual([]);
        expect(game.completed.length).toBe(12);
        expect(allCards(game).length).toBe(total);
        expect(game.events.at(-1)).toMatchObject({ type: 'play', completed: true, value: 12 });
        // K が Q の代わりになっても片づく
        const other = makeGame(2);
        setup(other, { hands: [['KS', '9H', '9D', '9C', 'TH'], ['AH', '2D', '4D', '6D', '8D']], builds: [eleven], turn: 0 });
        expect(playHand(other, 'KS', 0)).toBe(true);
        expect(other.completed.length).toBe(12);
    });

    it('個人の山札の最後の1枚を出した人が勝つ', () => {
        const game = makeGame(1);
        setup(game, { hands: [['9S', '9H', '9D', '9C', 'TS'], ['AH', '2D', '4D', '6D', '8D']], stocks: [['AD'], ['3D', '4H']], builds: [[], [], [], []], turn: 0 });
        expect(playStock(game, 0)).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(game.stalled).toBe(false);
        expect(game.applyCommand(0, { type: 'discard', card: '9S', to: 0 })).toBe(false);
        expect(createGameView(game, 1).winners).toEqual([0]);
    });
});

describe('番の進め方', () => {
    it('手札を全部出したら、すぐ5枚引き直して続けられる', () => {
        const game = makeGame(1);
        setup(game, { hands: [['AS'], ['AH', '2D', '4D', '6D', '8D']], builds: [[], [], [], []], turn: 0, drawPile: ['3C', '3D', '3H', '4C', '4H', '5C'] });
        expect(playHand(game, 'AS', 0)).toBe(true);
        expect(game.players[0].hand.length).toBe(5);
        expect(game.turn).toBe(0);
        expect(game.events.at(-1)).toMatchObject({ type: 'draw', seat: 0 });
        expect(game.events.at(-1).cards.length).toBe(5);
    });

    it('手札から1枚を捨てて番を終える。次の人は5枚になるまで引く', () => {
        const game = makeGame(1);
        setup(game, { hands: [['9S', '9H', '9D', '9C', 'TS'], ['AH', '2D', '4D']], discards: [[], []], turn: 0, drawPile: ['3C', '3D', '3H', '4C', '4H', '5C'] });
        expect(discard(game, '9S', 5)).toBe(false);
        expect(discard(game, '2S', 0)).toBe(false);
        expect(discard(game, '9S', 2)).toBe(true);
        expect(game.players[0].discards[2]).toEqual(['9S']);
        expect(game.turn).toBe(1);
        expect(game.players[1].hand.length).toBe(5);
        expect(game.drawPile.length).toBe(4);
        // 捨て札は、重ねていく
        setup(game, { turn: 0, hands: [['9S', '9H', '9D', '9C', 'TS'], game.players[1].hand] });
        expect(discard(game, '9H', 2)).toBe(true);
        expect(game.players[0].discards[2]).toEqual(['9S', '9H']);
    });

    it('引く山札がなくなったら、片づけた札を切り直す。それもなければ、引ける分だけ引く', () => {
        const game = makeGame(1);
        setup(game, { hands: [['9S', '9H', '9D', '9C', 'TS'], ['AH', '2D', '4D']], turn: 0, drawPile: ['3C'] });
        game.completed = ['AS', '2S', '3S', '4S', '5S', '6S', '7S', '8S', '9S', 'TS', 'JS', 'QS'];
        expect(discard(game, '9S', 0)).toBe(true);
        expect(game.players[1].hand.length).toBe(5);
        expect(game.completed.length).toBe(0);
        expect(game.drawPile.length).toBe(13 - 2);
        expect(game.logs.some(l => l.includes('切り直した'))).toBe(true);
        const empty = makeGame(1);
        setup(empty, { hands: [['9S', '9H', '9D', '9C', 'TS'], ['AH', '2D']], turn: 0, drawPile: ['3C'] });
        expect(discard(empty, '9S', 0)).toBe(true);
        expect(empty.players[1].hand.length).toBe(3);
        expect(empty.drawPile.length).toBe(0);
    });

    it('手札がなくて引けないときは、パスで番を移す。手札があるときはパスできない', () => {
        const game = makeGame(1);
        setup(game, { hands: [['AS'], ['AH', '2D']], turn: 0, builds: [[], [], [], []], drawPile: [] });
        expect(pass(game)).toBe(false);
        expect(playHand(game, 'AS', 0)).toBe(true);
        expect(game.players[0].hand.length).toBe(0);
        expect(game.turn).toBe(0);
        expect(discard(game, 'AS', 0)).toBe(false);
        expect(pass(game)).toBe(true);
        expect(game.turn).toBe(1);
    });

    it('組み上げの山を進められない番が続くと、決着がつかずに終わる。個人の山札が少ない人の勝ち', () => {
        const game = makeGame(1);
        setup(game, { hands: [['9S', '9H', '9D', '9C', 'TS'], ['9S', '9H', '9D', '9C', 'TS']], stocks: [['3S', '3H'], ['3D', '3C', '4H']], builds: [[], [], [], []], turn: 0, drawPile: [] });
        for (let i = 0; i < IDLE_LIMIT; i++) {
            expect(game.isOver()).toBe(false);
            const seat = game.turn;
            const hand = game.players[seat].hand;
            expect(hand.length > 0 ? discard(game, hand[0], i % 4) : pass(game)).toBe(true);
        }
        expect(game.isOver()).toBe(true);
        expect(game.stalled).toBe(true);
        expect(game.winners).toEqual([0]);
    });

    it('すべての札が、遊んでいる間ずっと1枚も増えも減りもしない', () => {
        const game = makeGame(5);
        for (let i = 0; i < 400 && !game.isOver(); i++) {
            runCpuStep(game, game.turn);
            expect(allCards(game).length).toBe(104);
        }
        expect(allCards(game).sort()).toEqual([...DECK].sort());
    });
});

describe('ビュー', () => {
    it('自分の手札だけが見え、相手の手札・引く山札の中身・シードは見えない', () => {
        const game = makeGame(4);
        const view = createGameView(game, 0);
        const text = JSON.stringify(view);
        expect(view.hand).toEqual(game.players[0].hand);
        expect(view.drawCount).toBe(game.drawPile.length);
        const open = new Set([
            ...game.players[0].hand, ...game.builds.flat(), ...game.players.flatMap(p => [p.stockTop ?? '', ...p.discards.flat()]),
            ...game.players.map(p => p.stock.at(-1))
        ]);
        const hidden = [...game.players[1].hand, ...game.drawPile, ...game.players.flatMap(p => p.stock.slice(0, -1))].filter(card => !open.has(card));
        hidden.forEach(card => expect(text.includes(`"${card}"`), card).toBe(false));
        expect(text).not.toContain('seed');
        expect(view.players[1].stockTop).toBe(game.players[1].stock.at(-1));
        expect(view.players[1].stockCount).toBe(20);
        expect(createGameView(game, null).hand).toEqual([]);
    });

    it('イベントの手札は本人の分だけ。引いた札も、引いた本人にだけ', () => {
        const game = makeGame(6);
        for (let i = 0; i < 30 && !game.isOver(); i++) runCpuStep(game, game.turn);
        const draws = game.events.filter(e => e.type === 'draw' && e.cards.length);
        expect(draws.length).toBeGreaterThan(0);
        const mine = createGameView(game, 0).events;
        const theirs = createGameView(game, 1).events;
        draws.forEach(({ seq, seat, cards }) => {
            const a = mine.find(e => e.seq === seq);
            const b = theirs.find(e => e.seq === seq);
            expect(a.cards).toEqual(seat === 0 ? cards : []);
            expect(b.cards).toEqual(seat === 1 ? cards : []);
            expect(a.count).toBe(cards.length);
        });
        expect(JSON.stringify(mine)).not.toContain('"hands"');
    });

    it('手番の人のビューには、出せる手が入っている', () => {
        const game = makeGame(1);
        setup(game, { hands: [['AS', '3H', '5D', 'KC', '9S'], ['AH', '2D', '4D', '6D', '8D']], stocks: [['AD'], ['2H']], builds: [[], [], [], []], turn: 0 });
        const plays = createGameView(game, 0).plays;
        expect(plays.filter(p => p.card === 'AS').length).toBe(4);
        expect(plays.some(p => p.from === 'stock' && p.card === 'AD')).toBe(true);
        expect(plays.some(p => p.card === '3H')).toBe(false);
        expect(createGameView(game, 1).plays).toEqual([]);
    });
});

describe('記録からの再現', () => {
    it.each([[1, 20], [2, 20], [3, 10], [4, 10]])('CPU の対戦を記録から再現すると同じ状態になる（シード %i・山札 %i枚）', (seed, stock) => {
        const game = playOut(cpuGame(seed, stock));
        expect(game.isOver()).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
    });

    it('途中までの記録からも再現でき、続きを同じように進められる', () => {
        const game = cpuGame(8);
        for (let i = 0; i < 60; i++) runCpuStep(game, game.turn);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const copy = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(copy)).toBe(snapshot(game));
        playOut(game);
        playOut(copy);
        expect(snapshot(copy)).toBe(snapshot(game));
    });

    it('断られた操作は記録に残らない', () => {
        const game = makeGame(2);
        const n = game.commands.length;
        game.applyCommand(game.turn, { type: 'discard', card: 'ZZ', to: 0 });
        expect(game.commands.length).toBe(n);
    });

    it('おかしな記録は、再現で例外になる', () => {
        const game = makeGame(2);
        expect(() => Game.replay(players(), game.options, [{ playerId: 0, command: { type: 'pass' } }, { playerId: 1, command: { type: 'pass' } }])).toThrow();
    });
});

describe('CPU 同士の対戦', () => {
  it.each([[1, 20], [2, 20], [3, 10]])('最後まで進む（シード %i・山札 %i枚）', (seed, stock) => {
      const game = playOut(cpuGame(seed, stock));
      expect(game.isOver()).toBe(true);
      expect(game.winners.length).toBeGreaterThan(0);
  });
});
