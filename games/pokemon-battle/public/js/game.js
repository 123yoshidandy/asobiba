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
 * 版1の局面と記録は、乱数の使い方も含めて変えない（版2の処理は this.ver >= 2 のときだけ通る）
 */

import { createRandom } from './random.js';
import {
    SPECIES, MOVES, TEAM_SIZE, MOVE_SLOTS, MOVE_SLOTS2, MAX_RULES, MAX_ROUNDS, TYPES, EFFECTS, STATUSES, STAGE_NAMES,
    PARALYZE_STUCK, THAW, MAX_FROZEN, poolOf, mapsOf, conditionsOf, actionsOf, statsOf, moveRangeOf, startCell, effectiveness
} from './data.js';
import { calcDamage, accuracy, ROLL_MIN, ROLL_MAX } from './damage.js';
import { reachable, key, dist, unitsOf, planTactics, hpScore, alive, rangeOf, isSelfMove, selfUsable, immuneTo, terrainAt } from './rules.js';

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

// 版1の対戦（遊びかけの部屋など）に、今の編成を送るときの形にする
export function downgradeTeam(team) {
    return team.map(t => ({
        id: t.id,
        moves: [...new Set([...t.moves.filter(m => SPECIES[t.id].pool.includes(m)), ...SPECIES[t.id].pool])].slice(0, MOVE_SLOTS),
        rules: t.rules.map(r => ({
            cond: Object.hasOwn(conditionsOf(1), r.cond) ? r.cond : 'inRange',
            act: Object.hasOwn(actionsOf(1), r.act) ? r.act : 'kite'
        }))
    }));
}

// 手持ちの形を確かめて、記録する形にそろえる。おかしければ null。版2は、版1の形（技2つ）も受け取って4つにする
export function normalizeTeam(team, ver = 1) {
    if (!Array.isArray(team) || team.length !== TEAM_SIZE) return null;
    const ids = new Set();
    const out = [];
    for (const entry of team) {
        const sp = SPECIES[entry?.id];
        if (!sp || ids.has(entry.id)) return null;
        ids.add(entry.id);
        let moves = Array.isArray(entry.moves) ? entry.moves : [];
        const distinct = (n) => moves.length === n && new Set(moves).size === n;
        if (ver >= 2 && distinct(MOVE_SLOTS) && moves.every(m => sp.pool.includes(m))) moves = upgradeMoves(entry.id, moves);
        const slots = ver >= 2 ? MOVE_SLOTS2 : MOVE_SLOTS;
        if (!distinct(slots) || !moves.every(m => poolOf(entry.id, ver).includes(m))) return null;
        const rules = Array.isArray(entry.rules) ? entry.rules : [];
        if (rules.length > MAX_RULES || !rules.every(r => Object.hasOwn(conditionsOf(ver), r?.cond) && Object.hasOwn(actionsOf(ver), r?.act))) return null;
        out.push({ id: entry.id, moves: [...moves], rules: rules.map(r => ({ cond: r.cond, act: r.act })) });
    }
    return out;
}

const newStages = () => ({ atk: 0, def: 0, spa: 0, spd: 0, spe: 0 });

function makeUnit(entry, seat, i, ver) {
    const sp = SPECIES[entry.id];
    const stats = statsOf(entry.id);
    return {
        id: entry.id, name: sp.name, short: sp.short, types: [...sp.types], stats, hp: stats.hp, maxHp: stats.hp,
        mov: moveRangeOf(entry.id), moves: [...entry.moves], rules: entry.rules.map(r => ({ ...r })),
        ...startCell(seat, i), acted: false, fainted: false,
        // 版2：状態異常・能力の段階・まもる・このフェイズ動けない・最後にまもったターン・もうどくの回数・こおりの回数・このフェイズに能力を上げたか
        ...(ver >= 2 ? { status: null, stages: newStages(), guard: false, stuck: false, protectRound: 0, toxic: 0, frozen: 0, fresh: false } : {})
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
        this.ver = options.rules === 2 ? 2 : 1;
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
            this.log(`${head}：次の自分のフェイズまで、技を受けない`, seat);
        } else if (move.heal) {
            const gain = Math.min(u.maxHp - u.hp, Math.floor(u.maxHp * move.heal));
            u.hp += gain;
            event.heal = gain;
            this.log(`${head}：HPが ${gain} 回復した`, seat);
        } else {
            const text = this.changeStages(u, move.boost);
            u.fresh = true;
            this.log(`${head}：${text || 'もう変わらない'}`, seat);
        }
        this.events.push(event);
    }

    // 能力の段階を変え、「こうげきが上がった」などの文を返す
    changeStages(u, boost) {
        const texts = [];
        for (const [k, n] of Object.entries(boost)) {
            const limit = k === 'spe' ? 2 : 6;
            const next = Math.max(-limit, Math.min(limit, u.stages[k] + n));
            if (next === u.stages[k]) continue;
            u.stages[k] = next;
            texts.push(`${STAGE_NAMES[k]}が${n > 0 ? '上がった' : '下がった'}`);
        }
        return texts.join('・');
    }

    // 状態異常にする。かかったら true
    inflict(t, status, moveId) {
        if (t.status || immuneTo(t.types, status, moveId)) return false;
        t.status = status;
        t.toxic = 0;
        t.frozen = 0;
        return true;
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
        if (this.random() * 100 >= accuracy(moveId, 2, terrainAt(this, t) === 'grass')) {
            note('には当たらなかった');
            return;
        }
        event.hit = true;
        if (move.cat === 'st') {
            if (this.inflict(t, move.status, moveId)) {
                event.status = move.status;
                note(`は ${STATUSES[move.status].name} になった`);
            } else {
                event.eff = 0;
                note('には効かなかった');
            }
            return;
        }
        const roll = ROLL_MIN + this.random() * (ROLL_MAX - ROLL_MIN);
        const { damage, eff } = calcDamage(u, t, moveId, roll, 2);
        t.hp = Math.max(0, t.hp - damage);
        t.fainted = t.hp === 0;
        Object.assign(event, { damage, eff, fainted: t.fainted });
        const more = [];
        const effect = EFFECTS[moveId] ?? {};
        if (damage > 0) {
            if (t.status === 'frz' && move.type === 'fire' && !t.fainted) {
                t.status = null;
                more.push(`${t.name} のこおりがとけた`);
            } else if (effect.chance && this.random() * 100 < effect.chance) {
                if (effect.self) {
                    const text = this.changeStages(u, effect.self);
                    if (text) more.push(`${u.name} の${text}`);
                } else if (!t.fainted && effect.status) {
                    if (this.inflict(t, effect.status, moveId)) {
                        event.status = effect.status;
                        more.push(`${t.name} は ${STATUSES[effect.status].name} になった`);
                    }
                } else if (!t.fainted && effect.foe) {
                    const text = this.changeStages(t, effect.foe);
                    if (text) more.push(`${t.name} の${text}`);
                }
            }
            if (effect.recoil) {
                const back = Math.max(1, Math.floor(damage * effect.recoil));
                u.hp = Math.max(0, u.hp - back);
                u.fainted = u.hp === 0;
                this.events.push({ type: 'tick', seat, unit: i, damage: back, fainted: u.fainted });
                more.push(`${u.name} は反動で ${back}${u.fainted ? '（たおれた）' : ''}`);
            }
        }
        const effText = eff === 0 ? '（こうかが ないようだ）' : eff > 1 ? '（こうかは ばつぐんだ）' : eff < 1 ? '（こうかは いまひとつ）' : '';
        note(`に ${damage}${effText}${t.fainted ? `。${t.name} は たおれた` : ''}${more.length ? `。${more.join('。')}` : ''}`);
    }

    // 版2：フェイズの終わりの、やけど・どくのダメージ
    tickStatus(seat) {
        this.sides[seat].units.forEach((u, i) => {
            if (u.fainted || !['brn', 'psn', 'tox'].includes(u.status)) return;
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
        this.sides[seat].units.forEach(u => {
            if (!u.fresh) for (const k of Object.keys(u.stages)) u.stages[k] -= Math.sign(u.stages[k]);
            u.fresh = false;
        });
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
