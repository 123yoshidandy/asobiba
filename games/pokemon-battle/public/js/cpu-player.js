/**
 * CPU とヒント
 * 強さ（game.options.level）
 * - easy（やさしい）：85% は、動ける先と技と相手を合法な候補から無作為に選ぶ（攻撃しないこともある）。残りの 15% だけ「常時：最も近い敵を攻撃」の戦術ルールで動く
 * - normal（ふつう）：おすすめの戦術ルール（HPが減ったら離れて攻撃・射程内なら最も弱い敵・ほかは最も近い敵）で動く
 * - strong（つよい）：ルールを使わず、行動の候補をすべて比べる（与えるダメージ・たおせる見込み・動いた先で受ける反撃の見込み）。
 *   版3では、上の候補を相手の返しのあとまで進めて比べる（searchAction）。ジムめぐりと版1・版2は、1手だけを見る（bestAction）
 *   版7では、同じポケモン・技・相手でも、受けるダメージがはっきり小さい行き先があれば、それも進めて比べる（リーグ戦の相手を除く）
 *   版8では、残りHPの判定で負けたまま終盤になると、待たずに仕掛ける（pushOf。ジムめぐり・リーグ戦と、ファクトリー序盤の相手を除く）
 * 版2（game.ver）の strong は、追加効果・状態異常をかける技・能力を上げる技・回復・まもる・地形も点にする
 * 版3の strong は、特性・持ち物を入れたダメージで比べる（traits.js の strike）
 * ヒント（suggest）は strong と同じ考え方で、その席の次の1手を返す。状態は変えない
 * 乱数は、やさしいだけが使う（シードと手数から作った別の乱数。ゲームの乱数は使わない）。CPU の手持ちはシードから決める
 */

import { createRandom, shuffle } from './random.js';
import { W, H, SPECIES, TEAM_SIZE, MOVE_SLOTS, MOVES, EFFECTS, DEFAULT_RULES, DEFAULT_RULES2, speciesOf } from './data.js';
import { accuracy, ROLL_MIN } from './damage.js';
import { strike, accuracyOf, pickItems, effectChance } from './traits.js';
import {
    reachable, attackOptions, distanceField, enemiesOf, unitsOf, dist, key, tieKey, hpScore,
    verOf, terrainAt, rangeOf, movOf, expectedOf, isAttack, isSelfMove, selfUsable, immuneTo
} from './rules.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_NAMES = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
// 旧い強さの名前（hard など）を今の名前に読み替える（保存・部屋の設定・画面で読むときに通す）
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy' } });
// やさしいが、無作為でなく戦術ルールで動く割合
export const EASY_SENSIBLE = 0.15;

const RULES_BY_LEVEL = {
    easy: [{ cond: 'always', act: 'nearest' }],
    normal: DEFAULT_RULES,
    strong: DEFAULT_RULES
};

// CPU の手持ち：シードと席から6体を選ぶ（技は最初の組）
export function cpuTeam(seed, seat, level = 'normal', ver = 1) {
    const random = createRandom((seed ^ (0x9e3779b9 * (seat + 1))) >>> 0);
    const ids = shuffle([...speciesOf(ver)], random).slice(0, TEAM_SIZE);
    const items = ver >= 3 ? pickItems(ids) : [];
    const byLevel = RULES_BY_LEVEL[normalizeLevel(level)];
    const rules = ver >= 2 && byLevel === DEFAULT_RULES ? DEFAULT_RULES2 : byLevel;
    return ids.map((id, n) => ({ id, moves: ver >= 2 ? [...SPECIES[id].set] : SPECIES[id].pool.slice(0, MOVE_SLOTS), rules: rules.map(r => ({ ...r })), ...(ver >= 3 ? { item: items[n] } : {}) }));
}

const levelOf = (game) => normalizeLevel(game.options?.level);

export function isCpuTurn(game) {
    return game.actors().some(s => game.players[s].isCPU);
}

// 相手のポケモンが、次のフェイズで技を届かせられるマス（技ごと。盤のマスの番号で引く表）
function threatMap(s, seat) {
    const list = enemiesOf(s, seat).map(e => {
        const cells = reachable(s, 1 - seat, e.i);
        const byRange = new Map(); // 射程が同じ技は、同じ表を使う
        const perMove = e.u.moves.map(moveId => {
            if (!isAttack(moveId)) return null;
            const base = MOVES[moveId].range;
            let table = byRange.get(base);
            if (table) return table;
            byRange.set(base, table = new Uint8Array(W * H));
            for (const c of cells.values()) {
                const range = rangeOf(s, moveId, c);
                const top = Math.max(-range, -c.y);
                const bottom = Math.min(range, H - 1 - c.y);
                for (let dy = top; dy <= bottom; dy++) {
                    const rest = range - Math.abs(dy);
                    const right = Math.min(W - 1, c.x + rest);
                    for (let x = Math.max(0, c.x - rest); x <= right; x++) table[(c.y + dy) * W + x] = 1;
                }
            }
            return table;
        });
        return { e, perMove };
    });
    list.memo = new Map(); // ポケモン → マスの番号 → 相手ごとのダメージ（この局面の間は変わらない）
    return list;
}

// マス c に立った u が、次の相手のフェイズで受けそうなダメージの割合（skip の相手は数えない）
function danger(s, seat, threats, u, c, skip = null) {
    let byCell = threats.memo.get(u);
    if (!byCell) threats.memo.set(u, byCell = new Array(W * H));
    const cell = c.y * W + c.x;
    let tops = byCell[cell];
    if (!tops) {
        // 写しを作らず、いったんそのマスに置いて調べて戻す
        const { x, y } = u;
        if (verOf(s) >= 2) {
            u.x = c.x;
            u.y = c.y;
        }
        tops = byCell[cell] = new Array(threats.length);
        for (let j = 0; j < threats.length; j++) {
            const { e, perMove } = threats[j];
            let top = 0;
            for (let m = 0; m < perMove.length; m++) {
                if (perMove[m]?.[cell]) top = Math.max(top, expectedOf(s, 1 - seat, e.u, u, e.u.moves[m]));
            }
            tops[j] = top;
        }
        u.x = x;
        u.y = y;
    }
    let total = 0;
    for (let j = 0; j < threats.length; j++) if (threats[j].e.i !== skip) total += tops[j];
    return Math.min(1.5, total / Math.max(1, u.hp));
}

// たおせる見込み（乱数の下限でもたおせるなら命中率、上限ならその半分）
function koChance(s, seat, u, t, moveId, at) {
    const high = strike(s, seat, u, t, moveId, 1, at).damage;
    if (high < t.hp) return 0; // 上限でも届かなければ、下限は調べない
    const low = strike(s, seat, u, t, moveId, ROLL_MIN, at).damage;
    const acc = accuracyOf(s, u, t, moveId) / 100;
    return low >= t.hp ? acc : high >= t.hp ? acc * 0.5 : 0;
}

// 版2：状態異常をかける価値（相手がどれだけ困るか）
function statusValue(t, status) {
    const physical = t.stats.atk > t.stats.spa;
    const base = { par: movOf(t) >= 4 ? 30 : 24, brn: physical ? 38 : 16, psn: 22, tox: 30, frz: 45 }[status];
    return base * Math.min(1, 0.3 + t.hp / t.maxHp);
}

// 版6：かけても相手の得になるか、何も起きない状態異常は選ばない（こんじょうはやけど・どくで強くなる。マジックガードはHPが減らない）
// 版5までの対戦は、CPU の手も前と同じにする
function wasted(t, status, ver) {
    if (ver < 6) return false;
    const poison = status === 'psn' || status === 'tox';
    if (t.ability === 'guts') return poison || status === 'brn';
    return t.ability === 'magicguard' && (poison || (status === 'brn' && t.stats.atk <= t.stats.spa));
}

// 版2：追加効果の点（与えるダメージの点に足す）
function effectValue(u, t, moveId, ver) {
    const e = EFFECTS[moveId];
    if (!e?.chance) return 0;
    const p = effectChance(u, e.chance) / 100; // てんのめぐみの2倍は、ここで入る
    if (e.status) return t.status || immuneTo(t.types, e.status) || wasted(t, e.status, ver) || (t.item === 'lum' && !t.itemUsed) ? 0 : p * statusValue(t, e.status);
    return p * 12;
}

// 版2：自分に使う技の点。0 以下なら使わない
function selfValue(s, seat, threats, u, m, c) {
    const move = MOVES[u.moves[m]];
    const risk = danger(s, seat, threats, u, c);
    if (move.heal) {
        const gain = Math.min(u.maxHp - u.hp, u.maxHp * move.heal) / u.maxHp;
        // 回復しても次の1回でたおされるなら、意味が薄い
        return gain < 0.3 ? 0 : gain * 80 - (risk >= 1 + gain ? 40 : risk * 10);
    }
    if (move.protect) return risk >= 0.8 ? 30 + Math.min(1.5, risk) * 10 : 0;
    // 能力を上げるのは、まだ上げておらず、次にたおされそうになく、次の自分のフェイズに攻撃が届きそうなとき
    // （上げた能力は1段階ずつ戻るので、届かないうちに積むと無駄になる）
    if (Object.keys(move.boost).some(k => u.stages[k] > 0) || risk >= 0.6 || u.hp < u.maxHp * 0.6) return 0;
    const reach = movOf(u) + Math.max(0, ...u.moves.filter(isAttack).map(id => MOVES[id].range));
    const near = threats.some(({ e }) => dist(e.u, c) <= reach);
    return near ? 24 - risk * 30 : 0;
}

// 版8：30ターンの判定が近く、今判定したら負けのときの、仕掛ける度合い（0〜1）。同点と勝ちは、待ってよい
// 決着の多くは8ターン前後までに付くので、そこから上げはじめ、判定（30ターン）まで余裕のある16ターンめで最大にする
// 盤から分かるターン数と残りHPだけで決めるので、再現・途中からの続き・オンラインで同じ値になる
export const PUSH_FROM = 8;
export const PUSH_FULL = 16;
export function pushOf(s, seat) {
    // ジムめぐりとリーグ戦は、相手の手（相手が読む自分の返しも含む）を変えないので、使わない
    if (verOf(s) < 8 || s.options.gym || s.options.league !== undefined || (s.players[seat].isCPU && s.options.ai === 'one')) return 0;
    if (hpScore(s, seat) - hpScore(s, 1 - seat) > -1e-9) return 0; // 判定（game.js の endPhase）で負けていなければ、今のまま
    return Math.max(0, Math.min(1, (s.round - PUSH_FROM) / (PUSH_FULL - PUSH_FROM)));
}

// 強い手：まだ動いていないポケモンと、その行動の候補をすべて比べて、いちばんよいものを返す
// list を渡すと、比べた手をすべて積む（先を読むときの候補にする）
export function bestAction(s, seat, list = null) {
    const own = unitsOf(s, seat);
    const foes = unitsOf(s, 1 - seat);
    const threats = threatMap(s, seat);
    const fields = new Map();
    let top = null;
    // 版8：仕掛けるときは、受けるダメージを軽く見て、能力上げとまもるをやめる
    const push = pushOf(s, seat);
    const wary = 1 - push * 0.7;
    own.forEach((u, i) => {
        if (u.fainted || u.acted) return;
        const cells = reachable(s, seat, i);
        const consider = (score, to, move, target) => {
            // 候補を集めないときは、点で負けた手の比べ合わせを作らない
            if (!list && top && -score > top.tie[0]) return;
            const tie = [-score, i, tieKey(s, seat, to), move ?? -1, target ?? -1];
            const best = !top || less(tie, top.tie);
            if (!best && !list) return;
            const entry = { tie, command: { type: 'act', unit: i, to: { x: to.x, y: to.y }, move, target } };
            if (best) top = entry;
            list?.push(entry);
        };
        const ver = verOf(s);
        for (const o of attackOptions(s, seat, i, cells)) {
            const t = foes[o.target];
            const moveId = u.moves[o.move];
            if (ver >= 2 && t.guard) continue;
            if (!isAttack(moveId)) {
                const { status } = MOVES[moveId];
                if (t.status || immuneTo(t.types, status, moveId) || wasted(t, status, ver) || (t.item === 'lum' && !t.itemUsed)) continue;
                const value = statusValue(t, status) * accuracyOf(s, u, t, moveId) / 100;
                consider(8 + value - danger(s, seat, threats, u, o.to) * 30 * wary - o.steps * 0.1, o.to, o.move, o.target);
                continue;
            }
            // こうかがない攻撃は選ばない（ちょすい・ちくでんは相手が回復する）。ばけのかわは、はがすために当てる
            if (o.exp <= 0 && !strike(s, seat, u, t, moveId, 1, o.to).veil) continue;
            const ko = koChance(s, seat, u, t, moveId, o.to);
            const frac = Math.min(o.exp, t.hp) / t.maxHp;
            let score = 10 + frac * 100 + ko * 80 - danger(s, seat, threats, u, o.to, ko >= 0.5 ? o.target : null) * 30 * wary - o.steps * 0.1;
            if (ver >= 2) {
                score += effectValue(u, t, moveId, ver) * (ver >= 3 ? accuracyOf(s, u, t, moveId) : accuracy(moveId, ver)) / 100 * (1 - ko);
                if (u.ability !== 'magicguard') score -= (EFFECTS[moveId]?.recoil ?? 0) * Math.min(o.exp, t.hp) / u.maxHp * 60;
            }
            if (ver >= 3) {
                if (t.veil && u.ability !== 'moldbreaker') score += 20; // ばけのかわをはがす
                // 当てると自分が減る特性・持ち物
                if (u.ability !== 'magicguard' && MOVES[moveId].cat === 'p' && dist(o.to, t) === 1) {
                    if (t.ability === 'roughskin') score -= 7;
                    if (t.item === 'helmet') score -= 9;
                }
            }
            consider(score, o.to, o.move, o.target);
        }
        if (ver >= 2) {
            u.moves.forEach((moveId, m) => {
                if (!isSelfMove(moveId) || !selfUsable(s, u, moveId)) return;
                for (const c of cells.values()) {
                    const value = selfValue(s, seat, threats, u, m, c) * (MOVES[moveId].heal ? 1 : 1 - push);
                    if (value > 0) consider(value - c.steps * 0.1, c, m, null);
                }
            });
        }
        // 攻撃できないとき：相手へ近づきつつ、反撃の少ないマスへ
        // 移動だけの手の点は 0.5（地形の好み）を超えないので、候補を集めないときは、それより上の手があれば調べない
        if (!list && top && -top.tie[0] > 0.5) return;
        const target = enemiesOf(s, seat).reduce((a, b) => (dist(u, b.u) < dist(u, a.u) ? b : a), enemiesOf(s, seat)[0]);
        if (!target) return;
        const fieldKey = `${target.i}:${ver >= 2 && !u.types.includes('water') && !u.types.includes('flying')}`;
        if (!fields.has(fieldKey)) fields.set(fieldKey, distanceField(s, target.u, ver >= 2 ? u : null));
        const field = fields.get(fieldKey);
        for (const c of cells.values()) {
            const cover = ver >= 2 && terrainAt(s, c) ? 0.5 : 0; // 草むらや高台は、少しだけ好む
            const score = -field[key(c)] * 3 - danger(s, seat, threats, u, c) * 10 * (1 - push) - c.steps * 0.1 + cover;
            consider(score, c, null, null);
        }
    });
    return top?.command ?? null;
}

function less(a, b) {
    for (let j = 0; j < a.length; j++) if (a[j] !== b[j]) return a[j] < b[j];
    return false;
}

// ---- 版3の「つよい」：上の候補を、相手の返しのあとまで進めて比べる ----

// 比べる手の数（時間ではなく数で打ち切る）。4コアの端末でも1手 0.1 秒を超えにくい数にした
export const SEARCH_CANDIDATES = 8;
// 版7：2つめの行き先も読むのは、受けそうなダメージ（HP に対する割合）が、これ以上小さいとき
const SAFER_BY = 0.3;
const STATUS_COST = { brn: 0.25, par: 0.25, psn: 0.2, tox: 0.3, frz: 0.4 };

// 対戦の写し。記録は残さない。対戦の乱数はのぞかず、いつも真ん中の値で進める
// （命中50%より高い技は当たり、ダメージは中くらい。50%以下の追加効果・しびれ・こおりがとけるは起きない）
export function copyOf(s) {
    const game = Object.assign(Object.create(Object.getPrototypeOf(s)), s);
    game.sides = s.sides.map(side => ({ units: side.units.map(u => ({ ...u, stages: { ...u.stages } })) }));
    game.logs = [];
    game.events = [];
    game.commands = [];
    game.log = () => {};
    game.random = () => 0.5;
    game.ends = 0; // 終わったフェイズの数
    game.endPhase = function () {
        this.ends++;
        Object.getPrototypeOf(s).endPhase.call(this);
    };
    return game;
}

// 写しの上で1手を打つ（フェイズを終える手も）
export function applyTo(game, seat, command) {
    if (command.type === 'end') game.doEnd(seat);
    else game.resolve(seat, command.unit, command.to, command.move, command.target);
}

// 手を打ってから、残りの味方と相手のフェイズを、1手だけを見る考え方で最後まで進める
export function playOut(s, seat, command) {
    const game = copyOf(s);
    applyTo(game, seat, command);
    while (!game.result && game.ends < 2) {
        const c = bestAction(game, game.current);
        if (c) game.resolve(game.current, c.unit, c.to, c.move, c.target);
        else game.doEnd(game.current);
    }
    return game;
}

// 局面の点（seat から見て）。残っている数と残り HP、状態異常、能力の変化
// push（版8。pushOf）が大きいほど、残っている数より残りHPの割合（判定で比べるもの）と、近づくことを重く見る
export function evaluate(game, seat, push = 0) {
    let total = 0;
    if (game.result) {
        const { winner, reason } = game.result;
        if (winner === null) return 0;
        if (winner === seat) return 100;
        // 仕掛けているときは、全員たおされる負けも時間切れの負けも同じ負けなので、逃げ回る手より低くしすぎない
        if (!push || reason !== 'ko') return -100;
        total = -100 * (1 - push);
    }
    game.sides.forEach((side, at) => {
        const sign = at === seat ? 1 : -1;
        for (const u of side.units) {
            if (u.fainted) continue;
            const stages = Object.values(u.stages).reduce((a, b) => a + b, 0);
            total += sign * (1 - push * 0.75 + u.hp / u.maxHp - (STATUS_COST[u.status] ?? 0) + stages * 0.05 * (1 - push) + (u.veil ? 0.2 : 0));
        }
    });
    // 同じなら、近づいているほうを取る（逃げ合いにしない）
    const foes = unitsOf(game, 1 - seat).filter(f => !f.fainted);
    for (const u of unitsOf(game, seat)) if (!u.fainted && foes.length) total -= Math.min(...foes.map(f => dist(u, f))) * (0.003 + push * 0.05);
    // 判定で上回る形にできる手は、はっきり上にする
    if (push) total += push * 2 * Math.sign(hpScore(game, seat) - hpScore(game, 1 - seat));
    return total;
}

export function searchAction(s, seat, candidates = SEARCH_CANDIDATES) {
    const list = [];
    if (!bestAction(s, seat, list)) return null;
    list.sort((a, b) => (less(a.tie, b.tie) ? -1 : 1));
    // 同じポケモン・技・相手は、いちばんよい行き先だけを候補にする。版7は、それより安全な行き先も1つ読む（数には入れない）
    // リーグ戦の相手は、難しくなりすぎるので、前の版の読みのままにする（ヒントなど、自分の側は新しい読み）
    const wider = verOf(s) >= 7 && !(s.options.league && s.players[seat].isCPU);
    const threats = wider ? threatMap(s, seat) : null;
    const push = pushOf(s, seat);
    const seen = new Map(); // 技の組 → 最初の行き先で受けそうなダメージ（もう足さないなら null）
    let best = null;
    for (const { command } of list) {
        const id = `${command.unit}:${command.move}:${command.target}`;
        const risk = threats ? danger(s, seat, threats, unitsOf(s, seat)[command.unit], command.to) : null;
        if (!seen.has(id)) seen.set(id, risk);
        else {
            const first = seen.get(id);
            // 版8で仕掛けるときは、攻撃しない手の安全な行き先は読まない（離れて待つ手に戻ってしまう）
            if (first === null || risk > first - SAFER_BY || (push && command.move === null)) continue;
            seen.set(id, null);
        }
        const score = evaluate(playOut(s, seat, command), seat, push);
        // 同じ点なら、1手だけを見て上だった手
        if (!best || score > best.score + 1e-9) best = { score, command };
        if (seen.size >= candidates) break;
    }
    return best.command;
}

// ジムめぐりは、難しさの表のとおりになるように、1手だけを見る。版1・版2も今までと同じ手
// options.ai が 'one' の対戦（バトルファクトリーの序盤）も、1手だけを見る
function strongAction(game, seat) {
    return verOf(game) >= 3 && !game.options.gym && game.options.ai !== 'one' ? searchAction(game, seat) : bestAction(game, seat);
}

// 次の手（seat の席が今打てる操作）。打てなければ null
export function chooseCommand(game, seat, level = levelOf(game)) {
    if (!game.actors().includes(seat)) return null;
    if (game.phase === 'setup') return { type: 'team', team: cpuTeam(game.options.seed, seat, level, game.ver) };
    level = normalizeLevel(level);
    if (level === 'strong') return strongAction(game, seat) ?? { type: 'end' };
    const i = unitsOf(game, seat).findIndex(u => !u.fainted && !u.acted);
    if (i < 0) return { type: 'end' };
    if (level === 'easy') {
        const random = createRandom(((game.options.seed ^ Math.imul(game.commands.length + 1, 0x9E3779B1)) >>> 0));
        if (random() >= EASY_SENSIBLE) {
            // 動ける先に動くだけの手と、攻撃できる手（先・技・相手）のすべてから、無作為に1つ
            const cells = reachable(game, seat, i);
            const options = [...cells.values()].map(c => ({ to: { x: c.x, y: c.y }, move: null, target: null }));
            for (const o of attackOptions(game, seat, i, cells)) options.push({ to: o.to, move: o.move, target: o.target });
            const u = unitsOf(game, seat)[i];
            u.moves.forEach((moveId, m) => {
                if (isSelfMove(moveId) && selfUsable(game, u, moveId)) options.push({ to: { x: u.x, y: u.y }, move: m, target: null });
            });
            const pick = options[Math.floor(random() * options.length)];
            return { type: 'act', unit: i, to: pick.to, move: pick.move, target: pick.target };
        }
    }
    return { type: 'auto', unit: i };
}

// ヒント：その席のおすすめの手（つよい CPU と同じ考え方）。状態は変えない
export function suggest(game, seat) {
    return chooseCommand(game, seat, 'strong');
}

// CPU の席を1手進める。進めたら true
export function runCpuStep(game) {
    const seat = game.actors().find(s => game.players[s].isCPU);
    if (seat === undefined) return false;
    const command = chooseCommand(game, seat);
    if (!command) return false;
    return game.applyCommand(seat, command);
}
