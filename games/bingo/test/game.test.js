import { describe, it, expect } from 'vitest';
import Game, { MIN_PLAYERS, MAX_PLAYERS, FIRST_DRAW_MS, CLAIM_WINDOW_MS, DRAW_MS, COMMAND_FIELDS } from '../public/js/game.js';
import { FREE_CELL } from '../public/js/card.js';
import { makeGame, players, fixDeck, draw, drawMany, setCard, markAll, snapshot } from './helpers.js';

// 1行目（0〜4）が B 列から O 列の1, 16, 31, 46, 61 になるカード
const rowCard = () => {
    const cells = Array(25).fill(0);
    const base = [1, 16, 31, 46, 61];
    for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) cells[r * 5 + c] = base[c] + r;
    return cells;
};

describe('始まり', () => {
    it('2〜6人、カードは1人が設定の枚数ずつ。玉は1〜75が並ぶ', () => {
        expect(() => new Game(players(1))).toThrow();
        expect(() => new Game(players(MAX_PLAYERS + 1))).toThrow();
        const game = makeGame(MIN_PLAYERS, 3, { cards: 3 });
        expect(game.players.every(p => p.cards.length === 3)).toBe(true);
        expect([...game.deck].sort((a, b) => a - b)).toEqual(Array.from({ length: 75 }, (_, i) => i + 1));
        expect(makeGame(2, 3, { cards: 9 }).players[0].cards).toHaveLength(2);   // 知らない枚数は既定（2枚）
        expect(makeGame(6, 3).players).toHaveLength(6);
    });

    it('同じシードからは、同じカードと玉の並び', () => {
        const a = makeGame(3, 11);
        const b = makeGame(3, 11);
        expect(a.deck).toEqual(b.deck);
        expect(a.players.map(p => p.cards)).toEqual(b.players.map(p => p.cards));
        expect(makeGame(3, 12).deck).not.toEqual(a.deck);
    });

    it('最初の玉は FIRST_DRAW_MS に、そのあとは間隔ごとに出る。形がやさしいほど間隔は短い', () => {
        const game = makeGame(2, 1, { mode: 'line' });
        expect(game.drawDue()).toBe(FIRST_DRAW_MS);
        draw(game);
        expect(game.drawDue()).toBe(FIRST_DRAW_MS + DRAW_MS.line);
        expect(DRAW_MS.blackout).toBeLessThan(DRAW_MS.corners);
        expect(DRAW_MS.corners).toBeLessThan(DRAW_MS.line);
    });
});

describe('玉と印', () => {
    it('出た数字にだけ印をつけられる。まだの数字・フリー・つけた印は断る（状態は変わらない）', () => {
        const game = makeGame(2, 1, { cards: 1 });
        setCard(game, 0, 0, rowCard());
        fixDeck(game, 1);
        draw(game);
        const before = snapshot(game);
        expect(game.applyCommand(0, { type: 'mark', card: 0, cell: 1, t: 3000 })).toBe(false);   // 16 はまだ
        expect(game.lastError).toBe('まだ出ていない数字です');
        expect(game.applyCommand(0, { type: 'mark', card: 0, cell: FREE_CELL, t: 3000 })).toBe(false);
        expect(game.applyCommand(0, { type: 'mark', card: 5, cell: 0, t: 3000 })).toBe(false);
        expect(game.applyCommand(0, { type: 'mark', card: 0, cell: 99, t: 3000 })).toBe(false);
        expect(game.applyCommand(0, { type: 'mark', card: 0, cell: 0, t: -1 })).toBe(false);
        expect(snapshot(game)).toBe(before);
        expect(game.applyCommand(0, { type: 'mark', card: 0, cell: 0, t: 3000 })).toBe(true);
        expect(game.players[0].cards[0].marks[0]).toBe(true);
        expect(game.applyCommand(0, { type: 'mark', card: 0, cell: 0, t: 3100 })).toBe(false);   // もうついている
        expect(game.players[1].cards[0].marks[0]).toBe(false);                                     // 相手のカードは変わらない
    });

    it('見逃した数字も、あとから印をつけられる', () => {
        const game = makeGame(2, 1, { cards: 1 });
        setCard(game, 0, 0, rowCard());
        fixDeck(game, 1, 16, 31);
        drawMany(game, 3);
        expect(game.markable(0).map(m => m.number).sort((a, b) => a - b)).toEqual([1, 16, 31]);
        markAll(game, 0);
        expect(game.markable(0)).toEqual([]);
    });

    it('「自動で印をつける」では、出た数字に全員の印がつき、手の印は断る', () => {
        const game = makeGame(3, 4, { cards: 2, auto: true });
        setCard(game, 1, 1, rowCard());
        fixDeck(game, 1);
        draw(game);
        expect(game.players[1].cards[1].marks[0]).toBe(true);
        game.players.forEach(p => p.cards.forEach(card => card.cells.forEach((n, i) => { if (n === 1) expect(card.marks[i]).toBe(true); })));
        expect(game.applyCommand(0, { type: 'mark', card: 0, cell: 0, t: 9000 })).toBe(false);
    });

    it('時刻は減らない（古い時刻の操作は、今の時刻に直す）', () => {
        const game = makeGame(2, 1, { cards: 1 });
        fixDeck(game, 5);
        draw(game);
        game.applyCommand(0, { type: 'claim', t: 100 });
        expect(game.lastT).toBe(FIRST_DRAW_MS);
        expect(game.commands.at(-1).command.t).toBe(FIRST_DRAW_MS);
    });

    it('玉が75個出ると、それ以上は出ない', () => {
        const game = makeGame(2, 1, { cards: 1 });
        drawMany(game, 75);
        expect(game.drawDue()).toBe(Infinity);
        expect(game.applyCommand(0, { type: 'draw', t: 999999 })).toBe(false);
        expect(new Set(game.called).size).toBe(75);
    });
});

describe('宣言と勝ち負け', () => {
    // 席0のカードの1行目が出た数字で埋まった状態を作る
    const setup = (mode = 'line') => {
        const game = makeGame(3, 1, { cards: 1, mode });
        setCard(game, 0, 0, rowCard());
        setCard(game, 1, 0, rowCard().map(n => (n > 0 ? n + 5 : 0)));
        return game;
    };

    it('そろえて宣言すると、少しの間（同着の間）のあとに勝ちが決まる。その間は玉が出ない', () => {
        const game = setup();
        fixDeck(game, 1, 16, 31, 46, 61, 2);
        drawMany(game, 5);
        markAll(game, 0);
        const t = game.lastT + 500;
        expect(game.applyCommand(0, { type: 'claim', t })).toBe(true);
        expect(game.claims).toEqual([{ seat: 0, t }]);
        expect(game.closeAt).toBe(t + CLAIM_WINDOW_MS);
        expect(game.isOver()).toBe(false);
        expect(game.drawDue()).toBe(Infinity);
        expect(game.applyCommand(0, { type: 'draw', t })).toBe(false);
        expect(game.endDue()).toBe(t + CLAIM_WINDOW_MS);
        expect(game.applyCommand(0, { type: 'close', t: t + CLAIM_WINDOW_MS })).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(game.endReason).toBe('bingo');
        expect(game.results().map(r => r.rank)).toEqual([1, 2, 2]);
        expect(game.results()[0]).toMatchObject({ seat: 0, rank: 1, won: true });
    });

    it('同着の間に宣言した人も勝ち（同着）。間のあとの宣言は受けない', () => {
        const game = setup();
        setCard(game, 1, 0, rowCard());      // 席1も同じ数字の行
        fixDeck(game, 1, 16, 31, 46, 61);
        drawMany(game, 5);
        markAll(game, 0);
        markAll(game, 1);
        const t0 = game.lastT + 200;
        game.applyCommand(0, { type: 'claim', t: t0 });
        expect(game.applyCommand(1, { type: 'claim', t: t0 + CLAIM_WINDOW_MS })).toBe(true);
        expect(game.claims.map(c => c.seat)).toEqual([0, 1]);
        game.applyCommand(2, { type: 'close', t: t0 + CLAIM_WINDOW_MS });
        expect(game.winners).toEqual([0, 1]);
        expect(game.results().filter(r => r.rank === 1).map(r => r.seat)).toEqual([0, 1]);
        expect(game.results()[2].rank).toBe(3);
    });

    it('そろっていないのに宣言すると、お手つき。もう宣言できず、玉は止まらない', () => {
        const game = setup();
        fixDeck(game, 1);
        draw(game);
        markAll(game, 0);
        expect(game.applyCommand(0, { type: 'claim', t: 4000 })).toBe(true);
        expect(game.players[0].fouled).toBe(true);
        expect(game.claims).toEqual([]);
        expect(game.drawDue()).not.toBe(Infinity);
        expect(game.applyCommand(0, { type: 'claim', t: 4100 })).toBe(false);
        expect(game.lastError).toContain('お手つき');
        expect(game.events.at(-1).type).toBe('foul');
    });

    it('同じ人が2回宣言することはできない。宣言のないまま close はできない', () => {
        const game = setup();
        fixDeck(game, 1, 16, 31, 46, 61);
        drawMany(game, 5);
        markAll(game, 0);
        expect(game.applyCommand(2, { type: 'close', t: 99999 })).toBe(false);
        game.applyCommand(0, { type: 'claim', t: game.lastT });
        expect(game.applyCommand(0, { type: 'claim', t: game.lastT })).toBe(false);
    });

    it('四隅：四隅の4つで宣言できる。全部：24マスすべて', () => {
        const corners = setup('corners');
        const cells = corners.players[0].cards[0].cells;
        fixDeck(corners, cells[0], cells[4], cells[20], cells[24]);
        drawMany(corners, 4);
        markAll(corners, 0);
        expect(corners.hasBingo(0)).toBe(true);
        const line = setup('line');
        const c = line.players[0].cards[0].cells;
        fixDeck(line, c[0], c[4], c[20], c[24]);
        drawMany(line, 4);
        markAll(line, 0);
        expect(line.hasBingo(0)).toBe(false);

        const all = setup('blackout');
        const mine = all.players[0].cards[0].cells.filter(n => n > 0);
        fixDeck(all, ...mine);
        drawMany(all, 23);
        markAll(all, 0);
        expect(all.hasBingo(0)).toBe(false);
        drawMany(all, 1);
        markAll(all, 0);
        expect(all.hasBingo(0)).toBe(true);
        expect(all.needOfSeat(0)).toBe(0);
    });

    it('だれも宣言しないまま玉が尽きると、最後の玉のあと1つ分の時間で、勝者なしで終わる', () => {
        const game = makeGame(2, 1, { cards: 1 });
        drawMany(game, 75);
        expect(game.endDue()).toBe(game.lastDrawT + DRAW_MS.line);
        expect(game.applyCommand(0, { type: 'close', t: game.endDue() })).toBe(true);
        expect(game.winners).toEqual([]);
        expect(game.endReason).toBe('empty');
        expect(game.isOver()).toBe(true);
    });

    it('終わったあとの操作は断る', () => {
        const game = makeGame(2, 1, { cards: 1 });
        drawMany(game, 75);
        game.applyCommand(0, { type: 'close', t: game.endDue() });
        expect(game.applyCommand(0, { type: 'claim', t: 999999 })).toBe(false);
        expect(game.lastError).toBe('ゲームは終わっています');
    });

    it('知らない操作・席・時刻なしは断る', () => {
        const game = makeGame(2, 1);
        expect(game.applyCommand(0, { type: 'roll', t: 1 })).toBe(false);
        expect(game.applyCommand(0, { type: 'draw' })).toBe(false);
        expect(game.applyCommand(7, { type: 'draw', t: 1 })).toBe(false);
        expect(game.applyCommand(0, null)).toBe(false);
        expect(Object.keys(COMMAND_FIELDS).sort()).toEqual(['claim', 'close', 'draw', 'mark']);
    });
});

describe('順位', () => {
    it('勝った人が1位。ほかは、あと何マスでそろうかが少ない順', () => {
        const game = makeGame(3, 1, { cards: 1 });
        setCard(game, 0, 0, rowCard());
        setCard(game, 1, 0, rowCard());
        setCard(game, 2, 0, rowCard());
        fixDeck(game, 1, 16, 31, 46, 61, 2);
        drawMany(game, 6);
        markAll(game, 0);                                              // 席0はそろう
        game.applyCommand(1, { type: 'mark', card: 0, cell: 0, t: game.lastT });
        game.applyCommand(1, { type: 'mark', card: 0, cell: 1, t: game.lastT });
        game.applyCommand(1, { type: 'mark', card: 0, cell: 2, t: game.lastT });    // 席1は 3つ（あと2）
        game.applyCommand(0, { type: 'claim', t: game.lastT });
        game.applyCommand(0, { type: 'close', t: game.closeAt });
        const ranks = Object.fromEntries(game.results().map(r => [r.seat, r.rank]));
        expect(ranks[0]).toBe(1);
        expect(ranks[1]).toBe(2);
        expect(ranks[2]).toBe(3);
    });
});

describe('記録からの再現', () => {
    it('操作の記録から、同じゲームが再現できる（時刻も同じ）', () => {
        const game = makeGame(3, 21, { cards: 2, mode: 'corners' });
        // 全員が人として、玉が出るたびにすぐ印をつける
        for (let i = 0; i < 80 && !game.isOver(); i++) {
            if (game.claims.length === 0 && game.called.length < 75) draw(game);
            for (const p of game.players) markAll(game, p.id);
            for (const p of game.players) {
                if (game.hasBingo(p.id) && !game.claims.some(c => c.seat === p.id)) game.applyCommand(p.id, { type: 'claim', t: game.lastT + 50 });
            }
            if (game.claims.length > 0) game.applyCommand(0, { type: 'close', t: game.endDue() });
        }
        expect(game.isOver()).toBe(true);
        const copy = Game.replay(game.players.map(p => ({ name: p.name, isCPU: p.isCPU })), game.options, game.commands);
        expect(snapshot(copy)).toBe(snapshot(game));
        expect(copy.persist()).toEqual(game.persist());
    });

    it('再現できない記録は例外にする', () => {
        const game = makeGame(2, 5);
        expect(() => Game.replay(game.persist().players, game.options, [{ playerId: 0, command: { type: 'mark', card: 0, cell: 0, t: 5 } }])).toThrow();
    });
});
