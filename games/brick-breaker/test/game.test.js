import { describe, it, expect, vi } from 'vitest';
import {
    BRICK_POINTS, CLEAR_BONUS, CLEAR_FRAMES, COMBO_STEP, DIFFICULTIES, FP, FW, HIT_POINTS, IDLE_FRAMES, ITEM_IDS, ITEM_POINTS,
    LIFE_BONUS, MAX_BALLS, MAX_LIVES, MAX_SPEED, PAD_Y, SLOW_FRAMES, STAGES, WIDE_FRAMES,
    applyCommand, bounceVector, createGame, paddleWidth, step, summary, targetSpeed
} from '../public/js/game.js';
import { createRandom } from '../public/js/random.js';
import { ball, boardGame, createBot, playBot, run, runUntil, steadyGame } from './helpers.js';

const speedOf = (b) => Math.hypot(b.vx, b.vy);
const events = (game) => { const list = []; game.emit = (e) => list.push(e); return list; };

// 5 列目（x 180〜216）・1 行目（y 54〜72）にだけブロックがある盤
const ONE = (ch) => [`.....${ch}....`];
// 上のブロックに混ぜる、遠くの 1 回で壊れるブロック（盤が空になって、クリアにならないように）
const TWO = (ch) => [`.....${ch}....`, 'r.........'];

describe('壁での跳ね返り', () => {
    it('左・右・上の壁で、向きが変わる（速さは変わらない）', () => {
        const left = boardGame([], [ball(10, 200, -300, -100)]);
        run(left, 1);
        expect(left.balls[0].vx).toBeGreaterThan(0);
        expect(left.balls[0].x).toBeGreaterThanOrEqual(6 * FP);
        const right = boardGame([], [ball(350, 200, 300, -100)]);
        run(right, 1);
        expect(right.balls[0].vx).toBeLessThan(0);
        const top = boardGame([], [ball(180, 10, 80, -300)]);
        run(top, 1);
        expect(top.balls[0].vy).toBeGreaterThan(0);
        expect(top.balls[0].y).toBeGreaterThanOrEqual(6 * FP);
    });

    it('上下にほとんど動かないボールは、少しだけ上下に向きを直す（横に往復し続けない）', () => {
        const game = boardGame([], [ball(180, 100, 280, -1)]);
        run(game, 1);
        game.balls[0].vx = 280;
        const b = game.balls[0];
        b.vy = -1;
        b.y = 4 * FP;   // 上の壁に当たる
        run(game, 1);
        expect(Math.abs(game.balls[0].vy)).toBeGreaterThanOrEqual(Math.round(game.balls[0].s / 8));
    });
});

describe('パドルでの跳ね返り', () => {
    const hit = (offset, difficulty = 'normal') => {
        const game = boardGame([], [ball(0, 436, 0, 200)], { difficulty, paddleX: 180 });
        const half = paddleWidth(game) / 2;
        game.balls[0].x = Math.round((180 + offset * (half + 6)) * FP);
        const list = events(game);
        run(game, 3);
        return { game, b: game.balls[0], list };
    };

    it('真ん中は真上へ、左は左へ、右は右へ。端ほど斜めになる', () => {
        const center = hit(0).b;
        expect(center.vx).toBe(0);
        expect(center.vy).toBeLessThan(0);
        expect(hit(-0.5).b.vx).toBeLessThan(0);
        expect(hit(0.5).b.vx).toBeGreaterThan(0);
        expect(Math.abs(hit(0.9).b.vx)).toBeGreaterThan(Math.abs(hit(0.4).b.vx));
    });

    it('どこに当たっても、速さは同じ（表の角度は整数）。端は真上から 60 度', () => {
        const target = targetSpeed(hit(0).game);
        for (const offset of [-1, -0.7, -0.3, 0, 0.3, 0.7, 1]) {
            const { b } = hit(offset);
            expect(Math.abs(speedOf(b) - target) / target).toBeLessThan(0.015);
        }
        const edge = hit(1).b;
        expect(Math.abs(edge.vx / edge.vy)).toBeCloseTo(Math.tan(Math.PI / 3), 1);
    });

    it('bounceVector は、同じ表から向きを返す（遊び方の図が使う）', () => {
        expect(bounceVector(0, 1000)).toEqual({ vx: 0, vy: -1000 });
        expect(bounceVector(-1, 1000).vx).toBeLessThan(0);
        expect(bounceVector(5, 1000)).toEqual(bounceVector(1, 1000));
    });

    it('当たったらコンボは 0 に戻り、paddle のできごとが出る', () => {
        const game = boardGame([], [ball(180, 436, 0, 200)], { paddleX: 180 });
        game.combo = 5;
        const list = events(game);
        run(game, 3);
        expect(game.combo).toBe(0);
        expect(list.some(e => e.type === 'paddle')).toBe(true);
    });

    it('パドルのはるか横を通ったボールは受けられず、落ちる', () => {
        const game = boardGame([], [ball(40, 436, 0, 200)], { paddleX: 300 });
        run(game, 120);
        expect(game.lives).toBe(2);
        expect(game.phase).toBe('serve');
    });

    it('パドルの幅は難しさで変わり、のびるアイテムで 1.5 倍になる。盤の外へは出ない', () => {
        const widths = ['easy', 'normal', 'hard'].map(d => paddleWidth(createGame(1, d)));
        expect(widths[0]).toBeGreaterThan(widths[1]);
        expect(widths[1]).toBeGreaterThan(widths[2]);
        const game = createGame(1, 'normal');
        applyCommand(game, { type: 'aim', x: -100 });
        expect(game.paddle.x).toBe(paddleWidth(game) / 2);
        applyCommand(game, { type: 'aim', x: 9999 });
        expect(game.paddle.x).toBe(FW - paddleWidth(game) / 2);
    });
});

describe('ブロックでの跳ね返りと耐久', () => {
    it('下の面：上へ向かうボールが跳ね返り、横の速さは変わらない。1 回当たって、のこり 2', () => {
        const game = boardGame(TWO('3'), [ball(198, 100, 50, -250)]);
        run(game, 12);
        const b = game.balls[0];
        expect(b.vy).toBeGreaterThan(0);
        expect(b.vx).toBe(50);
        expect(game.board[0][5].hp).toBe(2);
        expect(game.score).toBe(HIT_POINTS);
    });

    it('上の面：下へ向かうボールが跳ね返る', () => {
        const game = boardGame(TWO('3'), [ball(198, 40, 50, 250)]);
        run(game, 12);
        expect(game.balls[0].vy).toBeLessThan(0);
        expect(game.balls[0].vx).toBe(50);
    });

    it('左の面・右の面：横向きが変わり、上下の向きは変わらない', () => {
        const left = boardGame(TWO('3'), [ball(165, 63, 250, -40)]);
        run(left, 12);
        expect(left.balls[0].vx).toBeLessThan(0);
        expect(left.balls[0].vy).toBeLessThan(0);
        const right = boardGame(TWO('3'), [ball(231, 63, -250, 40)]);
        run(right, 12);
        expect(right.balls[0].vx).toBeGreaterThan(0);
        expect(right.balls[0].vy).toBeGreaterThan(0);
    });

    it('角：ちょうど斜めから当たると、縦も横も逆になる', () => {
        const game = boardGame(TWO('3'), [ball(166, 86, 200, -200)]);
        run(game, 6);
        const b = game.balls[0];
        expect(b.vx).toBeLessThan(0);
        expect(b.vy).toBeGreaterThan(0);
        expect(game.board[0][5].hp).toBe(2);
    });

    it('角：ブロックの縁をかすめるときは、当たった方向だけが変わる', () => {
        // 左の面の近くを、少しだけ角寄りに当たる
        const game = boardGame(TWO('3'), [ball(165, 74, 250, -60)]);
        run(game, 12);
        const b = game.balls[0];
        expect(b.vx).toBeLessThan(0);
        expect(game.board[0][5].hp).toBe(2);
    });

    it('1 回で壊れるブロックは、1 回の当たりで消え、点が入り、残りが減る', () => {
        const game = boardGame(TWO('y'), [ball(198, 100, 0, -250)]);
        const list = events(game);
        run(game, 12);
        expect(game.board[0][5]).toBeNull();
        expect(game.remaining).toBe(1);
        expect(game.score).toBe(BRICK_POINTS[1]);
        expect(game.broken).toBe(1);
        expect(list.find(e => e.type === 'break')).toMatchObject({ row: 0, col: 5, max: 1 });
    });

    it('2 回で壊れるブロックは、2 回目で消える（1 回目は壊れない）', () => {
        const game = boardGame(TWO('2'), [ball(198, 100, 0, -250)]);
        run(game, 12);
        expect(game.board[0][5].hp).toBe(1);
        game.balls[0] = { ...game.balls[0], ...ball(198, 100, 0, -250), lost: false };
        game.combo = 0;
        run(game, 12);
        expect(game.board[0][5]).toBeNull();
        expect(game.score).toBe(HIT_POINTS + BRICK_POINTS[2]);
    });

    it('3 回で壊れるブロックは、3 回目で消える', () => {
        const game = boardGame(TWO('3'), [ball(198, 100, 0, -250)]);
        for (let i = 0; i < 3; i++) {
            expect(game.board[0][5]).not.toBeNull();
            game.balls[0] = { ...game.balls[0], ...ball(198, 100, 0, -250), lost: false };
            game.combo = 0;
            run(game, 12);
        }
        expect(game.board[0][5]).toBeNull();
        expect(game.score).toBe(HIT_POINTS * 2 + BRICK_POINTS[3]);
    });

    it('壁は何回当たっても壊れず、点も入らない。ボールは跳ね返る', () => {
        const game = boardGame(['.....#....', 'r.........'], [ball(198, 100, 0, -250)]);
        const list = events(game);
        for (let i = 0; i < 6; i++) {
            game.balls[0] = { ...game.balls[0], ...ball(198, 100, 0, -250), lost: false };
            run(game, 12);
            expect(game.balls[0].vy).toBeGreaterThan(0);
        }
        expect(game.board[0][5].wall).toBe(true);
        expect(game.score).toBe(0);
        expect(game.remaining).toBe(1);
        expect(list.filter(e => e.type === 'wallhit').length).toBeGreaterThanOrEqual(6);
    });

    it('コンボ：パドルに戻らないまま当て続けると、点の倍率が上がる', () => {
        const game = boardGame(TWO('y'), [ball(198, 100, 0, -250)]);
        game.combo = COMBO_STEP;   // 3 つ当てたあと
        run(game, 12);
        expect(game.score).toBe(BRICK_POINTS[1] * 2);
        expect(game.maxCombo).toBe(COMBO_STEP + 1);
    });

    it('ボールは当たるほど速くなる（上限あり）', () => {
        const game = createGame(1, 'normal');
        const base = targetSpeed(game);
        game.hits = 40;
        expect(targetSpeed(game)).toBeGreaterThan(base);
        game.hits = 9999;
        expect(targetSpeed(game)).toBe(Math.floor(base * 1.24));
        expect(targetSpeed(game)).toBeLessThanOrEqual(MAX_SPEED);
    });
});

describe('速いボールでも、ブロックをすり抜けない', () => {
    it('最高の速さで、いろいろな角度から壁の 2 段へ向かっても、中に入らない', () => {
        const rand = createRandom(5);
        const wallBottom = (54 + 36) * FP;
        for (let trial = 0; trial < 60; trial++) {
            const vx = Math.round((rand() * 2 - 1) * 380);
            const vy = -Math.round(Math.sqrt(MAX_SPEED * MAX_SPEED - vx * vx));
            const game = boardGame(['##########', '##########'], [ball(40 + rand() * 280, 300, vx, vy)], { paddleX: 180 });
            for (let frame = 0; frame < 150 && game.phase === 'play'; frame++) {
                step(game);
                for (const b of game.balls) expect(b.y).toBeGreaterThanOrEqual(wallBottom);
            }
        }
    });

    it('壊れるブロックの段も、1 つ手前で必ず当たる（飛び越えて上へ出ない）', () => {
        const rand = createRandom(9);
        for (let trial = 0; trial < 40; trial++) {
            const vx = Math.round((rand() * 2 - 1) * 300);
            const vy = -Math.round(Math.sqrt(MAX_SPEED * MAX_SPEED - vx * vx));
            const game = boardGame(['3333333333', '3333333333', '3333333333'], [ball(40 + rand() * 280, 250, vx, vy)], { paddleX: 180 });
            let reached = false;
            for (let frame = 0; frame < 100 && game.phase === 'play'; frame++) {
                step(game);
                for (const b of game.balls) if (b.y < (54 + 3 * 18) * FP) reached = reached || game.hits > 0;
                for (const b of game.balls) expect(b.y).toBeGreaterThanOrEqual((54 + 18) * FP - 1);   // 3 段あるので、2 段目より上へは行けない
            }
            expect(game.hits).toBeGreaterThan(0);
            expect(reached).toBe(false);
        }
    });
});

describe('アイテム', () => {
    const drop = (game, kind) => game.items.push({ kind, x: game.paddle.x * FP, y: (PAD_Y - 4) * FP });

    it('パドルで受けると効き、50 点が入る', () => {
        const game = steadyGame(TWO('r'));
        drop(game, 'wide');
        const list = events(game);
        step(game);
        expect(game.wide).toBe(WIDE_FRAMES);
        expect(paddleWidth(game)).toBe(Math.round(DIFFICULTIES.normal.pad * 1.5));
        expect(game.score).toBe(ITEM_POINTS);
        expect(game.caught).toBe(1);
        expect(game.items).toHaveLength(0);
        expect(list.find(e => e.type === 'item')).toMatchObject({ kind: 'wide' });
    });

    it('のびるは、時間が経つと元に戻る', () => {
        const game = steadyGame(TWO('r'));
        drop(game, 'wide');
        run(game, WIDE_FRAMES);
        expect(game.wide).toBe(1);
        run(game, 1);
        expect(game.wide).toBe(0);
        expect(paddleWidth(game)).toBe(DIFFICULTIES.normal.pad);
    });

    it('おそいは、ボールの速さを 7 割にし、時間が経つと元に戻る', () => {
        const game = steadyGame(TWO('r'));
        const base = targetSpeed(game);
        drop(game, 'slow');
        run(game, 2);
        expect(game.slow).toBeGreaterThan(0);
        expect(game.balls[0].s).toBe(Math.floor(base * 7 / 10));
        expect(Math.abs(speedOf(game.balls[0]) - game.balls[0].s)).toBeLessThan(3);
        game.slow = 1;
        run(game, 2);
        expect(game.balls[0].s).toBe(base);
    });

    it('3 つは、ボールを 3 倍にする。上限は MAX_BALLS。分かれたボールは同じ速さで、向きが違う', () => {
        const game = steadyGame(TWO('r'));
        drop(game, 'multi');
        const list = events(game);
        step(game);
        expect(game.balls).toHaveLength(3);
        const speeds = game.balls.map(speedOf);
        for (const s of speeds) expect(Math.abs(s - speeds[0]) / speeds[0]).toBeLessThan(0.02);
        expect(new Set(game.balls.map(b => `${b.vx},${b.vy}`)).size).toBe(3);
        expect(list.find(e => e.type === 'split')).toMatchObject({ count: 2 });
        drop(game, 'multi');
        step(game);
        expect(game.balls).toHaveLength(MAX_BALLS);
        drop(game, 'multi');
        step(game);
        expect(game.balls.length).toBeLessThanOrEqual(MAX_BALLS);
    });

    it('ライフは 1 つ増える（上限あり）', () => {
        const game = steadyGame(TWO('r'));
        drop(game, 'life');
        step(game);
        expect(game.lives).toBe(4);
        game.lives = MAX_LIVES;
        drop(game, 'life');
        step(game);
        expect(game.lives).toBe(MAX_LIVES);
    });

    it('受けそこねたアイテムは、下へ落ちて消える', () => {
        const game = steadyGame(TWO('r'), { paddleX: 300 });
        game.balls[0].x = 300 * FP;
        game.items.push({ kind: 'wide', x: 40 * FP, y: 300 * FP });
        run(game, 120);
        expect(game.items).toHaveLength(0);
        expect(game.caught).toBe(0);
    });

    it('ブロックを壊すと、ときどきアイテムが落ちる。種類は決まった 4 つで、同じシードなら同じ', () => {
        const kinds = dropsOf(1, 'easy');
        expect(kinds.length).toBeGreaterThan(2);
        for (const kind of kinds) expect(ITEM_IDS).toContain(kind);
        expect(new Set(kinds).size).toBeGreaterThan(1);
        expect(dropsOf(1, 'easy')).toEqual(kinds);
        expect(dropsOf(2, 'easy')).not.toEqual(kinds);
    });
});

// ボットで、ステージ 1 をクリアするまで遊びながら、落ちたアイテムの種類を集める
function dropsOf(seed, difficulty) {
    const kinds = [];
    const game = createGame(seed, difficulty, { stage: 1 });
    game.emit = (e) => { if (e.type === 'drop') kinds.push(e.kind); };
    const bot = createBot(seed);
    while (game.frame < 60 * 60 * 2 && game.phase !== 'clear' && game.phase !== 'over') {
        for (const command of bot(game)) applyCommand(game, command);
        step(game);
    }
    return kinds;
}

describe('ライフとゲームオーバー', () => {
    it('ボールを全部落とすと、ライフが 1 つ減って、ボールがパドルにのる。効果は消える', () => {
        const game = boardGame(TWO('r'), [ball(30, 300, 0, 200)], { paddleX: 300 });
        game.wide = 500;
        game.slow = 500;
        game.items.push({ kind: 'life', x: 100 * FP, y: 100 * FP });
        const list = events(game);
        run(game, 120);
        expect(game.lives).toBe(2);
        expect(game.phase).toBe('serve');
        expect(game.balls).toHaveLength(1);
        expect(game.balls[0].stuck).toBe(true);
        expect(game.wide + game.slow).toBe(0);
        expect(game.items).toHaveLength(0);
        expect(list.find(e => e.type === 'life-lost')).toMatchObject({ lives: 2 });
    });

    it('ボールが複数あるときは、全部落ちるまでライフは減らない', () => {
        const game = boardGame(TWO('r'), [ball(30, 300, 0, 200), ball(180, 300, 0, -150)], { paddleX: 300 });
        run(game, 60);
        expect(game.lives).toBe(3);
        expect(game.balls).toHaveLength(1);
    });

    it('ライフがなくなると、ゲームオーバー（over・reason lives）。そのあとの操作は効かない', () => {
        const game = boardGame(TWO('r'), [ball(30, 300, 0, 200)], { paddleX: 300, lives: 1 });
        const list = events(game);
        run(game, 120);
        expect(game.phase).toBe('over');
        expect(game.reason).toBe('lives');
        expect(game.lives).toBe(0);
        expect(list.some(e => e.type === 'over')).toBe(true);
        expect(applyCommand(game, { type: 'aim', x: 10 })).toBe(false);
        const frame = game.frame;
        step(game);
        expect(game.frame).toBe(frame);
        expect(summary(game).won).toBe(false);
    });

    it('はじめのライフは難しさで決まる（やさしいは多い）', () => {
        expect(createGame(1, 'easy').lives).toBe(DIFFICULTIES.easy.lives);
        expect(DIFFICULTIES.easy.lives).toBeGreaterThan(DIFFICULTIES.normal.lives);
        expect(createGame(1, 'normal').lives).toBe(3);
    });
});

describe('ステージクリア', () => {
    it('最後のブロックを壊すとクリア。ボーナスが入り、少し待って次のステージへ', () => {
        const game = boardGame(ONE('y'), [ball(198, 100, 0, -250)], { stage: 2 });
        const list = events(game);
        runUntil(game, g => g.phase === 'clear', 60);
        expect(game.phase).toBe('clear');
        expect(game.stagesCleared).toBe(1);
        expect(game.score).toBe(BRICK_POINTS[1] + CLEAR_BONUS + LIFE_BONUS * 3);
        expect(list.find(e => e.type === 'clear')).toMatchObject({ stage: 2, bonus: CLEAR_BONUS + LIFE_BONUS * 3 });
        run(game, CLEAR_FRAMES - 1);
        expect(game.phase).toBe('clear');
        run(game, 1);
        expect(game.phase).toBe('serve');
        expect(game.stage).toBe(3);
        expect(game.remaining).toBeGreaterThan(0);
        expect(game.balls[0].stuck).toBe(true);
    });

    it('最後のステージをクリアすると、ぜんぶクリア（won）', () => {
        const game = boardGame(ONE('y'), [ball(198, 100, 0, -250)], { stage: STAGES });
        runUntil(game, g => g.phase === 'won', 60 + CLEAR_FRAMES);
        expect(game.phase).toBe('won');
        expect(game.reason).toBe('all');
        const result = summary(game);
        expect(result.won).toBe(true);
        expect(result.reached).toBe(STAGES);
    });

    it('次のステージへ進むと、効果とアイテムは消え、ボールの速さは元に戻る', () => {
        const game = boardGame(ONE('y'), [ball(198, 100, 0, -250)], { stage: 1 });
        game.wide = 800;
        game.hits = 50;
        runUntil(game, g => g.stage === 2, 60 + CLEAR_FRAMES);
        expect(game.stage).toBe(2);
        expect(game.wide).toBe(0);
        expect(game.hits).toBe(0);
    });

    it('クリア中の操作（パドルを動かす）は効くが、打ち出しは効かない', () => {
        const game = boardGame(ONE('y'), [ball(198, 100, 0, -250)]);
        runUntil(game, g => g.phase === 'clear', 60);
        expect(game.phase).toBe('clear');
        expect(applyCommand(game, { type: 'launch' })).toBe(false);
        expect(applyCommand(game, { type: 'aim', x: 50 })).toBe(true);
    });
});

describe('打ち出しと操作', () => {
    it('はじめはボールがパドルにのっている。パドルを動かすと、ボールもついてくる', () => {
        const game = createGame(3, 'normal');
        expect(game.phase).toBe('serve');
        expect(game.balls[0].stuck).toBe(true);
        applyCommand(game, { type: 'aim', x: 90 });
        expect(game.balls[0].x).toBe(90 * FP);
        expect(game.balls[0].y).toBe((PAD_Y - 6) * FP);
    });

    it('打ち出すと play になり、真上から 15 度、左右どちらかへ飛ぶ。速さは難しさで決まる', () => {
        const speeds = {};
        for (const difficulty of ['easy', 'normal', 'hard']) {
            const game = createGame(3, difficulty);
            expect(applyCommand(game, { type: 'launch' })).toBe(true);
            const b = game.balls[0];
            expect(game.phase).toBe('play');
            expect(b.stuck).toBe(false);
            expect(b.vy).toBeLessThan(0);
            expect(Math.abs(b.vx / b.vy)).toBeCloseTo(Math.tan(Math.PI / 12), 1);
            speeds[difficulty] = speedOf(b);
        }
        expect(speeds.easy).toBeLessThan(speeds.normal);
        expect(speeds.normal).toBeLessThan(speeds.hard);
    });

    it('打ち出しは、serve のときだけ効く（記録にも残らない）', () => {
        const game = createGame(3, 'normal');
        applyCommand(game, { type: 'launch' });
        const n = game.log.length;
        expect(applyCommand(game, { type: 'launch' })).toBe(false);
        expect(game.log).toHaveLength(n);
    });

    it('同じ位置への aim は効かない（記録が増えない）。知らない操作・おかしな値は効かない', () => {
        const game = createGame(3, 'normal');
        expect(applyCommand(game, { type: 'aim', x: game.paddle.x })).toBe(false);
        expect(applyCommand(game, { type: 'aim', x: NaN })).toBe(false);
        expect(applyCommand(game, { type: 'dance' })).toBe(false);
        expect(game.log).toHaveLength(0);
    });

    it('長くブロックに当たらないと、次に壁に当たるときに横向きがずれる。速さは変わらず、飛んでいる途中では曲がらない', () => {
        const game = boardGame(TWO('r'), [ball(300, 300, 100, -250)], { paddleX: 180 });
        game.idle = IDLE_FRAMES - 1;
        const length = Math.hypot(100, -250);
        step(game);
        expect(game.idle).toBe(0);
        expect(game.balls[0].vx).toBe(100);
        expect(game.balls[0].vy).toBe(-250);
        runUntil(game, g => !g.balls[0].nudge, 120);
        const b = game.balls[0];
        expect(b.vx).toBeLessThan(0);
        expect(b.vx).not.toBe(-100);
        expect(Math.abs(Math.hypot(b.vx, b.vy) - length)).toBeLessThan(2);
    });

    it('真上へのくり返し（パドルと天井の往復）は、ずらしで抜ける', () => {
        const game = steadyGame(TWO('r'));
        game.idle = IDLE_FRAMES - 1;
        step(game);
        runUntil(game, g => !g.balls[0].nudge, 600);
        const b = game.balls[0];
        expect(b.vx).not.toBe(0);
        expect(Math.abs(Math.hypot(b.vx, b.vy) - 282)).toBeLessThan(2);
    });
});

describe('決定的であること', () => {
    it('Math.random を使わない（使うと投げる）', () => {
        const spy = vi.spyOn(Math, 'random').mockImplementation(() => { throw new Error('Math.random は使わない'); });
        try {
            const game = playBot(4, 'hard', { maxFrames: 60 * 40 });
            expect(game.frame).toBeGreaterThan(100);
        } finally {
            spy.mockRestore();
        }
    });

    it('同じシードと操作なら、何度やっても同じ（ボール・ブロック・アイテムまで）', () => {
        const a = playBot(8, 'normal', { maxFrames: 60 * 90 });
        const b = playBot(8, 'normal', { maxFrames: 60 * 90 });
        expect(JSON.stringify([a.balls, a.board, a.items, a.score])).toBe(JSON.stringify([b.balls, b.board, b.items, b.score]));
    });
});
