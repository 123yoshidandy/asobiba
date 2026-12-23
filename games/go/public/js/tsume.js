/**
 * 詰碁（小さな死活）を解く処理（DOM に依存しない。画面と、問題を作る scripts/tsume-make.mjs が同じものを使う）
 *
 * 局面の文字（9路の81字）：B 黒・W 白・. 空き、b・w は外側の壁の石（外の広い所につながっていて、取られない）
 * 壁の色が攻め方。壁に囲まれた中の点だけを打つ（中の攻め方の石も、壁につながれば取られない）
 * 'b' の壁は「黒先で白を取る」、'w' の壁は「黒先で生きる」
 *
 * 解き方は、中の点とパスの全部の読み（深さの上限と置換表）
 * - 攻め方の勝ち：守る側の石（いちばん大きい連）の石を1つでも取る
 * - 守る側の勝ち：両者が続けてパスする・上限の深さまで取られない。セキは取られないので、生き
 * - コウ：koSide の側だけは、コウをすぐに取り返せる（コウ材がいくらでもある）とみなす。
 *   どちらの側を koSide にしても答えが同じ問題だけを使う
 */

export const SIZE = 9;
export const BLACK = 1;
export const WHITE = 2;
export const PASS = -1;
export const DEPTH = 19;

const around = (sq) => {
    const r = Math.floor(sq / SIZE);
    const c = sq % SIZE;
    const list = [];
    if (r > 0) list.push(sq - SIZE);
    if (r < SIZE - 1) list.push(sq + SIZE);
    if (c > 0) list.push(sq - 1);
    if (c < SIZE - 1) list.push(sq + 1);
    return list;
};

export class Problem {
    constructor(text) {
        this.cells = [...text];
        this.attacker = this.cells.includes('b') ? BLACK : WHITE;
        this.defender = 3 - this.attacker;
        this.kill = this.attacker === BLACK;
        const wall = this.cells.map(ch => ch === 'b' || ch === 'w');
        // 中の点：守る側の石から、壁を越えずに行ける点
        const stone = this.defender === BLACK ? 'B' : 'W';
        const inside = new Set(this.cells.map((ch, sq) => (ch === stone ? sq : -1)).filter(sq => sq >= 0));
        for (const sq of inside) for (const n of around(sq)) if (!wall[n]) inside.add(n);
        this.points = [...inside].sort((a, b) => a - b);
        const local = new Map(this.points.map((sq, i) => [sq, i]));
        this.near = this.points.map(sq => around(sq).filter(n => local.has(n)).map(n => local.get(n)));
        this.onWall = this.points.map(sq => around(sq).some(n => wall[n]));
        this.start = Uint8Array.from(this.points, sq => ({ B: BLACK, W: WHITE })[this.cells[sq]] ?? 0);
        // 取れば勝ちの石：守る側のいちばん大きい連（同じ大きさが2つ以上あれば、どれも。向きで結果が変わらないように）
        this.target = [];
        let largest = 0;
        const seen = new Set();
        for (let i = 0; i < this.points.length; i++) {
            if (this.start[i] !== this.defender || seen.has(i)) continue;
            const group = this.group(this.start, i).stones;
            group.forEach(s => seen.add(s));
            if (group.length > largest) this.target = [];
            if (group.length >= largest) this.target.push(...group);
            largest = Math.max(largest, group.length);
        }
        this.memo = new Map();
    }

    local(sq) {
        return this.points.indexOf(sq);
    }

    // i を含む連と、呼吸点があるか（free）
    group(board, i) {
        const color = board[i];
        const stones = [i];
        let free = color === this.attacker && this.onWall[i];
        for (let k = 0; k < stones.length; k++) {
            for (const n of this.near[stones[k]]) {
                if (board[n] === 0) free = true;
                else if (board[n] === color) {
                    if (!stones.includes(n)) {
                        stones.push(n);
                        if (color === this.attacker && this.onWall[n]) free = true;
                    }
                }
            }
        }
        return { stones, free };
    }

    // color が i に打つ。打てなければ null。返り値の ko は、次の相手がすぐには打てない点（なければ -1）
    play(board, i, color) {
        if (board[i] !== 0) return null;
        const next = board.slice();
        next[i] = color;
        const captured = [];
        for (const n of this.near[i]) {
            if (next[n] !== 3 - color) continue;
            const { stones, free } = this.group(next, n);
            if (free) continue;
            for (const s of stones) {
                next[s] = 0;
                captured.push(s);
            }
        }
        const own = this.group(next, i);
        if (!own.free) return null;
        let ko = -1;
        if (captured.length === 1 && own.stones.length === 1 && !(color === this.attacker && this.onWall[i])
            && this.near[i].filter(n => next[n] === 0).length === 1) ko = captured[0];
        return { board: next, ko, captured, taken: color === this.attacker && captured.some(s => this.target.includes(s)) };
    }

    // 打てる手（パスを除く）
    moves(board, color, ko, koSide) {
        const list = [];
        for (let i = 0; i < board.length; i++) {
            if (board[i] !== 0 || (i === ko && color !== koSide)) continue;
            const result = this.play(board, i, color);
            if (result) list.push({ i, ...result });
        }
        return list;
    }

    // turn の番の局面から、攻め方が depth 手（両者の手の合計）以内に必ず石を取れるか
    wins(board, turn, ko, passed, koSide, depth = DEPTH) {
        if (depth <= 0) return false;
        const attack = turn === this.attacker;
        // 守る側は、相手のパスのあとにパスすれば終わり
        if (!attack && passed) return false;
        const key = `${String.fromCharCode(...board)}${turn}${koSide}${passed ? 1 : 0},${ko}`;
        let entry = this.memo.get(key);
        if (entry) {
            if (depth >= entry.yes) return true;
            if (depth <= entry.no) return false;
        } else {
            entry = { yes: Infinity, no: 0 };
            this.memo.set(key, entry);
        }
        const other = 3 - turn;
        let result = !attack;
        for (let i = 0; i <= board.length; i++) {
            let value;
            if (i === board.length) {
                // パス
                value = attack && passed ? false : this.wins(board, other, -1, true, koSide, depth - 1);
            } else {
                if (board[i] !== 0 || (i === ko && turn !== koSide)) continue;
                const move = this.play(board, i, turn);
                if (!move) continue;
                value = move.taken || this.wins(move.board, other, move.ko, false, koSide, depth - 1);
            }
            if (value === attack) {
                result = attack;
                break;
            }
        }
        if (result) entry.yes = Math.min(entry.yes, depth);
        else entry.no = Math.max(entry.no, depth);
        return result;
    }

    // ---- 画面と問題作りで使う手順（黒を人が指す） ----

    initial() {
        return { board: this.start, ko: -1, taken: false };
    }

    // 黒が打ったあとの局面 after が、正しい手か（koSide は、黒に不利な側。省くと白）
    holds(after, koSide = WHITE) {
        if (this.kill) return after.taken || this.wins(after.board, WHITE, after.ko, false, koSide);
        return !this.wins(after.board, WHITE, after.ko, false, koSide);
    }

    // 正しい手（黒の番の局面で）
    goodMoves(state) {
        return this.moves(state.board, BLACK, state.ko, -1).filter(move => this.holds(move));
    }

    // 白が r を打っても、黒が手を抜いて結果が変わらないなら、r は相手にしなくてよい
    ignorable(r) {
        if (this.kill) return this.wins(r.board, WHITE, -1, false, WHITE);
        return !r.taken && !this.wins(r.board, WHITE, -1, false, WHITE);
    }

    // 黒が打ったあとの局面で、黒がもう打たなくても決まっているか
    settled(after) {
        if (after.taken) return true;
        return this.moves(after.board, WHITE, after.ko, -1).every(r => this.ignorable(r));
    }

    // 白の応手：黒が受けなければならない手のうち、いちばん長く抵抗する手
    reply(after) {
        let best = null;
        let bestScore = -Infinity;
        for (const r of this.moves(after.board, WHITE, after.ko, -1)) {
            if (this.ignorable(r)) continue;
            const answers = this.goodMoves(r);
            let length = 0;
            if (this.kill) while (length < DEPTH && !this.wins(r.board, BLACK, r.ko, false, WHITE, length)) length++;
            const score = length * 100 - answers.length;
            if (score > bestScore) {
                best = r;
                bestScore = score;
            }
        }
        return best;
    }

    // ヒントと答えの黒の手：すぐ決まる手があればそれを、なければ正しい手の最初の1つ
    solution(state) {
        const good = this.goodMoves(state);
        return good.find(move => this.settled(move)) ?? good[0] ?? null;
    }
}
