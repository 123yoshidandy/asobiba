/**
 * CPU の判断（DOM に依存しない）
 * 見るのは自分のビューだけ（自分の役割と手札、公開された情報）。ほかの人の隠れた役割と手札はのぞかない
 *
 * 役割の推測：公開された行動（acts）から、各人が「ジムリーダーの味方らしい（＋）か、敵らしい（−）か」を点数にする（suspicions）
 * - リーダーを攻撃する・カードを奪う → 敵らしい。リーダーを回復する・ひんしから助ける → 味方らしい
 * - 味方らしい人を攻撃する → 敵らしい。敵らしい人を攻撃する → 味方らしい（回復・救助はその逆）
 * 自分の役割から、各人をどれだけ倒したいか（hostility）を決め、攻撃・イベント・回復・救助の相手を選ぶ
 *   ジムリーダー・トレーナー：敵らしい人を倒す。ロケット団員：リーダーは最後まで守り、ほかを倒す。挑戦者：リーダーを狙い、味方らしい人も倒す
 *
 * 強さ：やさしい（easy）・ふつう（normal）・つよい（strong）
 *   やさしい：ほとんど合法手からの無作為（EASY_SENSIBLE の割合だけ、ふつうと同じ判断）
 *   ふつう：上の推測で、攻撃・回復などの相手を選ぶ
 *   つよい：ふつうに加えて、倒れかけの相手にとどめを刺し（FINISH_BONUS）、自分の回復を早めに（HP が 7 割以下で）使う。
 *     自分の番の手は、見えないところをビューから仮に決めて終わりまで試し打ちし、選び直す
 * CPU の判断にはゲームの乱数を使わない（記録の再現がずれるため）。ビューから作った別の乱数を使う
 */

import Game from './game.js';
import { createRandom, shuffle } from './random.js';
import { CARDS, POKEMON, MODES, ROLES, buildDeck, leaderBonus, rolesFor } from './data.js';
import { createGameView, isRoleVisible } from './game-view.js';
import { createNormalizeLevel } from './cpu-levels.js';

export const EASY_SENSIBLE = 0.15; // やさしい CPU が、ふつうと同じ判断をする割合
const FINISH_BONUS = 0.6; // つよい CPU が、残り HP 1 につき攻撃の相手の点に足す分
export const LEVELS = {
    easy: { inference: true, wild: 0, attackBar: 0.2, easy: true },
    normal: { inference: true, wild: 0, attackBar: 0.2, blunder: 0.4 }, // 4 割の手は、打てる手から無作為（つよいとの差をつける）
    // rollout：自分の番の手は、見えないところを仮に決めて終わりまで試し打ちし、勝つことが多い手を選ぶ
    strong: { inference: true, wild: 0, attackBar: 0.2, strong: true, healAt: 0.7, rollout: { budget: 100, keep: 3, belief: 0.8, prior: 0.08, shape: 0.3 } }
};
// 旧い id（hard など）や、知らない値を、今の id（easy / normal / strong）に直す。保存・部屋の設定・画面の読み込みで通す
export const LEGACY_LEVELS = { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy', beginner: 'easy' };
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong', practice: 'easy', novice: 'easy', beginner: 'easy' } });

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const ROLE_SCORE = { leader: 10, trainer: 6, challenger: -6, rocket: -3 };

function viewRandom(view) {
    return createRandom((Math.imul(view.logTotal + 1, 2654435761) ^ Math.imul((view.you ?? 0) + 7, 40503) ^ (view.acts.length * 977)) >>> 0);
}

// ---------- 推測 ----------

// 各人がジムリーダーの味方らしいか（＋）、敵らしいか（−）
// やさしい CPU も、残りが 3 人以下になったら、すべての行動から推理する（終盤に味方を取り違えて、決着がつかなくなるのを防ぐ）
function fullInference(view, level) {
    return (LEVELS[level]?.inference ?? true) || view.players.filter(p => p.alive).length <= 3;
}

// memo：試し打ちの中で使い回す、行動の数え途中（rolloutTurn が1回ごとに作る）。試し打ちの行動の一覧は、始まりの memo.base 件が同じ
export function suspicions(view, level = 'normal', memo = null) {
    const full = fullInference(view, level);
    const known = view.players.map(p => p.role);
    const fixed = i => known[i] !== null;
    const leader = view.leader;
    const scoreOf = i => clamp(fixed(i) ? ROLE_SCORE[known[i]] : s[i], -3, 3);
    const count = (act) => {
        const a = act.from;
        if (fixed(a) && a !== view.you) return;
        const b = act.to;
        switch (act.type) {
            case 'attack':
                if (b === leader) s[a] -= 2 + (act.amount ?? 1);
                else if (full) s[a] -= 0.5 * scoreOf(b) * Math.min(3, act.amount ?? 1);
                break;
            case 'steal':
            case 'scrap':
                if (b === leader) s[a] -= 1.5;
                else if (full) s[a] -= 0.3 * scoreOf(b);
                break;
            case 'heal':
            case 'gift':
                if (b === leader) s[a] += 2;
                else if (full) s[a] += 0.4 * scoreOf(b);
                break;
            case 'rescue':
                if (b === leader) s[a] += 3;
                else if (full) s[a] += 0.7 * scoreOf(b);
                break;
            case 'area':
                if (a !== leader) s[a] -= full ? 0.8 : 0.4;
                break;
        }
    };
    let s;
    let from = 0;
    if (memo) {
        // 数え方は、自分の席・見えている役割・全部から推理するかで決まる
        const key = `${view.you}|${full}|${known.join()}`;
        let done = memo.scores.get(key);
        if (!done) {
            s = view.players.map(() => 0);
            for (let k = 0; k < memo.base; k++) count(view.acts[k]);
            memo.scores.set(key, done = s);
        }
        // この試し打ちで数えた分があれば、その続きから足す
        let now = memo.live.get(key);
        if (!now) memo.live.set(key, now = { n: memo.base, s: done.slice() });
        s = now.s;
        from = now.n;
        now.n = view.acts.length;
    } else s = view.players.map(() => 0);
    for (let k = from; k < view.acts.length; k++) count(view.acts[k]);
    if (memo) s = s.slice(); // このあと値を丸めるので、数え途中は残して写しを使う
    view.players.forEach((p, i) => { s[i] = fixed(i) ? ROLE_SCORE[known[i]] : clamp(s[i], -10, 10); });
    return s;
}

// 自分から見て、各人をどれだけ倒したいか（＋：倒したい、−：守りたい）
export function hostilities(view, level = 'normal', memo = null) {
    const me = view.you;
    const myRole = view.players[me].role;
    const s = suspicions(view, level, memo);
    const alive = view.players.filter(p => p.alive);
    const unknown = i => view.players[i].role === null;
    // まだ分からない役割の残り（配った役割から、見えている役割を引く）
    const pool = { leader: 0, trainer: 0, challenger: 0, rocket: 0 };
    view.roleList.forEach(r => { pool[r]++; });
    view.players.forEach(p => { if (p.role) pool[p.role]--; });
    if (fullInference(view, level)) {
        view.players.forEach((p, i) => {
            if (!unknown(i)) return;
            if (pool.trainer === 0) s[i] = Math.min(s[i], -6);                          // 残りは全員、リーダーの敵
            else if (pool.challenger === 0 && pool.rocket === 0) s[i] = Math.max(s[i], 6); // 残りはトレーナーだけ
        });
    }
    return view.players.map((p, i) => {
        if (i === me) return -10;
        if (!p.alive) return 0;
        switch (myRole) {
            case 'leader': return -s[i];
            case 'trainer': return p.role === 'leader' ? -10 : -s[i];
            case 'challenger':
                // ふつうの挑戦者は、序盤は潜む（リーダーをまだ攻撃しておらず、リーダーの HP に余裕があるうちは、攻撃で正体を明かさない）
                if (p.role === 'leader') return lurking(view, level, memo) ? 0.1 : 8;
                if (unknown(i) && pool.challenger === 0 && (LEVELS[level]?.inference ?? true)) return 1 + Math.max(0, s[i]);
                return s[i] * 0.8 + 0.2;
            case 'rocket': {
                // リーダーは最後に倒す。それまでは、劣勢な側を助ける：リーダーに余裕があればトレーナーらしい人、危なければ挑戦者らしい人を狙う
                if (p.role === 'leader') return alive.length > 2 ? -4 : 10;
                const leader = view.players[view.leader];
                const hp = leader.pokemon.filter(m => !m.fainted).reduce((sum, m) => sum + m.hp, 0);
                if (alive.length <= 3) return 2 + Math.max(0, -s[i]) * 0.5;
                return hp >= 5 ? 0.5 + Math.max(0, s[i]) * 0.5 - Math.max(0, -s[i]) * 0.2 : 1 + Math.max(0, -s[i]) * 0.5;
            }
            default: return 0;
        }
    });
}

// 挑戦者が潜んでいるか：まだリーダーを攻撃しておらず、リーダーの HP が 4 以上で、2 巡目まで
export function lurking(view, level = 'normal', memo = null) {
    if (!(LEVELS[level]?.inference ?? true) || !view.turn || view.turn.number > view.players.length * 2) return false;
    const me = view.you;
    const attacked = a => a.from === me && a.to === view.leader && a.type === 'attack';
    let from = 0;
    if (memo) {
        let done = memo.exposed.get(me);
        if (done === undefined) {
            done = false;
            for (let k = 0; k < memo.base && !done; k++) done = attacked(view.acts[k]);
            memo.exposed.set(me, done);
        }
        if (done) return false;
        from = memo.base;
    }
    for (let k = from; k < view.acts.length; k++) if (attacked(view.acts[k])) return false;
    const leader = view.players[view.leader];
    return leader.pokemon.reduce((sum, m) => sum + (m.fainted ? 0 : m.hp), 0) >= 4;
}

// ---------- 評価 ----------

function monValue(id, mode) {
    const d = POKEMON[id];
    const hp = mode === 'basic' ? d.hp : d.hpX;
    return hp + 2.5 * d.move.damage * d.move.hits + (d.ability ? 1 : 0) + (d.move.effect ? 0.5 : 0);
}

// 手札のカードの値打ち（捨てる・取るときに使う）
function cardValue(view, key) {
    const hand = view.hand ?? [];
    const count = hand.filter(c => c.key === key).length;
    const me = view.players[view.you];
    const battle = me.pokemon[me.battle];
    switch (key) {
        case 'yokete': return 6 - count;
        case 'kurae': return 6 - count;
        case 'potion': return 6.5;
        case 'revive': return 7;
        case 'articuno': return 4;
        case 'nugget': return 4.5;
        case 'fullHeal': return battle?.status ? 5 : 2;
        default:
            if (CARDS[key].kind === 'item') return battle?.item ? 2 : 4.5;
            return 3.5;
    }
}

function battleOf(view, seat) {
    const p = view.players[seat];
    return p.pokemon[p.battle];
}

// ---------- やさしい：合法手からの無作為 ----------

const pickOne = (list, random) => list[Math.floor(random() * list.length)];

// 無作為な合法手（決められない場面は null：ふつうの判断に任せる）。通らなければ、実行側が単純な手で進める
function randomCommand(view, random) {
    const hand = view.hand ?? [];
    if (view.phase === 'choose') {
        const offers = [...view.offers];
        const picks = [];
        while (picks.length < view.pick && offers.length) picks.push(offers.splice(Math.floor(random() * offers.length), 1)[0]);
        return { type: 'choose', picks };
    }
    const pr = view.prompt;
    if (pr) {
        const has = key => hand.some(c => c.key === key);
        switch (pr.kind) {
            case 'dodge': return { type: 'respond', choice: pickOne(['take', ...(has('yokete') ? ['yokete'] : []), ...(pr.event && has('articuno') ? ['articuno'] : [])], random) };
            case 'discardAttack': return { type: 'respond', choice: pickOne(['take', ...(has('kurae') ? ['kurae'] : []), ...(pr.canShield && has('articuno') ? ['articuno'] : [])], random) };
            case 'shield': return { type: 'respond', choice: pickOne(['pass', ...(has('articuno') ? ['articuno'] : [])], random) };
            case 'rescue': return { type: 'respond', choice: pickOne(['pass', ...hand.filter(c => c.key === 'potion' || c.key === 'revive').map(c => c.id)], random) };
            case 'pick': {
                const refs = view.cardRefs ?? [];
                return { type: 'respond', choice: refs.length ? pickOne(refs, random).id : pr.cards[0] };
            }
            case 'trim': {
                const ids = hand.map(c => c.id);
                const discards = [];
                while (discards.length < pr.count && ids.length) discards.push(ids.splice(Math.floor(random() * ids.length), 1)[0]);
                return { type: 'respond', discards };
            }
            default: return null;
        }
    }
    // 自分の番：使えるカード（相手や場所は無作為）と、番を終えるから無作為に（番を終えるは2倍の重み）
    const opt = view.options;
    const options = [{ type: 'end' }, { type: 'end' }];
    hand.forEach(c => {
        const o = opt.cards[c.id];
        if (!o || !(o.usable || o.targets?.length > 0)) return;
        const command = { type: 'play', card: c.id };
        if (o.targets?.length) {
            if (c.key === 'zapdos') command.targets = [pickOne(o.targets, random)];
            else command.target = pickOne(o.targets, random);
        }
        if (o.slots?.length) command.slot = pickOne(o.slots, random);
        // 玄人の回復：バトルポケモンに使えない相手は、ベンチに使う
        const slots = command.target !== undefined ? o.slots?.[command.target] : null;
        if (slots && !slots.includes(view.players[command.target].battle)) command.slot = slots[0];
        options.push(command);
    });
    return pickOne(options, random);
}

// ---------- 判断 ----------

// オンライン対戦のサーバー用の試し打ちの量。人の番になるまで CPU の手を続けて計算するので、試し打ちをしない
// （時間に収まる量まで減らすと、試し打ちをしない判断より強くならなかった）
export const ONLINE_ROLLOUT = null;

// rollout：つよいの試し打ちの量の上書き。null なら試し打ちをしない
export function chooseCommand(view, level = 'normal', random = viewRandom(view), rollout = undefined) {
    if (!view.myAction) return null;
    level = normalizeLevel(level);
    let conf = LEVELS[level];
    if (rollout !== undefined && conf.rollout) conf = { ...conf, rollout: rollout && { ...conf.rollout, ...rollout } };
    if (conf.easy && random() >= EASY_SENSIBLE) return randomCommand(view, random);
    return decide(view, level, conf, random);
}

// ヒント用の設定（CPU の強さによらない。迷わない前のふつうと同じ。役割の推測はふつうの level で行う）
const HINT_CONF = { inference: true, wild: 0, attackBar: 0.2 };

function decide(view, level, conf, random) {
    // ふつうは、ときどき（blunder の割合）打てる手から無作為に選ぶ
    if (conf.blunder && view.phase !== 'choose' && random() < conf.blunder) return randomCommand(view, random);
    if (view.phase === 'choose') {
        const picks = [...view.offers].sort((a, b) => monValue(b, view.mode) - monValue(a, view.mode)).slice(0, view.pick);
        return { type: 'choose', picks };
    }
    // 答え待ちで敵意を使うのは、救助を聞かれたときだけ
    if (view.prompt) return respond(view, view.prompt.kind === 'rescue' ? hostilities(view, level, conf.memo) : null, conf, random);
    const host = hostilities(view, level, conf.memo);
    const command = decideTurn(view, host, conf, random);
    return conf.rollout ? rolloutTurn(view, level, conf.rollout, command, random) : command;
}

// ---------- つよい：終わりまで試し打ち ----------

// まだ分からない人の役割の並べ方を、ありえるものすべて。公開された行動の推測に合うものほど、重くする
export function roleGuesses(view, level, belief) {
    const unknown = view.players.map((p, i) => i).filter(i => view.players[i].role === null);
    const rest = [...view.roleList];
    view.players.forEach(p => { if (p.role) rest.splice(rest.indexOf(p.role), 1); });
    const s = suspicions(view, level);
    const side = { leader: 1, trainer: 1, challenger: -1, rocket: 0 };
    const found = [];
    const walk = (k, left, roles, score) => {
        if (k === unknown.length) {
            found.push({ roles: [...roles], weight: Math.exp(belief * score) });
            return;
        }
        new Set(left).forEach(role => {
            const next = [...left];
            next.splice(next.indexOf(role), 1);
            walk(k + 1, next, [...roles, role], score + side[role] * s[unknown[k]]);
        });
    };
    walk(0, rest, [], 0);
    return { unknown, found, total: found.reduce((sum, g) => sum + g.weight, 0) };
}

// ビューから、試し打ち用の対局を作る。見えない役割・手札・捨て札・山札は、乱数で仮に決める
// 自分の番で、答え待ちがないとき（処理の列が空のとき）だけ使える
export function imagine(view, guesses, seed) {
    const random = createRandom(seed);
    const cards = buildDeck();
    const left = shuffle(cards.map(c => c.id), random);
    const take = id => left.splice(left.indexOf(id), 1)[0];
    const takeKey = key => take(left.find(id => cards[id].key === key));
    const hand = view.hand.map(c => take(c.id));
    const items = view.players.map(p => p.pokemon.map(m => (m.item === null ? null : takeKey(m.item))));
    let at = random() * guesses.total;
    const guess = guesses.found.find(g => (at -= g.weight) <= 0) ?? guesses.found[0];
    const sim = Object.create(Game.prototype);
    Object.assign(sim, {
        options: { seed, mode: view.mode }, mode: view.mode, random, cards,
        players: view.players.map((p, i) => ({
            id: i, name: p.name, isCPU: true, role: p.role ?? guess.roles[guesses.unknown.indexOf(i)], alive: p.alive,
            hand: i === view.you ? hand : left.splice(0, p.handCount),
            pokemon: p.pokemon.map((m, k) => ({ ...m, baseHp: baseHp(view, p, m), item: items[i][k] })),
            battle: p.battle, picked: true
        })),
        commands: [], logs: [], logTotal: view.logTotal, acts: view.acts.slice(), tasks: [], prompt: null,
        turn: { ...view.turn }, winners: [], winnerSide: null, lastError: null, lastWeather: null, phase: 'play', leader: view.leader
    });
    sim.discard = left.splice(0, view.discardCount);
    sim.deck = left;
    sim.log = () => { sim.logTotal++; };
    return sim;
}

// 基本ルールの最大 HP の上限に使う、もとの HP
function baseHp(view, player, mon) {
    const d = POKEMON[mon.id];
    return (view.mode === 'basic' ? d.hp : d.hpX) + (player.role === 'leader' ? leaderBonus(view.mode, view.players.length) : 0);
}

// 自分の番に打てる手
function turnCandidates(view) {
    const opt = view.options;
    const list = [{ type: 'end' }, ...opt.evolveSlots.map(evolve => ({ type: 'end', evolve }))];
    if (opt.canSwitch) list.push({ type: 'switch' });
    const seen = new Set();
    view.hand.forEach(c => {
        const o = opt.cards[c.id];
        if (!o || seen.has(c.key) || !(o.usable || o.targets?.length > 0)) return;
        seen.add(c.key);
        const play = extra => list.push({ type: 'play', card: c.id, ...extra });
        if (c.key === 'zapdos') {
            o.targets.forEach((a, i) => {
                play({ targets: [a] });
                o.targets.slice(i + 1).forEach(b => play({ targets: [a, b] }));
            });
        } else if (o.targets?.length) {
            o.targets.forEach(target => {
                if (o.slots) o.slots[target].forEach(slot => play({ target, slot }));
                else play({ target });
            });
        } else if (o.slots?.length) o.slots.forEach(slot => play({ slot }));
        else play({});
    });
    if (opt.bandTargets.length > 0) {
        const discards = view.hand.slice().sort((a, b) => cardValue(view, a.key) - cardValue(view, b.key)).slice(0, 2).map(c => c.id);
        opt.bandTargets.forEach(target => list.push({ type: 'band', discards, target }));
    }
    return list;
}

// 全員が、試し打ちをしないつよいの判断で、終わりまで打つ
const NO_ACTS = [];

// 試し打ちのビュー。行動の一覧は長いので、写さずにそのまま見せる（CPU は読むだけ）
// 答え待ちの番は、答えを決めるのに使う項目だけを作る（createGameView の同じ名前の項目と同じ値）
function simView(sim, seat) {
    const pr = sim.prompt;
    if (pr) {
        return {
            you: seat, mode: sim.mode, phase: sim.phase, leader: sim.leader, roleList: rolesFor(sim.players.length), turn: sim.turn,
            players: sim.players.map(p => ({
                id: p.id, alive: p.alive, role: isRoleVisible(sim, seat, p.id) ? p.role : null, handCount: p.hand.length, battle: p.battle,
                pokemon: p.pokemon.map(m => ({ id: m.id, hp: m.hp, maxHp: m.maxHp, status: m.status, fainted: m.fainted, item: m.item !== null ? sim.cards[m.item].key : null }))
            })),
            hand: sim.players[seat].hand.map(id => sim.cards[id]),
            myAction: true, prompt: { ...pr }, options: null, acts: sim.acts, logTotal: sim.logTotal,
            cardRefs: pr.kind === 'pick' ? pr.cards.map(id => sim.cards[id]) : null
        };
    }
    const acts = sim.acts;
    sim.acts = NO_ACTS;
    const view = createGameView(sim, seat, { since: Infinity, brief: true });
    sim.acts = acts;
    view.acts = acts;
    return view;
}

function playOut(sim, me, memo, until = Infinity) {
    const conf = { ...LEVELS.strong, rollout: null, memo: { ...memo, live: new Map() } };
    let early = null;
    for (let k = 0; k < 600 && !sim.isOver(); k++) {
        if (early === null && sim.turn.number >= until) early = teamShare(sim, me);
        const seat = sim.actors()[0];
        const view = simView(sim, seat);
        const command = decide(view, 'strong', conf, sim.random);
        if (command && step(sim, seat, command)) continue;
        if (!fallbackCommands(sim, seat).some(c => step(sim, seat, c))) break;
    }
    return early ?? (sim.isOver() ? (sim.winners.includes(me) ? 1 : 0) : teamShare(sim, me));
}

// 自分の側に残っている力の割合（仮に決めた役割で数える）
function teamShare(sim, me) {
    const team = p => ROLES[p.role].team;
    const mine = team(sim.players[me]);
    let own = 0;
    let all = 0;
    sim.players.forEach(p => {
        if (!p.alive) return;
        const power = 2 + p.pokemon.reduce((sum, m) => sum + (m.fainted ? 0 : m.hp), 0) + p.hand.length * 0.5;
        all += power;
        if (team(p) === mine) own += power;
    });
    return all ? own / all : 0;
}

// 試し打ちの1手（記録は残さない）。applyCommand と同じことを、写しを作らずに行う
function step(sim, seat, command) {
    if (sim.validate(seat, command)) return false;
    switch (command.type) {
        case 'choose': sim.doChoose(seat, command); break;
        case 'play': sim.doPlay(seat, command); break;
        case 'band': sim.doBand(seat, command); break;
        case 'switch': sim.doSwitch(seat); break;
        case 'end': sim.doEnd(seat, command.evolve === undefined || command.evolve === null ? {} : command); break;
        case 'respond': sim.doRespond(seat, command); break;
    }
    sim.run();
    return true;
}

const commandKey = c => JSON.stringify([c.type, c.card === undefined ? null : c.card, c.target ?? null, c.targets ?? null, c.slot ?? null, c.evolve ?? null]);

// 打てる手を同じ仮定で試し打ちし、勝った割合がいちばん高い手を選ぶ。prior：これまでの判断の手に足す分
function rolloutTurn(view, level, o, prior, random) {
    let entries = turnCandidates(view).map(command => ({ command, wins: 0, n: 0, bonus: commandKey(command) === commandKey(prior) ? o.prior : 0 }));
    if (entries.length < 2) return prior;
    const guesses = roleGuesses(view, level, o.belief);
    const seed = Math.floor(random() * 2 ** 31);
    const score = e => (e.n ? e.wins / e.n : 0) + e.bonus;
    const memo = { base: view.acts.length, scores: new Map(), exposed: new Map() };
    let sample = 0;
    let budget = o.budget;
    // 全部を少しずつ試し、良いものに絞って試し足す
    for (const size of [entries.length, o.keep]) {
        entries = entries.sort((a, b) => score(b) - score(a)).slice(0, size);
        const times = Math.max(1, Math.floor(budget / 2 / entries.length));
        for (let k = 0; k < times; k++, sample++) {
            for (const entry of entries) {
                const sim = imagine(view, guesses, (seed + sample * 7919) >>> 0);
                if (!step(sim, view.you, entry.command)) continue;
                const share = playOut(sim, view.you, memo, view.turn.number + view.players.length);
                const won = sim.winners.includes(view.you) ? 1 : 0;
                entry.n++;
                entry.wins += won * (1 - o.shape) + share * o.shape;
            }
        }
    }
    return entries.sort((a, b) => score(b) - score(a))[0].command;
}

function respond(view, host, conf, random) {
    const pr = view.prompt;
    const hand = view.hand;
    const has = key => hand.some(c => c.key === key);
    switch (pr.kind) {
        case 'dodge': {
            // 眠っているときは「よけて！」を出せない（フリーザーの守りは出せる）
            const me = view.players[view.you];
            const awake = me.pokemon[me.battle]?.status !== 'sleep';
            if (awake && has('yokete') && !(conf.wild && random() < 0.15)) return { type: 'respond', choice: 'yokete' };
            if (pr.event && has('articuno')) return { type: 'respond', choice: 'articuno' };
            return { type: 'respond', choice: 'take' };
        }
        case 'discardAttack':
            if (has('kurae')) return { type: 'respond', choice: 'kurae' };
            if (pr.canShield && has('articuno')) return { type: 'respond', choice: 'articuno' };
            return { type: 'respond', choice: 'take' };
        case 'shield':
            if (pr.card === 'farfetchd' && hand.length <= 1) return { type: 'respond', choice: 'pass' };
            return { type: 'respond', choice: 'articuno' };
        case 'rescue': {
            const card = hand.filter(c => c.key === 'potion' || c.key === 'revive').sort((a, b) => (a.key === 'potion' ? -1 : 1) - (b.key === 'potion' ? -1 : 1))[0];
            const victim = pr.victim;
            const save = victim === view.you || host[victim] < -1;
            return { type: 'respond', choice: card && save ? card.id : 'pass' };
        }
        case 'pick': {
            const refs = view.cardRefs ?? [];
            const best = refs.slice().sort((a, b) => cardValue(view, b.key) - cardValue(view, a.key))[0];
            return { type: 'respond', choice: best ? best.id : pr.cards[0] };
        }
        case 'trim': {
            const sorted = hand.slice().sort((a, b) => cardValue(view, a.key) - cardValue(view, b.key));
            return { type: 'respond', discards: sorted.slice(0, pr.count).map(c => c.id) };
        }
        default:
            return null;
    }
}

// 自分の番：使える手を順に試し、なければ番を終える
function decideTurn(view, host, conf, random) {
    const opt = view.options;
    const me = view.players[view.you];
    const hand = view.hand;
    const mine = battleOf(view, view.you);
    const others = view.players.filter(p => p.alive && p.id !== view.you).map(p => p.id);
    const usable = key => hand.filter(c => c.key === key && opt.cards[c.id] && (opt.cards[c.id].usable || opt.cards[c.id].targets?.length > 0));
    const pickTarget = list => {
        if (list.length === 0) return null;
        if (conf.wild && random() < conf.wild) return list[Math.floor(random() * list.length)];
        // つよいは、倒れかけの相手にとどめを刺す（HP の低い相手を、少し優先する）
        const finish = t => (conf.strong ? Math.max(0, 4 - battleOf(view, t).hp) * FINISH_BONUS : 0);
        return list.slice().sort((a, b) => host[b] + finish(b) - host[a] - finish(a))[0];
    };
    const enemies = list => list.filter(t => host[t] > conf.attackBar);

    // 回復：自分が危ないとき、守りたい人が危ないとき
    for (const c of [...usable('potion'), ...usable('revive')]) {
        const targets = opt.cards[c.id].targets;
        if (targets.includes(view.you) && mine.hp <= mine.maxHp * (conf.healAt ?? 0.5)) return { type: 'play', card: c.id, target: view.you };
        const friend = targets.filter(t => t !== view.you && host[t] < (conf.friendBar ?? -2) && battleOf(view, t).maxHp - battleOf(view, t).hp >= (conf.friendGap ?? 2))
            .sort((a, b) => host[a] - host[b])[0];
        if (friend !== undefined) return { type: 'play', card: c.id, target: friend };
    }
    // 特殊状態を治す
    const cure = usable('fullHeal').find(c => opt.cards[c.id].targets.includes(view.you));
    if (cure) return { type: 'play', card: cure.id, target: view.you };
    // もちものを持たせる（持っていなければ）
    if (!mine.item) {
        const item = hand.find(c => CARDS[c.key].kind === 'item' && opt.cards[c.id]?.usable);
        if (item) return { type: 'play', card: item.id };
    }
    // 自分を強くする・手札を増やす
    const nugget = usable('nugget')[0];
    if (nugget) return { type: 'play', card: nugget.id, target: view.you };
    const candy = usable('rareCandy')[0];
    if (candy) {
        const slots = opt.cards[candy.id].slots;
        return { type: 'play', card: candy.id, slot: slots ? (slots.includes(me.battle) ? me.battle : slots[0]) : undefined };
    }
    const boost = usable('mew')[0] ?? usable('berries')[0];
    if (boost) return { type: 'play', card: boost.id };
    // 交代（玄人）：バトルポケモンが危なく、ベンチが元気なら
    if (opt.canSwitch) {
        const bench = me.pokemon[1 - me.battle];
        if (mine.hp <= 1 && bench.hp > mine.hp + 1) return { type: 'switch' };
    }
    // 全員にかかるイベント：敵が味方より多いとき
    const pressure = others.reduce((sum, t) => sum + clamp(host[t], -3, 3), 0);
    const area = ['mewtwo', 'moltres', 'jigglypuff'].map(key => usable(key)[0]).find(Boolean);
    if (area && pressure > 1) return { type: 'play', card: area.id };
    for (const c of usable('zapdos')) {
        const ts = enemies(opt.cards[c.id].targets).sort((a, b) => host[b] - host[a]).slice(0, 2);
        if (ts.length > 0) return { type: 'play', card: c.id, targets: ts };
    }
    for (const key of ['mrMime', 'farfetchd']) {
        for (const c of usable(key)) {
            const t = pickTarget(enemies(opt.cards[c.id].targets));
            if (t !== null) return { type: 'play', card: c.id, target: t };
        }
    }
    // ライバルからの挑戦：「くらえ！」が 2 枚以上あるとき
    if (hand.filter(c => c.key === 'kurae').length >= 2) {
        for (const c of usable('rival')) {
            const t = pickTarget(enemies(opt.cards[c.id].targets));
            if (t !== null) return { type: 'play', card: c.id, target: t };
        }
    }
    // 攻撃
    if (!opt.attackBlocked) {
        const kurae = usable('kurae')[0];
        if (kurae) {
            const t = pickTarget(enemies(opt.cards[kurae.id].targets));
            if (t !== null) return { type: 'play', card: kurae.id, target: t };
        }
        if (opt.bandTargets.length > 0 && hand.length >= 4) {
            const t = pickTarget(enemies(opt.bandTargets));
            if (t !== null) {
                const discards = hand.slice().sort((a, b) => cardValue(view, a.key) - cardValue(view, b.key)).slice(0, 2).map(c => c.id);
                return { type: 'band', discards, target: t };
            }
        }
    }
    // 番を終える（玄人：攻撃しなかった番は進化）
    const evolve = opt.evolveSlots.length > 0 ? (opt.evolveSlots.includes(me.battle) ? me.battle : opt.evolveSlots[0]) : undefined;
    return evolve !== undefined ? { type: 'end', evolve } : { type: 'end' };
}

// ---------- 実行 ----------

export function isCpuTurn(game) {
    return game.actors().some(s => game.players[s].isCPU);
}

// CPU の席を 1 つ選び、1 手打つ。決めた手が通らなければ、単純な手で進める
export function runCpuStep(game, level = normalizeLevel(game.options.level), rollout = undefined) {
    const seat = game.actors().find(s => game.players[s].isCPU);
    if (seat === undefined) return false;
    const view = createGameView(game, seat);
    const command = chooseCommand(view, level, undefined, rollout);
    if (command && game.applyCommand(seat, command)) return true;
    for (const fallback of fallbackCommands(game, seat)) {
        if (game.applyCommand(seat, fallback)) return true;
    }
    return false;
}

// いちばん単純な答え（選べる最初のもの・受ける・見送る・番を終える）
export function fallbackCommands(game, seat) {
    const p = game.players[seat];
    if (game.phase === 'choose') return [{ type: 'choose', picks: p.offers.slice(0, MODES[game.mode].pick) }];
    const pr = game.prompt;
    if (pr) {
        if (pr.kind === 'pick') return [{ type: 'respond', choice: pr.cards[0] }];
        if (pr.kind === 'trim') return [{ type: 'respond', discards: p.hand.slice(0, pr.count) }];
        return [{ type: 'respond', choice: 'take' }, { type: 'respond', choice: 'pass' }];
    }
    return [{ type: 'end' }];
}

// ヒント：人の番に、迷わないふつうの判断（試し打ちはしない）が選ぶ手を返す。CPU と同じく、その席から見える情報だけで決める
// 状態は変えず、ゲームの乱数も使わないので、記録の再現に影響しない
export function suggest(game, seat) {
    if (!(game.actors().includes(seat))) return null;
    const view = createGameView(game, seat);
    if (!view.myAction) return null;
    return decide(view, 'normal', HINT_CONF, viewRandom(view));
}
