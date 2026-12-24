/**
 * のりのり（Norinori）のロジック。DOM に触れない（サーバーとテストも読む）
 *
 * 問題 puzzle = { size, regions }   regions は size×size の領域の番号（0 から。同じ番号のマスは縦横につながっている）。答えは入れない
 * 状態 state  = { marks }           marks は 0（空き）・1（黒）・2（印＝白で確定）のマスごとの配列
 * 入力 input  = { type: 'mark', cell, value }   value は 0・1・2
 *
 * 決まり（解の数え上げも、判定も、同じ）
 *   (1) どの領域も、黒がちょうど2マス
 *   (2) どの黒マスも、縦横にちょうど1つの黒マスと隣りあう（黒は2マス組のドミノになる。ドミノは領域をまたいでよい）
 * 印（2）は、白で確定させるための目印で、判定には使わない（黒でないマスは、印がなくても白）
 */

import { createRandom, shuffle, randomInt } from '../../random.js';

export const SPECS = {
    easy: { size: 5, regions: [5, 5] },
    normal: { size: 7, regions: [9, 10] },
    hard: { size: 8, regions: [12, 13] }
};

export const EMPTY = 0;
export const BLACK = 1;
export const MARK = 2;

// 伝播の中では、0＝まだ・1＝黒・2＝白
const UNK = 0;
const BLK = 1;
const WHT = 2;

// 盤の形（大きさごとに1度だけ作る）
const geometryCache = new Map();
export function geometry(size) {
    if (!geometryCache.has(size)) {
        const n = size * size;
        const neighbors = Array.from({ length: n }, (_, i) => {
            const r = Math.floor(i / size);
            const c = i % size;
            const list = [];
            if (r > 0) list.push(i - size);
            if (c > 0) list.push(i - 1);
            if (c < size - 1) list.push(i + 1);
            if (r < size - 1) list.push(i + size);
            return list;
        });
        geometryCache.set(size, { size, n, neighbors });
    }
    return geometryCache.get(size);
}

// 問題ごとの索引：領域ごとのマス
const indexCache = new WeakMap();
function indexOf(puzzle) {
    let ix = indexCache.get(puzzle);
    if (!ix) {
        const geo = geometry(puzzle.size);
        const count = Math.max(...puzzle.regions) + 1;
        const cells = Array.from({ length: count }, () => []);
        puzzle.regions.forEach((r, i) => cells[r].push(i));
        ix = { puzzle, size: puzzle.size, n: geo.n, nb: geo.neighbors, region: puzzle.regions, regionCells: cells, count };
        indexCache.set(puzzle, ix);
    }
    return ix;
}

// ───────── 伝播（解の数え上げと、ヒントの先読みで使う） ─────────

// 決まりから決まるマスを1回ぶん集める。{ conflict } か { deductions }（{ cell, value, rule, from, region }）を返す
// rule: 'region-full'（領域の黒が2つそろった→残りは白）・'region-need'（残りがちょうど2マス→どちらも黒）
//       'partner-done'（黒に相手がいる→ほかのとなりは白）・'partner-only'（黒の相手になれるマスが1つ→黒）
//       'crowd'（黒を2つのとなりに持つマス→白）・'isolated'（となりが全部白→白）
// conflict の kind: 'region'（領域の黒が2つにならない）・'adjacent'（黒のとなりに黒が2つ）・'lonely'（黒の相手がいない）
function scan(ix, st) {
    const deductions = [];
    const seen = new Set();
    const add = (cell, value, rule, from, region = -1) => {
        if (st[cell] !== UNK || seen.has(cell * 3 + value)) return;
        seen.add(cell * 3 + value);
        deductions.push({ cell, value, rule, from, region });
    };
    for (let k = 0; k < ix.count; k++) {
        const cells = ix.regionCells[k];
        const blacks = cells.filter(c => st[c] === BLK);
        const unknown = cells.filter(c => st[c] === UNK);
        if (blacks.length > 2 || blacks.length + unknown.length < 2) return { conflict: { kind: 'region', cells } };
        if (unknown.length) {
            if (blacks.length === 2) for (const c of unknown) add(c, WHT, 'region-full', blacks, k);
            else if (blacks.length + unknown.length === 2) for (const c of unknown) add(c, BLK, 'region-need', blacks.length ? blacks : [], k);
        }
    }
    for (let i = 0; i < ix.n; i++) {
        const around = ix.nb[i];
        const blackNb = around.filter(c => st[c] === BLK);
        const unknownNb = around.filter(c => st[c] === UNK);
        if (st[i] === BLK) {
            if (blackNb.length > 1) return { conflict: { kind: 'adjacent', cells: [i, ...blackNb] } };
            if (blackNb.length === 1) for (const c of unknownNb) add(c, WHT, 'partner-done', [i, blackNb[0]]);
            else if (unknownNb.length === 0) return { conflict: { kind: 'lonely', cells: [i] } };
            else if (unknownNb.length === 1) add(unknownNb[0], BLK, 'partner-only', [i]);
        } else if (st[i] === UNK) {
            if (blackNb.length >= 2) add(i, WHT, 'crowd', blackNb);
            else if (around.every(c => st[c] === WHT)) add(i, WHT, 'isolated', []);
        }
    }
    return { deductions };
}

// st を、決まりから決まるマスが無くなるまで進める（scan と同じ決まりを、速く回す版）。矛盾すれば kind（'region'・'adjacent'・'lonely'）を返す（なければ null）
function propagate(ix, st) {
    const { n, nb, regionCells, count } = ix;
    let changed = true;
    while (changed) {
        changed = false;
        for (let k = 0; k < count; k++) {
            const cells = regionCells[k];
            let b = 0;
            let u = 0;
            for (let j = 0; j < cells.length; j++) {
                const v = st[cells[j]];
                if (v === BLK) b++;
                else if (v === UNK) u++;
            }
            if (b > 2 || b + u < 2) return 'region';
            if (u > 0 && (b === 2 || b + u === 2)) {
                const value = b === 2 ? WHT : BLK;
                for (let j = 0; j < cells.length; j++) if (st[cells[j]] === UNK) st[cells[j]] = value;
                changed = true;
            }
        }
        for (let i = 0; i < n; i++) {
            const v = st[i];
            if (v === WHT) continue;
            const around = nb[i];
            let bb = 0;
            let uu = 0;
            let lastUnknown = -1;
            for (let j = 0; j < around.length; j++) {
                const w = st[around[j]];
                if (w === BLK) bb++;
                else if (w === UNK) { uu++; lastUnknown = around[j]; }
            }
            if (v === BLK) {
                if (bb > 1) return 'adjacent';
                if (bb === 1) {
                    if (uu > 0) {
                        for (let j = 0; j < around.length; j++) if (st[around[j]] === UNK) st[around[j]] = WHT;
                        changed = true;
                    }
                } else if (uu === 0) return 'lonely';
                else if (uu === 1) { st[lastUnknown] = BLK; changed = true; }
            } else if (bb >= 2 || (bb === 0 && uu === 0)) {
                st[i] = WHT;
                changed = true;
            }
        }
    }
    return null;
}

// 解の数え上げ（limit まで）。{ count, black, solutions }（black は1つ目の解。黒＝1・白＝0 の配列。解がなければ null）
export function countSolutions(puzzle, limit = 2, { random = null, nodeLimit = Infinity } = {}) {
    const ix = indexOf(puzzle);
    const solutions = [];
    let nodes = 0;
    const search = (st) => {
        if (solutions.length >= limit || ++nodes > nodeLimit) return;
        if (propagate(ix, st) !== null) return;
        // いちばん決まっていない数の少ない領域の、まだのマスで枝分かれする
        let best = -1;
        let bestCount = Infinity;
        for (let k = 0; k < ix.count; k++) {
            let unknown = 0;
            for (const c of ix.regionCells[k]) if (st[c] === UNK) unknown++;
            if (unknown > 0 && unknown < bestCount) { best = k; bestCount = unknown; }
        }
        if (best < 0) {
            solutions.push(Array.from(st, v => (v === BLK ? 1 : 0)));
            return;
        }
        const cells = ix.regionCells[best].filter(c => st[c] === UNK);
        const cell = random ? cells[randomInt(random, cells.length)] : cells[0];
        const order = random && random() < 0.5 ? [WHT, BLK] : [BLK, WHT];
        for (const value of order) {
            const next = Uint8Array.from(st);
            next[cell] = value;
            search(next);
            if (solutions.length >= limit || nodes > nodeLimit) return;
        }
    };
    search(new Uint8Array(ix.n));
    return { count: solutions.length, black: solutions[0] ?? null, solutions };
}

// ───────── 判定 ─────────

export const blackOf = (state) => state.marks.map(m => (m === BLACK ? 1 : 0));

// 決まりの違反（black は 黒＝1 の配列）
//   regions：黒が3つ以上ある領域の番号、crowded：黒のとなりに黒が2つ以上あるマス、lonely：となりに黒がない黒マス、short：黒が2つない領域
export function violations(puzzle, black) {
    const ix = indexOf(puzzle);
    const over = [];
    const short = [];
    for (let k = 0; k < ix.count; k++) {
        const count = ix.regionCells[k].filter(c => black[c]).length;
        if (count > 2) over.push(k);
        else if (count < 2) short.push(k);
    }
    const crowded = [];
    const lonely = [];
    for (let i = 0; i < ix.n; i++) {
        if (!black[i]) continue;
        const partners = ix.nb[i].filter(c => black[c]).length;
        if (partners > 1) crowded.push(i);
        else if (partners === 0) lonely.push(i);
    }
    return { over, short, crowded, lonely };
}

// 相手がもう来られない黒：となりがどれも、黒にできない（印・領域の黒が2つ・黒にすると3つ以上つながる・盤の外）。
// どの領域も黒が2つそろったら、相手のいない黒はすべて数える（これ以上、黒は増やせない）
function strandedBlacks(ix, marks, black, v) {
    if (!v.short.length && !v.over.length) return v.lonely;
    const full = (c) => ix.regionCells[ix.region[c]].filter(x => black[x]).length >= 2;
    const canBe = (c, i) => marks[c] !== MARK && !black[c] && !full(c) && ix.nb[c].every(w => w === i || !black[w]);
    return v.lonely.filter(i => !ix.nb[i].some(c => canBe(c, i)));
}

// 状態の判定。errors は「いまの時点でまちがい」のマス（黒が3つ以上の領域の黒・黒が3つ以上つながったところ・相手がもう来られない黒）
export function judge(puzzle, state) {
    const ix = indexOf(puzzle);
    const black = blackOf(state);
    const v = violations(puzzle, black);
    const errors = new Set(v.crowded);
    for (const i of v.crowded) for (const c of ix.nb[i]) if (black[c]) errors.add(c);
    for (const k of v.over) for (const c of ix.regionCells[k]) if (black[c]) errors.add(c);
    for (const i of strandedBlacks(ix, state.marks, black, v)) errors.add(i);
    const solved = !v.over.length && !v.short.length && !v.crowded.length && !v.lonely.length;
    return { solved, errors: [...errors].sort((a, b) => a - b) };
}

export const directionName = (size, from, to) => {
    const d = to - from;
    return d === 1 ? '右' : d === -1 ? '左' : d === size ? '下' : '上';
};

// ───────── ヒント ─────────

export const statusOf = (marks) => Uint8Array.from(marks, m => (m === BLACK ? BLK : m === MARK ? WHT : UNK));

// 1手で決まるマス（理屈つき）。st は statusOf の形。矛盾していれば空
export function directDeductions(puzzle, st) {
    const { conflict, deductions } = scan(indexOf(puzzle), st);
    return conflict ? [] : deductions;
}

// cell を value にしてみて、行きづまれば、その種類（'region'・'adjacent'・'lonely'）を返す
function contradicts(ix, st, cell, value) {
    const next = Uint8Array.from(st);
    next[cell] = value;
    return propagate(ix, next);
}

// 先読み：あるマスを黒（白）としたら矛盾するなら、そのマスは白（黒）。{ cell, value, kind } か null
export function lookaheadDeduction(puzzle, st) {
    const ix = indexOf(puzzle);
    let found = null;
    for (let i = 0; i < ix.n && !found; i++) {
        if (st[i] !== UNK) continue;
        const asBlack = contradicts(ix, st, i, BLK);
        if (asBlack) { found = { cell: i, value: WHT, kind: asBlack }; continue; }
        const asWhite = contradicts(ix, st, i, WHT);
        if (asWhite) found = { cell: i, value: BLK, kind: asWhite };
    }
    return found;
}

// 答え（黒＝1 の配列）
const answerCache = new WeakMap();
export function solutionBlack(puzzle) {
    if (!answerCache.has(puzzle)) answerCache.set(puzzle, countSolutions(puzzle, 1).black);
    return answerCache.get(puzzle);
}

// ───────── 問題づくり ─────────
// 先に黒の置き方（答え）を作り、その黒がちょうど2つずつ入るように領域を作る。そのあと、答えのほかの解がなくなるまで領域の境目を動かす

// ドミノを d 組、たがいに（縦横で）触れないように置く。置けなければ null
function placeDominoes(size, d, random) {
    const geo = geometry(size);
    const black = new Array(geo.n).fill(0);
    const dominoes = [];
    const spots = [];
    for (let i = 0; i < geo.n; i++) for (const j of geo.neighbors[i]) if (j > i) spots.push([i, j]);
    shuffle(spots, random);
    for (const [a, b] of spots) {
        if (dominoes.length >= d) break;
        // a・b は、たがいにだけ隣りあう（ほかの黒に触れない）
        const clean = (c, other) => !black[c] && geo.neighbors[c].every(w => w === other || !black[w]);
        if (clean(a, b) && clean(b, a)) { black[a] = black[b] = 1; dominoes.push([a, b]); }
    }
    return dominoes.length === d ? { black, dominoes } : null;
}

// 領域 r のマスが、縦横につながっているか
function connectedRegion(geo, region, r) {
    const cells = [];
    region.forEach((v, i) => { if (v === r) cells.push(i); });
    if (cells.length <= 1) return cells.length === 1;
    const seen = new Set([cells[0]]);
    const stack = [cells[0]];
    while (stack.length) {
        const v = stack.pop();
        for (const w of geo.neighbors[v]) if (region[w] === r && !seen.has(w)) { seen.add(w); stack.push(w); }
    }
    return seen.size === cells.length;
}

// 領域をつくる：ドミノごとに1つの領域（種）→ 小さい領域から白いマスを取って広げる → 黒のマスを領域のあいだで入れかえて、ドミノが領域をまたぐようにする
function growRegions(size, { black, dominoes }, random) {
    const geo = geometry(size);
    const n = geo.n;
    const region = new Array(n).fill(-1);
    dominoes.forEach(([a, b], r) => { region[a] = r; region[b] = r; });
    const grown = dominoes.map(() => 2);
    // 領域ごとの目標の大きさ：小さい領域（2〜3マス）が多く、ときどき大きな領域がある
    const mean = n / dominoes.length;
    const target = dominoes.map(() => Math.min(Math.max(2, Math.round(2 + -Math.log(1 - random() * 0.97) * (mean - 2))), 12));
    let assigned = dominoes.length * 2;
    while (assigned < n) {
        const frontier = [];
        for (let i = 0; i < n; i++) {
            if (region[i] >= 0) continue;
            for (const c of geo.neighbors[i]) {
                const r = region[c];
                if (r >= 0 && grown[r] < target[r]) frontier.push([i, r, target[r] - grown[r]]);
            }
        }
        // どの領域も目標に届いている・届かないマスが残ったら、目標をこえて広げる
        if (!frontier.length) {
            for (let i = 0; i < n; i++) {
                if (region[i] >= 0) continue;
                for (const c of geo.neighbors[i]) if (region[c] >= 0) frontier.push([i, region[c], 1]);
            }
        }
        let pick = random() * frontier.reduce((sum, f) => sum + f[2], 0);
        let chosen = frontier[frontier.length - 1];
        for (const f of frontier) { pick -= f[2]; if (pick <= 0) { chosen = f; break; } }
        region[chosen[0]] = chosen[1];
        grown[chosen[1]]++;
        assigned++;
    }
    // 黒のマス x（領域 A）と y（領域 B）の持ち主を入れかえる。どちらの領域もつながっていれば採る
    const blacks = region.map((_, i) => i).filter(i => black[i]);
    for (let t = 0; t < dominoes.length * 3; t++) {
        const x = blacks[randomInt(random, blacks.length)];
        const around = geo.neighbors[x].map(c => region[c]).filter(r => r !== region[x]);
        if (!around.length) continue;
        const target = around[randomInt(random, around.length)];
        const partners = blacks.filter(y => region[y] === target && geo.neighbors[y].some(c => region[c] === region[x]));
        if (!partners.length) continue;
        const y = partners[randomInt(random, partners.length)];
        const a = region[x];
        const b = region[y];
        region[x] = b;
        region[y] = a;
        if (!connectedRegion(geo, region, a) || !connectedRegion(geo, region, b)) { region[x] = a; region[y] = b; }
    }
    return region;
}

// 領域の境目を動かして、解の数を減らす（山登り）。解が1つになったら問題を返す。うまくいかなければ null
//   動かし方：領域の境にあるマスを、隣の領域へ移す（もとの領域は2マス以上残り、縦横につながったまま）
//   点数＝解の数（CAP まで数える。解がなければ最悪）。同点も採って、平らなところを歩く。STEPS 動かしてもだめなら、最初からやり直す
function makePuzzle(size, dominoCount, random) {
    const geo = geometry(size);
    const CAP = 12;
    const STEPS = 200;
    const score = (region) => {
        const { count } = countSolutions({ size, regions: region }, CAP, { nodeLimit: 20000 });
        return count === 0 ? Infinity : count;
    };
    const sizes = (region) => {
        const counts = new Array(Math.max(...region) + 1).fill(0);
        for (const r of region) counts[r]++;
        return counts;
    };
    for (let attempt = 0; attempt < 60; attempt++) {
        const layout = placeDominoes(size, dominoCount, random);
        if (!layout) continue;
        let region = growRegions(size, layout, random);
        let current = score(region);
        for (let step = 0; step < STEPS; step++) {
            if (current === 1) return { size, regions: region };
            const counts = sizes(region);
            let best = null;
            let tries = 0;
            for (const cell of shuffle(region.map((_, i) => i), random)) {
                const from = region[cell];
                if (counts[from] <= 2) continue;
                const targets = [...new Set(geo.neighbors[cell].map(c => region[c]).filter(r => r !== from))];
                if (!targets.length) continue;
                const next = region.slice();
                next[cell] = targets[randomInt(random, targets.length)];
                if (!connectedRegion(geo, next, from)) continue;
                const s = score(next);
                if (!best || s < best.s) best = { next, s };
                if (++tries >= 8) break;
            }
            if (!best) break;
            if (best.s <= current || random() < 0.05) { region = best.next; current = best.s; }
        }
    }
    return null;
}

export function generate(seed, difficulty = 'normal') {
    const spec = SPECS[difficulty] ?? SPECS.normal;
    const random = createRandom((seed >>> 0) * 7919 + spec.size * 104729);
    const [low, high] = spec.regions;
    for (let round = 0; round < 100; round++) {
        const d = low + randomInt(random, high - low + 1);
        const puzzle = makePuzzle(spec.size, d, random);
        if (puzzle && countSolutions(puzzle, 2).count === 1) return puzzle;
    }
    throw new Error('のりのりの問題を作れませんでした');
}

// 赤くした所が反している決まりを、1つだけ短く言う（いくつもあるときは、場所が見て分かるものを先に）。まちがいがなければ null
export function errorReason(puzzle, state) {
    const black = blackOf(state);
    const v = violations(puzzle, black);
    if (v.crowded.length) return '黒が3つ以上つながっています';
    if (v.over.length) return '領域の黒が3つ以上あります';
    return strandedBlacks(indexOf(puzzle), state.marks, black, v).length ? '相手のいない黒があります' : null;
}
