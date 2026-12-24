/**
 * ピンボールの遊びのルール（DOM に触れない）
 *
 * 状態は game（createGame）。1 刻み（physics.DT）ずつ tick(game) で進め、操作は applyCommand(game, command) で入れる。
 * 操作は、入れたときの刻み（t）といっしょに game.log に残る。replay(seed, log) は、同じシードと記録から同じ結果を作る
 *   command：{ type: 'flipper', side: 'left'|'right', down: boolean }
 *            { type: 'plunger', down: boolean }（down：スプリングを引く。離すと打ち出す）
 *            { type: 'plunger', cancel: true }（引くのをやめる。打ち出さない。一時停止のとき）
 * 乱数は、シードから作った1本だけを使う（打ち出しのばらつきと、止まったボールを弾く向き）
 */

import { createRandom } from './random.js';
import { hypot } from './exact-math.js';
import { createWorld, DT, step } from './physics.js';
import { BALLS, BALL_START, LANES, MULT_MAX, PLUNGER, POINTS, SLINGS, TARGETS, normalizeTable } from './table.js';

export const TICKS_PER_SECOND = Math.round(1 / DT);
export const CHARGE_TICKS = 90;      // スプリングを引ききるまで（0.75 秒）
export const LAUNCH_MIN = 620;       // 打ち出しの速さ（引かないとき）。これでは上まで届かず、通路に戻る
export const LAUNCH_MAX = 1400;      // 引ききったとき

export const emptyLanes = () => LANES.map(() => false);

export function createGame(seed, table = 'classic') {
    return {
        tableId: normalizeTable(table),
        seed: seed >>> 0,
        rand: createRandom(seed),
        tick: 0,
        phase: 'ready',             // ready：スプリングで打ち出す前 / play：ボールが動いている / over：終わり
        ballsLeft: BALLS,           // 今のボールを含む残り
        score: 0,
        multiplier: 1,
        lanes: emptyLanes(),
        laneInside: emptyLanes(),   // ボールの中心が今そのレーンの中にあるか（入った瞬間を見つける）
        charge: 0,                  // スプリングの引き具合（0〜1）
        charging: false,
        chargeTicks: 0,
        controls: { left: false, right: false },
        world: createWorld(table),
        log: [],                    // 操作の記録：{ t, type, ... }
        stats: { bumper: 0, sling: 0, target: 0, bonus: 0, lanes: 0, launches: 0, rescues: 0, maxMultiplier: 1 },
        emit: null                  // できごとを知らせる関数（画面の側がつける。記録・再現には関係しない）
    };
}

function say(game, event) {
    if (game.emit) game.emit(event);
}

export function applyCommand(game, command) {
    if (game.phase === 'over') return false;
    if (command.type === 'flipper') {
        const key = command.side === 'left' ? 'left' : 'right';
        const down = Boolean(command.down);
        if (game.controls[key] === down) return false;
        game.controls[key] = down;
        game.log.push({ t: game.tick, type: 'flipper', side: key, down });
        return true;
    }
    if (command.type === 'plunger' && command.cancel) {
        if (game.phase !== 'ready' || !game.charging) return false;
        game.log.push({ t: game.tick, type: 'plunger', cancel: true });
        game.charging = false;
        game.charge = 0;
        game.chargeTicks = 0;
        return true;
    }
    if (command.type === 'plunger') {
        const down = Boolean(command.down);
        if (game.phase !== 'ready') {
            // 打ち出したあとに離しても、何も起きない（記録もしない）
            if (!down) game.charging = false;
            return false;
        }
        if (game.charging === down) return false;
        game.log.push({ t: game.tick, type: 'plunger', down });
        if (down) {
            game.charging = true;
            game.chargeTicks = 0;
        } else {
            launch(game);
        }
        return true;
    }
    return false;
}

function launch(game) {
    const power = LAUNCH_MIN + (LAUNCH_MAX - LAUNCH_MIN) * game.charge;
    const { ball } = game.world;
    ball.held = false;
    ball.vx = (game.rand() - 0.5) * 24;
    ball.vy = -power;
    game.phase = 'play';
    game.charging = false;
    game.stats.launches++;
    say(game, { type: 'launch', power: game.charge });
    game.charge = 0;
    game.chargeTicks = 0;
}

const mult = (game) => game.multiplier;

function addScore(game, base, kind) {
    const points = base * mult(game);
    game.score += points;
    say(game, { type: 'score', kind, points });
    return points;
}

function handlePhysicsEvents(game) {
    for (const ev of game.world.events) {
        if (ev.type === 'bumper') {
            game.stats.bumper++;
            addScore(game, game.world.def.bumpers[ev.i].points, 'bumper');
            say(game, { type: 'bumper', i: ev.i, speed: ev.speed });
        } else if (ev.type === 'sling') {
            game.stats.sling++;
            addScore(game, POINTS.sling, 'sling');
            say(game, { type: 'sling', i: ev.i, speed: ev.speed });
        } else if (ev.type === 'flipper') {
            say(game, { type: 'flipper', i: ev.i, speed: ev.speed });
        } else if (ev.type === 'target') {
            game.stats.target++;
            addScore(game, POINTS.target, 'target');
            say(game, { type: 'target', i: ev.i });
            if (game.world.targetsDown.every(Boolean)) {
                game.stats.bonus++;
                addScore(game, POINTS.targetsAll, 'targetsAll');
                game.world.targetsDown.fill(false);
                say(game, { type: 'targetsAll' });
            }
        } else if (ev.type === 'rescue') {
            game.stats.rescues++;
            say(game, { type: 'rescue' });
        }
    }
}

// レーンの中にボールが入った瞬間を見つける。3つ全部で、倍率が上がる
function handleLanes(game) {
    const { ball } = game.world;
    LANES.forEach((lane, i) => {
        const inside = Math.abs(ball.x - lane.x) < lane.half && ball.y > lane.y0 && ball.y < lane.y1;
        const entered = inside && !game.laneInside[i];
        game.laneInside[i] = inside;
        if (!entered || game.lanes[i]) return;
        game.lanes[i] = true;
        game.stats.lanes++;
        addScore(game, POINTS.lane, 'lane');
        say(game, { type: 'lane', i });
        if (game.lanes.every(Boolean)) {
            game.lanes = emptyLanes();
            if (game.multiplier < MULT_MAX) game.multiplier++;
            game.stats.maxMultiplier = Math.max(game.stats.maxMultiplier, game.multiplier);
            addScore(game, POINTS.lanesAll, 'lanesAll');
            say(game, { type: 'multiplier', value: game.multiplier });
        }
    });
}

// 通路に戻ったボール（打ち出しが弱かった）は、スプリングの上で待たせる
function handleReturn(game) {
    const { ball } = game.world;
    if (ball.x > PLUNGER.x - 14 && ball.y > PLUNGER.restY - 2 && hypot(ball.vx, ball.vy) < 40) {
        ball.held = true;
        ball.x = BALL_START.x;
        ball.y = BALL_START.y;
        ball.vx = 0;
        ball.vy = 0;
        game.phase = 'ready';
        game.charge = 0;
        game.chargeTicks = 0;
        game.charging = false;
        say(game, { type: 'return' });
    }
}

function loseBall(game) {
    game.ballsLeft--;
    say(game, { type: 'drain', ballsLeft: game.ballsLeft });
    game.multiplier = 1;
    game.lanes = emptyLanes();
    game.laneInside = emptyLanes();
    const { ball } = game.world;
    ball.x = BALL_START.x;
    ball.y = BALL_START.y;
    ball.vx = 0;
    ball.vy = 0;
    if (game.ballsLeft <= 0) {
        game.phase = 'over';
        game.controls.left = false;
        game.controls.right = false;
        say(game, { type: 'over' });
        return;
    }
    ball.held = true;
    game.phase = 'ready';
    game.charge = 0;
    game.chargeTicks = 0;
    game.charging = false;
}

// 1 刻み進める
export function tick(game) {
    if (game.phase === 'over') return;
    game.tick++;

    if (game.phase === 'ready') {
        if (game.charging) {
            game.chargeTicks = Math.min(CHARGE_TICKS, game.chargeTicks + 1);
            game.charge = game.chargeTicks / CHARGE_TICKS;
        }
        const { ball } = game.world;
        ball.y = PLUNGER.restY + PLUNGER.travel * game.charge;
    }

    const drained = step(game.world, game.controls, game.rand);
    if (game.phase !== 'play') return;
    handlePhysicsEvents(game);
    handleLanes(game);
    if (drained) loseBall(game);
    else handleReturn(game);
}

// ゲームが終わったあとの、結果の数字
export function summary(game) {
    return {
        score: game.score,
        seconds: Math.round(game.tick / TICKS_PER_SECOND),
        ...game.stats
    };
}

/**
 * 記録（log）から、同じ結果を作り直す
 * log のあと、操作がなくなっても、終わるまで（待っているボールは待ったまま止める）刻みを進める。maxTicks が上限
 */
export function replay(seed, log, { maxTicks = TICKS_PER_SECOND * 60 * 30, emit = null, table = 'classic' } = {}) {
    const game = createGame(seed, table);
    game.emit = emit;
    let next = 0;
    while (game.phase !== 'over' && game.tick < maxTicks) {
        while (next < log.length && log[next].t === game.tick) {
            const { t, ...command } = log[next++];
            applyCommand(game, command);
        }
        if (next >= log.length && game.phase === 'ready' && !game.charging) break; // 操作がもうない
        tick(game);
    }
    return game;
}

export { BALLS, LANES, SLINGS, TARGETS };
