/**
 * ヘックメックのゲームの進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（サイコロの目はシードから決まる）
 *
 * ルール
 * - 2〜6人。場に 21〜36 のタイルを16枚並べる。タイルの点は、21〜24 が1点、25〜28 が2点、29〜32 が3点、33〜36 が4点
 * - 番の人は、サイコロ8個を振り、出た目から1種類を選んで、その目のサイコロを全部取り置く。同じ目は、その番に2度選べない
 * - 目は 1〜5 と星（星は5点。タイルを取るには、星を1個以上取り置いていること）
 * - 取り置いたあと、残りのサイコロを振り直すか、止めてタイルを取る
 * - 止めるとき：取り置いた合計以下でいちばん大きい場のタイルを取る。合計が、ほかの人のいちばん上のタイルとちょうど同じなら、奪える
 * - 失敗：振った目に選べる目がない、または、サイコロを使い切ってもタイルに届かない（星がない）
 *   自分のいちばん上のタイルを場に返し、場のいちばん大きいタイルを裏返す（返したタイルがいちばん大きいときは、裏返さない）。
 *   タイルを持っていない人の失敗でも、場のいちばん大きいタイルを裏返す
 * - 場のタイルがなくなったら終わり。点の合計がいちばん多い人の勝ち（同じなら、いちばん大きい数のタイルを持つ人）
 *
 * 目の番号は 1〜6（6 が星）
 */

import { createSeed, createRandom } from './random.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;
export const DICE = 8;
export const STAR = 6;
export const FACES = [1, 2, 3, 4, 5, 6];
export const TILES = Array.from({ length: 16 }, (_, i) => 21 + i);
// オンライン対戦の持ち時間（ミリ秒。1回の操作ごと）
export const TURN_MS = 30000;
const MAX_LOGS = 300;

export const faceValue = (face) => Math.min(face, 5);
export const faceLabel = (face) => (face === STAR ? '星' : String(face));
export const tilePoints = (tile) => Math.floor((tile - 21) / 4) + 1;
export const sumOf = (faces) => faces.reduce((sum, f) => sum + faceValue(f), 0);
export const pointsOf = (stack) => stack.reduce((sum, t) => sum + tilePoints(t), 0);

export const COMMAND_FIELDS = { roll: ['at'], keep: ['face', 'at'], take: ['at'], steal: ['from', 'at'], timeout: ['seats', 'at'] };
export const PLAYER_COMMANDS = ['roll', 'keep', 'take', 'steal'];

export default class Game {
    // players: [{ name, isCPU }]、options: { seed, turnMs, startAt, cpuLevel }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error(`人数は${MIN_PLAYERS}〜${MAX_PLAYERS}人です`);
        const seed = (options.seed ?? createSeed()) >>> 0;
        this.options = {
            seed,
            turnMs: Number.isFinite(options.turnMs) && options.turnMs > 0 ? Math.floor(options.turnMs) : null,
            startAt: Number.isFinite(options.startAt) ? options.startAt : null
        };
        if (options.cpuLevel !== undefined) this.options.cpuLevel = options.cpuLevel;
        this.random = createRandom(seed);
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, stack: [] }));
        this.center = [...TILES];   // 表のタイル
        this.removed = [];          // 裏返したタイル
        this.turn = Math.floor(this.random() * this.players.length);
        this.phase = 'roll';        // roll：振るか止めるか / pick：目を選ぶ / end：終わり
        this.rolled = [];
        this.kept = [];
        this.last = null;           // 直前に終わった番：{ seq, seat, kind: 'take'|'steal'|'bust', tile, from, returned, flipped, kept, rolled, total }
        this.seq = 0;
        this.turns = 0;
        this.winners = [];
        this.clock = this.options.startAt;
        this.deadline = null;
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;
        this.lastError = null;
        this.log(`${this.players[this.turn].name}から始めます`);
        this.arm();
    }

    isOver() {
        return this.phase === 'end';
    }

    // ---- 今の番の様子 ----

    total() { return sumOf(this.kept); }
    hasStar() { return this.kept.includes(STAR); }
    diceLeft() { return DICE - this.kept.length; }

    // 振った目のうち、選べる目（まだ取り置いていない目）
    pickable() {
        if (this.phase !== 'pick') return [];
        return FACES.filter(f => this.rolled.includes(f) && !this.kept.includes(f));
    }

    // 止めて場から取れるタイル（合計以下でいちばん大きいもの）。なければ null
    takable() {
        if (this.phase !== 'roll' || !this.hasStar()) return null;
        const total = this.total();
        const under = this.center.filter(t => t <= total);
        return under.length ? Math.max(...under) : null;
    }

    // 奪える相手の席の一覧（いちばん上のタイルが、合計とちょうど同じ）
    stealable() {
        if (this.phase !== 'roll' || !this.hasStar()) return [];
        const total = this.total();
        return this.players.filter(p => p.id !== this.turn && p.stack.at(-1) === total).map(p => p.id);
    }

    actors() {
        return this.phase === 'end' ? [] : [this.turn];
    }

    waitingHumans() {
        return this.actors().filter(id => !this.players[id].isCPU);
    }

    // ---- 操作 ----

    applyCommand(playerId, command) {
        this.lastError = null;
        if (this.phase === 'end') return this.fail('ゲームは終わっています');
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('今はその操作はできません');
        if (command.type === 'timeout' ? playerId !== null : !this.players[playerId]) return this.fail('参加していません');
        if (command.type !== 'timeout' && playerId !== this.turn) return this.fail('あなたの番ではありません');
        const recorded = { type: command.type };
        COMMAND_FIELDS[command.type].forEach(key => { recorded[key] = Array.isArray(command[key]) ? [...command[key]] : command[key] ?? null; });
        if (!Number.isFinite(recorded.at)) recorded.at = null;
        const before = this.clock;
        this.clock = recorded.at;
        if (!this[`do${command.type[0].toUpperCase()}${command.type.slice(1)}`](recorded)) {
            this.clock = before;
            return false;
        }
        this.commands.push({ playerId, command: recorded });
        return true;
    }

    doRoll() {
        if (this.phase !== 'roll' || this.diceLeft() === 0) return this.fail('今は振れません');
        this.rolled = Array.from({ length: this.diceLeft() }, () => 1 + Math.floor(this.random() * 6)).sort((a, b) => a - b);
        this.phase = 'pick';
        if (this.pickable().length === 0) this.bust();
        else this.arm();
        return true;
    }

    doKeep({ face }) {
        if (this.phase !== 'pick') return this.fail('今は選べません');
        if (!this.pickable().includes(face)) return this.fail('その目は選べません');
        this.kept.push(...this.rolled.filter(f => f === face));
        this.rolled = [];
        this.phase = 'roll';
        if (this.diceLeft() === 0 && this.takable() === null && this.stealable().length === 0) this.bust();
        else this.arm();
        return true;
    }

    doTake() {
        const tile = this.takable();
        if (tile === null) return this.fail('取れるタイルがありません');
        const p = this.players[this.turn];
        this.center = this.center.filter(t => t !== tile);
        p.stack.push(tile);
        this.log(`${p.name}：合計 ${this.total()} で ${tile} のタイルを取る`);
        this.endTurn({ kind: 'take', tile });
        return true;
    }

    doSteal({ from }) {
        if (!this.stealable().includes(from)) return this.fail('奪えるタイルがありません');
        const p = this.players[this.turn];
        const tile = this.players[from].stack.pop();
        p.stack.push(tile);
        this.log(`${p.name}：${this.players[from].name}の ${tile} のタイルを奪う`);
        this.endTurn({ kind: 'steal', tile, from });
        return true;
    }

    // 時間切れ：止められるなら止め、そうでなければ、振るか、点のいちばん多い目を選ぶ
    doTimeout({ seats }) {
        if (!Array.isArray(seats) || seats.length !== 1 || seats[0] !== this.turn) return this.fail('操作を待っている人ではありません');
        const command = this.autoCommand();
        return this[`do${command.type[0].toUpperCase()}${command.type.slice(1)}`](command);
    }

    autoCommand() {
        if (this.phase === 'pick') {
            const gain = (f) => this.rolled.filter(x => x === f).length * faceValue(f);
            return { type: 'keep', face: [...this.pickable()].sort((a, b) => gain(b) - gain(a) || b - a)[0] };
        }
        if (this.takable() !== null) return { type: 'take' };
        const from = this.stealable()[0];
        return from === undefined ? { type: 'roll' } : { type: 'steal', from };
    }

    bust() {
        const p = this.players[this.turn];
        const returned = p.stack.pop() ?? null;
        if (returned !== null) this.center = [...this.center, returned].sort((a, b) => a - b);
        const top = this.center.length ? Math.max(...this.center) : null;
        let flipped = null;
        if (top !== null && top !== returned) {
            flipped = top;
            this.center = this.center.filter(t => t !== top);
            this.removed.push(top);
        }
        this.log(`${p.name}：失敗${returned === null ? '' : `（${returned} を返す）`}${flipped === null ? '' : `。${flipped} は裏返る`}`);
        this.endTurn({ kind: 'bust', returned, flipped });
    }

    endTurn(result) {
        this.last = {
            seq: ++this.seq, seat: this.turn, tile: null, from: null, returned: null, flipped: null, ...result,
            kept: [...this.kept], rolled: [...this.rolled], total: this.total()
        };
        this.kept = [];
        this.rolled = [];
        this.turns++;
        if (this.center.length === 0) return this.finish();
        this.turn = (this.turn + 1) % this.players.length;
        this.phase = 'roll';
        this.arm();
        return undefined;
    }

    finish() {
        const score = (p) => pointsOf(p.stack) * 100 + Math.max(0, ...p.stack);
        const best = Math.max(...this.players.map(score));
        this.winners = this.players.filter(p => score(p) === best).map(p => p.id);
        this.phase = 'end';
        this.deadline = null;
        this.log(`ゲーム終了：${this.winners.map(id => this.players[id].name).join('・')}が ${pointsOf(this.players[this.winners[0]].stack)} 点${this.winners.length > 1 ? 'で引き分け' : 'で勝ち'}`);
    }

    arm() {
        const ms = this.options.turnMs;
        this.deadline = this.phase !== 'end' && ms && this.clock !== null && this.clock !== undefined ? this.clock + ms : null;
    }

    // ---- 道具 ----

    get logTotal() {
        return this.logDropped + this.logs.length;
    }

    log(text) {
        this.logs.push(text);
        if (this.logs.length > MAX_LOGS) this.logDropped += this.logs.splice(0, this.logs.length - MAX_LOGS).length;
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
            options: { ...this.options },
            commands: structuredClone(this.commands)
        };
    }

    static replay(players, options, commands) {
        const game = new Game(players, options);
        commands.forEach(({ playerId, command }, index) => {
            if (!game.applyCommand(playerId, command)) throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
        });
        return game;
    }
}
