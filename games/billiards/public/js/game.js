/**
 * ナインボールの進行（2人）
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
    simulate, unit, clampPower, canPlaceCue, R, TABLE_W, FOOT_SPOT, HEAD_SPOT, BALL_COUNT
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

// 場に残っている最小の番号の的球（なければ null）
export function lowestBall(balls) {
    for (let id = 1; id <= 9; id++) if (!balls[id].out) return id;
    return null;
}

// 9番を戻す場所：フットスポットから、手球の側へ空いている所を探す
export function respotNine(balls) {
    const free = (x, y) => {
        for (let i = 0; i < BALL_COUNT; i++) {
            if (i === 9 || balls[i].out) continue;
            const dx = balls[i].x - x;
            const dy = balls[i].y - y;
            if (dx * dx + dy * dy < (2 * R + 0.05) ** 2) return false;
        }
        return true;
    };
    for (let k = 0; k < 400; k++) {
        const y = FOOT_SPOT.y + k * 0.5;
        if (y <= 254 - R && free(FOOT_SPOT.x, y)) return { x: FOOT_SPOT.x, y };
    }
    for (let k = 1; k < 100; k++) {
        const y = FOOT_SPOT.y - k * 0.5;
        if (y >= R && free(FOOT_SPOT.x, y)) return { x: FOOT_SPOT.x, y };
    }
    return { x: FOOT_SPOT.x, y: FOOT_SPOT.y };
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
        this.options = { seed };
        const random = createRandom(seed);
        this.first = Math.floor(random() * PLAYER_COUNT);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU }));
        this.state = {
            balls: rackBalls(random),
            current: this.first,
            breakShot: true,         // 最初の1打（手球をヘッドストリングより手前に置ける）
            inHand: false,           // ファウルのあと：手球を好きな所に置ける
            winner: null,
            shots: [0, 0],           // 打った数
            fouls: [0, 0],
            potted: [[], []]         // 席ごとに、落としたボール（合法のショットで）
        };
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
        return s.inHand ? 'free' : null;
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
                cue = place === 'kitchen' ? { x: HEAD_SPOT.x, y: HEAD_SPOT.y } : defaultCueSpot(s.balls);
            }
        }
        // ここまでで、受け付けると決まった。状態を変える
        if (cue) {
            s.balls[0] = { id: 0, x: cue.x, y: cue.y, out: false };
        }
        const seat = playerId;
        const shot = { dx: dir.dx, dy: dir.dy, power: clampPower(power), spin };
        const before = s.balls;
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

// ファウルの理由の文
export function foulText(foul) {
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
    if (event.foul) return `${who}：ファウル（${foulText(event.foul)}）${event.potted.length ? `。${potted}` : ''}${event.respot ? '。9番は台に戻しました' : ''}`;
    return `${who}：${potted}`;
}

export { TABLE_W };
