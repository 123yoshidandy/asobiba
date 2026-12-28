import { describe, it, expect } from 'vitest';
import Game, { fits, cardRank, isRed, JOKER_RED, START_MS, FLIP_WAIT_MS, IDLE_MS, normalizeLevel } from '../public/js/game.js';
import { runUntil } from '../public/js/cpu-player.js';
import { newGame, setField, card, JOKER, CPU_PLAYERS, snapshot } from './helpers.js';

describe('つながる数字', () => {
    it('1つ違いなら出せる。K と A はつながる。同じ数字や2つ以上離れた数字は出せない', () => {
        expect(fits(card(5), card(6, 2))).toBe(true);
        expect(fits(card(6), card(5, 1))).toBe(true);
        expect(fits(card(13), card(1, 1))).toBe(true);
        expect(fits(card(1), card(13, 3))).toBe(true);
        expect(fits(card(5), card(5, 2))).toBe(false);
        expect(fits(card(5), card(7))).toBe(false);
        expect(fits(card(12), card(1))).toBe(false);
    });

    it('ジョーカーは何にでも出せ、何でも受ける。台札がなければ出せない', () => {
        expect(fits(JOKER, card(9))).toBe(true);
        expect(fits(card(9), JOKER)).toBe(true);
        expect(fits(JOKER, JOKER_RED)).toBe(true);
        expect(fits(card(9), null)).toBe(false);
    });
});

describe('配る', () => {
    it('赤と黒に分けた26枚ずつ。場札4枚・山札22枚。台札は空', () => {
        const game = newGame(7);
        game.players.forEach((player, seat) => {
            const all = [...player.stock, ...player.tableau];
            expect(all).toHaveLength(26);
            expect(new Set(all).size).toBe(26);
            expect(all.every(c => isRed(c) === (seat === 0))).toBe(true);
            expect(player.tableau.every(c => c !== null)).toBe(true);
            expect(player.stock).toHaveLength(22);
        });
        expect(game.piles).toEqual([[], []]);
        expect(game.stuck()).toBe(true);
    });

    it('ジョーカーありは、1人に1枚ずつ足す。同じシードは同じ配り', () => {
        const game = newGame(7, { joker: true });
        expect(game.cardsLeft(0)).toBe(27);
        expect([...game.players[0].stock, ...game.players[0].tableau]).toContain(JOKER_RED);
        expect(game.cardsLeft(1)).toBe(27);
        expect(snapshot(newGame(7))).toBe(snapshot(newGame(7)));
        expect(snapshot(newGame(7))).not.toBe(snapshot(newGame(8)));
    });

    it('人数が2人か4人でなければ作れない。強さの旧い名前は読み替える', () => {
        expect(() => new Game([{ name: 'a' }], {})).toThrow();
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('practice')).toBe('easy');
        expect(normalizeLevel('???')).toBe('normal');
        expect(normalizeLevel('easy')).toBe('easy');
    });
});

describe('出す', () => {
    it('出せるカードを台札に出し、山札から補う。台札の一番上が変わる', () => {
        const game = setField(newGame(), { tops: [card(5), card(10)], tableau: [[card(6), card(2)], [card(9)]], stock: [3, 3] });
        const stockTop = game.players[0].stock[2];
        expect(game.applyCommand(0, { type: 'play', slot: 0, pile: 0, t: 500 })).toBe(true);
        expect(game.tops()[0]).toBe(card(6));
        expect(game.players[0].tableau[0]).toBe(stockTop);
        expect(game.players[0].stock).toHaveLength(2);
        expect(game.players[0].plays).toBe(1);
        expect(game.changedAt).toBe(500);
        expect(game.events.at(-1)).toMatchObject({ type: 'play', seat: 0, slot: 0, pile: 0, drawn: true });
    });

    it('出せない手と、場札のない場所は断り、状態を変えない', () => {
        const game = setField(newGame(), { tops: [card(5), card(10)], tableau: [[card(6), card(2)], [card(9)]], stock: [3, 3] });
        const before = snapshot(game);
        expect(game.applyCommand(0, { type: 'play', slot: 1, pile: 0, t: 10 })).toBe(false);
        expect(game.lastError).toBe('そのカードは出せません');
        expect(game.applyCommand(0, { type: 'play', slot: 3, pile: 0, t: 10 })).toBe(false);
        expect(game.lastError).toBe('そこにカードはありません');
        expect(game.applyCommand(0, { type: 'play', slot: 0, pile: 5, t: 10 })).toBe(false);
        expect(game.applyCommand(0, { type: 'play', slot: 0, pile: 0 })).toBe(false);
        expect(game.applyCommand(0, { type: 'play', slot: 0, pile: 0, t: -1 })).toBe(false);
        expect(game.applyCommand(2, { type: 'play', slot: 0, pile: 0, t: 10 })).toBe(false);
        expect(game.applyCommand(0, { type: 'bogus', t: 10 })).toBe(false);
        expect(snapshot(game)).toBe(before);
        expect(game.commands).toHaveLength(0);
    });

    it('先に出された台札へは「間に合いませんでした」で断り、カードは場札に残る', () => {
        const game = setField(newGame(), { tops: [card(5), card(10)], tableau: [[card(6)], [card(4)]], stock: [2, 2] });
        // 2人とも、枚数1の台札0を見て出す。先に届いた席1が出し、席0は間に合わない
        expect(game.applyCommand(1, { type: 'play', slot: 0, pile: 0, count: 1, t: 100 })).toBe(true);
        expect(game.applyCommand(0, { type: 'play', slot: 0, pile: 0, count: 1, t: 130 })).toBe(false);
        expect(game.lastError).toBe('間に合いませんでした');
        expect(game.players[0].tableau[0]).toBe(card(6));
        expect(game.players[0].plays).toBe(0);
    });

    it('台札の上が変わっても出せるなら、見ていた枚数と違っていても通る', () => {
        const game = setField(newGame(), { tops: [card(5), card(10)], tableau: [[card(6)], [card(4)]], stock: [2, 2] });
        game.applyCommand(1, { type: 'play', slot: 0, pile: 0, count: 1, t: 100 });
        // 台札0の上は 4。席0の場札 5 は出せる
        game.players[0].tableau[1] = card(5, 2);
        expect(game.applyCommand(0, { type: 'play', slot: 1, pile: 0, count: 1, t: 130 })).toBe(true);
    });

    it('山札がなければ補わず、場所は空いたまま', () => {
        const game = setField(newGame(), { tops: [card(5), null], tableau: [[card(6), card(9)], [card(1)]], stock: [0, 0] });
        game.applyCommand(0, { type: 'play', slot: 0, pile: 0, t: 5 });
        expect(game.players[0].tableau[0]).toBeNull();
        expect(game.events.at(-1).drawn).toBe(false);
        expect(game.cardsLeft(0)).toBe(1);
    });

    it('時刻は戻らない（古い時刻で届いても、最後の時刻に直す）', () => {
        const game = setField(newGame(), { tops: [card(5), card(10)], tableau: [[card(6), card(11)], [card(9)]], stock: [3, 3] });
        game.applyCommand(0, { type: 'play', slot: 0, pile: 0, t: 800 });
        game.applyCommand(1, { type: 'play', slot: 0, pile: 1, t: 300 });
        expect(game.commands.map(c => c.t)).toEqual([800, 800]);
    });

    it('ジョーカーは台札に出せ、その上へは何でも出せる', () => {
        const game = setField(newGame(), { tops: [card(5), card(10)], tableau: [[JOKER, card(2)], [card(1)]], stock: [3, 3] });
        expect(game.applyCommand(0, { type: 'play', slot: 0, pile: 0, t: 5 })).toBe(true);
        game.players[1].tableau[0] = card(12, 3);
        expect(game.legalPlays(1)).toContainEqual({ slot: 0, pile: 0 });
    });
});

describe('スピード！（めくり直し）', () => {
    it('どちらも出せないとき、山札の一番上を2枚とも台札に出す。始めの時刻は START_MS', () => {
        const game = newGame(3);
        expect(game.flipDue()).toBe(START_MS);
        const tops = [game.players[0].stock.at(-1), game.players[1].stock.at(-1)];
        expect(game.applyCommand(0, { type: 'flip', t: START_MS })).toBe(true);
        expect(game.tops()).toEqual(tops);
        expect(game.players.map(p => p.stock.length)).toEqual([21, 21]);
        expect(game.flips).toBe(1);
        expect(game.events.at(-1)).toMatchObject({ type: 'flip', first: true, idle: false });
    });

    it('出せるカードがあるうちは断る。誰も出さずに IDLE_MS たてば、めくり直せる', () => {
        const game = setField(newGame(), { tops: [card(5), card(10)], tableau: [[card(6)], [card(1)]], stock: [3, 3] });
        expect(game.stuck()).toBe(false);
        expect(game.applyCommand(0, { type: 'flip', t: 1000 })).toBe(false);
        expect(game.lastError).toBe('まだ出せるカードがあります');
        expect(game.flipDue()).toBe(IDLE_MS);
        expect(game.applyCommand(0, { type: 'flip', t: IDLE_MS })).toBe(true);
        expect(game.events.at(-1).idle).toBe(true);
    });

    it('2回目以降は、出せなくなって FLIP_WAIT_MS のあとにめくる', () => {
        const game = setField(newGame(), { tops: [card(5), card(10)], tableau: [[card(6)], [card(1)]], stock: [3, 3] });
        game.flips = 1;
        game.applyCommand(0, { type: 'play', slot: 0, pile: 0, t: 2000 });
        game.players[0].tableau[0] = card(13);
        game.players[1].tableau[0] = card(13, 1);
        expect(game.stuck()).toBe(true);
        expect(game.flipDue()).toBe(2000 + FLIP_WAIT_MS);
    });

    it('山札がない人は、場札の左端の1枚を出す', () => {
        const game = setField(newGame(), { tops: [card(5), card(10)], tableau: [[null, card(13), card(8)], [card(1, 1)]], stock: [0, 3] });
        expect(game.stuck()).toBe(true);
        game.applyCommand(0, { type: 'flip', t: FLIP_WAIT_MS });
        expect(game.tops()[0]).toBe(card(13));
        expect(game.players[0].tableau[1]).toBeNull();
        expect(game.events.at(-1).from).toEqual([1, 'stock']);
    });
});

describe('勝ち負け', () => {
    it('山札と場札をなくした人の勝ち。終わったあとの操作は断る', () => {
        const game = setField(newGame(), { tops: [card(5), card(10)], tableau: [[card(6)], [card(1)]], stock: [0, 3] });
        expect(game.applyCommand(0, { type: 'play', slot: 0, pile: 0, t: 900 })).toBe(true);
        expect(game.isOver).toBe(true);
        expect(game.result.winners).toEqual([0]);
        expect(game.result.standings[0]).toMatchObject({ seat: 0, left: 0, rank: 1 });
        expect(game.result.standings[1]).toMatchObject({ seat: 1, left: 4, rank: 2 });
        expect(game.result.time).toBe(900);
        expect(game.applyCommand(1, { type: 'flip', t: 1000 })).toBe(false);
        expect(game.lastError).toBe('ゲームは終わっています');
        expect(game.legalPlays(1)).toEqual([]);
    });

    it('めくり直しで2人が同時になくなったら引き分け', () => {
        const game = setField(newGame(), { tops: [card(5), card(10)], tableau: [[card(13)], [card(13, 1)]], stock: [0, 0] });
        game.applyCommand(0, { type: 'flip', t: IDLE_MS });
        expect(game.isOver).toBe(true);
        expect(game.result.winners).toEqual([0, 1]);
    });
});

describe('記録からの再現', () => {
    it.each([[11, false], [12, true], [13, false]])('CPU どうしの試合（シード %i・ジョーカー %s）を、記録から同じ状態に再現できる', (seed, joker) => {
        const game = new Game(CPU_PLAYERS(), { seed, mode: 'cpu', joker });
        runUntil(game, Infinity, 5000);
        expect(game.isOver).toBe(true);
        const copy = Game.replay(CPU_PLAYERS(), { seed, mode: 'cpu', joker }, game.commands);
        expect(snapshot(copy)).toBe(snapshot(game));
        expect(copy.result).toEqual(game.result);
    });

    it('再現できない記録は、何手目かを添えて例外にする', () => {
        const game = newGame(3);
        expect(() => Game.replay(game.players, { seed: 3 }, [{ seat: 0, type: 'flip', t: 1 }, { seat: 0, type: 'play', slot: 9, pile: 0, t: 2 }])).toThrow(/2 手目/);
    });
});
