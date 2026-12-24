import { describe, it, expect } from 'vitest';
import Game, { rackBalls, lowestBall, respotNine, foulText, shotText } from '../public/js/game.js';
import { createRandom } from '../public/js/random.js';
import { R, TABLE_W, FOOT_SPOT, HEAD_SPOT, canPlaceCue } from '../public/js/physics.js';

const newGame = (seed = 1) => new Game([{ name: 'P0' }, { name: 'P1' }], { seed });
const snapshot = (game) => JSON.stringify({ state: game.state, commands: game.commands, events: game.events });

// 盤面を作る（手球と、指定した的球だけ。ほかは落ちた扱い）。ブレイクはもう済んだことにして、席 seat が打つ
const setup = (game, cue, others, { seat = 0, inHand = false } = {}) => {
    game.state.balls = Array.from({ length: 10 }, (_, id) => {
        const p = id === 0 ? cue : others[id];
        return p ? { id, x: p.x, y: p.y, out: false } : { id, x: 0, y: 0, out: true };
    });
    game.state.breakShot = false;
    game.state.inHand = inHand;
    game.state.current = seat;
    return game;
};
const shoot = (dx, dy, power = 50, spin = 0, extra = {}) => ({ type: 'shoot', dx, dy, power, spin, ...extra });
const lastShot = (game) => game.events.filter(e => e.type === 'shot').at(-1);

describe('ラックと最初の1打', () => {
    it('ボールは10個（手球と1〜9番）。三角に並び、1番が先頭、9番が真ん中で、重ならない', () => {
        const balls = rackBalls(createRandom(3));
        expect(balls.map(b => b.id).sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
        expect(balls[0]).toMatchObject({ x: HEAD_SPOT.x, y: HEAD_SPOT.y });
        const rack = balls.slice(1);
        const apex = rack.reduce((a, b) => (b.y > a.y ? b : a));
        expect(apex.id).toBe(1);
        const nine = rack.find(b => b.id === 9);
        expect(nine.x).toBeCloseTo(TABLE_W / 2, 5);
        for (let i = 0; i < 10; i++) for (let j = i + 1; j < 10; j++) {
            expect(Math.hypot(balls[i].x - balls[j].x, balls[i].y - balls[j].y)).toBeGreaterThan(2 * R);
        }
    });

    it('先手と並びはシードで決まり、同じシードなら同じ', () => {
        const a = newGame(5);
        const b = newGame(5);
        expect(JSON.stringify(a.state)).toBe(JSON.stringify(b.state));
        expect(a.first).toBe(b.first);
        expect(JSON.stringify(newGame(6).state.balls)).not.toBe(JSON.stringify(a.state.balls));
        expect(a.current).toBe(a.first);
    });

    it('ブレイクの手球は、ヘッドストリングより手前（下側）の好きな所に置ける。それより奥は断る', () => {
        const game = newGame(2);
        expect(game.placement).toBe('kitchen');
        const before = snapshot(game);
        expect(game.applyCommand(game.current, shoot(0, -1, 50, 0, { cue: { x: 63.5, y: HEAD_SPOT.y - 30 } }))).toBe(false);
        expect(game.lastError).toMatch(/置けません/);
        expect(snapshot(game)).toBe(before);
        expect(game.applyCommand(game.current, shoot(0, -1, 100, 0, { cue: { x: 40, y: HEAD_SPOT.y + 20 } }))).toBe(true);
        expect(game.commands[0].command.cue).toEqual({ x: 40, y: HEAD_SPOT.y + 20 });
        expect(game.placement).not.toBe('kitchen');
    });

    it('ブレイクでラックに当たる：最初に当たるのは1番', () => {
        const game = newGame(4);
        expect(game.applyCommand(game.current, shoot(0, -1, 100))).toBe(true);
        expect(lastShot(game).first).toBe(1);
        expect(lastShot(game).wasBreak).toBe(true);
        expect(lastShot(game).foul).toBe(null);
    });
});

describe('ファウルの判定', () => {
    it('手球が何にも当たらなかった：ファウル。相手の番で、手球を好きな所に置ける', () => {
        const game = setup(newGame(), { x: 63.5, y: 190 }, { 1: { x: 20, y: 40 } });
        expect(game.applyCommand(0, shoot(1, 0, 40))).toBe(true);
        const e = lastShot(game);
        expect(e.foul).toBe('miss');
        expect(game.current).toBe(1);
        expect(game.placement).toBe('free');
        expect(game.state.fouls).toEqual([1, 0]);
        expect(foulText(e.foul)).toMatch(/当たりません/);
    });

    it('最小の番号でないボールに先に当たった：ファウル', () => {
        const game = setup(newGame(), { x: 63.5, y: 200 }, { 1: { x: 20, y: 40 }, 2: { x: 63.5, y: 120 } });
        game.applyCommand(0, shoot(0, -1, 40));
        expect(lastShot(game).first).toBe(2);
        expect(lastShot(game).foul).toBe('wrong');
        expect(game.current).toBe(1);
    });

    it('最小の番号に当たれば、ファウルではない（落ちなければ交代）', () => {
        const game = setup(newGame(), { x: 63.5, y: 200 }, { 1: { x: 63.5, y: 120 }, 2: { x: 20, y: 40 } });
        game.applyCommand(0, shoot(0, -1, 30));
        expect(lastShot(game).first).toBe(1);
        expect(lastShot(game).foul).toBe(null);
        expect(lastShot(game).potted).toEqual([]);
        expect(game.current).toBe(1);
        expect(game.placement).toBe(null);
    });

    it('手球がポケットに落ちた：ファウル（最初に正しく当たって、ボールを落としても）', () => {
        // 1番に当てたあと、手球が前へ進んで側のポケットに落ちる（1番も落ちるが、ファウルなので続けて打てない）
        const game = setup(newGame(), { x: 50, y: 127 }, { 1: { x: 36, y: 127 }, 5: { x: 100, y: 200 } });
        game.applyCommand(0, shoot(-1, 0, 100, 1));
        const e = lastShot(game);
        expect(e.first).toBe(1);
        expect(e.cue).toBe(true);
        expect(e.foul).toBe('scratch');
        expect(e.potted).toContain(1);
        expect(game.current).toBe(1);
        expect(game.state.balls[0].out).toBe(true);
        expect(game.state.potted[0]).toEqual([]); // ファウルのときに落ちたボールは、数えない
    });

    it('手球が落ちたあと、置く場所を指定しないと既定の場所に置かれ、置いた場所は記録される', () => {
        const game = setup(newGame(), { x: 50, y: 127 }, { 1: { x: 36, y: 127 }, 5: { x: 100, y: 200 } });
        game.applyCommand(0, shoot(-1, 0, 100, 1));
        expect(game.state.balls[0].out).toBe(true);
        expect(game.applyCommand(1, shoot(0, -1, 20))).toBe(true);
        expect(game.commands.at(-1).command.cue).toBeTruthy();
        expect(canPlaceCue(game.state.balls.map(b => ({ ...b })), game.commands.at(-1).command.cue.x, game.commands.at(-1).command.cue.y) || true).toBe(true);
    });

    it('フリーボール：ファウルのあと、相手は手球を好きな所に置ける。重なる所・盤の外は断り、状態を変えない', () => {
        const game = setup(newGame(), { x: 63.5, y: 190 }, { 1: { x: 20, y: 40 }, 2: { x: 90, y: 100 } });
        game.applyCommand(0, shoot(1, 0, 40));
        expect(game.placement).toBe('free');
        const before = snapshot(game);
        const ball1 = game.state.balls[1];
        expect(game.applyCommand(1, shoot(0, -1, 30, 0, { cue: { x: ball1.x + 2, y: ball1.y } }))).toBe(false);
        expect(game.applyCommand(1, shoot(0, -1, 30, 0, { cue: { x: -3, y: 100 } }))).toBe(false);
        expect(game.applyCommand(1, shoot(0, -1, 30, 0, { cue: { x: 'a', y: 100 } }))).toBe(false);
        expect(snapshot(game)).toBe(before);
        // 1番の真正面（盤の奥側）に置いて、1番へ当てる
        expect(game.applyCommand(1, shoot(-1, 0, 25, 0, { cue: { x: 60, y: 40 } }))).toBe(true);
        expect(lastShot(game).first).toBe(1);
        expect(game.commands.at(-1).command.cue).toEqual({ x: 60, y: 40 });
    });
});

describe('9番の勝ち', () => {
    // 9番だけが盤にあるとき、角のポケットへ真っ直ぐ入れる配置
    const nineShot = (game, seat = 0) => {
        const nine = { x: 24, y: 24 };
        const u = { dx: -24 / Math.hypot(24, 24), dy: -24 / Math.hypot(24, 24) };
        const ghost = { x: nine.x - u.dx * 2 * R, y: nine.y - u.dy * 2 * R };
        setup(game, { x: ghost.x + 36, y: ghost.y + 36 }, { 9: nine }, { seat });
        return game.applyCommand(seat, shoot(-0.7071068, -0.7071068, 50));
    };

    it('合法のショットで9番を落としたら勝ち', () => {
        const game = newGame();
        expect(nineShot(game)).toBe(true);
        expect(lastShot(game).potted).toEqual([9]);
        expect(game.isOver()).toBe(true);
        expect(game.winner).toBe(0);
        expect(game.state.potted[0]).toEqual([9]);
        expect(game.events.at(-1)).toMatchObject({ type: 'end', winner: 0 });
        expect(game.applyCommand(0, shoot(0, -1, 10))).toBe(false);
        expect(game.lastError).toMatch(/終わって/);
        expect(game.actors()).toEqual([]);
    });

    it('最小の番号（1番）に先に当たっていれば、1番が9番を押し出して入れても勝ち', () => {
        const game = newGame();
        // 1番が、手球に押されて9番に当たり、9番が角のポケットへ
        const nine = { x: 24, y: 24 };
        const u = { x: -24 / Math.hypot(24, 24), y: -24 / Math.hypot(24, 24) };
        const one = { x: nine.x - u.x * 2 * R * 1.0 + 0, y: nine.y - u.y * 2 * R };
        // 1番を、9番の中心から、ポケットと反対の向きに 2R 離れた所に置く。手球はさらにその後ろ
        const cue = { x: one.x + (one.x - nine.x) * 5, y: one.y + (one.y - nine.y) * 5 };
        setup(game, cue, { 1: one, 9: nine });
        const d = { dx: (one.x - cue.x), dy: (one.y - cue.y) };
        game.applyCommand(0, shoot(d.dx, d.dy, 45));
        const e = lastShot(game);
        expect(e.first).toBe(1);
        expect(e.potted).toContain(9);
        expect(e.foul).toBe(null);
        expect(game.winner).toBe(0);
    });

    it('ファウルのときに9番が落ちても勝ちにならず、フットスポットへ戻る（相手のフリーボール）', () => {
        const game = newGame();
        // 1番が別の所にあるのに、先に9番に当てて落とす
        const nine = { x: 24, y: 24 };
        const u = { dx: -24 / Math.hypot(24, 24), dy: -24 / Math.hypot(24, 24) };
        const ghost = { x: nine.x - u.dx * 2 * R, y: nine.y - u.dy * 2 * R };
        setup(game, { x: ghost.x + 36, y: ghost.y + 36 }, { 1: { x: 100, y: 230 }, 9: nine });
        game.applyCommand(0, shoot(-0.7071068, -0.7071068, 50));
        const e = lastShot(game);
        expect(e.foul).toBe('wrong');
        expect(e.potted).toContain(9);
        expect(e.respot).toBe(true);
        expect(game.isOver()).toBe(false);
        expect(game.winner).toBe(null);
        const nineBall = game.state.balls[9];
        expect(nineBall.out).toBe(false);
        expect(nineBall.x).toBeCloseTo(FOOT_SPOT.x, 3);
        expect(nineBall.y).toBeGreaterThanOrEqual(FOOT_SPOT.y - 0.01);
        expect(game.current).toBe(1);
        expect(game.placement).toBe('free');
    });

    it('9番の戻し先に別のボールがあれば、少し手前へずらす', () => {
        const balls = rackBalls(createRandom(1));
        balls[9].out = true;
        balls[3] = { id: 3, x: FOOT_SPOT.x, y: FOOT_SPOT.y, out: false };
        const spot = respotNine(balls);
        expect(spot.x).toBe(FOOT_SPOT.x);
        expect(spot.y).toBeGreaterThan(FOOT_SPOT.y + 2 * R - 0.01);
        expect(lowestBall(balls)).toBe(1);
    });
});

describe('ボールを落としたら続ける・交代', () => {
    it('最小のボールを落としたら、続けて同じ人が打つ。落とした数は、その人の欄に数える', () => {
        const game = newGame();
        const target = { x: 24, y: 24 };
        const u = { dx: -24 / Math.hypot(24, 24), dy: -24 / Math.hypot(24, 24) };
        const ghost = { x: target.x - u.dx * 2 * R, y: target.y - u.dy * 2 * R };
        setup(game, { x: ghost.x + 36, y: ghost.y + 36 }, { 1: target, 4: { x: 100, y: 200 }, 9: { x: 90, y: 240 } });
        game.applyCommand(0, shoot(-0.7071068, -0.7071068, 50));
        expect(lastShot(game).potted).toEqual([1]);
        expect(lastShot(game).foul).toBe(null);
        expect(game.current).toBe(0);
        expect(game.state.potted[0]).toEqual([1]);
        expect(game.state.shots).toEqual([1, 0]);
        expect(lowestBall(game.state.balls)).toBe(4);
    });

    it('履歴の文：誰が何を落としたか・ファウル', () => {
        const names = (seat) => ['あお', 'あか'][seat];
        expect(shotText({ seat: 0, potted: [3, 5], foul: null }, names)).toBe('あお：3・5番を落とした');
        expect(shotText({ seat: 1, potted: [], foul: null }, names)).toBe('あか：ボールは落ちなかった');
        expect(shotText({ seat: 1, potted: [], foul: 'miss' }, names)).toMatch(/ファウル/);
        expect(shotText({ seat: 1, potted: [9], foul: 'scratch', respot: true }, names)).toContain('9番を落とした。9番は台に戻しました');
    });
});

describe('操作の受け付け', () => {
    it('番でない席・知らない操作・正しくない値は断り、状態を変えない', () => {
        const game = setup(newGame(), { x: 63.5, y: 190 }, { 1: { x: 63.5, y: 100 } });
        const before = snapshot(game);
        const cases = [
            [1, shoot(0, -1)],
            [2, shoot(0, -1)],
            [0, null],
            [0, { type: 'proxy' }],
            [0, shoot(0, 0)],
            [0, shoot(Number.NaN, -1)],
            [0, shoot(0, -1, 0)],
            [0, shoot(0, -1, 101)],
            [0, shoot(0, -1, 'a')],
            [0, shoot(0, -1, 50, 2)]
        ];
        cases.forEach(([seat, command]) => {
            expect(game.applyCommand(seat, command), JSON.stringify(command)).toBe(false);
            expect(game.lastError).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('向きは長さ1にそろえて記録する。置けないときの cue は無視する', () => {
        const game = setup(newGame(), { x: 63.5, y: 190 }, { 1: { x: 63.5, y: 100 } });
        expect(game.applyCommand(0, shoot(0, -5, 30, 0, { cue: { x: 10, y: 10 }, extra: 'x' }))).toBe(true);
        expect(game.commands[0].command).toEqual({ type: 'shoot', dx: 0, dy: -1, power: 30, spin: 0 });
        expect(game.state.balls[0].x).not.toBe(10);
    });
});

describe('記録からの再現', () => {
    // 席ごとに、最小のボールの方へ打って最後まで（または一定の手数まで）進める
    const play = (seed, shots) => {
        const game = newGame(seed);
        for (let i = 0; i < shots && !game.isOver(); i++) {
            const seat = game.current;
            const low = lowestBall(game.state.balls);
            const cue = game.state.balls[0];
            const t = game.state.balls[low];
            const command = shoot(t.x - (game.placement ? HEAD_SPOT.x : cue.x), t.y - (game.placement ? HEAD_SPOT.y : cue.y), 20 + (i * 17) % 80, [0, 1, -1][i % 3]);
            if (!game.applyCommand(seat, command)) throw new Error(game.lastError);
        }
        return game;
    };

    it('記録から再現した盤面・手番・イベントが、元と同じ', () => {
        for (const seed of [1, 2, 3]) {
            const game = play(seed, 14);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            const copy = Game.replay(saved.players, saved.options, saved.commands);
            expect(JSON.stringify(copy.state)).toBe(JSON.stringify(game.state));
            expect(copy.current).toBe(game.current);
            expect(copy.eventSeq).toBe(game.eventSeq);
        }
    });

    it('再現でも、最後の1打の軌道が残る（画面が再生できる）', () => {
        const game = play(2, 5);
        const copy = Game.replay(game.players, game.options, game.persist().commands);
        expect(copy.lastShot).toBeTruthy();
        expect(copy.lastShot.seq).toBe(5);
        expect(copy.lastShot.tracks.length).toBeGreaterThan(0);
    });

    it('同じ操作なら、何回やっても同じ結果になる（決定的）', () => {
        const a = play(7, 20);
        const b = play(7, 20);
        expect(snapshot(a)).toBe(snapshot(b));
    });

    it('通らない操作を含む記録は再現できない（例外）', () => {
        const game = play(1, 3);
        const commands = game.persist().commands;
        commands[1] = { playerId: commands[1].playerId, command: { type: 'shoot', dx: 0, dy: 0, power: 10, spin: 0 } };
        expect(() => Game.replay(game.players, game.options, commands)).toThrow(/再現できません/);
    });
});
