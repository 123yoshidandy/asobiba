import { describe, it, expect } from 'vitest';
import Game, { ENDS, MAX_ENDS, eventText, outText } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuSeat, PROFILES } from '../public/js/cpu-player.js';
import { TEE_X, TEE_Y, THROWS_PER_END, STONES_PER_TEAM } from '../public/js/physics.js';

const newGame = (seed = 1) => new Game([{ name: 'P0' }, { name: 'P1' }], { seed });
// 手前で止まって除外される投げ（盤を変えずに手番だけ進める）
const WEAK = { type: 'throw', aim: 0, power: 0.1, curl: 'in', sweeps: [] };
const MIDDLE = { type: 'throw', aim: 0, power: 0.52, curl: 'in', sweeps: [] };
const throwWeak = (game) => game.applyCommand(game.current, WEAK);
const playEnd = (game) => { for (let i = 0; i < THROWS_PER_END; i++) expect(throwWeak(game), game.lastError).toBe(true); };

describe('進行：順番・ハンマー・エンド', () => {
    it('先攻と後攻が交互に1個ずつ投げ、1チーム4個・8投で1エンドが終わる', () => {
        const game = newGame();
        const first = game.first;
        const seats = [];
        for (let i = 0; i < THROWS_PER_END; i++) {
            seats.push(game.current);
            expect(game.stonesLeft(game.current)).toBe(STONES_PER_TEAM - Math.floor(i / 2));
            expect(throwWeak(game)).toBe(true);
        }
        expect(seats).toEqual([first, 1 - first, first, 1 - first, first, 1 - first, first, 1 - first]);
        expect(game.hammer).toBe(1 - first); // 後攻の最後の1投がハンマー
        expect(game.end).toBe(1); // 次のエンドへ
        expect(game.state.scores).toEqual([[0, 0]]);
    });

    it('得点しなかったエンド（ブランク）は、同じ順のまま。ハンマーも変わらない', () => {
        const game = newGame(3);
        const first = game.first;
        playEnd(game);
        expect(game.first).toBe(first);
        expect(game.hammer).toBe(1 - first);
        expect(game.state.stones).toEqual([]);
    });

    it('得点した側が、次のエンドで先に投げる（得点しなかった側がハンマーを持つ）', () => {
        const game = newGame(4);
        // 8投目（最後）の手前まで進めた局面を作り、最後の1投で、後攻がボタンに石を残す
        game.state.thrown = [4, 3];
        game.state.first = 0;
        game.state.stones = [{ id: 1, seat: 0, x: TEE_X + 1.4, y: TEE_Y }];
        expect(game.current).toBe(1);
        game.state.nextId = 2;
        expect(game.applyCommand(1, MIDDLE), game.lastError).toBe(true);
        const ended = game.events.find(e => e.type === 'end');
        expect(ended.seat).toBe(1);
        expect(ended.points).toBeGreaterThanOrEqual(1);
        expect(game.state.totals[1]).toBe(ended.points);
        expect(game.first).toBe(1);            // 得点した席が、次のエンドで先に投げる
        expect(game.hammer).toBe(0);
        expect(game.end).toBe(1);
        expect(game.state.thrown).toEqual([0, 0]);
    });

    it('4エンドが終わって、合計点が多い方が勝つ', () => {
        const game = newGame(5);
        game.state.end = ENDS - 1;
        game.state.totals = [3, 1];
        playEnd(game);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.state.result).toEqual({ winners: [0], totals: [3, 1] });
        expect(game.events.at(-1)).toMatchObject({ type: 'over', winners: [0] });
        expect(game.applyCommand(0, WEAK)).toBe(false);
        expect(game.lastError).toBe('ゲームは終わっています');
        expect(game.current).toBe(null);
    });

    it('同点なら延長エンドを続け、得点が出たら終わる。最大6エンドで、それでも同点なら引き分け', () => {
        const game = newGame(6);
        game.state.end = ENDS - 1;
        game.state.totals = [2, 2];
        playEnd(game);
        expect(game.isOver()).toBe(false);
        expect(game.end).toBe(ENDS); // 延長（第5エンド）
        game.state.end = MAX_ENDS - 1;
        playEnd(game);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(null);
        expect(game.state.result.winners).toEqual([0, 1]); // 引き分けは全員
    });

    it('エンドの終わりの出来事に、最後の石の配置・得点・ハンマーが入る', () => {
        const game = newGame(7);
        playEnd(game);
        const ended = game.events.find(e => e.type === 'end');
        expect(ended).toMatchObject({ end: 0, seat: null, points: 0, stones: [], hammer: 1 - game.first });
        expect(eventText(ended, ['A', 'B'])).toBe('第1エンド：得点なし');
    });
});

describe('操作の受け付け', () => {
    it('投げ方が正しければ石が動き、結果が出来事に残る（投げる前の石・投げ方・投げたあとの石・除外された石）', () => {
        const game = newGame();
        const before = game.state.nextId;
        expect(game.applyCommand(game.current, MIDDLE), game.lastError).toBe(true);
        expect(game.state.nextId).toBe(before + 1);
        expect(game.state.stones.length).toBe(1);
        const e = game.events.find(ev => ev.type === 'throw');
        expect(e).toMatchObject({ id: before, shot: { aim: 0, power: 0.52, curl: 'in', sweeps: [] }, before: [], outs: [] });
        expect(e.after).toEqual(game.state.stones);
    });

    it('除外された石は、盤に残らず、出来事の outs に理由が入る', () => {
        const game = newGame();
        expect(throwWeak(game)).toBe(true);
        expect(game.state.stones).toEqual([]);
        const e = game.events.find(ev => ev.type === 'throw');
        expect(e.outs).toEqual([{ id: 1, seat: game.first, reason: 'hog' }]);
        expect(eventText(e, ['A', 'B'])).toContain(outText('hog'));
    });

    it('断る操作は、状態を変えず、理由が lastError に入る', () => {
        const game = newGame();
        const snapshot = () => JSON.stringify({ s: game.state, c: game.commands });
        const before = snapshot();
        const seat = game.current;
        const bad = [
            [1 - seat, MIDDLE, 'あなたの番ではありません'],
            [seat, { ...MIDDLE, power: 2 }, '強さが正しくありません'],
            [seat, { ...MIDDLE, aim: -2 }, '向きが正しくありません'],
            [seat, { ...MIDDLE, curl: 'x' }, 'カールが正しくありません'],
            [seat, { ...MIDDLE, sweeps: [[5, 3]] }, 'スイープの記録が正しくありません'],
            [seat, { type: 'place' }, '操作が正しくありません'],
            [seat, null, '操作が正しくありません'],
            [2, MIDDLE, '席が正しくありません']
        ];
        for (const [who, command, message] of bad) {
            expect(game.applyCommand(who, command)).toBe(false);
            expect(game.lastError).toBe(message);
            expect(snapshot()).toBe(before);
        }
    });

    it('記録するのは決まった項目だけ（余計な項目は捨てる）。値は4桁に丸める', () => {
        const game = newGame();
        game.applyCommand(game.current, { ...MIDDLE, aim: 0.123456, extra: 'x'.repeat(50) });
        expect(game.commands[0].command).toEqual({ type: 'throw', aim: 0.1235, power: 0.52, curl: 'in', sweeps: [] });
    });
});

describe('ビュー', () => {
    it('盤面・点・エンド・ハンマー・出来事が入り、シードや操作の記録は入らない', () => {
        const game = newGame(9);
        game.applyCommand(game.current, MIDDLE);
        const view = createGameView(game, 0);
        expect(view).toMatchObject({ seat: 0, end: 0, ends: ENDS, hammer: 1 - game.first, over: false });
        expect(view.stones.length).toBe(1);
        expect(view.players.map(p => p.stonesLeft).sort()).toEqual([STONES_PER_TEAM - 1, STONES_PER_TEAM]);
        expect(JSON.stringify(view)).not.toMatch(/seed|commands/i);
        expect(JSON.parse(JSON.stringify(view))).toEqual(view);
    });

    it('since 以降の出来事だけを入れる', () => {
        const game = newGame(10);
        game.applyCommand(game.current, MIDDLE);
        const seq = game.eventSeq;
        game.applyCommand(game.current, MIDDLE);
        expect(createGameView(game, 0, { since: seq }).events.map(e => e.seq)).toEqual([seq + 1]);
    });
});

describe('記録からの再現', () => {
    const playAll = (profiles, seed) => {
        const game = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed });
        let guard = 0;
        while (!game.isOver() && guard++ < 100) runCpuStep(game, PROFILES[profiles[cpuSeat(game)]], cpuSeat(game));
        return game;
    };

    it('操作の記録から、同じ局面・同じ点・同じ出来事を作り直せる', () => {
        const game = playAll(['normal', 'easy'], 21);
        expect(game.isOver()).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(JSON.stringify(again.state)).toBe(JSON.stringify(game.state));
        expect(again.events.length).toBe(game.events.length);
        expect(again.winner).toBe(game.winner);
    });

    it('途中まででも再現でき、続きの手を同じように打てる（続きから）', () => {
        const game = new Game([{ name: 'a' }, { name: 'b' }], { seed: 22 });
        for (let i = 0; i < 11; i++) expect(game.applyCommand(game.current, { ...MIDDLE, aim: (i - 5) / 20, curl: i % 2 ? 'in' : 'out' }), game.lastError).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(JSON.stringify(again.state)).toBe(JSON.stringify(game.state));
        expect(game.applyCommand(game.current, MIDDLE)).toBe(again.applyCommand(again.current, MIDDLE));
        expect(JSON.stringify(again.state)).toBe(JSON.stringify(game.state));
    });

    it('スイープの記録も、そのまま再現される', () => {
        const game = newGame(23);
        const swept = { ...MIDDLE, power: 0.45, sweeps: [[40, 200]] };
        expect(game.applyCommand(game.current, swept)).toBe(true);
        const plain = newGame(23);
        plain.applyCommand(plain.current, { ...MIDDLE, power: 0.45 });
        expect(game.state.stones[0].y).toBeGreaterThan(plain.state.stones[0].y);
        const again = Game.replay(game.persist().players, game.persist().options, game.persist().commands);
        expect(JSON.stringify(again.state)).toBe(JSON.stringify(game.state));
    });

    it('操作が再現できない記録は、例外にする', () => {
        const players = [{ name: 'a' }, { name: 'b' }];
        const wrongSeat = 1 - new Game(players, { seed: 1 }).first; // 先攻でない席の最初の操作は、断られる
        expect(() => Game.replay(players, { seed: 1 }, [{ playerId: wrongSeat, command: MIDDLE }])).toThrow(/再現できませんでした/);
    });
});
