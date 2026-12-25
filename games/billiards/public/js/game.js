/**
 * ナインボール・エイトボール・小型スヌーカーの進行（2人）。どれかは options.variant（'eight'・'snooker'。省くとナインボール）
 * エイトボール：球は15個。最初に正しく落とした組（1〜7 の無地か 9〜15 のしま）が自分の組。開いているうちは8番以外のどれに先に当ててもよい
 *   自分の組を全部落としてから8番を落とせば勝ち。それより前に落とす・ファウルのショットで落とすと負け（ブレイクで落ちた8番は台に戻す）
 *   ファウル（当たらない・自分の組でない球に先に当たる・手球が落ちる）は、相手が手球を好きな所に置く。穴の宣言はない
 * ナインボール
 * ルールの要点：
 *   - ボールは手球と 1〜9 番。手球で、盤上にある最小の番号のボールに最初に当てる
 *   - 9番を、合法のショットでポケットに入れたら勝ち（最小の番号でなくても、最初に最小の番号に当たっていれば、どう入っても勝ち）
 *   - ボールを落としたら続けて打つ。落とさなければ交代
 *   - ファウル（手球が何にも当たらない・最小でないボールに先に当たった・手球が落ちた）をすると、相手は手球を盤上の好きな所に置いて打てる（フリーボール）。
 *     ファウルで9番が落ちたときは、9番を台の上（フットスポット）に戻す。ファウルで落ちたほかのボールは、そのまま落ちたままにする
 *   - 最初の1打（ブレイク）は、ラックの三角形に当てる。手球は、ヘッドストリングより手前に置ける
 * 割り切り：ブレイクで4個以上をクッションに当てる決まり、クッションに当たらないファウル、3連続ファウルの負け、ブレイクのやり直しはない
 * 物理は physics.js（1打を最後まで先に計算する）。受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる
 */

import { createSeed, createRandom, shuffle } from './random.js';
import {
    simulate, unit, clampPower, canPlaceCue, R, TABLE_W, TABLE_H, FOOT_SPOT, HEAD_SPOT
} from './physics.js';

export const PLAYER_COUNT = 2;
// 操作の種類ごとに、記録する項目（cue は、手球を置けるときだけ）
export const COMMAND_FIELDS = { shoot: ['dx', 'dy', 'power', 'spin', 'cue'] };
const MAX_EVENTS = 60;

// ラックを作る：三角形（1・2・3・2・1個の列）。先頭（手球に近い所）が1番、真ん中が9番、ほかはシードで並べる
export function rackBalls(random) {
    const dy = Math.sqrt(3) * (R + 0.01);
    const rows = [1, 2, 3, 2, 1];
    const slots = [];
    rows.forEach((count, row) => {
        for (let k = 0; k < count; k++) slots.push({ x: FOOT_SPOT.x + (k - (count - 1) / 2) * (2 * R + 0.02), y: FOOT_SPOT.y - row * dy });
    });
    const order = shuffle([2, 3, 4, 5, 6, 7, 8], random);
    const ids = new Array(slots.length);
    ids[0] = 1;
    ids[4] = 9;
    const rest = [1, 2, 3, 5, 6, 7, 8];
    rest.forEach((slot, i) => { ids[slot] = order[i]; });
    const balls = [{ id: 0, x: HEAD_SPOT.x, y: HEAD_SPOT.y, out: false }];
    for (let id = 1; id <= 9; id++) {
        const s = slots[ids.indexOf(id)];
        balls.push({ id, x: s.x, y: s.y, out: false });
    }
    return balls;
}

export const normalizeVariant = (v) => (v === 'eight' || v === 'snooker' ? v : 'nine');
export const groupOf = (id) => (id >= 1 && id <= 7 ? 'solid' : id >= 9 && id <= 15 ? 'stripe' : null);
export const GROUP_LABELS = { solid: '1〜7（無地）', stripe: '9〜15（しま）' };
const otherGroup = (group) => (group === 'solid' ? 'stripe' : 'solid');

// エイトボールのラック：5列（1〜5個）。真ん中が8番、後ろの両端は無地としまを1つずつ、ほかはシードで並べる
export function rackEight(random) {
    const dy = Math.sqrt(3) * (R + 0.01);
    const slots = [];
    for (let row = 0; row < 5; row++) {
        for (let k = 0; k <= row; k++) slots.push({ x: FOOT_SPOT.x + (k - row / 2) * (2 * R + 0.02), y: FOOT_SPOT.y - row * dy });
    }
    const solids = shuffle([1, 2, 3, 4, 5, 6, 7], random);
    const stripes = shuffle([9, 10, 11, 12, 13, 14, 15], random);
    const corners = shuffle([solids.pop(), stripes.pop()], random);
    const rest = shuffle([...solids, ...stripes], random);
    const ids = slots.map((_, i) => (i === 4 ? 8 : i === 10 ? corners[0] : i === 14 ? corners[1] : rest.pop()));
    const balls = [{ id: 0, x: HEAD_SPOT.x, y: HEAD_SPOT.y, out: false }];
    for (let id = 1; id <= 15; id++) {
        const s = slots[ids.indexOf(id)];
        balls.push({ id, x: s.x, y: s.y, out: false });
    }
    return balls;
}

// エイトボールで、最初に当ててよいボール。group が null（組が未定）なら、8番以外の全部
export function eightTargets(balls, group) {
    const on = balls.filter(b => !b.out && groupOf(b.id) && (!group || groupOf(b.id) === group)).map(b => b.id);
    return on.length ? on : (balls[8].out ? [] : [8]);
}

/**
 * エイトボールの1打の判定（CPU の読みも使う）
 * before：打つ前のボール、group：打つ人の組（null は未定）、result：simulate の結果
 * 返り値：{ foul, outcome（'win'・'loss'・null）, respot（8番を戻す）, assign（このショットで決まる打つ人の組）, keep（続けて打つ） }
 */
export function judgeEight(before, group, wasBreak, result) {
    const cuePotted = result.potted.includes(0);
    let foul = null;
    if (result.firstContact === null) foul = 'miss';
    else if (!eightTargets(before, group).includes(result.firstContact)) foul = 'wrong';
    else if (cuePotted) foul = 'scratch';
    if (!foul && cuePotted) foul = 'scratch';
    let outcome = null;
    let respot = false;
    if (result.potted.includes(8)) {
        if (wasBreak) respot = true;
        else {
            // 打つ前に、自分の組を全部落としていたときだけ、勝ち
            const cleared = !!group && !before.some(b => !b.out && groupOf(b.id) === group);
            outcome = !foul && cleared ? 'win' : 'loss';
        }
    }
    const first = result.potted.find(id => groupOf(id));
    const assign = !foul && !group && !outcome && first !== undefined ? groupOf(first) : null;
    const mine = group ?? assign;
    const keep = !foul && !outcome && result.potted.some(id => groupOf(id) && groupOf(id) === mine);
    return { foul, outcome, respot, assign, keep };
}

// ---- 小型スヌーカー：赤 6 個（1〜6番）と色玉 6 個（7〜12番：黄・緑・茶・青・桃・黒） ----

export const RED_IDS = [1, 2, 3, 4, 5, 6];
export const COLOUR_IDS = [7, 8, 9, 10, 11, 12];
export const snookerValue = (id) => (id >= 7 ? id - 5 : 1);
export const SNOOKER_NAMES = { 7: '黄', 8: '緑', 9: '茶', 10: '青', 11: '桃', 12: '黒' };
export const snookerName = (id) => SNOOKER_NAMES[id] ?? '赤';
export const SNOOKER_MAX_SHOTS = 100;    // これだけ打っても終わらなければ、点の多い方の勝ち
export const SNOOKER_CUE = { x: 74, y: 204 };
export const SNOOKER_SPOTS = {
    7: { x: TABLE_W / 2 + 22, y: HEAD_SPOT.y },
    8: { x: TABLE_W / 2 - 22, y: HEAD_SPOT.y },
    9: { x: TABLE_W / 2, y: HEAD_SPOT.y },
    10: { x: TABLE_W / 2, y: 127 },
    11: { x: TABLE_W / 2, y: TABLE_H / 4 },   // 青と奥のクッションの、ちょうど中間
    12: { x: TABLE_W / 2, y: 24 }
};

export function rackSnooker() {
    const dy = Math.sqrt(3) * (R + 0.01);
    const balls = [{ id: 0, x: SNOOKER_CUE.x, y: SNOOKER_CUE.y, out: false }];
    // 赤は、桃の奥に三角に並べる
    for (let row = 0; row < 3; row++) {
        for (let k = 0; k <= row; k++) balls.push({ id: balls.length, x: TABLE_W / 2 + (k - row / 2) * (2 * R + 0.02), y: SNOOKER_SPOTS[11].y - 2 * R - 0.1 - row * dy });
    }
    for (const id of COLOUR_IDS) balls.push({ id, ...SNOOKER_SPOTS[id], out: false });
    return balls.map(b => ({ ...b, out: false }));
}

// 今、最初に当ててよいボール。onColour は、赤を落とした直後
export function snookerTargets(balls, onColour) {
    const colours = COLOUR_IDS.filter(id => !balls[id].out);
    if (onColour) return colours;
    const reds = RED_IDS.filter(id => !balls[id].out);
    return reds.length ? reds : colours.slice(0, 1);
}

/**
 * スヌーカーの1打の判定（CPU の読みも使う）
 * 返り値：{ foul, points（打った人の点）, penalty（相手に入る点）, respot（台に戻すボール）, keep, onColour（次の打ちが色玉か） }
 */
export function judgeSnooker(before, onColour, result) {
    const on = snookerTargets(before, onColour);
    const redsLeft = RED_IDS.some(id => !before[id].out);
    const first = result.firstContact;
    const potted = result.potted.filter(id => id !== 0);
    // 当ててよく、落としてよいボール。色玉の番では、最初に当てた色玉を選んだことになる
    const legal = onColour ? [first] : on;
    let foul = null;
    if (first === null) foul = 'miss';
    else if (!on.includes(first)) foul = 'wrong';
    else if (result.potted.includes(0)) foul = 'scratch';
    else if (potted.some(id => !legal.includes(id))) foul = 'pot';
    const colours = potted.filter(id => id >= 7);
    if (foul) {
        const involved = [...potted, ...(first === null ? [] : [first]), ...(onColour ? [] : [on[0]])];
        const penalty = Math.max(4, ...involved.map(snookerValue));
        return { foul, points: 0, penalty, respot: colours, keep: false, onColour: false };
    }
    const points = potted.reduce((sum, id) => sum + snookerValue(id), 0);
    // 赤が残っている間と、最後の赤のあとの色玉は、台に戻す。そのあとは順に落として戻さない
    const respot = onColour ? colours : [];
    const keep = points > 0;
    return { foul, points, penalty: 0, respot, keep, onColour: keep && !onColour && redsLeft };
}

// 場に残っている最小の番号の的球（なければ null）
export function lowestBall(balls) {
    for (let id = 1; id <= 9; id++) if (!balls[id].out) return id;
    return null;
}

// id の球（9番・8番）を戻す場所：フットスポットから、手球の側へ空いている所を探す
export function respotNine(balls, id = 9, at = FOOT_SPOT) {
    const free = (x, y) => {
        for (let i = 0; i < balls.length; i++) {
            if (i === id || balls[i].out) continue;
            const dx = balls[i].x - x;
            const dy = balls[i].y - y;
            if (dx * dx + dy * dy < (2 * R + 0.05) ** 2) return false;
        }
        return true;
    };
    for (let k = 0; k < 400; k++) {
        const y = at.y + k * 0.5;
        if (y <= 254 - R && free(at.x, y)) return { x: at.x, y };
    }
    for (let k = 1; k < 100; k++) {
        const y = at.y - k * 0.5;
        if (y >= R && free(at.x, y)) return { x: at.x, y };
    }
    return { x: at.x, y: at.y };
}

// 手球が落ちたあと、置く場所の既定（ヘッドスポットから、空いている所を探す）
export function defaultCueSpot(balls) {
    for (let k = 0; k < 200; k++) {
        const y = HEAD_SPOT.y + k * 0.5;
        const p = { x: HEAD_SPOT.x, y };
        if (canPlaceCue(balls, p.x, p.y)) return p;
    }
    for (let k = 1; k < 200; k++) {
        const p = { x: HEAD_SPOT.x, y: HEAD_SPOT.y - k * 0.5 };
        if (canPlaceCue(balls, p.x, p.y)) return p;
    }
    return { x: HEAD_SPOT.x, y: HEAD_SPOT.y };
}

export default class Game {
    // players: [{ name, isCPU }]（2人）、options: { seed }
    constructor(players, options = {}) {
        if (players.length !== PLAYER_COUNT) throw new Error('2人で遊びます');
        const seed = (options.seed ?? createSeed()) >>> 0;
        const variant = normalizeVariant(options.variant);
        // ナインボールの記録は、今までの形（variant を持たない）
        this.options = variant === 'nine' ? { seed } : { seed, variant };
        this.variant = variant;
        const random = createRandom(seed);
        this.first = Math.floor(random() * PLAYER_COUNT);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU }));
        this.state = {
            balls: variant === 'eight' ? rackEight(random) : variant === 'snooker' ? rackSnooker() : rackBalls(random),
            current: this.first,
            breakShot: true,         // 最初の1打（手球をヘッドストリングより手前に置ける）
            inHand: false,           // ファウルのあと：手球を好きな所に置ける
            winner: null,
            shots: [0, 0],           // 打った数
            fouls: [0, 0],
            potted: [[], []]         // 席ごとに、落としたボール（合法のショットで）
        };
        if (variant === 'eight') this.state.groups = [null, null];
        if (variant === 'snooker') Object.assign(this.state, { scores: [0, 0], onColour: false });
        this.commands = [];
        this.events = [];
        this.eventSeq = 0;
        this.lastShot = null;        // 直近の1打の軌道（画面が再生する。記録には入れない）
        this.recordTracks = true;    // false にすると、軌道を作らない（CPU 同士の対戦など、速く進めたいとき）
        this.lastError = null;
    }

    get current() {
        return this.isOver() ? null : this.state.current;
    }

    get winner() {
        return this.state.winner;
    }

    isOver() {
        return this.state.winner !== null;
    }

    actors() {
        return this.isOver() ? [] : [this.state.current];
    }

    get shotCount() {
        return this.commands.length;
    }

    // 手球を置ける条件：null（置けない）・'kitchen'（ヘッドストリングより手前）・'free'（盤上の好きな所）
    get placement() {
        const s = this.state;
        if (this.isOver()) return null;
        if (s.breakShot) return 'kitchen';
        // スヌーカーは、手球が落ちたときだけ、手前の線より下に置き直す
        if (this.variant === 'snooker') return s.inHand ? 'kitchen' : null;
        return s.inHand ? 'free' : null;
    }

    // 手番の人が、最初に当ててよいボール
    targets() {
        const s = this.state;
        if (this.variant === 'eight') return eightTargets(s.balls, s.groups[s.current]);
        if (this.variant === 'snooker') return snookerTargets(s.balls, s.onColour);
        const low = lowestBall(s.balls);
        return low === null ? [] : [low];
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false（状態は変えない）
    applyCommand(playerId, command, { record = this.recordTracks } = {}) {
        this.lastError = null;
        const s = this.state;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (playerId !== 0 && playerId !== 1) return this.fail('席が正しくありません');
        if (playerId !== s.current) return this.fail('あなたの番ではありません');
        if (!command || typeof command !== 'object' || command.type !== 'shoot') return this.fail('操作が正しくありません');
        const dir = Number.isFinite(command.dx) && Number.isFinite(command.dy) ? unit(command.dx, command.dy) : null;
        if (!dir) return this.fail('狙う向きが正しくありません');
        const power = Number(command.power);
        if (!Number.isFinite(power) || power < 1 || power > 100) return this.fail('強さが正しくありません');
        const spin = command.spin === undefined ? 0 : command.spin;
        if (spin !== -1 && spin !== 0 && spin !== 1) return this.fail('打点が正しくありません');
        // 手球の置き場所（置ける番のときだけ）。置かなければ、今の場所（手球が落ちていれば既定の場所）から打つ
        let cue = null;
        const place = this.placement;
        if (place) {
            if (command.cue !== undefined && command.cue !== null) {
                const c = command.cue;
                if (typeof c !== 'object' || !canPlaceCue(s.balls, c.x, c.y, { kitchen: place === 'kitchen' })) return this.fail('そこには手球を置けません');
                cue = { x: Math.round(c.x * 100) / 100, y: Math.round(c.y * 100) / 100 };
            } else if (place === 'kitchen' || s.balls[0].out) {
                cue = this.variant === 'snooker' ? kitchenSpot(s.balls)
                    : place === 'kitchen' ? { x: HEAD_SPOT.x, y: HEAD_SPOT.y } : defaultCueSpot(s.balls);
            }
        }
        // ここまでで、受け付けると決まった。状態を変える
        if (cue) {
            s.balls[0] = { id: 0, x: cue.x, y: cue.y, out: false };
        }
        const seat = playerId;
        const shot = { dx: dir.dx, dy: dir.dy, power: clampPower(power), spin };
        const before = s.balls;
        if (this.variant === 'eight') return this.applyEight(seat, shot, cue, before, record);
        if (this.variant === 'snooker') return this.applySnooker(seat, shot, cue, before, record);
        const lowest = lowestBall(before);
        const wasBreak = s.breakShot;
        const result = simulate(before, shot, { record });
        s.balls = result.balls.map((b, id) => ({ id, ...b }));
        const cuePotted = result.potted.includes(0);
        const pottedBalls = result.potted.filter(id => id !== 0);
        let foul = null;
        if (result.firstContact === null) foul = 'miss';
        else if (result.firstContact !== lowest) foul = 'wrong';
        else if (cuePotted) foul = 'scratch';
        // 手球が落ちたのは、最初に正しく当たっていても、どの場合もファウル
        if (!foul && cuePotted) foul = 'scratch';
        const event = { type: 'shot', seat, wasBreak, first: result.firstContact, potted: pottedBalls.slice(), cue: cuePotted, foul, respot: false };
        s.shots[seat]++;
        s.breakShot = false;
        const stored = { type: 'shoot', dx: shot.dx, dy: shot.dy, power: shot.power, spin: shot.spin };
        if (cue) stored.cue = cue;
        this.commands.push({ playerId: seat, command: stored });
        if (foul) {
            s.fouls[seat]++;
            if (result.potted.includes(9)) {
                const spot = respotNine(s.balls);
                s.balls[9] = { id: 9, x: spot.x, y: spot.y, out: false };
                event.respot = true;
            }
            s.inHand = true;
            s.current = 1 - seat;
        } else {
            s.inHand = false;
            if (pottedBalls.length) s.potted[seat].push(...pottedBalls);
            if (pottedBalls.includes(9)) s.winner = seat;
            else if (!pottedBalls.length) s.current = 1 - seat;
        }
        event.next = s.winner === null ? s.current : null;
        this.lastShot = record && result.track ? { seq: this.commands.length, seat, dx: shot.dx, dy: shot.dy, power: shot.power, spin: shot.spin, ...result.track } : null;
        this.emit(event);
        if (s.winner !== null) this.emit({ type: 'end', winner: s.winner });
        return true;
    }

    applyEight(seat, shot, cue, before, record) {
        const s = this.state;
        const wasBreak = s.breakShot;
        const group = s.groups[seat];
        const result = simulate(before, shot, { record });
        s.balls = result.balls.map((b, id) => ({ id, ...b }));
        const judged = judgeEight(before, group, wasBreak, result);
        const pottedBalls = result.potted.filter(id => id !== 0);
        const event = {
            type: 'shot', seat, wasBreak, first: result.firstContact, potted: pottedBalls.slice(), cue: result.potted.includes(0),
            foul: judged.foul, respot: judged.respot, variant: 'eight', group, assigned: judged.assign, outcome: judged.outcome
        };
        s.shots[seat]++;
        s.breakShot = false;
        const stored = { type: 'shoot', dx: shot.dx, dy: shot.dy, power: shot.power, spin: shot.spin };
        if (cue) stored.cue = cue;
        this.commands.push({ playerId: seat, command: stored });
        if (judged.respot) {
            const spot = respotNine(s.balls, 8);
            s.balls[8] = { id: 8, x: spot.x, y: spot.y, out: false };
        }
        if (judged.assign) {
            s.groups[seat] = judged.assign;
            s.groups[1 - seat] = otherGroup(judged.assign);
        }
        s.inHand = !!judged.foul && !judged.outcome;
        if (judged.foul) s.fouls[seat]++;
        else s.potted[seat].push(...pottedBalls.filter(id => !(judged.respot && id === 8)));
        if (judged.outcome === 'loss') s.eightLoss = true; // 8番を落として負けた（結果の文に使う）
        if (judged.outcome) s.winner = judged.outcome === 'win' ? seat : 1 - seat;
        else if (!judged.keep) s.current = 1 - seat;
        event.next = s.winner === null ? s.current : null;
        this.lastShot = record && result.track ? { seq: this.commands.length, seat, dx: shot.dx, dy: shot.dy, power: shot.power, spin: shot.spin, ...result.track } : null;
        this.emit(event);
        if (s.winner !== null) this.emit({ type: 'end', winner: s.winner });
        return true;
    }

    applySnooker(seat, shot, cue, before, record) {
        const s = this.state;
        const wasBreak = s.breakShot;
        const onColour = s.onColour;
        const lastBlack = !onColour && snookerTargets(before, false)[0] === 12;
        const result = simulate(before, shot, { record });
        s.balls = result.balls.map((b, id) => ({ id, ...b }));
        const judged = judgeSnooker(before, onColour, result);
        const pottedBalls = result.potted.filter(id => id !== 0);
        const event = {
            type: 'shot', seat, wasBreak, first: result.firstContact, potted: pottedBalls.slice(), cue: result.potted.includes(0),
            foul: judged.foul, respot: false, variant: 'snooker', points: judged.points, penalty: judged.penalty
        };
        s.shots[seat]++;
        s.breakShot = false;
        const stored = { type: 'shoot', dx: shot.dx, dy: shot.dy, power: shot.power, spin: shot.spin };
        if (cue) stored.cue = cue;
        this.commands.push({ playerId: seat, command: stored });
        for (const id of [...judged.respot].sort((a, b) => b - a)) this.respot(id); // 点の高い色から戻す
        s.scores[seat] += judged.points;
        s.scores[1 - seat] += judged.penalty;
        if (judged.foul) s.fouls[seat]++;
        else s.potted[seat].push(...pottedBalls);
        s.inHand = event.cue;
        s.onColour = judged.onColour;
        if (!judged.keep) s.current = 1 - seat;
        // 黒だけになったら、落とすかファウルで終わり。同点なら黒を戻し、相手が手前から打つ
        const cleared = s.balls.slice(1).every(b => b.out);
        const decided = (lastBlack && (judged.foul || judged.points > 0)) || cleared;
        const tied = s.scores[0] === s.scores[1];
        if (decided && tied) {
            this.respot(12);
            s.current = 1 - seat;
            s.inHand = true;
        } else if (decided || s.shots[0] + s.shots[1] >= SNOOKER_MAX_SHOTS) {
            s.winner = tied ? 1 - this.first : s.scores[0] > s.scores[1] ? 0 : 1;
        }
        event.next = s.winner === null ? s.current : null;
        this.lastShot = record && result.track ? { seq: this.commands.length, seat, dx: shot.dx, dy: shot.dy, power: shot.power, spin: shot.spin, ...result.track } : null;
        this.emit(event);
        if (s.winner !== null) this.emit({ type: 'end', winner: s.winner });
        return true;
    }

    // 色玉を戻す。自分の場所がふさがっていれば、空いている点の高い場所へ。全部ふさがっていれば、自分の場所から奥のクッションの側へ
    respot(id) {
        const spot = snookerSpot(this.state.balls, id);
        this.state.balls[id] = { id, x: spot.x, y: spot.y, out: false };
    }

    // ---- 道具 ----

    emit(event) {
        this.events.push({ seq: ++this.eventSeq, ...event });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
            options: structuredClone(this.options),
            commands: structuredClone(this.commands)
        };
    }

    // 記録から再現する。最後の1打だけ、画面が再生できるように軌道を作る
    static replay(players, options, commands) {
        const game = new Game(players, options);
        game.recordTracks = false;
        commands.forEach(({ playerId, command }, index) => {
            if (!game.applyCommand(playerId, command, { record: index === commands.length - 1 })) {
                throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
            }
        });
        game.recordTracks = true; // このあとの打ちは、軌道を作る
        return game;
    }
}

// 色玉 id を戻す場所
export function snookerSpot(balls, id) {
    const free = ({ x, y }) => balls.every((b, i) => i === id || b.out || (b.x - x) ** 2 + (b.y - y) ** 2 >= (2 * R + 0.05) ** 2);
    const own = SNOOKER_SPOTS[id];
    const spot = [own, ...[...COLOUR_IDS].reverse().map(c => SNOOKER_SPOTS[c])].find(free);
    if (spot) return { ...spot };
    for (let y = own.y - 0.5; y >= R; y -= 0.5) if (free({ x: own.x, y })) return { x: own.x, y };
    return respotNine(balls, id, own);
}

// 手前の線より下に置く、手球の場所
export function kitchenSpot(balls) {
    return canPlaceCue(balls, SNOOKER_CUE.x, SNOOKER_CUE.y, { kitchen: true }) ? { ...SNOOKER_CUE } : defaultCueSpot(balls);
}

// ファウルの理由の文
export function foulText(foul, variant = 'nine', group = null) {
    if (variant === 'snooker' && foul === 'wrong') return '当ててはいけないボールに先に当たりました';
    if (foul === 'pot') return '落としてはいけないボールが落ちました';
    if (variant === 'eight' && foul === 'wrong') return group ? '自分の組でないボールに先に当たりました' : '8番に先に当たりました';
    switch (foul) {
        case 'miss': return '手球がどのボールにも当たりませんでした';
        case 'wrong': return '最小の番号でないボールに先に当たりました';
        case 'scratch': return '手球がポケットに落ちました';
        default: return '';
    }
}

// 履歴の1行（nameOf: 席から名前を引く関数）
export function shotText(event, nameOf) {
    const who = nameOf(event.seat);
    const potted = event.potted.length ? `${event.potted.join('・')}番を落とした` : 'ボールは落ちなかった';
    if (event.variant === 'snooker') {
        const names = event.potted.length ? `${event.potted.map(snookerName).join('・')}を落とした` : 'ボールは落ちなかった';
        if (event.foul) return `${who}：ファウル（${foulText(event.foul, 'snooker')}）。相手に${event.penalty}点`;
        return event.points ? `${who}：${names}（${event.points}点）` : `${who}：${names}`;
    }
    if (event.variant === 'eight') {
        const parts = [event.foul ? `ファウル（${foulText(event.foul, 'eight', event.group)}）` : null, potted];
        if (event.assigned) parts.push(`組が決まりました：${GROUP_LABELS[event.assigned]}`);
        if (event.respot) parts.push('8番は台に戻しました');
        if (event.outcome === 'loss') parts.push('8番を落としたので負け');
        return `${who}：${parts.filter(Boolean).join('。')}`;
    }
    if (event.foul) return `${who}：ファウル（${foulText(event.foul)}）${event.potted.length ? `。${potted}` : ''}${event.respot ? '。9番は台に戻しました' : ''}`;
    return `${who}：${potted}`;
}

export { TABLE_W };
