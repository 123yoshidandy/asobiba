/**
 * ミニゴルフの進行（1〜4人・9ホール）
 * ボールの物理は physics.js、コースは courses.js。ここでは、順番・打数・スコア・出来事の記録を受け持つ
 * 操作は shot（角度 angle と強さ power）の1つ。受け付けると、その場で物理を最後まで進め、軌道を出来事（shot）に入れる
 * 物理は決定的なので、受け付けた操作を commands に記録すれば、Game.replay で同じゲームを再現できる
 * 1ホールは、全員がカップインする（か、MAX_STROKES 打で打ち切る）まで。順番は、前のホールの打数が少ない人から
 * ボールどうしは当たらない（それぞれが自分のボールを、順番に打つ）
 */

import { createSeed, createRandom } from './random.js';
import { holesOf, normalizeHoles } from './courses.js';
import { compileHole, simulateShot, normalizeAngle, normalizePower } from './physics.js';

export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 4;
export const MAX_STROKES = 8;          // 打数の上限。ここまでに入らなければ打ち切って、8打とする
export const MIN_POWER = 0.03;         // これより弱い打ち方は断る（引き足りない）
export const PENALTY = 1;              // 水たまりで加わる打数
export const MARKS = ['丸', '三角', '四角', '十字'];
export const COLOR_NAMES = ['赤', '青', '黄', '緑'];
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { shot: ['angle', 'power'] };
const MAX_EVENTS = 40;

export default class Game {
    // players: [{ name, isCPU }]（1〜4人）、options: { seed, holes: 9（指定なし）か 18 }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error('1〜4人で遊びます');
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = { seed, ...(normalizeHoles(options.holes) === 18 && { holes: 18 }) };
        this.random = createRandom(seed);
        this.first = Math.floor(this.random() * players.length);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU }));
        const n = players.length;
        this.state = {
            hole: 0,
            order: Array.from({ length: n }, (_, i) => (this.first + i) % n),
            current: this.first,
            balls: [],
            strokes: Array(n).fill(0),
            holed: Array(n).fill(false),
            scores: Array.from({ length: n }, () => []),   // 終えたホールごとの打数
            clock: 0,                                       // 風車の時計（刻み。ホールの頭から、打つたびに進む）
            result: null
        };
        this.resetBalls();
        this.commands = [];
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
    }

    resetBalls() {
        const tee = this.holes[this.state.hole].tee;
        this.state.balls = this.players.map(() => ({ x: tee[0], y: tee[1] }));
    }

    // このゲームで回るホールの並び
    get holes() {
        return holesOf(this.options.holes);
    }

    get holeDef() {
        return this.holes[Math.min(this.state.hole, this.holes.length - 1)];
    }

    get hole() {
        return compileHole(this.holeDef);
    }

    get current() {
        return this.isOver() ? null : this.state.current;
    }

    isOver() {
        return !!this.state.result;
    }

    get winners() {
        return this.state.result ? this.state.result.winners : [];
    }

    actors() {
        return this.isOver() ? [] : [this.state.current];
    }

    total(seat) {
        return this.state.scores[seat].reduce((a, b) => a + b, 0);
    }

    // 今できる操作（打つだけ）
    legalActions() {
        return this.isOver() ? [] : [{ type: 'shot' }];
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false（状態は変えない）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (!Number.isInteger(playerId) || playerId < 0 || playerId >= this.players.length) return this.fail('席が正しくありません');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('操作が正しくありません');
        if (playerId !== this.state.current) return this.fail('あなたの番ではありません');
        return this.shoot(playerId, command);
    }

    shoot(seat, command) {
        if (typeof command.angle !== 'number' || typeof command.power !== 'number' || !Number.isFinite(command.angle) || !Number.isFinite(command.power)) {
            return this.fail('打ち方が正しくありません');
        }
        const angle = normalizeAngle(command.angle);
        const power = normalizePower(command.power);
        if (power < MIN_POWER) return this.fail('もう少し強く引いてください');
        const s = this.state;
        const ball = s.balls[seat];
        const holeIndex = s.hole;
        const clock0 = s.clock;
        const res = simulateShot(this.hole, ball, { angle, power }, clock0);
        // ここから状態を変える
        this.commands.push({ playerId: seat, command: { type: 'shot', angle, power } });
        s.clock = res.clock;
        s.strokes[seat] += 1;
        const from = [ball.x, ball.y];
        let holed = false;
        let penalty = 0;
        if (res.result === 'cup') {
            holed = true;
            s.balls[seat] = { x: res.x, y: res.y };
        } else if (res.result === 'water' || res.result === 'oob') {
            penalty = PENALTY;
            s.strokes[seat] += penalty;                    // ボールは打った場所へ戻す
        } else {
            s.balls[seat] = { x: res.x, y: res.y };
        }
        this.emit({
            type: 'shot', seat, hole: holeIndex, from, angle, power, result: res.result === 'oob' ? 'water' : res.result,
            path: res.path, hits: res.hits, strokes: s.strokes[seat], penalty, clock0, clock: s.clock
        });
        let pickedUp = false;
        if (!holed && s.strokes[seat] >= MAX_STROKES) {
            pickedUp = true;
            s.strokes[seat] = MAX_STROKES;
            this.emit({ type: 'pickup', seat, hole: holeIndex, strokes: MAX_STROKES });
        }
        if (holed || pickedUp) {
            s.holed[seat] = true;
            if (holed) this.emit({ type: 'holed', seat, hole: holeIndex, strokes: s.strokes[seat], par: this.holeDef.par });
        }
        if (s.holed.every(Boolean)) this.finishHole();
        else this.nextShooter(seat);
        return true;
    }

    // 次に打つ人：順番で、まだカップインしていない次の人
    nextShooter(seat) {
        const s = this.state;
        const order = s.order;
        const at = order.indexOf(seat);
        for (let i = 1; i <= order.length; i++) {
            const candidate = order[(at + i) % order.length];
            if (!s.holed[candidate]) {
                s.current = candidate;
                return;
            }
        }
    }

    // 全員が終えた：打数を記録して、次のホールへ（最後なら結果）
    finishHole() {
        const s = this.state;
        const holeIndex = s.hole;
        this.players.forEach((_, seat) => s.scores[seat].push(s.strokes[seat]));
        this.emit({ type: 'holeEnd', hole: holeIndex, strokes: s.strokes.slice() });
        if (holeIndex === this.holes.length - 1) {
            const totals = this.players.map((_, seat) => this.total(seat));
            const best = Math.min(...totals);
            s.result = { winners: totals.flatMap((t, seat) => (t === best ? [seat] : [])), totals };
            this.emit({ type: 'end', winners: s.result.winners, totals });
            return;
        }
        // 次のホール：前のホールの打数が少ない人から（同じなら前の順番のまま）
        const previous = s.order;
        s.order = previous.slice().sort((a, b) => (s.strokes[a] - s.strokes[b]) || (previous.indexOf(a) - previous.indexOf(b)));
        s.hole = holeIndex + 1;
        s.strokes = Array(this.players.length).fill(0);
        s.holed = Array(this.players.length).fill(false);
        s.clock = 0;
        s.current = s.order[0];
        this.resetBalls();
        this.emit({ type: 'hole', hole: s.hole, par: this.holeDef.par });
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

    static replay(players, options, commands) {
        const game = new Game(players, options);
        commands.forEach(({ playerId, command }, index) => {
            if (!game.applyCommand(playerId, command)) {
                throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
            }
        });
        return game;
    }
}

// パーとの差の表記（E は、パーと同じ）
export function diffText(diff) {
    return diff === 0 ? 'E' : diff > 0 ? `+${diff}` : String(diff);
}

// 打数とパーの呼び名
export function strokeName(strokes, par) {
    if (strokes === 1) return 'ホールインワン';
    const d = strokes - par;
    if (d <= -3) return 'アルバトロス';
    if (d === -2) return 'イーグル';
    if (d === -1) return 'バーディ';
    if (d === 0) return 'パー';
    if (d === 1) return 'ボギー';
    if (d === 2) return 'ダブルボギー';
    return `${d}オーバー`;
}

// 履歴・知らせの文
export function eventText(event, nameOf) {
    switch (event.type) {
        case 'shot': {
            const base = `${nameOf(event.seat)}　${event.strokes - event.penalty}打目`;
            if (event.result === 'water') return `${base}　水たまりに入った（1打加えて元の位置から）`;
            return base;
        }
        case 'holed': return `${nameOf(event.seat)}　カップイン（${event.strokes}打・${strokeName(event.strokes, event.par)}）`;
        case 'pickup': return `${nameOf(event.seat)}　${MAX_STROKES}打で打ち切り`;
        case 'hole': return `${event.hole + 1}番ホール（パー${event.par}）`;
        case 'end': return event.winners.length > 1 ? `${event.winners.map(nameOf).join('・')}が同点で1位` : `${nameOf(event.winners[0])}の勝ち`;
        default: return null;
    }
}
