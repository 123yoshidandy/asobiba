/**
 * 囲碁（2人）の進行
 * DOM に依存しないので、ブラウザ・テスト・オンライン対戦のサーバーのどこでも動く
 * 受け付けた操作を commands に記録し、Game.replay で同じゲームを再現できる（ゲームに乱数はない）
 *
 * 日本ルール
 * - 黒の席は options.blackSeat（0か1。既定は席0で、記録に入れない）。黒が先に打つ。置き碁（2子以上）では、黒の石を星に置いてから白が先に打つ（黒は席0のまま）
 *   オンラインの部屋は、対局ごとに黒の席を引き直す。ゲームの中の席は参加者の順。色の順（0：黒）に直すのはビュー（game-view.js）
 * - 取り・自殺手の禁止・コウ（rules.js）
 * - パスはいつでもできる。2人が続けてパスしたら、死に石を決める段階（scoring）に入る
 * - 死に石は、まず局面から見込みで決め（engine.js のプレイアウト。盤から作るシードなので、同じ局面なら同じ結果）、人が連ごとに直す
 *   2人とも確定したら終わり。どちらかが「対局再開」したら、打つ段階に戻る（死に石の指定は消す）
 * - 点＝地＋アゲハマ。白にはコミを足す。投了もできる
 *
 * 操作（applyCommand）
 * - move { sq }・pass：打つ段階の手番の人
 * - mark { sq, dead }：死に石を決める段階。sq の石の連を、死に石にする（dead: true）か戻す
 * - resume：死に石を決める段階から、打つ段階に戻る
 * - confirm：死に石を決める段階で、今の指定でよいと伝える。2人そろったら終わり
 * - resign：投了（打つ段階と死に石を決める段階。手番でなくてもよい）
 *
 * 変わった遊び方（部屋の設定と保存では VARIANTS の名前。options にあるときだけ効く）
 * - 端つながり（options.torus）：上下・左右の端どうしが隣になる（隅も辺もない）。9路・13路だけで、置き石はなし
 * - 一色碁（options.oneColor）：どちらの石も同じ色に見せる。画面の見せ方だけで、ルールと CPU は同じ
 * - 石取り（options.capture：1・3・5）：その数の石を先に取ったら勝ち。9路、置き石・コミなし
 *   2人が続けてパスしたら、死に石を決めずに、取った数の多いほうの勝ち（同じなら引き分け）
 * - 2手ずつ（options.double）：黒の最初の手番（置き碁では白の最初の手番）だけ1子、あとは1手番に2子。石取りとは組み合わせない
 *   手番の途中のパスは、残りを打たずに手番を終える（続けてのパスには数えない）。コウは、次の1子にだけ効く
 * - ファントム碁（options.phantom）：相手の石が見えない。9路・置き石なし。見えない石があって打てない点（石がある・自殺手・コウ）を選ぶと、
 *   審判がわけを知らせ、手番は移らずに打ち直す（記録に残す。分かった石は known、この手番に打てないと分かった点は refused）。
 *   取られた点と数は2人に知らせる。死に石を決める段階からは盤を全部見せるので、対局再開はできない
 *
 * - ペア碁（options.pair）：4人。2人1組で、黒1→白1→黒2→白2 の順に打つ（パスも1回の番）。相談はしない。ほかの変わった遊び方・持ち時間とは組み合わせない
 *   席 0〜3 のうち、偶数と奇数がそれぞれ組（sideOf）。current・agreed・lastMove.seat・result.winner は組（0か1）で持ち、記録の playerId だけが打った人の席
 *   死に石の確定は組ごと。人のいる組は人が確定し、CPU だけの組は CPU が確定する。投了は組の負け
 *
 * 持ち時間（options.clock。clock.js）
 * - 時計が進むのは、打つ段階の手番の人だけ。死に石を決める段階では、どちらの時計も止める
 * - 操作のたびに、かかった時間（ミリ秒）を記録に残す。秒読みは、打つ・パスのたびに数え直す
 * - 時間切れは記録の { type: 'timeout' }（端末からは送れない）。相手の勝ち
 * - 時刻は持たない。手番が始まった時刻（turnStartedAt）は、コントローラーとサーバーが外から入れる
 */

import {
    BLACK, WHITE, EMPTY, SIZES, colorOf, opponent, neighbors, createBoard, tryMove, legalMoves, groupAt, groups,
    scoreJapanese, handicapPoints, MAX_HANDICAP, sqName, COLOR_NAME
} from './rules.js';
import { ownership, boardSeed } from './engine.js';
import { normalizeClock, createClockSides, limitOf, spend } from './clock.js';

export const PLAYERS = 2;
export const PAIR_PLAYERS = 4;   // ペア碁
export const PLAYER_COUNTS = [2, 4];   // 入口のページの人数
const MAX_LOGS = 800;
const MAX_EVENTS = 150;
const DEAD_PLAYOUTS = 400;

export const COMMAND_FIELDS = { move: ['sq'], pass: [], mark: ['sq', 'dead'], resume: [], confirm: [], resign: [] };

export const DEFAULT_OPTIONS = { size: 19, komi: 6.5, handicap: 0 };

// 持ち時間の選び方（タイトル画面とロビー。この順に並べる。名前を '3' のような数字だけにすると、オブジェクトの中で 'none' より前に並んでしまう）。切れ負けと、日本式の秒読み（持ち時間を使い切ったら、1手30秒の秒読みを3回まで）
export const CLOCK_PRESETS = {
    none: { label: 'なし', clock: null },
    '3m': { label: '3分', clock: { main: 180000 } },
    '5m': { label: '5分', clock: { main: 300000 } },
    '10m': { label: '10分', clock: { main: 600000 } },
    '5m+30x3': { label: '5分+30秒×3', clock: { main: 300000, byoyomi: 30000, periods: 3 } },
    '10m+30x3': { label: '10分+30秒×3', clock: { main: 600000, byoyomi: 30000, periods: 3 } }
};
export const clockOption = (key) => (Object.hasOwn(CLOCK_PRESETS, key) ? CLOCK_PRESETS[key].clock : null);

export const CAPTURE_GOALS = [1, 3, 5];
export const CAPTURE_SIZE = 9;
export const TORUS_SIZES = [9, 13];
export const PHANTOM_SIZE = 9;
const REFUSAL = { occupied: '相手の石があります', suicide: '自殺手は打てません', ko: 'コウなので、すぐには取り返せません' };
export const refusalText = (reason) => REFUSAL[reason] ?? 'そこには打てません';
export const VARIANTS = {
    normal: { label: 'ふつう', options: {} },
    onecolor: { label: '一色碁', options: { oneColor: true } },
    capture1: { label: '石取り1子（9路）', options: { capture: 1, size: CAPTURE_SIZE, handicap: 0 } },
    capture3: { label: '石取り3子（9路）', options: { capture: 3, size: CAPTURE_SIZE, handicap: 0 } },
    capture5: { label: '石取り5子（9路）', options: { capture: 5, size: CAPTURE_SIZE, handicap: 0 } },
    double: { label: '2手ずつ', options: { double: true } },
    pair: { label: 'ペア碁（4人）', options: { pair: true } },
    torus: { label: '端つながり（9・13路）', options: { torus: true, handicap: 0 } },
    phantom: { label: 'ファントム碁（9路）', options: { phantom: true, size: PHANTOM_SIZE, handicap: 0 } }
};
export const variantOptions = (key) => (Object.hasOwn(VARIANTS, key) ? VARIANTS[key].options : {});

// オプションを確かめてそろえる（変な値は断る）。持ち時間（clock）は、あるときだけ入れる
export function normalizeOptions(options = {}) {
    const size = options.size ?? DEFAULT_OPTIONS.size;
    if (!SIZES.includes(size)) throw new Error('盤の大きさが正しくありません');
    const handicap = options.handicap ?? 0;
    if (!Number.isInteger(handicap) || handicap < 0 || handicap === 1 || handicap > MAX_HANDICAP[size]) throw new Error('置き石の数が正しくありません');
    const komi = options.komi ?? DEFAULT_OPTIONS.komi;
    if (typeof komi !== 'number' || !Number.isFinite(komi) || Math.abs(komi) > 50 || Math.round(komi * 2) !== komi * 2) throw new Error('コミが正しくありません');
    const clock = normalizeClock(options.clock);
    const capture = options.capture ?? 0;
    if (capture !== 0 && (!CAPTURE_GOALS.includes(capture) || size !== CAPTURE_SIZE || handicap !== 0)) throw new Error('石取りの設定が正しくありません');
    const double = options.double === true;
    if (double && capture) throw new Error('2手ずつと石取りは一緒に選べません');
    const torus = options.torus === true;
    if (torus && !TORUS_SIZES.includes(size)) throw new Error('端つながりは9路と13路だけです');
    if (torus && handicap !== 0) throw new Error('端つながりは置き石なしです');
    const phantom = options.phantom === true;
    if (phantom && (size !== PHANTOM_SIZE || handicap !== 0 || capture || double || torus || options.oneColor === true)) throw new Error('ファントム碁の設定が正しくありません');
    const pair = options.pair === true;
    if (pair && (phantom || torus || capture || double || clock || options.oneColor === true)) throw new Error('ペア碁はほかの遊び方や持ち時間と組み合わせられません');
    const variant = { ...(pair ? { pair: true } : {}), ...(phantom ? { phantom: true } : {}), ...(torus ? { torus: true } : {}), ...(capture ? { capture } : {}), ...(options.oneColor === true ? { oneColor: true } : {}), ...(double ? { double: true } : {}) };
    const black = handicap === 0 && options.blackSeat === 1 ? { blackSeat: 1 } : {};
    return { size, komi: capture ? 0 : komi, handicap, ...variant, ...black, ...(clock ? { clock } : {}) };
}

export default class Game {
    // players: [{ name, isCPU, cpuLevel }]。options: { size, komi, handicap, blackSeat（なければ席0が黒）, clock（なければ時計なし） }
    constructor(players, options = {}) {
        this.options = normalizeOptions(options);
        const count = this.options.pair ? PAIR_PLAYERS : PLAYERS;
        if (players.length !== count) throw new Error(`${count}人で遊びます`);
        if (this.options.pair) this.teamTurns = [0, 0];   // ペア碁：組ごとの、終わった番の数（次に打つ人が決まる）
        this.blackSeat = this.options.blackSeat ?? 0;
        this.clockConfig = this.options.clock ? { ...this.options.clock } : null;
        this.clock = this.clockConfig ? createClockSides(this.clockConfig) : null;
        this.turnStartedAt = null;  // 手番が始まった時刻（コントローラーとサーバーが入れる。記録には入れない）
        this.players = players.map((p, id) => ({ id, name: String(p.name ?? `プレイヤー${id + 1}`), isCPU: !!p.isCPU, cpuLevel: p.cpuLevel ?? null }));
        const { size, handicap } = this.options;
        this.size = size;
        this.board = createBoard(size);
        this.handicapStones = handicapPoints(size, handicap);
        this.handicapStones.forEach(sq => { this.board[sq] = BLACK; });
        this.placed = [0, this.handicapStones.length, 0];   // 色ごとに打った石の数（置き石を含む）
        this.current = this.handicapStones.length ? 1 : this.blackSeat;
        this.ko = -1;
        this.heldKo = -1;                                   // 2手ずつで、手番の途中で取ったコウ（残りを打たなければ相手に効く）
        this.turn = 0;                                      // 終わった手番の数
        this.used = 0;                                      // この手番に打った石の数
        this.recent = [];                                   // 最後に石を打った手番の石
        this.known = [[], []];                              // ファントム碁：席ごとに、打とうとして分かった相手の石の点
        this.refused = [];                                  // ファントム碁：この手番に打てないと分かった点
        this.prisoners = { [BLACK]: 0, [WHITE]: 0 };       // 色ごとの、取った石の数
        this.moveNumber = 0;                                // 手数（パスも1手）
        this.passes = 0;                                    // 続けてのパスの数
        this.phase = 'play';                                // play → scoring → end
        this.dead = [];
        this.agreed = [false, false];
        this.lastMove = null;                               // { seat, sq（パスは -1）, captured }
        this.result = null;                                 // { winner（席。持碁は null）, reason: 'score' | 'resign' | 'timeout', score }
        this.commands = [];
        this.logs = [];
        this.logDropped = 0;     // 上限で前から捨てた行の数
        this.events = [];
        this.eventSeq = 0;
        this.lastError = null;
    }

    isOver() {
        return this.phase === 'end';
    }

    // 席の組（ペア碁でなければ、席そのもの）
    sideOf(seat) {
        return seat % 2;
    }

    // 組 side の人の席
    membersOf(side) {
        return this.players.map(p => p.id).filter(id => this.sideOf(id) === side);
    }

    // 組 side で次に打つ人の席
    upOf(side) {
        return this.options.pair ? side + 2 * (this.teamTurns[side] % 2) : side;
    }

    // 今打つ人の席
    turnSeat() {
        return this.upOf(this.current);
    }

    // 組の名前（棋譜・結果の表示）
    sideName(side) {
        return this.membersOf(side).map(id => this.players[id].name).join('・');
    }

    // 組の石の色（BLACK・WHITE）
    stoneOf(seat) {
        return colorOf(this.sideOf(seat) ^ this.blackSeat);
    }

    get winner() {
        return this.result ? this.result.winner : null;
    }

    actors() {
        if (this.phase === 'play') return [this.turnSeat()];
        if (this.phase !== 'scoring') return [];
        const waiting = [0, 1].filter(side => !this.agreed[side]);
        if (!this.options.pair) return waiting;
        // 人のいる組は人が確かめる（味方の CPU が先に確定しないように）
        return waiting.flatMap(side => {
            const members = this.membersOf(side);
            const humans = members.filter(id => !this.players[id].isCPU);
            return humans.length ? humans : members.slice(0, 1);
        });
    }

    moves(seat = this.current) {
        return legalMoves(this.board, this.size, this.stoneOf(seat), this.ko, this.options.torus);
    }

    // 打てるかどうかと、打てないわけ（'occupied'・'ko'・'suicide'）
    check(sq, seat = this.current) {
        const res = tryMove(this.board, this.size, sq, this.stoneOf(seat), this.ko, this.options.torus);
        return res.ok ? null : res.reason;
    }

    score() {
        return scoreJapanese(this.board, this.size, { dead: this.dead, prisoners: this.prisoners, komi: this.options.komi, torus: this.options.torus });
    }

    // ---- 持ち時間 ----

    // 時計が進んでいる席（打つ段階の手番の人。時計なし・死に石を決める段階・終わったあとは null）
    clockSeat() {
        if (!this.clock || this.phase !== 'play') return null;
        return this.current;
    }

    // 手番を始めてから、時間切れになるまでの時間（時計が進んでいなければ null）
    clockLimit() {
        const seat = this.clockSeat();
        return seat === null ? null : limitOf(this.clockConfig, this.clock[seat]);
    }

    // 手番を始めて elapsed ミリ秒たったら、時間切れか
    isFlagged(elapsed) {
        const limit = this.clockLimit();
        return limit !== null && elapsed >= limit;
    }

    // 時間切れで終える（相手の勝ち）。seat は時計が進んでいる席
    timeout(seat, elapsed) {
        this.lastError = null;
        if (seat !== this.clockSeat()) return this.fail('時間切れにできません');
        const ms = Math.max(0, Math.round(elapsed) || 0);
        if (ms < this.clockLimit()) return this.fail('まだ時間があります');
        const winner = 1 - seat;
        this.actor = seat;
        this.clock[seat] = { main: 0, periods: 0 };
        this.commands.push({ playerId: seat, command: { type: 'timeout' }, ms });
        this.phase = 'end';
        this.result = { winner, reason: 'timeout', score: null };
        this.log(`${this.players[seat].name}：時間切れ。${resultText(this)}`);
        this.pushEvent({ type: 'end', winner, reason: 'timeout' });
        return true;
    }

    // 操作を受け付ける。elapsed：時計が進んでいる席が、この手番にかけた時間（ミリ秒。時計なしなら見ない）
    // 時間を使い切っていたら断る（呼ぶ側が先に timeout で終える）
    applyCommand(playerId, command, elapsed = 0) {
        const seat = this.clockSeat();
        const ms = Math.max(0, Math.round(elapsed) || 0);
        if (seat !== null && ms >= this.clockLimit()) return this.fail('時間切れです');
        const count = this.commands.length;
        const ok = this.applyAction(playerId, command);
        if (ok && this.clock && this.commands.length > count) {
            // 死に石を決める段階の操作は、時計が止まっているので 0 として残す
            this.commands.at(-1).ms = seat === null ? 0 : ms;
            if (seat !== null) this.clock[seat] = spend(this.clockConfig, this.clock[seat], ms).side;
        }
        return ok;
    }

    applyAction(playerId, command) {
        this.lastError = null;
        if (this.isOver()) return this.fail('対局は終わっています');
        if (!Number.isInteger(playerId) || playerId < 0 || playerId >= this.players.length) return this.fail('席が正しくありません');
        const side = this.sideOf(playerId);
        if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return this.fail('操作が正しくありません');
        const { type } = command;
        // actor：記録の行に名前を出す人。断る操作では変えない
        if (type === 'resign') {
            this.actor = playerId;
            this.resign(side);
            return this.record(playerId, { type });
        }
        if (this.phase === 'play') {
            if (playerId !== this.turnSeat()) return this.fail('今はあなたの番ではありません');
            if (type === 'pass') {
                this.actor = playerId;
                this.pass(side);
                return this.record(playerId, { type });
            }
            if (type !== 'move') return this.fail('今は打つ番です');
            const { sq } = command;
            if (!Number.isInteger(sq) || sq < 0 || sq >= this.size * this.size) return this.fail('点が正しくありません');
            const res = tryMove(this.board, this.size, sq, this.stoneOf(side), this.ko, this.options.torus);
            if (this.options.phantom) {
                if (this.board[sq] === this.stoneOf(playerId) || this.known[playerId].includes(sq)) return this.fail('そこには石があります');
                if (this.refused.includes(sq)) return this.fail('そこには打てないと分かっています');
                if (!res.ok) {
                    this.refuse(playerId, sq, res.reason);
                    return this.record(playerId, { type, sq });
                }
            }
            if (!res.ok) return this.fail(res.reason === 'ko' ? 'コウなので、すぐには取り返せません' : res.reason === 'suicide' ? '自殺手は打てません' : 'そこには石があります');
            this.actor = playerId;
            this.play(side, sq, res);
            return this.record(playerId, { type, sq });
        }
        // 死に石を決める段階
        if (type === 'mark') {
            const { sq, dead } = command;
            if (!Number.isInteger(sq) || sq < 0 || sq >= this.size * this.size || this.board[sq] === EMPTY) return this.fail('石を選んでください');
            if (typeof dead !== 'boolean') return this.fail('操作が正しくありません');
            this.mark(sq, dead);
            return this.record(playerId, { type, sq, dead });
        }
        if (type === 'resume') {
            if (this.options.phantom) return this.fail('ファントム碁は、盤を見せたあとは再開できません');
            this.actor = playerId;
            this.resume(side);
            return this.record(playerId, { type });
        }
        if (type === 'confirm') {
            if (this.agreed[side]) return this.fail('もう確定しています');
            this.agreed[side] = true;
            this.pushEvent({ type: 'confirm', seat: side });
            if (this.agreed.every(Boolean)) this.finish();
            return this.record(playerId, { type });
        }
        return this.fail('今は死に石を決めるところです');
    }

    record(playerId, command) {
        this.commands.push({ playerId, command });
        return true;
    }

    // この手番に打てる石の数（2手ずつでは、最初の手番だけ1子）
    quota() {
        return this.options.double && this.turn > 0 ? 2 : 1;
    }

    // ファントム碁：打てなかった。手番は移らない
    refuse(seat, sq, reason) {
        this.refused.push(sq);
        if (reason === 'occupied') this.known[seat].push(sq);
        this.pushEvent({ type: 'bump', seat, sq, reason });
    }

    // ログに出す名前（ペア碁は、操作した人。組 side の人でなければ組の名前）
    actorName(side) {
        if (!this.options.pair) return this.players[side].name;
        return this.sideOf(this.actor) === side ? this.players[this.actor].name : this.sideName(side);
    }

    endTurn(seat) {
        if (this.teamTurns) this.teamTurns[seat]++;
        this.turn++;
        this.refused = [];
        this.used = 0;
        this.current = 1 - seat;
    }

    play(seat, sq, res) {
        const color = this.stoneOf(seat);
        this.board = res.board;
        // 取り上げられた石は、分かっていた石からも外す
        if (res.captured.length) this.known = this.known.map(list => list.filter(p => res.board[p] !== EMPTY));
        const goesOn = this.used + 1 < this.quota();
        this.recent = this.used > 0 ? [...this.recent, sq] : [sq];
        // コウは相手の手を止める決まりなので、自分の2子目には効かせない
        this.ko = goesOn ? -1 : res.ko;
        this.heldKo = goesOn ? res.ko : -1;
        this.prisoners[color] += res.captured.length;
        this.placed[color]++;
        this.moveNumber++;
        this.passes = 0;
        this.lastMove = { seat, sq, captured: [...res.captured] };
        if (goesOn) this.used++;
        else this.endTurn(seat);
        // 記録の行は2人とも読めるので、ファントム碁では点の名前を書かない
        this.log(`${this.moveNumber}. ${this.actorName(seat)}：${this.options.phantom ? '打った' : sqName(sq, this.size)}${res.captured.length ? `（${res.captured.length}子を取る）` : ''}`);
        this.pushEvent({ type: 'move', seat, sq, captured: [...res.captured], ...(this.options.pair ? { name: this.actorName(seat) } : {}) });
        if (this.options.capture && this.prisoners[color] >= this.options.capture) this.endWithoutScore(seat, 'capture');
    }

    pass(seat) {
        this.moveNumber++;
        const midTurn = this.used > 0;
        this.passes = midTurn ? 0 : this.passes + 1;
        this.ko = midTurn ? this.heldKo : -1;
        this.heldKo = -1;
        if (!midTurn) this.recent = [];
        this.lastMove = { seat, sq: -1, captured: [] };
        this.endTurn(seat);
        this.log(`${this.moveNumber}. ${this.actorName(seat)}：パス`);
        this.pushEvent({ type: 'pass', seat, ...(this.options.pair ? { name: this.actorName(seat) } : {}) });
        if (this.passes < 2) return;
        if (!this.options.capture) return this.enterScoring();
        const diff = this.prisoners[BLACK] - this.prisoners[WHITE];
        this.endWithoutScore(diff === 0 ? null : diff > 0 ? this.blackSeat : 1 - this.blackSeat, 'passes');
    }

    // 石取りの終わり（地は数えない）
    endWithoutScore(winner, reason) {
        this.phase = 'end';
        this.result = { winner, reason, score: null };
        this.log(`終わり：${resultText(this)}`);
        this.pushEvent({ type: 'end', winner, reason });
    }

    enterScoring() {
        this.phase = 'scoring';
        this.agreed = [false, false];
        this.dead = estimateDead(this.board, this.size, this.options.komi, this.options.torus);
        this.log('終局。死に石を確かめます');
        this.pushEvent({ type: 'scoring', dead: [...this.dead] });
    }

    // sq の石の連を、まとめて死に石にする（戻す）。指定を変えたら、確定はやり直し
    mark(sq, dead) {
        const stones = groupAt(this.board, this.size, sq, this.options.torus).stones;
        const set = new Set(this.dead);
        stones.forEach(s => (dead ? set.add(s) : set.delete(s)));
        this.dead = [...set].sort((a, b) => a - b);
        this.agreed = [false, false];
        this.pushEvent({ type: 'mark', sq, dead, stones });
    }

    resume(seat) {
        this.phase = 'play';
        this.passes = 0;
        this.dead = [];
        this.agreed = [false, false];
        this.log(`${this.actorName(seat)}：対局再開`);
        this.pushEvent({ type: 'resume', seat });
    }

    finish() {
        const score = this.score();
        const winner = score.winner === BLACK ? this.blackSeat : score.winner === WHITE ? 1 - this.blackSeat : null;
        this.phase = 'end';
        this.result = { winner, reason: 'score', score: { black: score.black, white: score.white, diff: score.diff } };
        this.log(`終わり：黒${score.black.total}・白${score.white.total}。${resultText(this)}`);
        this.pushEvent({ type: 'end', winner, reason: 'score' });
    }

    resign(seat) {
        const winner = 1 - seat;
        this.phase = 'end';
        this.result = { winner, reason: 'resign', score: null };
        this.log(`${this.actorName(seat)}：投了。${resultText(this)}`);
        this.pushEvent({ type: 'end', winner, reason: 'resign' });
    }

    // ---- 記録 ----

    // これまでに記録した行の数（前を捨てても減らない。オンラインで新しい行だけを送る番号）
    get logTotal() {
        return this.logDropped + this.logs.length;
    }

    log(text) {
        this.logs.push(text);
        if (this.logs.length > MAX_LOGS) this.logDropped += this.logs.splice(0, this.logs.length - MAX_LOGS).length;
    }

    pushEvent(event) {
        this.events.push({ ...event, seq: ++this.eventSeq });
        if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU, cpuLevel: p.cpuLevel })),
            options: { ...this.options },
            commands: structuredClone(this.commands)
        };
    }

    // 記録から再現する。ms（かかった時間）のない古い記録は 0 として読む
    static replay(players, options, commands) {
        const game = new Game(players, options);
        commands.forEach(({ playerId, command, ms = 0 }, index) => {
            const ok = command?.type === 'timeout' ? game.timeout(playerId, ms) : game.applyCommand(playerId, command, ms);
            if (!ok) throw new Error(`操作 ${index} を再現できませんでした: ${game.lastError}`);
        });
        return game;
    }
}

/**
 * 死に石の見込み：プレイアウトで点ごとの持ち主を数え、連の石が平均して相手のものになる連を死に石とする
 * ただし、眼（縦横がすべて同じ色の石の空き）を2つ以上持つ連は生きとする（乱数のプレイアウトは、生きた石も取られることがあるため）
 * 盤から作るシードを使うので、同じ局面なら同じ結果になる（記録の再現がずれない）
 */
export function estimateDead(board, size, komi = 0, torus = false) {
    const own = ownership(board, size, { komi, playouts: DEAD_PLAYOUTS, seed: boardSeed(board, size), torus });
    const nbrs = neighbors(size, torus);
    const isEye = (sq, color) => board[sq] === EMPTY && nbrs[sq].every(n => board[n] === color);
    const dead = [];
    for (const group of groups(board, size, torus)) {
        const sign = group.color === BLACK ? 1 : -1;
        const avg = group.stones.reduce((s, sq) => s + own[sq] * sign, 0) / group.stones.length;
        if (avg >= 0) continue;
        const eyes = [...group.liberties].filter(sq => isEye(sq, group.color));
        if (eyes.length >= 2) continue;
        dead.push(...group.stones);
    }
    return dead.sort((a, b) => a - b);
}

// 「黒の3目半勝ち」「白の中押し勝ち」「白の時間切れ勝ち」「持碁」
// game は Game か、画面のビューの { result }（ビューの勝った席は色の順）
export function resultText(game) {
    const r = game.result;
    if (!r) return '';
    if (r.winner === null) return r.reason === 'passes' ? '引き分け' : '持碁';
    const color = COLOR_NAME[game.stoneOf ? game.stoneOf(r.winner) : colorOf(r.winner)];
    if (r.reason === 'resign') return `${color}の中押し勝ち`;
    if (r.reason === 'timeout') return `${color}の時間切れ勝ち`;
    if (r.reason === 'capture') return `${color}の石取り勝ち`;
    if (r.reason === 'passes') return `${color}の勝ち（取った数の差）`;
    return `${color}の${marginText(Math.abs(r.score.diff))}勝ち`;
}

export function marginText(margin) {
    const whole = Math.floor(margin);
    const half = margin - whole >= 0.5;
    if (whole === 0 && half) return '半目';
    return `${whole}目${half ? '半' : ''}`;
}

export { BLACK, WHITE, opponent };
