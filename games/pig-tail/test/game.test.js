import { describe, it, expect } from 'vitest';
import Game, { DECK, RING_SIZE, matches, MIN_PLAYERS, MAX_PLAYERS } from '../public/js/game.js';
import { players, makeGame, setup, isWholeDeck, snapshot } from './helpers.js';

const flip = (game, slot) => game.applyCommand(game.turn, { type: 'flip', slot });
const play = (game, card) => game.applyCommand(game.turn, { type: 'play', card });

describe('はじめ', () => {
    it('2〜4人。範囲の外は断る', () => {
        expect([MIN_PLAYERS, MAX_PLAYERS]).toEqual([2, 4]);
        [2, 3, 4].forEach(n => expect(() => makeGame(1, n)).not.toThrow());
        expect(() => makeGame(1, 1)).toThrow();
        expect(() => makeGame(1, 5)).toThrow();
    });

    it('52枚（ジョーカーなし）がすべて輪に並び、場も手元も空', () => {
        const game = makeGame(3);
        expect(game.ring.length).toBe(RING_SIZE);
        expect(new Set(game.ring)).toEqual(new Set(DECK));
        expect(game.table).toEqual([]);
        expect(game.players.every(p => p.hand.length === 0)).toBe(true);
        expect(game.turn).toBe(0);
    });

    it('シードが同じなら並びも同じ、違えば違う', () => {
        expect(makeGame(5).ring).toEqual(makeGame(5).ring);
        expect(makeGame(5).ring).not.toEqual(makeGame(6).ring);
    });
});

describe('そろうかどうか', () => {
    it('同じマークか同じ数字（場が空ならそろわない）', () => {
        expect(matches('7S', '7H')).toBe(true);
        expect(matches('7S', 'KS')).toBe(true);
        expect(matches('7S', 'KH')).toBe(false);
        expect(matches('7S', null)).toBe(false);
    });
});

describe('めくる', () => {
    it('輪の札を場に出し、次の人へ回る。輪の場所は空く', () => {
        const game = makeGame(1);
        const card = game.ring[10];
        expect(flip(game, 10)).toBe(true);
        expect(game.ring[10]).toBe(null);
        expect(game.table).toEqual([card]);
        expect(game.turn).toBe(1);
        expect(isWholeDeck(game)).toBe(true);
    });

    it('そろわなければ、場に積まれて次の人へ', () => {
        const game = makeGame(1, 3);
        setup(game, { ring: { 0: '7S', 5: '2C' }, table: ['KD', '7H', '3C'], hands: [['AS'], [], []], turn: 0 });
        // 場の一番上は 3C。7S はそろわない
        flip(game, 0);
        expect(game.table).toEqual(['KD', '7H', '3C', '7S']);
        expect(game.turn).toBe(1);
        // 席1が 2C（3C ではなく 7S の上：そろわない）
        flip(game, 5);
        expect(game.table.length).toBe(5);
    });

    it('同じ数字：引き取った札は手元に入り、場は空', () => {
        const game = makeGame(1, 3);
        setup(game, { ring: { 0: '7S', 5: '2C' }, table: ['KD', '7H'], turn: 1 });
        flip(game, 0);
        expect(game.table).toEqual([]);
        expect(game.players[1].hand.sort()).toEqual(['7H', '7S', 'KD'].sort());
        expect(game.takes[1]).toBe(1);
        expect(game.turn).toBe(2);
        expect(game.events.at(-1)).toMatchObject({ type: 'play', seat: 1, card: '7S', source: 'ring', take: true });
    });

    it('同じマーク：そろって引き取る', () => {
        const game = makeGame(1, 2);
        setup(game, { ring: { 3: '2H', 9: 'AC' }, table: ['KH'], turn: 0 });
        flip(game, 3);
        expect(game.players[0].hand.sort()).toEqual(['2H', 'KH']);
        expect(game.table).toEqual([]);
    });

    it('場が空のときは、何が出てもそろわない', () => {
        const game = makeGame(1, 2);
        setup(game, { ring: { 3: '2H', 9: 'AC' }, table: [], turn: 0 });
        flip(game, 3);
        expect(game.players[0].hand).toEqual([]);
        expect(game.table).toEqual(['2H']);
    });

    it('めくれない場所は断り、状態を変えない', () => {
        const game = makeGame(1);
        flip(game, 4);
        game.turn = 0;
        const before = snapshot(game);
        [4, -1, 52, 1.5, null, 'a'].forEach(slot => {
            expect(game.applyCommand(0, { type: 'flip', slot })).toBe(false);
            expect(game.lastError).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });
});

describe('手元の札を出す', () => {
    it('そろわない札を出すと、手元が減って場に積まれる', () => {
        const game = makeGame(1, 2);
        setup(game, { ring: { 0: 'AC' }, hands: [['2D', '9S'], []], table: ['5H'], turn: 0 });
        expect(play(game, '2D')).toBe(true);
        expect(game.players[0].hand).toEqual(['9S']);
        expect(game.table).toEqual(['5H', '2D']);
        expect(game.turn).toBe(1);
    });

    it('そろう札を出すと、引き取る（自分から出しても同じ）', () => {
        const game = makeGame(1, 2);
        setup(game, { ring: { 0: 'AC' }, hands: [['5D', '9S'], []], table: ['5H'], turn: 0 });
        play(game, '5D');
        expect(game.table).toEqual([]);
        expect(game.players[0].hand.sort()).toEqual(['5D', '5H', '9S'].sort());
    });

    it('持っていない札・手番でない人は断る。状態は変わらない', () => {
        const game = makeGame(1, 2);
        setup(game, { ring: { 0: 'AC' }, hands: [['2D'], ['3D']], turn: 0 });
        const before = snapshot(game);
        expect(play(game, '3D')).toBe(false);
        expect(game.applyCommand(1, { type: 'play', card: '3D' })).toBe(false);
        expect(game.applyCommand(0, { type: 'proxy' })).toBe(false);
        expect(game.applyCommand(0, null)).toBe(false);
        expect(game.applyCommand(9, { type: 'flip', slot: 0 })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });
});

describe('終わり', () => {
    it('輪がなくなったら終わり。手元がいちばん少ない人の勝ち。場に残った札は数えない', () => {
        const game = makeGame(1, 3);
        setup(game, { ring: { 0: '2C' }, hands: [['AS', 'KS', 'QS'], ['3D'], ['4D', '5D']], table: ['9H'], turn: 0 });
        flip(game, 0);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([1]);
        expect(game.turn).toBe(null);
        expect(game.table).toEqual(['9H', '2C']);
        expect(game.events.at(-1)).toMatchObject({ type: 'end', winners: [1] });
        expect(game.applyCommand(1, { type: 'play', card: '3D' })).toBe(false);
    });

    it('最後の札でそろって引き取ったら、それも手元に数える', () => {
        const game = makeGame(1, 2);
        setup(game, { ring: { 0: '2C' }, hands: [['AS'], ['3D']], table: ['9H', '2H'], turn: 0 });
        flip(game, 0);
        expect(game.players[0].hand.length).toBe(4);
        expect(game.winners).toEqual([1]);
    });

    it('同じ枚数なら、みんな勝ち', () => {
        const game = makeGame(1, 2);
        setup(game, { ring: { 0: '2C' }, hands: [['AS'], ['3D']], table: ['9H'], turn: 0 });
        flip(game, 0);
        expect(game.winners).toEqual([0, 1]);
    });
});

describe('記録からの再現', () => {
    it('でたらめに最後まで進め、記録から同じゲームを作り直せる。札の数はいつも52枚', () => {
        [1, 2, 3].forEach(seed => {
            const game = makeGame(seed, 3);
            let n = 0;
            while (!game.isOver() && n++ < 2000) {
                const seat = game.turn;
                const hand = game.players[seat].hand;
                // 手元に札があれば半分は手元から出す。決まった手順（乱数を使わない）
                const command = hand.length > 0 && n % 2 === 0 ? { type: 'play', card: hand[n % hand.length] } : { type: 'flip', slot: game.slots()[n % game.slots().length] };
                expect(game.applyCommand(seat, command), game.lastError).toBe(true);
                expect(isWholeDeck(game)).toBe(true);
            }
            expect(game.isOver()).toBe(true);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
        });
    });

    it('再現できない記録は例外にする', () => {
        const game = makeGame(1);
        const saved = game.persist();
        expect(() => Game.replay(saved.players, saved.options, [{ playerId: 1, command: { type: 'flip', slot: 0 } }])).toThrow();
    });
});

describe('players', () => {
    it('名前が無ければ、既定の名前を付ける', () => {
        const game = new Game([{ isCPU: true }, {}], { seed: 1 });
        expect(game.players.map(p => p.name)).toEqual(['プレイヤー1', 'プレイヤー2']);
        expect(players(2).length).toBe(2);
    });
});
