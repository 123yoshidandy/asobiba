import { describe, it, expect } from 'vitest';
import Game, {
    DECK, HAND_SIZE, EDGE_SLOTS, CORNER_SLOTS, canPlace, canMove, handPoints, cardPoints, listMoves, normalizeRounds, COMMAND_FIELDS
} from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { makeGame, players, setup, snapshot } from './helpers.js';

const place = (game, card, slot, seat = game.turn) => game.applyCommand(seat, { type: 'place', card, slot });
const move = (game, from, to, seat = game.turn) => game.applyCommand(seat, { type: 'move', from, to });
const end = (game, seat = game.turn) => game.applyCommand(seat, { type: 'end' });

describe('配り', () => {
    it.each([2, 3, 4])('%i人：辺に K 以外を1枚ずつ、手札は7枚ずつ。最初の人は山札から1枚引いて8枚', (count) => {
        const game = makeGame(5, {}, count);
        EDGE_SLOTS.forEach(slot => {
            expect(game.piles[slot].length).toBe(1);
            expect(game.piles[slot][0][0]).not.toBe('K');
        });
        CORNER_SLOTS.forEach(slot => expect(game.piles[slot]).toEqual([]));
        expect(game.turn).toBe(0);
        game.players.forEach(p => expect(p.hand.length).toBe(p.id === 0 ? HAND_SIZE + 1 : HAND_SIZE));
        expect(game.deck.length).toBe(52 - 4 - HAND_SIZE * count - 1);
        // 52枚が1枚も欠けず、重ならない
        const all = [...game.piles.flat(), ...game.deck, ...game.players.flatMap(p => p.hand)];
        expect([...all].sort()).toEqual([...DECK].sort());
    });

    it('同じシードなら同じ配り。人数は2〜4人', () => {
        expect(snapshot(makeGame(9))).toBe(snapshot(makeGame(9)));
        expect(() => new Game(players(false, 1))).toThrow();
        expect(() => new Game(players(false, 5))).toThrow();
    });

    it('回数の設定は1・3・5回。知らない値は3回', () => {
        expect([1, 3, 5, 2, 'x', undefined].map(normalizeRounds)).toEqual([1, 3, 5, 3, 3, 3]);
    });
});

describe('列に置く', () => {
    it('色が違い、数字が1つ小さい札を、一番下の札に続けて置ける', () => {
        const game = makeGame();
        setup(game, { piles: { 0: ['8S'] }, hands: [['7H', '7D', '7S', '6H', 'AC'], ['2C']] });
        expect(canPlace('7H', 0, game.piles)).toBe(true);
        expect(canPlace('7D', 0, game.piles)).toBe(true);
        expect(canPlace('7S', 0, game.piles)).toBe(false); // 同じ色
        expect(canPlace('6H', 0, game.piles)).toBe(false); // 2つ小さい
        expect(place(game, '7S', 0)).toBe(false);
        expect(game.lastError).toBeTruthy();
        expect(place(game, '7H', 0)).toBe(true);
        expect(game.piles[0]).toEqual(['8S', '7H']);
        expect(game.players[0].hand).not.toContain('7H');
        expect(place(game, '6H', 0)).toBe(false); // 赤の7に赤の6は置けない
    });

    it('A の次はない', () => {
        const game = makeGame();
        setup(game, { piles: { 0: ['AH'] }, hands: [['KS', '2S', '2C'], ['3C']] });
        expect(listMoves(game.players[0].hand, game.piles).filter(m => m.slot === 0)).toEqual([]);
    });

    it('K は空いた角にだけ置ける。角には K 以外は置けない', () => {
        const game = makeGame();
        setup(game, { piles: { 0: ['QH'], 4: ['KS'] }, hands: [['KD', 'KC', '9S'], ['3C']] });
        expect(place(game, 'KD', 0)).toBe(false);  // 辺には置けない
        expect(place(game, 'KD', 4)).toBe(false);  // 埋まっている角
        expect(place(game, '9S', 5)).toBe(false);  // 角に K 以外
        expect(place(game, 'KD', 5)).toBe(true);
        expect(game.piles[5]).toEqual(['KD']);
        expect(canPlace('QH', 4, game.piles)).toBe(true); // 角の K に、色の違う Q は続けられる
        expect(canPlace('QS', 4, game.piles)).toBe(false);
    });

    it('空いた辺には、K 以外のどの札でも置ける（辺に K は置けない）', () => {
        const game = makeGame();
        setup(game, { piles: {}, hands: [['KD', '9S', 'AH'], ['3C']] });
        expect(place(game, 'KD', 0)).toBe(false);
        expect(place(game, '9S', 1)).toBe(true);
        expect(place(game, 'AH', 2)).toBe(true);
    });

    it('持っていない札・正しくない場所・ほかの人の番・知らない操作は断り、状態を変えない', () => {
        const game = makeGame();
        setup(game, { piles: { 0: ['8S'] }, hands: [['7H'], ['7D']] });
        const before = snapshot(game);
        expect(place(game, '7D', 0)).toBe(false);
        expect(place(game, '7H', 8)).toBe(false);
        expect(place(game, '7H', -1)).toBe(false);
        expect(place(game, '7H', 1.5)).toBe(false);
        expect(place(game, '7D', 0, 1)).toBe(false);
        expect(game.lastError).toBe('あなたの番ではありません');
        expect(game.applyCommand(0, { type: 'pass' })).toBe(false);
        expect(game.applyCommand(0, null)).toBe(false);
        expect(game.applyCommand(9, { type: 'end' })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });
});

describe('列をつなぐ', () => {
    it('辺の列を、土台が続けられる列の上に、まるごと動かせる', () => {
        const game = makeGame();
        setup(game, { piles: { 0: ['JS', 'TH'], 1: ['QD'] }, hands: [['2C'], ['3C']] });
        expect(canMove(0, 1, game.piles)).toBe(true);
        expect(canMove(1, 0, game.piles)).toBe(false);
        expect(move(game, 0, 1)).toBe(true);
        expect(game.piles[1]).toEqual(['QD', 'JS', 'TH']);
        expect(game.piles[0]).toEqual([]);
        expect(game.acted).toBe(true);
    });

    it('角の列（土台が K）は動かせない。空きへも動かせない。同じ列へも動かせない', () => {
        const game = makeGame();
        setup(game, { piles: { 0: ['9S'], 1: ['TH'], 4: ['KS', 'QH'], 5: ['KD'] }, hands: [['2C'], ['3C']] });
        expect(move(game, 4, 5)).toBe(false);
        expect(move(game, 0, 2)).toBe(false);
        expect(move(game, 0, 0)).toBe(false);
        expect(move(game, 0, 1)).toBe(true);
        expect(game.piles[1]).toEqual(['TH', '9S']);
    });

    it('動かした列がつないだ先は、さらに続けられる', () => {
        const game = makeGame();
        setup(game, { piles: { 0: ['JS'], 1: ['QD'], 2: ['KC'] }, hands: [['TH', '2C'], ['3C']] });
        expect(move(game, 0, 1)).toBe(true);
        expect(place(game, 'TH', 1)).toBe(true);
        expect(game.piles[1]).toEqual(['QD', 'JS', 'TH']);
    });
});

describe('番の進み方', () => {
    it('番を終えると次の人に移り、次の人が山札から1枚引く', () => {
        const game = makeGame(3, {}, 3);
        const deckBefore = game.deck.length;
        expect(end(game)).toBe(true);
        expect(game.turn).toBe(1);
        expect(game.players[1].hand.length).toBe(HAND_SIZE + 1);
        expect(game.deck.length).toBe(deckBefore - 1);
        expect(game.events.some(e => e.type === 'draw' && e.seat === 1)).toBe(true);
        end(game);
        end(game);
        expect(game.turn).toBe(0); // 3人で一回り
    });

    it('山札がなければ、引かずに番が移る', () => {
        const game = makeGame();
        setup(game, { piles: { 0: ['8S'] }, hands: [['2C'], ['3C']], deck: [] });
        end(game);
        expect(game.players[1].hand.length).toBe(1);
        expect(game.turn).toBe(1);
    });

    it('操作は、決めた項目だけを記録する', () => {
        const game = makeGame();
        setup(game, { piles: { 0: ['8S'] }, hands: [['7H', '2C'], ['3C']] });
        game.applyCommand(0, { type: 'place', card: '7H', slot: 0, extra: 'x'.repeat(50) });
        expect(Object.keys(game.commands.at(-1).command)).toEqual(['type', ...COMMAND_FIELDS.place]);
    });
});

describe('回の終わりと得点', () => {
    it('手札を出し切ったら、その回の勝ち。ほかの人の残りの点数が得点（札の点数：A=1・J=11・Q=12・K=13）', () => {
        expect(cardPoints('AS')).toBe(1);
        expect(cardPoints('TS')).toBe(10);
        expect(handPoints(['JS', 'QH', 'KD'])).toBe(36);
        const game = makeGame(1, { rounds: 3 }, 3);
        setup(game, { piles: { 0: ['8S'] }, hands: [['7H'], ['KC', 'AD'], ['QS']], deck: ['2C', '3C', '4C'] });
        expect(place(game, '7H', 0)).toBe(true);
        const roundEnd = game.events.find(e => e.type === 'roundEnd');
        expect(roundEnd).toMatchObject({ round: 1, reason: 'empty', winner: 0, points: [0, 14, 12], gains: [26, 0, 0], scores: [26, 0, 0] });
        // 次の回が配られ、先に始める人が1つずれる
        expect(game.round).toBe(2);
        expect(game.turn).toBe(1);
        expect(game.isOver()).toBe(false);
        expect(game.players.every(p => p.hand.length >= HAND_SIZE)).toBe(true);
    });

    it('最後の回が終わったら、合計が一番高い人の勝ち。同点は全員が勝ち', () => {
        const game = makeGame(1, { rounds: 1 });
        setup(game, { piles: { 0: ['8S'] }, hands: [['7H'], ['KC']] });
        place(game, '7H', 0);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(game.scores).toEqual([13, 0]);
        expect(end(game)).toBe(false); // 終わったあとは受け付けない

        const tie = makeGame(1, { rounds: 1 });
        setup(tie, { piles: { 0: ['8S'] }, hands: [['2C'], ['3C']], deck: [], idleTurns: 1 });
        // 山札がなく、全員が何も出せずに終える → 行き詰まりで、残りが一番少ない人（P1：2点）が勝つ
        end(tie);
        end(tie);
        expect(tie.isOver()).toBe(true);
        expect(tie.events.find(e => e.type === 'roundEnd')).toMatchObject({ reason: 'stuck', winner: 0, gains: [1, 0] });
    });

    it('山札がなくなったあと、全員が続けて何も出せなければ行き詰まり。残りが同点なら引き分けで点は動かない', () => {
        const game = makeGame(1, { rounds: 1 });
        setup(game, { piles: { 0: ['8S'] }, hands: [['2C'], ['2D']], deck: [] });
        end(game);
        expect(game.isOver()).toBe(false);
        end(game);
        expect(game.isOver()).toBe(true);
        expect(game.events.find(e => e.type === 'roundEnd')).toMatchObject({ reason: 'stuck', winner: null, scores: [0, 0] });
        expect(game.winners).toEqual([0, 1]);
    });

    it('何か出した番があれば、行き詰まりの数え直し。山札があるあいだは行き詰まらない', () => {
        const game = makeGame(1, { rounds: 1 });
        setup(game, { piles: { 0: ['8S'] }, hands: [['7H', '2C'], ['2D']], deck: [] });
        place(game, '7H', 0);
        end(game);
        end(game);
        expect(game.isOver()).toBe(false); // 最初の人が出したので、まだ全員が何も出していない回ではない
        const g2 = makeGame(1, { rounds: 1 });
        setup(g2, { piles: { 0: ['8S'] }, hands: [['2C'], ['2D']], deck: ['5C', '6C', '9C'] });
        end(g2);
        end(g2);
        expect(g2.isOver()).toBe(false);
    });
});

describe('ビュー', () => {
    it('自分の手札だけが届き、ほかの人の手札・引いた札・山札の中身は届かない', () => {
        const game = makeGame(11, {}, 3);
        end(game); // 席1が引く
        const view = createGameView(game, 0);
        expect(view.hand).toEqual(game.players[0].hand);
        const text = JSON.stringify(view);
        [1, 2].forEach(seat => game.players[seat].hand.forEach(c => expect(text.includes(`"${c}"`)).toBe(false)));
        game.deck.forEach(c => expect(text.includes(`"${c}"`)).toBe(false));
        expect(text).not.toContain('"hands"');
        expect(text).not.toContain('seed');
        expect(view.deckCount).toBe(game.deck.length);
        expect(createGameView(game, null).hand).toEqual([]);
        expect(view.events.every(e => Array.isArray(e.hand))).toBe(true);
        expect(view.events.find(e => e.type === 'draw' && e.seat === 1).card).toBeUndefined();
        expect(createGameView(game, 1).events.find(e => e.type === 'draw' && e.seat === 1).card).toBeTruthy();
    });

    it('操作できる手の一覧は、自分の番のときだけ', () => {
        const game = makeGame(2);
        expect(createGameView(game, 0).moves).toEqual(game.movesFor(0));
        expect(createGameView(game, 1).moves).toEqual([]);
    });

    it('回が終わったときは、全員の残りの札が届く（点数を数えるため）', () => {
        const game = makeGame(1, { rounds: 1 });
        setup(game, { piles: { 0: ['8S'] }, hands: [['7H'], ['KC']] });
        place(game, '7H', 0);
        const e = createGameView(game, 0).events.find(ev => ev.type === 'roundEnd');
        expect(e.hands).toEqual([[], ['KC']]);
    });
});

describe('記録からの再現', () => {
    it('操作の記録から、同じ状態を再現できる（途中でも、最後まででも）', async () => {
        const { runCpuStep, cpuActors, PROFILES } = await import('../public/js/cpu-player.js');
        for (const [seed, count] of [[1, 2], [2, 3], [3, 4]]) {
            const game = new Game(players(true, count), { seed, rounds: 3 });
            let steps = 0;
            while (!game.isOver() && steps++ < 5000) {
                runCpuStep(game, cpuActors(game)[0], PROFILES.normal);
                if (steps === 30) {
                    const saved = game.persist();
                    expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
                }
            }
            expect(game.isOver()).toBe(true);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
        }
    });

    it('通らない記録は、再現のときに分かる', () => {
        const game = makeGame(1);
        const saved = game.persist();
        expect(() => Game.replay(saved.players, saved.options, [{ playerId: 1, command: { type: 'end' } }])).toThrow();
    });
});
