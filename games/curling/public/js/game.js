/**
 * カーリングの進行（2人）
 * 物理は physics.js。ここでは、席・エンド・ハンマー・得点、操作の受け付けと記録、出来事の記録を受け持つ
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる
 *   - 石の動きは決定的な物理（乱数なし）なので、同じ操作の列からは必ず同じ結果になる。シードは、最初の先攻と CPU の揺れだけに使う
 *   - 簡略版：1チーム4個・4エンド（同点なら、得点が出るまで延長。最大6エンドで引き分け）
 *   - 先攻と後攻は交互に1個ずつ投げる。後攻の最後の1投がハンマー。次のエンドは、得点した側が先に投げる（得点しなかった側がハンマー）。
 *     得点が出なかった（ブランク）ときは、同じ順のまま（ミックスダブルスは入れ替わる）
 *   - フリーガードゾーンなどの細かいルールは省く
 */
import { createSeed, createRandom } from './random.js';
import {
    normalizeShot, runThrow, scoreEnd, placedStones, applyProtect, STONES_PER_TEAM, DOUBLES_THROWS, PROTECTED_THROWS
} from './physics.js';

export const PLAYER_COUNT = 2;
export const ENDS = 4;       // 決まったエンド数
export const MAX_ENDS = 6;   // 同点のときの延長を含めた上限（それでも同点なら引き分け）
// 操作の種類ごとに、記録する項目
export const COMMAND_FIELDS = { throw: ['aim', 'power', 'curl', 'sweeps'], setup: ['power'] };
export const MODES = ['standard', 'doubles']; // doubles：ミックスダブルス（置き石とパワープレー）
export const normalizeMode = (mode) => (MODES.includes(mode) ? mode : 'standard');
export const POWER_PLAYS = ['none', 'left', 'right'];
const MAX_EVENTS = 60;

const copyStones = (stones) => stones.map(s => ({ id: s.id, seat: s.seat, x: s.x, y: s.y }));

export default class Game {
    // players: [{ name, isCPU }]（2人）、options: { seed, mode }（mode がなければ、ふつう）
    constructor(players, options = {}) {
        if (players.length !== PLAYER_COUNT) throw new Error('2人で遊びます');
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.mode = normalizeMode(options.mode);
        // ふつうの記録の形は、前のまま
        this.options = this.mode === 'standard' ? { seed } : { seed, mode: this.mode };
        const random = createRandom(seed);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU }));
        this.state = {
            end: 0,                       // 今のエンド（0 から）
            first: random() < 0.5 ? 0 : 1, // 今のエンドで先に投げる席（もう一方がハンマー）
            thrown: [0, 0],               // 今のエンドで投げた数
            stones: [],                   // 今のエンドの、シートに残っている石 { id, seat, x, y }
            nextId: 1,
            scores: [],                   // エンドごとの得点 [席0, 席1]
            totals: [0, 0],
            result: null                  // { winners, totals }
        };
        this.commands = [];
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
        if (this.mode === 'doubles') {
            this.state.powerPlays = [true, true]; // パワープレーが残っているか（1試合に1回）
            this.state.choosing = false;          // 後攻が、置き石の形を選んでいる
            this.startEnd();
        }
    }

    get choosing() {
        return Boolean(this.state.choosing);
    }

    get throwsPerTeam() {
        return this.mode === 'doubles' ? DOUBLES_THROWS : STONES_PER_TEAM;
    }

    // エンドの初め（ミックスダブルス）：後攻にパワープレーが残っていれば選んでもらい、なければすぐに石を置く
    startEnd() {
        const s = this.state;
        if (s.end < ENDS && s.powerPlays[this.hammer]) s.choosing = true;
        else this.place('none');
    }

    place(power) {
        const s = this.state;
        s.choosing = false;
        s.stones = placedStones(this.hammer, power, s.nextId);
        s.nextId += s.stones.length;
    }

    get end() {
        return this.state.end;
    }

    get first() {
        return this.state.first;
    }

    // ハンマー（今のエンドの最後に投げる席）
    get hammer() {
        return 1 - this.state.first;
    }

    // 投げる席（終わっていれば null）
    get current() {
        if (this.isOver()) return null;
        if (this.choosing) return this.hammer;
        const n = this.state.thrown[0] + this.state.thrown[1];
        return n % 2 === 0 ? this.state.first : 1 - this.state.first;
    }

    // 今のエンドで、席があと何個投げられるか
    stonesLeft(seat) {
        return this.throwsPerTeam - this.state.thrown[seat];
    }

    isOver() {
        return !!this.state.result;
    }

    // 勝った席（引き分け・まだなら null）
    get winner() {
        const r = this.state.result;
        return r && r.winners.length === 1 ? r.winners[0] : null;
    }

    // 今、操作できる席
    actors() {
        return this.isOver() ? [] : [this.current];
    }

    // 投げられる手の代表（CPU が選べないときの予備）
    legalActions() {
        if (this.isOver()) return [];
        if (this.choosing) return [{ type: 'setup', power: 'none' }];
        return [{ type: 'throw', aim: 0, power: 0.5, curl: 'in', sweeps: [] }];
    }

    // playerId のプレイヤーの操作を受け付ける。受け付けたら true、できなければ lastError に理由を入れて false（状態は変えない）
    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('ゲームは終わっています');
        if (playerId !== 0 && playerId !== 1) return this.fail('席が正しくありません');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('操作が正しくありません');
        if (playerId !== this.current) return this.fail('あなたの番ではありません');
        if ((command.type === 'setup') !== this.choosing) return this.fail('今はその操作はできません');
        if (command.type === 'setup') return this.setup(playerId, command.power);
        const { shot, error } = normalizeShot(command);
        if (error) return this.fail(error);

        // ここまでで断る判定は終わり。以降で状態を変える
        const s = this.state;
        const id = s.nextId;
        const before = copyStones(s.stones);
        let result = runThrow(s.stones, shot, playerId, id);
        if (this.mode === 'doubles' && s.thrown[0] + s.thrown[1] < PROTECTED_THROWS) result = applyProtect(before, result, playerId, id);
        s.stones = result.stones.sort((a, b) => a.id - b.id);
        s.nextId++;
        s.thrown[playerId]++;
        this.commands.push({ playerId, command: { type: 'throw', ...shot } });
        this.emit({
            type: 'throw', seat: playerId, id, end: s.end, shot,
            before, after: copyStones(s.stones), outs: result.outs
        });
        if (s.thrown[0] + s.thrown[1] >= this.throwsPerTeam * 2) this.finishEnd();
        return true;
    }

    setup(seat, power) {
        if (!POWER_PLAYS.includes(power)) return this.fail('置き石の形が正しくありません');
        if (power !== 'none') this.state.powerPlays[seat] = false;
        this.commands.push({ playerId: seat, command: { type: 'setup', power } });
        this.place(power);
        this.emit({ type: 'setup', seat, power, end: this.state.end });
        return true;
    }

    // エンドが終わった：得点を数え、次のエンドへ進むか、ゲームを終える
    finishEnd() {
        const s = this.state;
        const score = scoreEnd(s.stones);
        const points = [0, 0];
        if (score.seat !== null) points[score.seat] = score.points;
        s.scores.push(points);
        s.totals = [s.totals[0] + points[0], s.totals[1] + points[1]];
        this.emit({
            type: 'end', end: s.end, seat: score.seat, points: score.points,
            stones: copyStones(s.stones), totals: [...s.totals], hammer: 1 - s.first
        });
        const played = s.end + 1;
        const decided = played >= ENDS && s.totals[0] !== s.totals[1];
        if (decided || played >= MAX_ENDS) {
            const winners = s.totals[0] === s.totals[1] ? [0, 1] : [s.totals[0] > s.totals[1] ? 0 : 1];
            s.result = { winners, totals: [...s.totals] };
            this.emit({ type: 'over', winners, totals: [...s.totals] });
            return;
        }
        if (score.seat !== null) s.first = score.seat; // 得点した側が先に投げる（ブランクは同じ順）
        else if (this.mode === 'doubles') s.first = 1 - s.first; // ミックスダブルスのブランクは、先攻だった側がハンマーになる
        s.end++;
        s.thrown = [0, 0];
        s.stones = [];
        if (this.mode === 'doubles') this.startEnd();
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

// 履歴の1行の文（画面で使う）。players は名前の配列
export function eventText(event, names) {
    const name = (seat) => names[seat] ?? `席${seat + 1}`;
    if (event.type === 'setup') {
        return event.power === 'none' ? '' : `${name(event.seat)}がパワープレー（${event.power === 'left' ? '左' : '右'}）`;
    }
    if (event.type === 'throw') {
        const gone = event.outs.filter(o => o.id !== event.id).length;
        const own = event.outs.find(o => o.id === event.id);
        if (own) return `${name(event.seat)}の投げ：${outText(own.reason)}`;
        return gone > 0 ? `${name(event.seat)}の投げ：石をはじき出した（${gone}個）` : `${name(event.seat)}の投げ`;
    }
    if (event.type === 'end') {
        return event.seat === null
            ? `第${event.end + 1}エンド：得点なし`
            : `第${event.end + 1}エンド：${name(event.seat)}が${event.points}点`;
    }
    return '';
}

// 石が除外された理由の文
export function outText(reason) {
    switch (reason) {
        case 'hog': return 'ホッグラインに届かず除外';
        case 'back': return 'バックラインを越えて除外';
        case 'side': return 'サイドラインに触れて除外';
        case 'protect': return '最初の3投では石を外へ出せないので、元に戻します';
        default: return '除外';
    }
}

// 投げられない理由の文（画面で使う）
export function throwMessage(game, seat) {
    if (game.isOver()) return 'ゲームは終わっています';
    return seat === game.current ? '' : 'あなたの番ではありません';
}
