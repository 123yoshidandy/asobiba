/**
 * ポケモン 6対6 タクティクスのルール（DOM を使わない。操作は applyCommand だけ）
 *
 * 流れ
 * - setup：両方の席が手持ち6体（技2つと戦術ルール）を送る。そろったら、マップの両端に並べて対戦を始める
 * - battle：自軍フェイズと敵軍フェイズを交互に行う。フェイズでは、自分のポケモンが1体ずつ「動いて、技を使うか待機」する
 *   全員が行動するか「フェイズ終了」で相手のフェイズへ。先手のフェイズに戻るとターンが進む
 * - 相手のポケモンを全員たおせば勝ち。MAX_ROUNDS ターンで決着しなければ、残りHPの割合の合計で判定（同じなら引き分け）
 *
 * 操作（command）
 * - { type: 'team', team: [{ id, moves: [技, 技], rules: [{ cond, act }…] } ×6] }
 * - { type: 'act', unit, to: { x, y }, move: 0|1|null, target: 相手の番号|null }（move が null なら移動して待機）
 * - { type: 'auto', unit }：そのポケモンの戦術ルールのとおりに行動する（おまかせ）
 * - { type: 'end' }：残りのポケモンを待機させてフェイズを終える
 * 乱数（命中と乱数の幅）はシード付きなので、操作の記録から同じ対戦を再現できる
 *
 * 決まりの版（options.rules）：省くと 1。2 はタイプ一致・追加効果と状態異常・能力の変化・地形・技4つ
 * 3 は特性・持ち物と、新しいポケモン（traits.js）
 * 4 は版3の偏りと説明違いを直したもの（同点の行き先を席で同じ向きにする・技の追加効果で上がった能力がそのフェイズで戻らない・かたやぶりはいかくを受けない）
 * 5 は戦術ルールの行動「たおせる敵を攻撃」「弱点をつける敵を攻撃」を足したもの（ほかは版4と同じ）
 * 6 は戦術ルールが、こうかのない攻撃（ちょすいなどで相手が回復するものを含む）を選ばないようにしたもの（ほかは版5と同じ）
 * 7 は「つよい」CPU が、より安全な行き先も読むようにしたもの（ルールは版6と同じ）
 * 8 は「つよい」CPU が、30ターンの判定で負けたまま終盤になると仕掛けるようにしたもの（ルールは版6と同じ）
 * 前の版の局面と記録は、乱数の使い方も含めて変えない（版3の処理は this.ver >= 3、版4の処理は this.ver >= 4 のときだけ通る）
 */

import { createRandom } from './random.js';
import {
    SPECIES, MOVES, SKIPPABLE, TEAM_SIZE, MOVE_SLOTS, MOVE_SLOTS2, MAX_RULES, MAX_ROUNDS, TYPES, EFFECTS, STATUSES, STAGE_NAMES,
    PARALYZE_STUCK, THAW, MAX_FROZEN, poolOf, mapsOf, speciesOf, conditionsOf, actionsOf, statsOf, moveRangeOf, startCell, effectiveness
} from './data.js';
import { calcDamage, ROLL_MIN, ROLL_MAX } from './damage.js';
import { ABILITIES, ABILITY_OF, ITEMS, strike, accuracyOf, effectChance } from './traits.js';
import { reachable, key, dist, unitsOf, planTactics, hpScore, alive, rangeOf, isSelfMove, selfUsable, canInflict, stageLimit, syncsBack } from './rules.js';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 2;

// 操作ごとに記録する項目（ほかの項目は捨てる）
export const COMMAND_FIELDS = {
    team: ['team'],
    act: ['unit', 'to', 'move', 'target'],
    auto: ['unit'],
    end: []
};

export const END_REASONS = {
    ko: '相手のポケモンを全員たおした',
    time: `${MAX_ROUNDS}ターンで決着がつかず、残りHPの割合で判定した`
};

// 版2の4つにそろえる：選んでいた技を残し、そのポケモンの最初の組で埋める
export function upgradeMoves(id, moves) {
    const sp = SPECIES[id];
    const kept = moves.filter(m => poolOf(id, 2).includes(m));
    return [...new Set([...kept, ...sp.set, ...sp.pool])].slice(0, MOVE_SLOTS2);
}

// 前の版の対戦（遊びかけの部屋など）に、今の編成を送るときの形にする
// 持ち物は外し、前の版にいないポケモンは、ほかのポケモンに入れ替える
// 版5の行動は「射程内：最も弱い敵」に直す（条件が「常時」のままだと意味が変わるので、条件も直す）。同じ行は1つにする
function olderRules(rules) {
    const list = rules.map(r => (SKIPPABLE.includes(r.act) ? { cond: 'inRange', act: 'weakest' } : r));
    return list.filter((r, i) => list.findIndex(x => x.cond === r.cond && x.act === r.act) === i);
}

export function downgradeTeam(team, ver = 1) {
    if (ver >= 5) return team;
    team = team.map(t => ({ ...t, rules: olderRules(t.rules) }));
    if (ver >= 3) return team; // 版3からは、持てるものが同じ
    const old = speciesOf(ver);
    const used = new Set(team.map(t => t.id).filter(id => old.includes(id)));
    return team.map(t => {
        let { id, moves } = t;
        if (!old.includes(id)) {
            id = old.find(x => !used.has(x));
            used.add(id);
            moves = [];
        }
        const rules = t.rules.map(r => ({
            cond: Object.hasOwn(conditionsOf(ver), r.cond) ? r.cond : 'inRange',
            act: Object.hasOwn(actionsOf(ver), r.act) ? r.act : 'kite'
        }));
        if (ver >= 2) return { id, moves: upgradeMoves(id, moves), rules };
        return { id, moves: [...new Set([...moves.filter(m => SPECIES[id].pool.includes(m)), ...SPECIES[id].pool])].slice(0, MOVE_SLOTS), rules };
    });
}

// 手持ちの形を確かめて、記録する形にそろえる。おかしければ null。版2は、版1の形（技2つ）も受け取って4つにする
export function normalizeTeam(team, ver = 1) {
    if (!Array.isArray(team) || team.length !== TEAM_SIZE) return null;
    const ids = new Set();
    const items = new Set();
    const known = speciesOf(ver);
    const out = [];
    for (const entry of team) {
        const sp = SPECIES[entry?.id];
        if (!sp || !known.includes(entry.id) || ids.has(entry.id)) return null;
        ids.add(entry.id);
        let moves = Array.isArray(entry.moves) ? entry.moves : [];
        const distinct = (n) => moves.length === n && new Set(moves).size === n;
        if (ver >= 2 && distinct(MOVE_SLOTS) && moves.every(m => sp.pool.includes(m))) moves = upgradeMoves(entry.id, moves);
        const slots = ver >= 2 ? MOVE_SLOTS2 : MOVE_SLOTS;
        if (!distinct(slots) || !moves.every(m => poolOf(entry.id, ver).includes(m))) return null;
        const rules = Array.isArray(entry.rules) ? entry.rules : [];
        if (rules.length > MAX_RULES || !rules.every(r => Object.hasOwn(conditionsOf(ver), r?.cond) && Object.hasOwn(actionsOf(ver), r?.act))) return null;
        const item = entry.item ?? null;
        if (ver >= 3 && item !== null) {
            if (!Object.hasOwn(ITEMS, item) || items.has(item)) return null; // 同じ持ち物は1チームに1つ
            items.add(item);
        }
        out.push({ id: entry.id, moves: [...moves], rules: rules.map(r => ({ cond: r.cond, act: r.act })), ...(ver >= 3 ? { item } : {}) });
    }
    return out;
}

const newStages = () => ({ atk: 0, def: 0, spa: 0, spd: 0, spe: 0 });

export function makeUnit(entry, seat, i, ver) {
    const sp = SPECIES[entry.id];
    const stats = statsOf(entry.id);
    return {
        id: entry.id, name: sp.name, short: sp.short, types: [...sp.types], stats, hp: stats.hp, maxHp: stats.hp,
        mov: moveRangeOf(entry.id), moves: [...entry.moves], rules: entry.rules.map(r => ({ ...r })),
        ...startCell(seat, i), acted: false, fainted: false,
        // 版2：状態異常・能力の段階・まもる・このフェイズ動けない・最後にまもったターン・もうどくの回数・こおりの回数・このフェイズに能力を上げたか
        ...(ver >= 2 ? { status: null, stages: newStages(), guard: false, stuck: false, protectRound: 0, toxic: 0, frozen: 0, fresh: false } : {}),
        // 版3：特性・持ち物・持ち物を使ったか・ばけのかわが残っているか
        ...(ver >= 3 ? { ability: ABILITY_OF[entry.id], item: entry.item, itemUsed: false, veil: ABILITY_OF[entry.id] === 'disguise' } : {})
    };
}

const isInt = (v) => Number.isInteger(v);

export default class Game {
    // players: [{ name, isCPU }]×2。options: { seed, first（先手の席。省くと乱数）, map（マップの番号。省くと乱数） }
    constructor(players, options = {}) {
        if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error('2人で遊びます');
        this.players = players.map((p, i) => ({ id: i, name: String(p.name ?? `P${i + 1}`), isCPU: !!p.isCPU }));
        this.options = { ...options, seed: (options.seed ?? 1) >>> 0 };
        this.random = createRandom(this.options.seed);
        this.ver = [2, 3, 4, 5, 6, 7, 8].includes(options.rules) ? options.rules : 1;
        const maps = mapsOf(this.ver);
        const mapId = isInt(options.map) && maps[options.map] ? options.map : Math.floor(this.random() * maps.length);
        this.first = options.first === 0 || options.first === 1 ? options.first : (this.random() < 0.5 ? 0 : 1);
        const { name, blocks, ...terrain } = maps[mapId];
        this.map = { id: mapId, name, blocks: blocks.map(b => [...b]) };
        for (const [k, cells] of Object.entries(terrain)) this.map[k] = cells.map(c => [...c]);
        this.phase = 'setup';
        this.teams = [null, null];
        this.sides = null;
        this.current = this.first;
        this.round = 1;
        this.result = null;
        this.logs = [];
        this.logTotal = 0;
        this.events = [];
        this.commands = [];
        this.lastError = null;
    }

    static replay(players, options, commands = []) {
        const game = new Game(players, options);
        for (const { seat, command } of commands) {
            if (!game.applyCommand(seat, command)) throw new Error(`記録を再現できません：${game.lastError}`);
        }
        return game;
    }

    persist() {
        return {
            players: this.players.map(p => ({ name: p.name, isCPU: p.isCPU })),
            options: { ...this.options },
            commands: this.commands.map(c => JSON.parse(JSON.stringify(c)))
        };
    }

    isOver() {
        return !!this.result;
    }

    // 今、操作を待っている席
    actors() {
        if (this.result) return [];
        if (this.phase === 'setup') return [0, 1].filter(s => !this.teams[s]);
        return [this.current];
    }

    // extra：攻撃の行の { unit, target }（画面で、相手の攻撃をまとめて示すため）
    log(text, seat = null, extra = {}) {
        this.logTotal++;
        this.logs.push({ n: this.logTotal, seat, text, ...extra });
        if (this.logs.length > 200) this.logs.shift();
    }

    fail(message) {
        this.lastError = message;
        return false;
    }

    applyCommand(seat, raw) {
        this.lastError = null;
        if (!raw || typeof raw !== 'object' || !Object.hasOwn(COMMAND_FIELDS, raw.type)) return this.fail('知らない操作です');
        if (!this.actors().includes(seat)) return this.fail('今はあなたの番ではありません');
        const command = { type: raw.type };
        for (const f of COMMAND_FIELDS[raw.type]) if (raw[f] !== undefined) command[f] = raw[f];
        this.events = [];
        let ok;
        if (command.type === 'team') ok = this.doTeam(seat, command);
        else if (this.phase !== 'battle') ok = this.fail('まだ対戦が始まっていません');
        else if (command.type === 'act') ok = this.doAct(seat, command);
        else if (command.type === 'auto') ok = this.doAuto(seat, command);
        else ok = this.doEnd(seat);
        if (!ok) return false;
        this.commands.push({ seat, command: JSON.parse(JSON.stringify(command)) });
        return true;
    }

    doTeam(seat, command) {
        if (this.phase !== 'setup') return this.fail('編成はもう決まっています');
        const team = normalizeTeam(command.team, this.ver);
        if (!team) return this.fail(`手持ちは、ちがうポケモン6体と、それぞれの技${this.ver >= 2 ? MOVE_SLOTS2 : MOVE_SLOTS}つにしてください`);
        command.team = team;
        this.teams[seat] = team;
        this.log(`${this.players[seat].name} の編成が決まった`, seat);
        if (this.teams.every(Boolean)) this.startBattle();
        return true;
    }

    startBattle() {
        this.phase = 'battle';
        this.sides = this.teams.map((team, seat) => ({ units: team.map((entry, i) => makeUnit(entry, seat, i, this.ver)) }));
        this.log(`マップ「${this.map.name}」で対戦開始。先手は ${this.players[this.first].name}`);
        this.log(`ターン 1：${this.players[this.current].name} のフェイズ`, this.current);
    }

    unitFor(seat, i) {
        const u = isInt(i) ? this.sides[seat].units[i] : null;
        if (!u || u.fainted) return null;
        return u;
    }

    doAct(seat, { unit, to, move, target }) {
        const u = this.unitFor(seat, unit);
        if (!u) return this.fail('そのポケモンは動かせません');
        if (u.acted) return this.fail('そのポケモンはもう行動しました');
        if (!to || !isInt(to.x) || !isInt(to.y) || !reachable(this, seat, unit).has(key(to))) return this.fail('そこへは動けません');
        const attacking = move !== null && move !== undefined;
        if (attacking && isInt(move) && u.moves[move] && isSelfMove(u.moves[move])) {
            if (target !== null && target !== undefined) return this.fail('自分に使う技です');
            if (!selfUsable(this, u, u.moves[move])) return this.fail('まもるは続けて使えません');
            this.resolve(seat, unit, { x: to.x, y: to.y }, move, null);
            return true;
        }
        if (attacking) {
            if (!isInt(move) || !u.moves[move]) return this.fail('その技はありません');
            const t = this.unitFor(1 - seat, target);
            if (!t) return this.fail('その相手はいません');
            if (dist(to, t) > rangeOf(this, u.moves[move], to)) return this.fail('技が届きません');
        } else if (target !== null && target !== undefined) {
            return this.fail('技を選んでください');
        }
        this.resolve(seat, unit, { x: to.x, y: to.y }, attacking ? move : null, attacking ? target : null);
        return true;
    }

    doAuto(seat, { unit }) {
        const u = this.unitFor(seat, unit);
        if (!u) return this.fail('そのポケモンは動かせません');
        if (u.acted) return this.fail('そのポケモンはもう行動しました');
        const plan = planTactics(this, seat, unit);
        this.resolve(seat, unit, plan.to, plan.move, plan.target, plan.rule);
        return true;
    }

    doEnd(seat) {
        this.sides[seat].units.forEach(u => { u.acted = true; });
        this.log(`${this.players[seat].name} はフェイズを終えた`, seat);
        this.endPhase();
        return true;
    }

    // 行動を行う：動いて、技を使う（move が null なら待機）
    resolve(seat, i, to, move, target, rule = undefined) {
        const u = this.sides[seat].units[i];
        const from = { x: u.x, y: u.y };
        u.x = to.x;
        u.y = to.y;
        u.acted = true;
        if (from.x !== to.x || from.y !== to.y) this.events.push({ type: 'move', seat, unit: i, from, to: { ...to } });
        const how = rule === undefined ? '' : rule === null ? '（おまかせ）' : `（ルール${rule + 1}）`;
        if (move === null) {
            this.log(`${u.name} は待機した${how}`, seat);
        } else if (isSelfMove(u.moves[move])) {
            this.useSelf(seat, i, move, how);
        } else if (this.ver >= 2) {
            this.attack2(seat, i, move, target, how);
        } else {
            this.attack(seat, i, move, target, how);
        }
        this.checkEnd(seat);
        if (!this.result && this.sides[seat].units.every(f => f.acted || f.fainted)) this.endPhase();
    }

    attack(seat, i, m, target, how) {
        const u = this.sides[seat].units[i];
        const t = this.sides[1 - seat].units[target];
        const moveId = u.moves[m];
        const move = MOVES[moveId];
        const hit = this.random() * 100 < move.acc;
        const head = `${u.name} の ${move.name}${how}`;
        if (!hit) {
            this.events.push({ type: 'attack', seat, unit: i, target, move: moveId, hit: false, damage: 0, eff: 1 });
            this.log(`${head} → ${t.name} には当たらなかった`, seat, { unit: i, target });
            return;
        }
        const roll = ROLL_MIN + this.random() * (ROLL_MAX - ROLL_MIN);
        const { damage, eff } = calcDamage(u, t, moveId, roll);
        t.hp = Math.max(0, t.hp - damage);
        const fainted = t.hp === 0;
        if (fainted) t.fainted = true;
        this.events.push({ type: 'attack', seat, unit: i, target, move: moveId, hit: true, damage, eff, fainted });
        const effText = eff === 0 ? '（こうかが ないようだ）' : eff > 1 ? '（こうかは ばつぐんだ）' : eff < 1 ? '（こうかは いまひとつ）' : '';
        this.log(`${head} → ${t.name} に ${damage}${effText}${fainted ? `。${t.name} は たおれた` : ''}`, seat, { unit: i, target });
    }

    // 版2：自分に使う技
    useSelf(seat, i, m, how) {
        const u = this.sides[seat].units[i];
        const moveId = u.moves[m];
        const move = MOVES[moveId];
        const head = `${u.name} の ${move.name}${how}`;
        const event = { type: 'self', seat, unit: i, move: moveId };
        if (move.protect) {
            u.guard = true;
            u.protectRound = this.round;
            this.log(`${head}：次の自分のフェイズまで、技を受けない`, seat, { unit: i });
        } else if (move.heal) {
            const gain = Math.min(u.maxHp - u.hp, Math.floor(u.maxHp * move.heal));
            u.hp += gain;
            event.heal = gain;
            this.log(`${head}：HPが ${gain} 回復した`, seat, { unit: i });
        } else {
            const text = this.changeStages(u, move.boost);
            u.fresh = true;
            this.log(`${head}：${text || 'もう変わらない'}`, seat, { unit: i });
        }
        this.events.push(event);
    }

    // 能力の段階を変え、「こうげきが上がった」などの文を返す
    changeStages(u, boost) {
        const texts = [];
        for (const [k, n] of Object.entries(boost)) {
            const limit = stageLimit(k);
            const next = Math.max(-limit, Math.min(limit, u.stages[k] + n));
            if (next === u.stages[k]) continue;
            u.stages[k] = next;
            texts.push(`${STAGE_NAMES[k]}が${n > 0 ? '上がった' : '下がった'}`);
        }
        return texts.join('・');
    }

    // 状態異常にする。かかったら true
    // notes を渡すと、版3の特性・持ち物が効いたことを書き足す。by はかけた側
    inflict(t, status, moveId, notes = [], by = null) {
        if (!canInflict(t, status, moveId)) return false;
        t.status = status;
        t.toxic = 0;
        t.frozen = 0;
        if (by && syncsBack(t, by, status) && this.inflict(by, status, null, notes)) {
            notes.push(`${t.name} の${ABILITIES.synchronize.name}で ${by.name} も ${STATUSES[status].name}`);
        }
        if (t.item === 'lum' && !t.itemUsed) {
            t.itemUsed = true;
            t.status = null;
            notes.push(`${t.name} は${ITEMS.lum.name}で治った`);
        }
        return true;
    }

    // 版3：技の直接のダメージ以外で HP を減らす（マジックガードは減らない）。減らした量を返す
    hurt(seat, i, amount) {
        const u = this.sides[seat].units[i];
        if (u.fainted || u.ability === 'magicguard') return 0;
        const damage = Math.max(1, Math.floor(amount));
        u.hp = Math.max(0, u.hp - damage);
        u.fainted = u.hp === 0;
        this.events.push({ type: 'tick', seat, unit: i, damage, fainted: u.fainted });
        return damage;
    }

    // 版3：回復する。回復した量を返す
    healUnit(seat, i, amount) {
        const u = this.sides[seat].units[i];
        const gain = u.fainted ? 0 : Math.min(u.maxHp - u.hp, Math.floor(amount));
        if (gain > 0) {
            u.hp += gain;
            this.events.push({ type: 'heal', seat, unit: i, heal: gain });
        }
        return gain;
    }

    // 版3：HP が半分以下になったら、オボンのみ
    berry(seat, i, notes) {
        const u = this.sides[seat].units[i];
        if (u.item !== 'sitrus' || u.itemUsed || u.fainted || u.hp > u.maxHp / 2) return;
        u.itemUsed = true;
        if (this.healUnit(seat, i, u.maxHp / 4)) notes.push(`${u.name} は${ITEMS.sitrus.name}で回復`);
    }

    // 版2の、相手に使う技
    attack2(seat, i, m, target, how) {
        const u = this.sides[seat].units[i];
        const t = this.sides[1 - seat].units[target];
        const moveId = u.moves[m];
        const move = MOVES[moveId];
        const head = `${u.name} の ${move.name}${how} → ${t.name}`;
        const event = { type: 'attack', seat, unit: i, target, move: moveId, hit: false, damage: 0, eff: 1 };
        const note = (text) => this.log(`${head} ${text}`, seat, { unit: i, target });
        this.events.push(event);
        if (t.guard) {
            event.guarded = true;
            note('は まもった');
            return;
        }
        if (this.random() * 100 >= accuracyOf(this, u, t, moveId)) {
            note('には当たらなかった');
            return;
        }
        event.hit = true;
        if (move.cat === 'st') {
            const extra = [];
            if (this.inflict(t, move.status, moveId, extra, this.ver >= 3 ? u : null)) {
                event.status = move.status;
                note(`は ${STATUSES[move.status].name} になった${extra.map(x => `。${x}`).join('')}`);
            } else {
                event.eff = 0;
                note('には効かなかった');
            }
            return;
        }
        const roll = ROLL_MIN + this.random() * (ROLL_MAX - ROLL_MIN);
        const hit = strike(this, seat, u, t, moveId, roll);
        const { damage, eff } = hit;
        t.hp = Math.max(0, t.hp - damage);
        t.fainted = t.hp === 0;
        Object.assign(event, { damage, eff, fainted: t.fainted });
        const more = [];
        if (hit.veil) t.veil = false;
        if (hit.endure === 'item') t.itemUsed = true;
        if (hit.absorb && this.healUnit(1 - seat, target, t.maxHp / 4)) more.push(`${t.name} は回復した`);
        const effect = EFFECTS[moveId] ?? {};
        const chance = effectChance(u, effect.chance ?? 0);
        if (damage > 0) {
            if (t.status === 'frz' && move.type === 'fire' && !t.fainted) {
                t.status = null;
                more.push(`${t.name} のこおりがとけた`);
            } else if (chance && this.random() * 100 < chance) {
                if (effect.self) {
                    const text = this.changeStages(u, effect.self);
                    // 版4：上がった分が、このフェイズの終わりに戻らないようにする
                    if (text && this.ver >= 4) u.fresh = true;
                    if (text) more.push(`${u.name} の${text}`);
                } else if (!t.fainted && effect.status) {
                    const extra = [];
                    if (this.inflict(t, effect.status, moveId, extra, this.ver >= 3 ? u : null)) {
                        event.status = effect.status;
                        more.push(`${t.name} は ${STATUSES[effect.status].name} になった`, ...extra);
                    }
                } else if (!t.fainted && effect.foe) {
                    const text = this.changeStages(t, effect.foe);
                    if (text) more.push(`${t.name} の${text}`);
                }
            }
            if (effect.recoil && u.ability !== 'magicguard') {
                const back = Math.max(1, Math.floor(damage * effect.recoil));
                u.hp = Math.max(0, u.hp - back);
                u.fainted = u.hp === 0;
                this.events.push({ type: 'tick', seat, unit: i, damage: back, fainted: u.fainted });
                more.push(`${u.name} は反動で ${back}${u.fainted ? '（たおれた）' : ''}`);
            }
            if (this.ver >= 3) this.afterHit(seat, i, target, moveId, more);
        }
        // 相性と、効いた特性・持ち物は、ダメージの後ろにまとめて添える
        const effWord = eff === 0 ? 'こうかが ないようだ' : eff > 1 ? 'こうかは ばつぐんだ' : eff < 1 ? 'こうかは いまひとつ' : '';
        const about = [effWord, ...hit.tags].filter(Boolean).join('・');
        note(`に ${damage}${about ? `（${about}）` : ''}${t.fainted ? `。${t.name} は たおれた` : ''}${more.length ? `。${more.join('。')}` : ''}`);
    }

    // 版3：当てたあとの特性と持ち物
    afterHit(seat, i, target, moveId, more) {
        const u = this.sides[seat].units[i];
        const t = this.sides[1 - seat].units[target];
        if (MOVES[moveId].cat === 'p' && dist(u, t) === 1 && !u.fainted) {
            for (const [ok, rate, name] of [[t.ability === 'roughskin', 1 / 12, ABILITIES.roughskin.name], [t.item === 'helmet', 1 / 6, ITEMS.helmet.name]]) {
                if (!ok) continue;
                const back = this.hurt(seat, i, u.maxHp * rate);
                if (back) more.push(`${name}で ${u.name} に ${back}${u.fainted ? '（たおれた）' : ''}`);
            }
        }
        if (u.item === 'lifeorb') {
            const back = this.hurt(seat, i, u.maxHp / 10);
            if (back) more.push(`${ITEMS.lifeorb.name}で ${u.name} に ${back}${u.fainted ? '（たおれた）' : ''}`);
        }
        if (t.fainted && u.ability === 'moxie' && !u.fainted && this.changeStages(u, { atk: 1, spa: 1 })) {
            u.fresh = true;
            more.push(`${u.name} は${ABILITIES.moxie.name}で能力が上がった`);
        }
        this.berry(1 - seat, target, more);
        this.berry(seat, i, more);
    }

    // 版3：フェイズの終わりの回復
    recoverEnd(seat) {
        this.sides[seat].units.forEach((u, i) => {
            const notes = [];
            this.berry(seat, i, notes);
            for (const [ok, rate, name] of [[u.item === 'leftovers', 1 / 16, ITEMS.leftovers.name]]) {
                if (!ok) continue;
                const gain = this.healUnit(seat, i, u.maxHp * rate);
                if (gain) notes.push(`${u.name} は${name}で ${gain} 回復`);
            }
            for (const text of notes) this.log(text, seat);
        });
    }

    // 版2：フェイズの終わりの、やけど・どくのダメージ
    tickStatus(seat) {
        this.sides[seat].units.forEach((u, i) => {
            if (u.fainted || !['brn', 'psn', 'tox'].includes(u.status) || u.ability === 'magicguard') return;
            if (u.status === 'tox') u.toxic = Math.min(15, u.toxic + 1);
            const rate = u.status === 'brn' ? 1 / 12 : u.status === 'psn' ? 1 / 8 : u.toxic / 16;
            const damage = Math.max(1, Math.floor(u.maxHp * rate));
            u.hp = Math.max(0, u.hp - damage);
            u.fainted = u.hp === 0;
            this.events.push({ type: 'tick', seat, unit: i, damage, fainted: u.fainted });
            this.log(`${u.name} は${STATUSES[u.status].name}で ${damage}${u.fainted ? '。たおれた' : ''}`, seat);
        });
    }

    // 版2：フェイズの終わりに、能力の変化が1段階ずつ元に戻る（このフェイズに自分で上げたばかりなら、まだ戻らない）
    fadeStages(seat) {
        const back = [];
        this.sides[seat].units.forEach(u => {
            if (!u.fresh) {
                if (!u.fainted && Object.values(u.stages).some(n => n !== 0)) back.push(u.name);
                for (const k of Object.keys(u.stages)) u.stages[k] -= Math.sign(u.stages[k]);
            }
            u.fresh = false;
        });
        if (back.length) this.log(`${back.join('・')} の能力が戻った`, seat);
    }

    // 版2：フェイズの始め。まもるを解き、こおりとまひで動けないポケモンは行動ずみにする
    startPhase(seat) {
        this.sides[seat].units.forEach(u => {
            u.guard = false;
            u.stuck = false;
            if (u.fainted) return;
            if (u.status === 'frz') {
                u.frozen++;
                if (u.frozen >= MAX_FROZEN || this.random() < THAW) {
                    u.status = null;
                    this.log(`${u.name} のこおりがとけた`, seat);
                } else {
                    u.stuck = true;
                    this.log(`${u.name} はこおって動けない`, seat);
                }
            } else if (u.status === 'par' && this.random() < PARALYZE_STUCK) {
                u.stuck = true;
                this.log(`${u.name} は体がしびれて動けない`, seat);
            }
            if (u.stuck) u.acted = true;
        });
    }

    checkEnd(seat) {
        if (unitsOf(this, 1 - seat).every(f => f.fainted)) {
            this.finish(seat, 'ko');
        } else if (this.ver >= 2 && unitsOf(this, seat).every(f => f.fainted)) {
            this.finish(1 - seat, 'ko'); // 反動やどくで全員たおれた
        }
    }

    endPhase() {
        if (this.ver >= 2) {
            this.tickStatus(this.current);
            if (this.ver >= 3) this.recoverEnd(this.current);
            this.fadeStages(this.current);
            this.checkEnd(this.current);
            if (this.result) return;
        }
        const next = 1 - this.current;
        if (next === this.first) {
            if (this.round >= MAX_ROUNDS) {
                const a = hpScore(this, 0);
                const b = hpScore(this, 1);
                this.finish(Math.abs(a - b) < 1e-9 ? null : a > b ? 0 : 1, 'time');
                return;
            }
            this.round++;
        }
        this.current = next;
        this.sides[next].units.forEach(f => { f.acted = false; });
        this.log(`ターン ${this.round}：${this.players[next].name} のフェイズ`, next);
        if (this.ver >= 2) {
            this.startPhase(next);
            // 全員が動けなければ、そのまま相手へ
            if (this.sides[next].units.every(f => f.acted || f.fainted)) this.endPhase();
        }
    }

    finish(winner, reason) {
        this.phase = 'over';
        this.result = { winner, reason, scores: [hpScore(this, 0), hpScore(this, 1)].map(v => Math.round(v * 1000) / 1000), left: [0, 1].map(s => unitsOf(this, s).filter(alive).length) };
        this.log(winner === null ? '引き分け' : `${this.players[winner].name} の勝ち（${END_REASONS[reason]}）`);
    }
}

export { TYPES, effectiveness };
