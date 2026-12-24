import { describe, it, expect } from 'vitest';
import Game, { togglePick, chaseInfo, lastBank, scoreSet, takeOptions, hasScore, scorableIndices, maskOf, MIN_PLAYERS, MAX_PLAYERS } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { makeGame, players, setDice, snapshot, farkleSeed } from './helpers.js';

describe('点数の計算（scoreSet）', () => {
    it('1は100点、5は50点。ほかの目の1個は得点にならない', () => {
        expect(scoreSet([1])).toBe(100);
        expect(scoreSet([5])).toBe(50);
        expect(scoreSet([1, 1])).toBe(200);
        expect(scoreSet([5, 5])).toBe(100);
        expect(scoreSet([2])).toBe(0);
        expect(scoreSet([])).toBe(0);
    });

    it('同じ目が3個：1は1000点、2は200点、…、6は600点', () => {
        expect([1, 2, 3, 4, 5, 6].map(f => scoreSet([f, f, f]))).toEqual([1000, 200, 300, 400, 500, 600]);
    });

    it('同じ目が4個は1000点、5個は2000点、6個は3000点', () => {
        expect(scoreSet([3, 3, 3, 3])).toBe(1000);
        expect(scoreSet([2, 2, 2, 2, 2])).toBe(2000);
        expect(scoreSet([6, 6, 6, 6, 6, 6])).toBe(3000);
    });

    it('ストレートと3組のペアは1500点', () => {
        expect(scoreSet([3, 1, 2, 6, 5, 4])).toBe(1500);
        expect(scoreSet([2, 2, 4, 4, 6, 6])).toBe(1500);
        expect(scoreSet([1, 1, 3, 3, 5, 5])).toBe(1500);
        // 3組のペアは、同じ目が2個ずつ3種類のとき（4個＋2個は3組ではない）
        expect(scoreSet([2, 2, 2, 2, 6, 6])).toBe(0);
    });

    it('3個組と単独の1・5は足し合わせる。得点にならない目が混じれば 0', () => {
        expect(scoreSet([2, 2, 2, 1])).toBe(300);
        expect(scoreSet([5, 5, 5, 1, 1])).toBe(700);
        expect(scoreSet([2, 2, 2, 6, 6, 6])).toBe(800);
        expect(scoreSet([2, 2, 2, 3])).toBe(0);
        expect(scoreSet([2, 2, 3])).toBe(0);
    });
});

describe('取れる目', () => {
    it('得点になる目が1つもなければファークル（得点になる組み合わせがない）', () => {
        expect(hasScore([2, 3, 4, 6, 2, 3])).toBe(false);
        expect(hasScore([2, 3, 4, 6, 2, 6])).toBe(false);
        expect(hasScore([2, 2, 3, 3, 4, 4])).toBe(true); // 3組のペア
        expect(hasScore([2, 3, 4, 6, 5, 3])).toBe(true);
        expect(hasScore([4])).toBe(false);
    });

    it('得点になる目の位置と、取り方の一覧', () => {
        expect(scorableIndices([1, 3, 5, 3, 6, 2])).toEqual([true, false, true, false, false, false]);
        expect(scorableIndices([3, 3, 3, 1, 2, 2])).toEqual([true, true, true, true, false, false]);
        const options = takeOptions([1, 5, 2]);
        expect(options.map(o => [o.mask, o.points]).sort()).toEqual([[1, 100], [2, 50], [3, 150]]);
    });

    it('位置の指定を正しく読む', () => {
        expect(maskOf([0, 2], 4)).toBe(5);
        expect(maskOf([], 4)).toBe(null);
        expect(maskOf([0, 0], 4)).toBe(null);
        expect(maskOf([4], 4)).toBe(null);
        expect(maskOf([-1], 4)).toBe(null);
        expect(maskOf([1.5], 4)).toBe(null);
        expect(maskOf('a', 4)).toBe(null);
    });
});

describe('手番の進み方', () => {
    it('人数は2〜4人', () => {
        expect(MIN_PLAYERS).toBe(2);
        expect(MAX_PLAYERS).toBe(4);
        expect(() => new Game(players(1))).toThrow();
        expect(() => new Game(players(5))).toThrow();
    });

    it('同じシードなら同じ出目。手番の人だけが操作できる', () => {
        const a = makeGame(2, 7);
        const b = makeGame(2, 7);
        expect(a.applyCommand(1, { type: 'roll' })).toBe(false);
        expect(a.lastError).toBe('あなたの番ではありません');
        a.applyCommand(0, { type: 'roll' });
        b.applyCommand(0, { type: 'roll' });
        expect(a.dice).toEqual(b.dice);
        expect(a.dice.every(d => d >= 1 && d <= 6)).toBe(true);
    });

    it('振る前に取れない。振ったあとにまた振れない', () => {
        const game = makeGame(2, 3);
        expect(game.applyCommand(0, { type: 'take', keep: [0], bank: true })).toBe(false);
        expect(game.applyCommand(0, { type: 'next' })).toBe(false);
        setDice(game, [1, 2, 3, 3, 4, 6]);
        expect(game.applyCommand(0, { type: 'roll' })).toBe(false);
    });

    it('得点になる目を取って続けると、残りのサイコロだけを振る。点はターンの点に足される', () => {
        const game = makeGame(2, 3);
        setDice(game, [1, 5, 2, 3, 3, 6]);
        expect(game.applyCommand(0, { type: 'take', keep: [0], bank: false })).toBe(true);
        expect(game.turnPoints).toBe(100);
        expect(game.held).toEqual([1]);
        expect(game.dice).toEqual([0, 0, 0, 0, 0]);
        expect(game.phase).toBe('roll');
        expect(game.players[0].score).toBe(0);
        game.applyCommand(0, { type: 'roll' });
        expect(game.dice).toHaveLength(5);
    });

    it('止めると、ターンの点が得点に入り、次の人の番になる', () => {
        const game = makeGame(3, 3);
        setDice(game, [5, 5, 5, 2, 3, 6], { turnPoints: 250 });
        expect(game.applyCommand(0, { type: 'take', keep: [0, 1, 2], bank: true })).toBe(true);
        expect(game.players[0].score).toBe(750);
        expect(game.turn).toBe(1);
        expect(game.turnPoints).toBe(0);
        expect(game.dice).toEqual([0, 0, 0, 0, 0, 0]);
        expect(game.held).toEqual([]);
    });

    it('6個すべてを取ったら（ホットダイス）、6個を振り直せる。取った点は引き継ぐ', () => {
        const game = makeGame(2, 3);
        setDice(game, [1, 1, 1, 5, 5, 5]);
        expect(game.applyCommand(0, { type: 'take', keep: [0, 1, 2, 3, 4, 5], bank: false })).toBe(true);
        expect(game.turnPoints).toBe(1500);
        expect(game.dice).toEqual([0, 0, 0, 0, 0, 0]);
        expect(game.held).toEqual([]);
        expect(game.turn).toBe(0);
        expect(game.events.some(e => e.type === 'hot')).toBe(true);
    });

    it('得点にならない目を含む取り方や、正しくない指定は断り、状態を変えない', () => {
        const game = makeGame(2, 3);
        setDice(game, [1, 2, 3, 3, 4, 6]);
        const before = snapshot(game);
        [
            { type: 'take', keep: [1], bank: true },          // 2は得点にならない
            { type: 'take', keep: [0, 2], bank: true },       // 3が1個混じる
            { type: 'take', keep: [], bank: true },
            { type: 'take', keep: [0, 0], bank: true },
            { type: 'take', keep: [9], bank: true },
            { type: 'take', keep: [0] },                       // 続けるか止めるかがない
            { type: 'take', keep: [0], bank: 'yes' },
            { type: 'take', keep: 'x', bank: true },
            { type: 'zzz' }, null, 'take'
        ].forEach(command => {
            expect(game.applyCommand(0, command)).toBe(false);
            expect(game.lastError).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('得点になる目がないとファークル：ターンの点が消えて、「次へ」で手番が移る', () => {
        const seed = farkleSeed();
        const game = makeGame(2, seed);
        game.turnPoints = 0;
        game.applyCommand(0, { type: 'roll' });
        expect(game.phase).toBe('farkle');
        expect(game.events.some(e => e.type === 'farkle')).toBe(true);
        expect(game.applyCommand(0, { type: 'roll' })).toBe(false);
        expect(game.applyCommand(1, { type: 'next' })).toBe(false);
        expect(game.applyCommand(0, { type: 'next' })).toBe(true);
        expect(game.turn).toBe(1);
        expect(game.players[0].score).toBe(0);
    });

    it('続けた先でファークルになると、それまでのターンの点も消える', () => {
        let found = null;
        for (let seed = 1; seed < 3000 && !found; seed++) {
            const game = makeGame(2, seed);
            setDice(game, [1, 2, 3, 3, 4, 6]);
            game.applyCommand(0, { type: 'take', keep: [0], bank: false });
            game.applyCommand(0, { type: 'roll' });
            if (game.phase === 'farkle') found = game;
        }
        expect(found).not.toBe(null);
        expect(found.turnPoints).toBe(100);
        found.applyCommand(0, { type: 'next' });
        expect(found.players[0].score).toBe(0);
        expect(found.turnPoints).toBe(0);
        expect(found.logs.some(l => l.includes('100点が消えた'))).toBe(true);
    });
});

describe('ゲームの終わり', () => {
    const bank = (game, seat, points) => {
        setDice(game, [1, 2, 3, 3, 4, 6]);
        game.players[seat].score = points - 100;
        return game.applyCommand(seat, { type: 'take', keep: [0], bank: true });
    };

    it('目標に届いた人が出たら、ほかの人があと1回ずつ手番を行って終わる', () => {
        const game = makeGame(3, 1, { target: 1000 });
        game.turn = 1; // 席1が届く
        expect(bank(game, 1, 1000)).toBe(true);
        expect(game.finalSeat).toBe(1);
        expect(game.phase).toBe('roll');
        expect(game.turn).toBe(2);
        game.applyCommand(2, { type: 'roll' });
        setDice(game, [1, 2, 3, 3, 4, 6]);
        game.applyCommand(2, { type: 'take', keep: [0], bank: true });
        expect(game.turn).toBe(0);
        expect(game.isOver()).toBe(false);
        setDice(game, [1, 2, 3, 3, 4, 6]);
        game.applyCommand(0, { type: 'take', keep: [0], bank: true });
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([1]);
        expect(game.actors()).toEqual([]);
        expect(game.applyCommand(1, { type: 'roll' })).toBe(false);
    });

    it('最後の一巡で追い越した人が勝つ。同点なら勝ちを分け合う', () => {
        const game = makeGame(2, 1, { target: 1000 });
        expect(bank(game, 0, 1000)).toBe(true);
        expect(game.turn).toBe(1);
        expect(bank(game, 1, 1000)).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0, 1]);
        const game2 = makeGame(2, 1, { target: 1000 });
        bank(game2, 0, 1000);
        bank(game2, 1, 1200);
        expect(game2.winners).toEqual([1]);
    });

    it('目標に届かなければ、いつまでも続く', () => {
        const game = makeGame(2, 1);
        bank(game, 0, 5000);
        expect(game.finalSeat).toBe(null);
        expect(game.turn).toBe(1);
    });
});

describe('ビュー', () => {
    it('得点になる目の位置と、このターンの点を入れ、だれから見ても同じ中身', () => {
        const game = makeGame(2, 3);
        setDice(game, [1, 3, 5, 3, 6, 2], { turnPoints: 300 });
        const a = createGameView(game, 0);
        const b = createGameView(game, 1);
        expect(a.scorable).toEqual([true, false, true, false, false, false]);
        expect(a.turnPoints).toBe(300);
        expect(a.turn).toBe(0);
        expect(a.target).toBe(10000);
        expect({ ...a, you: null }).toEqual({ ...b, you: null });
    });
});

describe('画面の手助け', () => {
    it('同じ目が3個以上はまとめて選び、もう一度押すと1個だけ外す', () => {
        const dice = [1, 1, 1, 1, 2, 3];
        const all = togglePick(dice, [], 0);
        expect(all).toEqual([0, 1, 2, 3]);
        expect(togglePick(dice, all, 2)).toEqual([0, 1, 3]);
        expect(togglePick(dice, [0, 1, 3], 2)).toEqual([0, 1, 3, 2]);
    });

    it('最後の一巡では、同点と逆転に要る点を返す', () => {
        const view = { finalSeat: 0, phase: 'choose', turn: 1, turnPoints: 200, players: [{ id: 0, score: 10200 }, { id: 1, score: 9000 }] };
        expect(chaseInfo(view, 100)).toMatchObject({ total: 9300, tie: 900, lead: 950 });
        expect(chaseInfo({ ...view, finalSeat: null })).toBeNull();
    });

    it('止めた番の取った目と点は、次の人が振るまで分かる', () => {
        const game = makeGame(2);
        setDice(game, [1, 2, 2, 3, 4, 6]);
        game.applyCommand(0, { type: 'take', keep: [0], bank: false });
        setDice(game, [5, 2, 2, 3, 4]);
        game.applyCommand(0, { type: 'take', keep: [0], bank: true });
        expect(lastBank(game.events)).toEqual({ seat: 0, points: 150, picked: [1, 5] });
        game.applyCommand(1, { type: 'roll' });
        expect(lastBank(game.events)).toBeNull();
    });
});
