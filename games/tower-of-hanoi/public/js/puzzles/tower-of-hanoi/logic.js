/**
 * ハノイの塔のロジック。DOM に触れない（サーバーとテストでもそのまま動く）
 *
 * 杭：3本（ふつうのハノイの塔）か、4本（Reve's puzzle）。円盤は小さい順に 1〜n（n が最大）。左の杭（0）に、大きい順に積んで始める
 * 問題：{ pegs: 3 | 4, discs: 1〜10 }（最少手数は、盤から求める。答えは入れない）
 * 状態：{ moves: [[from, to] …] }（これまでの手。杭の中身は、問題に手を順に当てて求める＝状態と盤が食い違わない）
 * 入力：{ from, to }（from の杭のいちばん上の円盤を、to の杭へ移す）
 *
 * 手：1回に1枚、杭のいちばん上の円盤を、別の杭の上へ。小さい円盤の上に、大きい円盤は置けない
 * 盤の種類（シードで決まる。variantSeed）：「4本」はどの難しさも4本杭。「となり」は問題に adjacent: true で、となりの杭へだけ移せる
 *   （3本杭の「となり」の最少手数は 3^n − 1。どちらも、下の距離の表で求める）
 *
 * 「磁石」は問題に magnetic: true。円盤は表裏（赤・青）があり、動かすたびに裏返る。左の杭は赤、右の杭は青の面を上にしないと置けない。
 *   中の杭は色がなく、空なら、どちらの面でも置ける。円盤の上には、上の面の色が同じ円盤だけ置ける（磁石なので、合わさる面が同じ色だと反発する）。
 *   盤の積み（stacks）には、面の列 faces（faces[円盤]：0 赤 / 1 青）を付ける
 *
 * 勝ち：全部の円盤が、いちばん右の杭に移る。解は何通りもある（4本杭は特に多い）ので、答えの一意性は求めない
 *
 * 最少手数とヒント：盤の局面は、円盤ごとの杭の番号を P 進数にした整数（円盤 1 が最下位の桁）で表せる（P^n 通り。4本・10枚で約105万）。
 * 目標の局面から、幅優先で全局面までの手数を1回だけ求めて覚え（距離の表）、「今の局面から目標までの最少手数」と
 * 「その手数が1つ減る手（ヒント）」をそこから引く。手は戻せるので、目標からの距離は、目標までの距離と同じ。まちがえた局面からでも、最短で解ける
 */

export const MAX_DISCS = 10;
// 杭の呼び名（左から数える。3本は 左・中・右、4本は 左・中左・中右・右）
const PEG_NAMES = { 3: ['左', '中', '右'], 4: ['左', '中左', '中右', '右'] };
export const pegName = (puzzle, peg) => PEG_NAMES[puzzle.pegs]?.[peg] ?? String(peg + 1);

// 難しさごとの、杭の数と円盤の数の範囲（シードが円盤の数を決める。ステージのシード 0, 1, … は、小さい方から順に 1 枚ずつ増える）
export const PLAN = {
    easy: { pegs: 3, min: 3, max: 5 },
    normal: { pegs: 3, min: 6, max: 10 },
    hard: { pegs: 4, min: 5, max: 10 }
};

export const VARIANT_PLAN = {
    standard: PLAN,
    four: {
        easy: { pegs: 4, min: 3, max: 5 },
        normal: { pegs: 4, min: 6, max: 10 },
        hard: { pegs: 4, min: 5, max: 10 }
    },
    // となりだけ・磁石は手数が急に増えるので、円盤は少なめ
    magnetic: {
        easy: { pegs: 3, min: 2, max: 3 },
        normal: { pegs: 3, min: 4, max: 5 },
        hard: { pegs: 4, min: 4, max: 7 }
    },
    adjacent: {
        easy: { pegs: 3, min: 2, max: 3 },
        normal: { pegs: 3, min: 4, max: 5 },
        hard: { pegs: 4, min: 4, max: 7 }
    }
};
export const planOf = (variant, difficulty) => {
    const plans = VARIANT_PLAN[variant] ?? PLAN;
    return plans[difficulty] ?? plans.normal;
};

// 盤の種類はシードの置き場で分ける。ふだんの乱数のシード（2^32 未満）はふつうの盤
const VARIANT_BASE = { four: 2 ** 40, adjacent: 2 ** 41, magnetic: 2 ** 42 };
export const variantSeed = (variant, seed) => (VARIANT_BASE[variant] ?? 0) + (seed >>> 0);
export const variantOfSeed = (seed) => (Number(seed) >= VARIANT_BASE.magnetic ? 'magnetic' : Number(seed) >= VARIANT_BASE.adjacent ? 'adjacent' : Number(seed) >= VARIANT_BASE.four ? 'four' : 'standard');

export function generate(seed, difficulty) {
    const variant = variantOfSeed(seed);
    const plan = planOf(variant, difficulty);
    const span = plan.max - plan.min + 1;
    const whole = Number.isFinite(seed) ? Math.abs(Math.trunc(seed)) : 0;
    const value = variant === 'standard' ? whole : whole >>> 0; // 置き場の分は、枚数の決め方から外す
    return { pegs: plan.pegs, discs: plan.min + (value % span), ...(variant === 'adjacent' ? { adjacent: true } : {}), ...(variant === 'magnetic' ? { magnetic: true } : {}) };
}

export const validPuzzle = (puzzle) => Boolean(puzzle) && (puzzle.pegs === 3 || puzzle.pegs === 4)
    && Number.isInteger(puzzle.discs) && puzzle.discs >= 1 && puzzle.discs <= MAX_DISCS;

// 目標の杭（いちばん右）
export const goalPeg = (puzzle) => puzzle.pegs - 1;

// はじめの盤：杭ごとの円盤の積み（下から上の順）。左の杭に、大きい順
export const startStacks = (puzzle) => {
    const stacks = Array.from({ length: puzzle.pegs }, () => []);
    for (let disc = puzzle.discs; disc >= 1; disc--) stacks[0].push(disc);
    if (puzzle.magnetic) stacks.faces = Array(puzzle.discs + 1).fill(RED);
    return stacks;
};

export const RED = 0;
export const BLUE = 1;
// 磁石の盤の、杭の色（左は赤、右は青、中は色なし＝null）
export const pegColor = (pegs, peg) => (peg === 0 ? RED : peg === pegs - 1 ? BLUE : null);
// 裏返して置くとき、色が合うか（disc は動かす円盤）
function colorFits(stacks, to, disc) {
    const face = 1 - stacks.faces[disc];
    const color = pegColor(stacks.length, to);
    if (color !== null) return face === color;
    return stacks[to].length === 0 || stacks.faces[stacks[to].at(-1)] === face;
}

// 手が打てるか（from の杭に円盤があり、to の杭が空か、いちばん上がそれより大きい。「となり」の盤は、となりの杭だけ）
export function canMove(stacks, from, to, puzzle = null) {
    if (!Number.isInteger(from) || !Number.isInteger(to) || from === to) return false;
    if (puzzle?.adjacent && Math.abs(from - to) !== 1) return false;
    const source = stacks[from];
    const target = stacks[to];
    if (!source || !target || source.length === 0) return false;
    if (target.length > 0 && target[target.length - 1] <= source[source.length - 1]) return false;
    return !puzzle?.magnetic || colorFits(stacks, to, source[source.length - 1]);
}

export const topOf = (stacks, peg) => stacks[peg]?.[stacks[peg].length - 1] ?? 0;

// 手を当てた盤（stacks は書き換えない）
export function moveStacks(stacks, from, to) {
    const next = stacks.map(stack => stack.slice());
    const disc = next[from].pop();
    next[to].push(disc);
    if (stacks.faces) {
        next.faces = stacks.faces.slice();
        next.faces[disc] = 1 - next.faces[disc];
    }
    return next;
}

// 問題に手を順に当てた盤。反則の手（打てない手・形のおかしい手）があれば null
export function stacksAfter(puzzle, moves) {
    if (!validPuzzle(puzzle) || !Array.isArray(moves)) return null;
    let stacks = startStacks(puzzle);
    for (const move of moves) {
        if (!Array.isArray(move) || move.length !== 2 || !canMove(stacks, move[0], move[1], puzzle)) return null;
        stacks = moveStacks(stacks, move[0], move[1]);
    }
    return stacks;
}

export const isGoal = (puzzle, stacks) => stacks[goalPeg(puzzle)].length === puzzle.discs;

// 打てる手の一覧 [{ from, to }]
export function legalMoves(stacks, puzzle = null) {
    const moves = [];
    for (let from = 0; from < stacks.length; from++) {
        for (let to = 0; to < stacks.length; to++) if (canMove(stacks, from, to, puzzle)) moves.push({ from, to });
    }
    return moves;
}

// ---------- 距離の表（最少手数・ヒント） ----------

const UNSEEN = 0xffff;
const tables = new Map();

const powers = (pegs, discs) => Array.from({ length: discs }, (_, i) => pegs ** i);

// 盤を整数にする（円盤 d の杭の番号が、P 進数の d - 1 桁目）
function encode(pegs, discs, stacks) {
    const power = powers(pegs, discs);
    let code = 0;
    stacks.forEach((stack, peg) => stack.forEach(disc => { code += peg * power[disc - 1]; }));
    return code;
}

// 目標の局面から、全局面までの手数（Uint16Array）。杭の数・円盤の数ごとに1回だけ作る
function distanceTable(pegs, discs, adjacent = false) {
    const key = `${pegs}:${discs}${adjacent ? ':a' : ''}`;
    if (tables.has(key)) return tables.get(key);
    const size = pegs ** discs;
    const dist = new Uint16Array(size).fill(UNSEEN);
    const queue = new Int32Array(size);
    const power = powers(pegs, discs);
    const tops = new Int8Array(pegs);
    const digits = new Int8Array(discs);
    let goal = 0;
    for (let i = 0; i < discs; i++) goal += (pegs - 1) * power[i];
    dist[goal] = 0;
    queue[0] = goal;
    let head = 0;
    let tail = 1;
    while (head < tail) {
        const code = queue[head++];
        const next = dist[code] + 1;
        let rest = code;
        tops.fill(-1);
        for (let i = 0; i < discs; i++) {
            digits[i] = rest % pegs;
            rest = (rest - digits[i]) / pegs;
            if (tops[digits[i]] < 0) tops[digits[i]] = i; // 小さい円盤から数えて、最初に見つかった円盤が、その杭の一番上
        }
        for (let from = 0; from < pegs; from++) {
            const disc = tops[from];
            if (disc < 0) continue;
            for (let to = 0; to < pegs; to++) {
                if (to === from || (adjacent && Math.abs(to - from) !== 1) || (tops[to] >= 0 && tops[to] < disc)) continue;
                const other = code + (to - from) * power[disc];
                if (dist[other] === UNSEEN) {
                    dist[other] = next;
                    queue[tail++] = other;
                }
            }
        }
    }
    tables.set(key, dist);
    return dist;
}

// 磁石の盤：局面は「杭の番号の整数 + P^n × 面のビット列」。手は戻せる（戻すと、もう一度裏返って元の面になる）
function magneticTable(pegs, discs) {
    const key = `${pegs}:${discs}:m`;
    if (tables.has(key)) return tables.get(key);
    const places = pegs ** discs;
    const dist = new Uint16Array(places * 2 ** discs).fill(UNSEEN);
    const queue = new Int32Array(dist.length);
    const power = powers(pegs, discs);
    const tops = new Int8Array(pegs);
    const goal = places - 1 + places * (2 ** discs - 1); // 全部が右の杭（P^n - 1）で、全部が青
    dist[goal] = 0;
    queue[0] = goal;
    let tail = 1;
    for (let head = 0; head < tail; head++) {
        const code = queue[head];
        const faces = Math.floor(code / places);
        let rest = code % places;
        tops.fill(-1);
        for (let i = 0; i < discs; i++) {
            const peg = rest % pegs;
            rest = (rest - peg) / pegs;
            if (tops[peg] < 0) tops[peg] = i;
        }
        for (let from = 0; from < pegs; from++) {
            const disc = tops[from];
            if (disc < 0) continue;
            const face = 1 - ((faces >> disc) & 1);
            for (let to = 0; to < pegs; to++) {
                const under = tops[to];
                if (to === from || (under >= 0 && under < disc)) continue;
                const color = pegColor(pegs, to);
                if (color !== null ? face !== color : under >= 0 && ((faces >> under) & 1) !== face) continue;
                const other = code + (to - from) * power[disc] + places * (face ? 1 : -1) * (1 << disc);
                if (dist[other] === UNSEEN) {
                    dist[other] = dist[code] + 1;
                    queue[tail++] = other;
                }
            }
        }
    }
    tables.set(key, dist);
    return dist;
}

// 今の盤から、目標までの最少手数
export function movesLeft(puzzle, stacks) {
    if (puzzle.magnetic) {
        const faces = stacks.faces.reduce((bits, face, disc) => (disc ? bits | (face << (disc - 1)) : bits), 0);
        return magneticTable(puzzle.pegs, puzzle.discs)[encode(puzzle.pegs, puzzle.discs, stacks) + puzzle.pegs ** puzzle.discs * faces];
    }
    return distanceTable(puzzle.pegs, puzzle.discs, puzzle.adjacent)[encode(puzzle.pegs, puzzle.discs, stacks)];
}

// はじめの盤から、目標までの最少手数（3本杭は 2^n - 1）
export const optimalMoves = (puzzle) => movesLeft(puzzle, startStacks(puzzle));

// 目標へ近づく（最少手数が1つ減る）手の1つ。目標なら null。複数あるときは、打てる手の並びの先頭
export function nextMove(puzzle, stacks) {
    if (isGoal(puzzle, stacks)) return null;
    const here = movesLeft(puzzle, stacks);
    for (const move of legalMoves(stacks, puzzle)) {
        if (movesLeft(puzzle, moveStacks(stacks, move.from, move.to)) === here - 1) return move;
    }
    return null;
}

// 今の盤から最少で目標まで行く手の列
export function solutionFrom(puzzle, stacks) {
    const moves = [];
    let now = stacks;
    for (let move = nextMove(puzzle, now); move; move = nextMove(puzzle, now)) {
        moves.push([move.from, move.to]);
        now = moveStacks(now, move.from, move.to);
    }
    return moves;
}

// ---------- 評価（★） ----------

// 最少手数との差で、★ の数（3 最少 / 2 最少の1.5倍まで / 1 それ以上）
export function starsFor(optimal, moves) {
    if (moves <= optimal) return 3;
    return moves <= Math.ceil(optimal * 1.5) ? 2 : 1;
}
