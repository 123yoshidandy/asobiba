/**
 * CPU の戦略
 * runCpuStep(game) で、操作が必要な CPU（部屋を出た人の代わりも含む）を1手だけ進める
 *
 * - 初期配置: 周りのタイルの出やすさ（点の数）と資源の種類が多い頂点に置き、道はその先の良い頂点へ向ける
 * - 手番: 騎士で自分のタイルの盗賊を追い払う → サイコロ → 都市 → 開拓地 → 道 → 発展カード の順に建てる
 *   足りない資源が少しなら、余っている資源を銀行と交換して建てる
 * - 盗賊: 一番点の高い相手の、よく出るタイルに置く
 * - 航海: 道と船のうち、まだ届いていない良い角（小さな島は高く見る）へ近づく1本を選ぶ
 * - 交渉の持ちかけ: 建てたいものに1枚だけ足りず銀行でもそろわないとき、1枚対1枚で持ちかける（通常モードだけ）
 * - 交渉の返事: 渡す枚数以上をもらえて目標に近づくときに受ける（同じ相手からは1手番に1回。勝ちに近い相手からは受けない）
 *
 * 実際に打つ CPU は、人間のように見落とす（CASUAL）。アシストのおすすめ（suggest）は見落とさない（SHARP）
 * - 場所の良さを少し見誤る・銀行との交換や、ついでに建てられる物に気づかないことがある
 * - 盗賊は、点の高い人を狙わず、自分の建物がないタイルから選ぶ
 * 見落としは手番（巡）ごと・席ごとに決まる（同じ手番の途中で考えが変わらない）。ゲームの乱数は使わない
 */

import {
    RESOURCES, COSTS, countCards, hasCards, emptyCards, BANK_SIZE
} from './game.js';
import { pips, otherEnd, roadEdge, shipEdge } from './board.js';
import { createNormalizeLevel } from './cpu-levels.js';

const isControlledByCpu = (player) => player.isCPU || player.proxy;

// seat の人が、持ちかけられた交渉にまだ答えていないか
const isAnsweringTrade = (game, seat) => Boolean(game.trade) && seat !== game.trade.from && !game.trade.responses[seat];
// 交渉に、まだ答えていない人間がいるか
const humanAnswering = (game) => game.players.some(p => !isControlledByCpu(p) && isAnsweringTrade(game, p.id));

// 操作が必要な CPU の席（いなければ null）
export function cpuActor(game) {
    // リアルタイムモードでは、CPU が交互に動くよう、記録の長さで順番をずらす
    const actors = game.actors();
    const shift = (game.isRealtimePlay() || game.isRealtimeSetup()) && actors.length ? game.commands.length % actors.length : 0;
    const actor = [...actors.slice(shift), ...actors.slice(0, shift)].find(id => {
        const player = game.players[id];
        // 交渉を持ちかけた人は、相手の返事を待つ
        // 抜けた人の代わりの CPU は、全員が答え終わったら動く（次の操作で交渉が終わる）
        if (game.trade && id === game.trade.from && game.players.some(p => isAnsweringTrade(game, p.id))) return false;
        // 交渉には人間が先に答える（人間が受ければ、CPU より先に交換が決まる）
        if (isAnsweringTrade(game, id) && humanAnswering(game)) return false;
        return isControlledByCpu(player);
    });
    return actor ?? null;
}

export const isCpuTurn = (game) => game.phase !== 'end' && cpuActor(game) !== null;

// ===== 判断の精度 =====

// 0〜1 の値。シード・手番（巡）・席・項目から決まるので、同じ手番の中では同じ値になる
function hash01(...parts) {
    let h = 2166136261;
    parts.forEach(part => {
        h ^= part >>> 0;
        h = Math.imul(h, 16777619);
        h ^= h >>> 15;
        h = Math.imul(h, 2246822507);
        h ^= h >>> 13;
    });
    return (h >>> 0) / 2 ** 32;
}

// 見落としの種類（hash01 の項目）
const NOTICE = { bankTrade: 1, extraBuild: 2, devCard: 3, valueNoise: 4, robber: 5, build: 6, offer: 7 };

// SHARP：見落とさない（アシストのおすすめ）
const SHARP = { casual: false, random: false, noise: () => 0, overlooks: () => false };

// 人間のように見落とす度合い（実際に打つ CPU）
// noise：場所の良さの見誤り（点の数で ±この幅。良い場所は 12 前後）／ほかは、手番ごとに気づかない割合
// random：盗賊・独占・収穫の選び方を無作為にする
export const CASUAL = {
    normal: { noise: 9, bankTrade: 0.85, extraBuild: 0.8, devCard: 0.5, build: 0.3, offer: 0.5, random: false },
    easy: { noise: 12, bankTrade: 0.95, extraBuild: 0.9, devCard: 0.7, build: 0.6, offer: 0.7, random: true }
};
function casualMind(game, seat, habits) {
    const key = (kind, id = 0) => hash01(game.seed, game.turnNumber, seat, kind, id);
    return {
        casual: true,
        random: habits.random,
        noise: (id) => (key(NOTICE.valueNoise, id) * 2 - 1) * habits.noise,
        overlooks: (what) => key(NOTICE[what]) < habits[what],
        pick: (id) => key(NOTICE.robber, id)
    };
}

// 配列から、mind の乱れで1つ選ぶ
const pickAny = (mind, id, items) => items[Math.floor(mind.pick(id) * items.length)];

// CPU の強さ（ローカル対戦のタイトル画面で選ぶ）
// やさしい：ふつうより大きく見誤り、見落とす／ふつう：見落とす／つよい：見落とさない（SHARP）
// オンライン対戦の CPU の強さは、部屋の設定（level）で選ぶ
export const CPU_LEVELS = { easy: 'やさしい', normal: 'ふつう', strong: 'つよい' };
// 旧い id（hard など）や、知らない値を、今の id（easy / normal / strong）に直す。保存・部屋・画面の読み込みで通す
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy', beginner: 'easy' } });
const mindOf = (game, seat, level) => (level === 'strong' ? SHARP : casualMind(game, seat, CASUAL[level]));

// 実際に打つ CPU の手（強さが、つよくなければ見落としあり）。CPU から交渉を持ちかけるのはここだけで、おすすめ（suggest）には含めない
export const chooseCpuCommand = (game, seat, level = 'normal') => {
    const mind = mindOf(game, seat, normalizeLevel(level));
    return offerCommand(game, seat, mind) ?? chooseCommand(game, seat, mind);
};

// ===== リアルタイムモードの初期配置 =====
// 早い者勝ちなので、CPU がすぐ置くと良い場所を先に取ってしまう。人間が場所を選ぶくらいの間を置いて、1つずつ置く
// 間はローカル対戦のコントローラーとサーバーが測る（ゲームは時刻を使わない）

export const SETUP_CPU_DELAY_MS = { settlement: 4000, settlementSpread: 3000, road: 1500 }; // 開拓地は 4〜7秒、道は 1.5秒

// 初期配置を置く CPU の席（リアルタイムモードの初期配置のときだけ）
// CPU は人間が置き終わってから置く（人間が先に好きな場所を選べるように）
export function setupCpuSeats(game) {
    if (!game.isRealtimeSetup()) return [];
    const actors = game.actors();
    if (actors.some(id => !isControlledByCpu(game.players[id]))) return [];
    return actors;
}

// seat の CPU が次の1つを置くまでの間（ms）。開拓地の間は、シード・席・置いた数から決める
export function setupCpuDelay(game, seat) {
    if (game.setupStepOf(seat) === 'road') return SETUP_CPU_DELAY_MS.road;
    const spread = hash01(game.seed, seat, game.setupCounts[seat], 6) * SETUP_CPU_DELAY_MS.settlementSpread;
    return SETUP_CPU_DELAY_MS.settlement + Math.round(spread);
}

// CPU を1手進める（seat を省くと、操作が必要な CPU から選ぶ）。進めたら true
export function runCpuStep(game, seat = cpuActor(game), level = 'normal') {
    if (seat === null) return false;
    const command = chooseCpuCommand(game, seat, level);
    if (game.applyCommand(seat, command)) return true;
    // 考えた手が通らなかったら、手番を進めて止まらないようにする
    if ((game.isRealtimePlay() || seat === game.currentPlayerIndex) && game.applyCommand(seat, { type: 'endTurn' })) return true;
    throw new Error(`CPU の手を決められませんでした: ${JSON.stringify(command)} ${game.lastError}`);
}

export function chooseCommand(game, seat, mind = SHARP) {
    const pending = game.pendingOf(seat);
    if (pending?.type === 'discard') {
        return { type: 'discard', cards: chooseDiscard(game, seat, pending.remaining[seat], mind) };
    }
    if (game.trade && seat !== game.trade.from && !game.trade.responses[seat]) {
        return { type: 'respondTrade', id: game.trade.id, accept: wantsTrade(game, seat, mind) && game.tradeStands() };
    }
    if (game.phase === 'setup') return chooseSetup(game, seat, mind);
    if (pending?.type === 'robber') return chooseRobber(game, seat, mind);
    if (pending?.type === 'roadBuilding') return { type: 'build', ...(chooseLink(game, seat, mind) ?? game.freeSpots(seat)[0]) };
    return chooseTurn(game, seat, mind);
}

// 人間へのアシスト：seat の人が今操作するなら、CPU ならどうするか（command）と、次に建てたいもの（goal）
// CPU の判断はみんなに見えている情報だけを使うので、ビューに入れても他人の手札はわからない
export function suggest(game, seat) {
    if (game.phase === 'end' || !game.actors().includes(seat)) return null;
    // 交渉を持ちかけている間は、返事を見て相手を選ぶ（おすすめはしない）
    if (game.trade && seat === game.trade.from) return null;
    const command = chooseCommand(game, seat);
    const acting = game.isRealtimePlay() ? !game.done[seat] && !game.pendingOf(seat) : !game.pending && !game.trade && seat === game.currentPlayerIndex;
    const goal = game.phase === 'play' && acting ? buildGoal(game, seat) : null;
    return { command, goal };
}

// 次に建てたいもの { piece, at, missing }（missing は足りない資源）。自分の番でなくても決める（作戦の表示に使う）
export function buildGoal(game, seat) {
    if (game.phase !== 'play') return null;
    const target = buildTarget(game, seat);
    if (!target) return null;
    const hand = game.players[seat].hand;
    const missing = Object.fromEntries(RESOURCES.map(r => [r, Math.max(0, (COSTS[target.piece][r] ?? 0) - hand[r])]));
    return { piece: target.piece, at: target.at, missing };
}

// ===== 評価 =====

// 頂点の価値（周りのタイルの点の数と、資源の種類・港）。mind が見誤る分を足す
function vertexValue(game, vertex, player, mind = SHARP) {
    return exactVertexValue(game, vertex, player) + mind.noise(vertex);
}

function exactVertexValue(game, vertex, player) {
    const hexes = game.geometry.vertices[vertex].hexes.map(id => ({ ...game.board.hexes[id], id }));
    const kinds = new Set();
    let value = 0;
    hexes.forEach(hex => {
        if (!RESOURCES.includes(hex.terrain)) return;
        let p = pips(hex.number);
        if (hex.id === game.robber) p *= 0.5;
        // 持っていない資源は少し高く見る
        if (player && !ownsResource(game, player.id, hex.terrain)) p *= 1.2;
        value += p;
        kinds.add(hex.terrain);
    });
    value += kinds.size * 0.8;
    if (game.harbors[vertex]) value += 1;
    // 航海：まだ入っていない小さな島は、島の点の分だけ高く見る
    if (player && game.newIsland(player.id, vertex)) value += 8;
    return value;
}

function ownsResource(game, playerId, resource) {
    return game.buildings.some((b, v) => b?.owner === playerId
        && game.geometry.vertices[v].hexes.some(id => game.board.hexes[id].terrain === resource));
}

const best = (items, score) => items.reduce((top, item) => {
    const s = score(item);
    return top === null || s > top.score ? { item, score: s } : top;
}, null)?.item;

// ===== 初期配置 =====

function chooseSetup(game, seat, mind) {
    const player = game.players[seat];
    const step = game.setupStepOf(seat);
    const last = game.setupLastOf(seat);
    if (step === 'settlement') {
        return { type: 'build', piece: 'settlement', at: best(game.settlementSpots(seat), v => vertexValue(game, v, player, mind)) };
    }
    // 道は、その先に開拓地を置ける良い頂点がある向きへ
    const options = [
        ...game.roadSpots(seat).map(at => ({ piece: 'road', at })),
        ...game.shipSpots(seat).map(at => ({ piece: 'ship', at }))
    ];
    const choice = best(options, ({ piece, at }) => {
        const end = otherEnd(at, last, game.geometry);
        const nexts = game.geometry.vertices[end].neighbors.filter(v => v !== last && game.canPlaceSettlementAt(v));
        return Math.max(0, ...nexts.map(v => vertexValue(game, v, player, mind))) - (piece === 'ship' ? 0.1 : 0);
    });
    return { type: 'build', ...choice };
}

// ===== 盗賊 =====

const ROBBER_CHOICES = 3; // 見落としありの CPU は、よさそうなタイルのうち上位この数から選ぶ

function chooseRobber(game, seat, mind) {
    // 見落としありの CPU は、点の高い人を狙わず、相手をみな同じに見る（人間ばかり狙われると不快なため）
    const leaderPoints = (owner) => (mind.casual ? 1 : game.points(owner, { hidden: false }) + 1);
    const hexes = game.geometry.hexes.map(h => h.id).filter(id => id !== game.robber && game.board.hexes[id].terrain !== 'sea');
    if (mind.random) {
        const hex = pickAny(mind, 0, hexes);
        const victims = game.robberVictims(seat, hex);
        return { type: 'moveRobber', hex, victim: victims.length ? pickAny(mind, 1, victims) : null };
    }
    const scoreHex = (id) => {
        let score = 0;
        game.geometry.hexes[id].vertices.forEach(v => {
            const b = game.buildings[v];
            if (!b) return;
            const weight = b.type === 'city' ? 2 : 1;
            score += b.owner === seat ? -10 * weight : weight * leaderPoints(b.owner);
        });
        return score * (1 + pips(game.board.hexes[id].number)) + (game.robberVictims(seat, id).length > 0 ? 1 : 0);
    };
    let hex = best(hexes, scoreHex);
    if (mind.casual) {
        const ranked = hexes.filter(id => scoreHex(id) > 0).sort((a, b) => scoreHex(b) - scoreHex(a)).slice(0, ROBBER_CHOICES);
        if (ranked.length) hex = ranked[Math.floor(mind.pick(0) * ranked.length)];
    }
    const victims = game.robberVictims(seat, hex);
    let victim = victims.length ? best(victims, o => game.points(o, { hidden: false }) * 10 + countCards(game.players[o].hand)) : null;
    if (mind.casual && victims.length) victim = victims[Math.floor(mind.pick(1) * victims.length)];
    return { type: 'moveRobber', hex, victim };
}

// ===== 手番 =====

function chooseTurn(game, seat, mind) {
    const player = game.players[seat];
    const playable = game.playableDevCards(seat);

    // 自分のタイルに盗賊がいれば、サイコロの前でも騎士で追い払う
    if (playable.includes('knight') && robberHurts(game, seat)) return { type: 'playDev', card: 'knight' };
    if (!game.rolled) return { type: 'roll' };

    const target = buildTarget(game, seat, mind);
    if (target) {
        if (hasCards(player.hand, COSTS[target.piece]) && !mind.overlooks('build')) return { type: 'build', piece: target.piece, at: target.at };
        const trade = mind.overlooks('bankTrade') ? null : planBankTrade(game, seat, COSTS[target.piece]);
        if (trade) return { type: 'bankTrade', ...trade };
    }
    const extra = mind.overlooks('extraBuild') ? null : extraBuild(game, seat, target, mind);
    if (extra) return { type: 'build', ...extra };
    if (playable.includes('yearOfPlenty')) {
        const cost = target ? COSTS[target.piece] : COSTS.city;
        const resources = mind.random ? randomPlentyPick(game, mind) : yearOfPlentyPick(game, player, cost);
        return { type: 'playDev', card: 'yearOfPlenty', resources };
    }
    if (playable.includes('monopoly')) {
        const resource = mind.random ? pickAny(mind, 2, RESOURCES) : monopolyPick(game, player, target ? COSTS[target.piece] : COSTS.city);
        if (resource) return { type: 'playDev', card: 'monopoly', resource };
    }
    if (playable.includes('roadBuilding') && game.settlementSpots(seat).length === 0 && game.freeSpots(seat).length > 0) {
        return { type: 'playDev', card: 'roadBuilding' };
    }
    if (playable.includes('knight') && (game.points(seat) >= game.winPoints - 2 || player.knights + 1 >= 3)) {
        return { type: 'playDev', card: 'knight' };
    }
    if (game.devDeck.length > 0 && hasCards(player.hand, COSTS.devCard) && !mind.overlooks('devCard')) {
        // 開拓地や都市のための資源は残しておく
        const keepFor = target && !isLink(target.piece) ? COSTS[target.piece] : null;
        if (!keepFor || !RESOURCES.some(r => (COSTS.devCard[r] ?? 0) > 0 && player.hand[r] - (COSTS.devCard[r] ?? 0) < (keepFor[r] ?? 0))) {
            return { type: 'buyDevCard' };
        }
    }
    return { type: 'endTurn' };
}

function robberHurts(game, seat) {
    return game.geometry.hexes[game.robber].vertices.some(v => game.buildings[v]?.owner === seat) && game.board.hexes[game.robber].number !== null;
}

const EARLY_POINTS = 6; // これより少ないうちは、都市より開拓地・道で広げるのを優先する

// 次に建てたいもの { piece, at }
// 都市と「広げる手」（開拓地。置ける場所がなければ、開拓地を置ける場所へ向かう道）のうち、足りない資源が少ないほう
// 序盤は広げる手を優先し、足りない資源が都市より1枚多いくらいまでなら広げる
function buildTarget(game, seat, mind = SHARP) {
    const player = game.players[seat];
    let city = null;
    if (player.pieces.city > 0) {
        const cities = game.citySpots(seat);
        if (cities.length) city = { piece: 'city', at: best(cities, v => vertexValue(game, v, null, mind)) };
    }
    let expand = null;
    if (player.pieces.settlement > 0) {
        const spots = game.settlementSpots(seat);
        if (spots.length) {
            expand = { piece: 'settlement', at: best(spots, v => vertexValue(game, v, player, mind)) };
        } else {
            expand = chooseLink(game, seat, mind, { towardSpot: true });
        }
    }
    if (city && expand) {
        const lack = (target) => RESOURCES.reduce((n, r) => n + Math.max(0, (COSTS[target.piece][r] ?? 0) - player.hand[r]), 0);
        const allowance = game.points(seat) < EARLY_POINTS ? 1 : -1;
        return lack(expand) <= lack(city) + allowance ? expand : city;
    }
    if (city || expand) return city ?? expand;
    // 広げる先がなければ、道を長くする
    return chooseLink(game, seat, mind);
}

// 目標のほかに建てる物 { piece, at }
// 開拓地・都市は、建てられるなら建てる
// 道は、木材とレンガが2枚以上ずつあるときだけ（1枚ずつ残り、開拓地の材料を揃えられる。道ばかりにもならない）
function extraBuild(game, seat, target, mind) {
    const player = game.players[seat];
    if (target?.piece !== 'city' && player.pieces.city > 0 && hasCards(player.hand, COSTS.city)) {
        const cities = game.citySpots(seat);
        if (cities.length) return { piece: 'city', at: best(cities, v => vertexValue(game, v, null, mind)) };
    }
    if (target?.piece !== 'settlement' && player.pieces.settlement > 0 && hasCards(player.hand, COSTS.settlement)) {
        const spots = game.settlementSpots(seat);
        if (spots.length) return { piece: 'settlement', at: best(spots, v => vertexValue(game, v, player, mind)) };
    }
    if (!isLink(target?.piece)) {
        const link = chooseLink(game, seat, mind);
        if (link && RESOURCES.every(r => player.hand[r] >= (COSTS[link.piece][r] ?? 0) * 2)) return link;
    }
    return null;
}

const isLink = (piece) => piece === 'road' || piece === 'ship';

// 次に伸ばす道か船 { piece, at }（置けなければ null）
function chooseLink(game, seat, mind = SHARP, options = {}) {
    if (game.sea) return chooseSeaLink(game, seat, mind, options);
    if (game.players[seat].pieces.road === 0) return null;
    const at = chooseRoad(game, seat, mind, options);
    return at === null || at === undefined ? null : { piece: 'road', at };
}

const SEA_REACH = 5; // 何本先の角まで目指すか
const PIECE_STEP = 1.5; // 1本ぶんの手間（角の価値から引く）

// 航海：まだ自分の道・船が届いていない角へ、いちばん割のよい1本を選ぶ
function chooseSeaLink(game, seat, mind, { towardSpot = false } = {}) {
    const player = game.players[seat];
    const spots = game.freeSpots(seat);
    if (spots.length === 0) return null;
    const { vertices } = game.geometry;
    const mine = (v) => game.buildings[v]?.owner === seat;
    const touched = new Set(game.geometry.edges.filter(e => game.roads[e.id] === seat || game.ships[e.id] === seat).flatMap(e => [e.a, e.b]));
    const values = new Map();
    const valueOf = (v) => {
        if (!values.has(v)) values.set(v, touched.has(v) || !game.canPlaceSettlementAt(v) ? null : vertexValue(game, v, player, mind));
        return values.get(v);
    };
    const scoreSpot = ({ piece, at }) => {
        const fits = piece === 'ship' ? shipEdge : roadEdge;
        const { a, b } = game.geometry.edges[at];
        let score = 0;
        // 置いた辺の両端から、同じ種類でたどる
        const seen = new Set([a, b]);
        let frontier = [a, b].filter(v => !game.buildings[v] || mine(v));
        for (let used = 1; used <= SEA_REACH && frontier.length; used++) {
            const next = [];
            frontier.forEach(v => {
                const value = valueOf(v);
                if (value !== null) score = Math.max(score, value - used * PIECE_STEP);
                vertices[v].edges.forEach(e => {
                    const n = otherEnd(e, v, game.geometry);
                    if (seen.has(n) || game.roads[e] !== null || game.ships[e] !== null || !fits(game.board, e)) return;
                    if (game.buildings[n] && !mine(n)) return;
                    seen.add(n);
                    next.push(n);
                });
            });
            frontier = next;
        }
        return score;
    };
    const scored = spots.map(spot => ({ spot, score: scoreSpot(spot) }));
    const top = best(scored, item => item.score);
    if (towardSpot && !(top.score > 0)) return null;
    return top.spot;
}

// 道を置く辺。開拓地を置ける良い頂点へ近づく辺を選ぶ（なければ、道を長くする辺）
// towardSpot：開拓地を置ける頂点へ近づく辺がなければ null
function chooseRoad(game, seat, mind = SHARP, { towardSpot = false } = {}) {
    const player = game.players[seat];
    const edges = game.roadSpots(seat);
    if (edges.length === 0) return null;
    const scoreEdge = (e) => {
        const { a, b } = game.geometry.edges[e];
        let score = 0;
        [a, b].forEach(start => {
            // start から2辺先までの、開拓地を置ける頂点
            const seen = new Map([[start, 0]]);
            let frontier = [start];
            for (let depth = 1; depth <= 2; depth++) {
                const next = [];
                frontier.forEach(v => game.geometry.vertices[v].neighbors.forEach(n => {
                    if (seen.has(n) || (game.buildings[n] && game.buildings[n].owner !== seat)) return;
                    seen.set(n, depth);
                    next.push(n);
                }));
                frontier = next;
            }
            seen.forEach((depth, v) => {
                if (game.canPlaceSettlementAt(v)) score = Math.max(score, vertexValue(game, v, player, mind) - depth * 1.5);
            });
        });
        return score;
    };
    const edge = best(edges, scoreEdge);
    if (towardSpot && !(scoreEdge(edge) > 0)) return null;
    return edge;
}

// cost に足りない資源を、余っている資源と銀行で交換する手（全部まかなえなくても、1枚ずつ近づける）
function planBankTrade(game, seat, cost) {
    const hand = game.players[seat].hand;
    const lack = (r) => (cost[r] ?? 0) - hand[r];
    const missing = RESOURCES.filter(r => lack(r) > 0 && game.bank[r] > 0);
    if (missing.length === 0) return null;
    // cost に使わない分が交換の比率以上ある資源のうち、交換したあとも一番多く余るもの
    const spare = (r) => hand[r] - (cost[r] ?? 0) - game.tradeRatio(seat, r);
    const givable = RESOURCES.filter(r => spare(r) >= 0);
    if (givable.length === 0) return null;
    return { give: best(givable, spare), get: best(missing, lack) };
}

const MONOPOLY_MIN = 3; // 足りない分がそろわないときは、この枚数より少ないうちは独占を持っておく

// 独占する資源（まだ使わないなら null）。ほかの人が持つ合計は、銀行の残りと自分の手札から分かる
function monopolyPick(game, player, cost) {
    const held = (r) => BANK_SIZE - game.bank[r] - player.hand[r];
    const lack = (r) => Math.max(0, (cost[r] ?? 0) - player.hand[r]);
    const resource = best(RESOURCES, r => held(r) + 2 * Math.min(lack(r), held(r)));
    const fills = lack(resource) > 0 && held(resource) >= lack(resource);
    return fills || held(resource) >= MONOPOLY_MIN ? resource : null;
}

function yearOfPlentyPick(game, player, cost) {
    const hand = { ...player.hand };
    const picks = [];
    for (let i = 0; i < 2; i++) {
        const r = best(RESOURCES.filter(x => game.bank[x] - picks.filter(p => p === x).length > 0), x => (cost[x] ?? 0) - hand[x]);
        picks.push(r);
        hand[r]++;
    }
    return picks;
}

function randomPlentyPick(game, mind) {
    const left = { ...game.bank };
    return [3, 4].map(id => {
        const resource = pickAny(mind, id, RESOURCES.filter(r => left[r] > 0));
        left[resource]--;
        return resource;
    });
}

// ===== 交渉を持ちかける =====

const OFFER_MAX_WAIT = 4; // 断られ続けたときに、次に持ちかけるまで空ける自分の手番の数の上限

// この手番にまだ持ちかけていなくて、断られ続けた分の間が空いているか（記録から数える）
function mayOffer(game, seat) {
    let turns = null; // 最後に持ちかけてから終えた、自分の手番の数（持ちかけたことがなければ null）
    let fails = 0;    // 続けて成立しなかった数
    let open = false;
    game.commands.forEach(command => {
        if (command.type === 'offerTrade' && command.playerId === seat) {
            turns = 0;
            fails++;
            open = true;
        } else if (command.type === 'respondTrade' && command.accept && open) {
            fails = 0;
            open = false;
        } else if (command.type === 'endTurn' && command.playerId === seat) {
            if (turns !== null) turns++;
            open = false;
        }
    });
    return turns === null || turns >= Math.max(1, Math.min(fails, OFFER_MAX_WAIT));
}

// 次に建てたいものに1枚だけ足りず、銀行でもそろわないときに、余りの1枚と交換を持ちかける（持ちかけないなら null）
// 通常モードだけ（リアルタイムモードは、交渉が同時に1つなので、人の交渉をふさがない）
function offerCommand(game, seat, mind) {
    if (game.mode !== 'classic' || game.phase !== 'play' || seat !== game.currentPlayerIndex) return null;
    if (!game.rolled || game.pending || game.trade) return null;
    // 勝ちに近い人がいるときは持ちかけない（受ける相手を選べないため）
    if (game.players.some(p => p.id !== seat && game.points(p.id, { hidden: false }) >= game.winPoints - 2)) return null;
    const playable = game.playableDevCards(seat);
    if (playable.includes('yearOfPlenty') || playable.includes('monopoly')) return null;
    if (mind.overlooks('offer')) return null;
    const target = buildTarget(game, seat, mind);
    if (!target) return null;
    const cost = COSTS[target.piece];
    const hand = game.players[seat].hand;
    if (lackCount(cost, hand) !== 1 || planBankTrade(game, seat, cost)) return null;
    const want = RESOURCES.find(r => (cost[r] ?? 0) > hand[r]);
    // ほかの人がだれも持っていない資源は頼まない（合計は、銀行の残りと自分の手札から分かる）
    if (BANK_SIZE - game.bank[want] - hand[want] <= 0) return null;
    const spares = RESOURCES.filter(r => hand[r] > (cost[r] ?? 0));
    if (spares.length === 0 || !mayOffer(game, seat)) return null;
    const give = best(spares, r => hand[r] - (cost[r] ?? 0));
    return { type: 'offerTrade', give: { ...emptyCards(), [give]: 1 }, get: { ...emptyCards(), [want]: 1 } };
}

// ===== 捨て札 =====

// 次に建てたいものの材料は残して、余っている資源から捨てる。余りで足りなければ、一番多いものから
function chooseDiscard(game, seat, count, mind) {
    const hand = { ...game.players[seat].hand };
    const target = buildTarget(game, seat, mind);
    const cost = target ? COSTS[target.piece] : COSTS.city;
    const spare = (r) => hand[r] - (cost[r] ?? 0);
    const cards = emptyCards();
    for (let i = 0; i < count; i++) {
        const held = RESOURCES.filter(r => hand[r] > 0);
        const spares = held.filter(r => spare(r) > 0);
        const r = spares.length ? best(spares, spare) : best(held, x => hand[x]);
        hand[r]--;
        cards[r]++;
    }
    return cards;
}

// ===== 交渉の返事 =====

const TRADE_LEADER_POINTS = 6; // この点以上の相手との交換は、建てられるようになるか、もらう方が多いときだけ

// その資源の n 枚目の価値。次に建てたいものに使う分が一番高く、ほかの建物に使える分が次、余りは低い
function cardValue(cost, resource, n) {
    if (n <= (cost[resource] ?? 0)) return 2;
    if (n <= Math.max(COSTS.city[resource] ?? 0, COSTS.settlement[resource] ?? 0, COSTS.devCard[resource] ?? 0)) return 1;
    return 0.5;
}

// 手札全体の価値。1枚ずつ足すので、まとめて渡すほど、建物に使う分まで食い込んで高くつく
function handValue(cost, hand) {
    return RESOURCES.reduce((sum, r) => {
        for (let n = 1; n <= hand[r]; n++) sum += cardValue(cost, r, n);
        return sum;
    }, 0);
}

const lackCount = (cost, hand) => RESOURCES.reduce((n, r) => n + Math.max(0, (cost[r] ?? 0) - hand[r]), 0);

// この手番（リアルタイムモードではこの巡）に、seat が from の交渉を受けたことがあるか
function tradedThisTurn(game, seat, from) {
    for (let i = game.events.length - 1; i >= 0; i--) {
        const event = game.events[i];
        if (event.type === 'roll') return false;
        if (event.type === 'trade' && event.from === from && event.to === seat) return true;
    }
    return false;
}

// 受けるのは、渡す枚数以上をもらえて、手札の価値が上がり、目標に近づく（か、2枚以上多くもらえる）とき
// 同じ相手から受けるのは、1手番に1回まで
function wantsTrade(game, seat, mind) {
    const { from, give, get } = game.trade;
    const hand = game.players[seat].hand;
    if (!hasCards(hand, get)) return false;
    const points = game.points(from, { hidden: false });
    if (points >= game.winPoints - 2 || tradedThisTurn(game, seat, from)) return false;
    const extra = countCards(give) - countCards(get);
    if (extra < 0) return false;

    const target = buildTarget(game, seat, mind);
    const cost = target ? COSTS[target.piece] : COSTS.city;
    const after = Object.fromEntries(RESOURCES.map(r => [r, hand[r] + give[r] - get[r]]));
    if (handValue(cost, after) <= handValue(cost, hand)) return false;
    const lack = lackCount(cost, after);
    const closer = lack < lackCount(cost, hand);
    if (points >= TRADE_LEADER_POINTS) return extra >= 2 || (closer && (extra > 0 || lack === 0));
    return closer || extra >= 2;
}
