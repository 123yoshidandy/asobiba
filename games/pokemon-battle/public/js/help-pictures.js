/**
 * 遊び方の図：画面と同じ部品（フィールドのマス・ポケモンの丸・HPのバー・タイプの札）で、小さな場面を描く（docs/help-pictures.md）
 * フィールドは ui.js の renderBoard と同じクラス（cell・block・reach・range・unit・ball）で、縦の一部の行だけを格子に組み立てる
 * 動けるマスは rules.js の reachable、射程は dist で、ゲームと同じ計算で出す
 * 遊び方は help.js の文字列なので、pic(名前) が HTML の文字列を返し、help.js の中に直接入れる
 *   場面：goal / move / range / damage / rules
 */

import { W, SPECIES, MOVES, TYPES, MAX_ROUNDS, DEFAULT_TEAM, START_RULES, CONDITIONS2, ACTIONS5, statsOf, moveRangeOf } from './data.js';
import { reachable, dist, movOf } from './rules.js';
import { ABILITY_OF } from './traits.js';
import { calcDamage, ROLL_MIN, ROLL_MAX } from './damage.js';

// ui.js の typeBg・typeChips・avatar・hpBar と同じ
const typeBg = (types) => {
    const [a, b = a] = types.map(t => TYPES[t].color);
    return `background:linear-gradient(135deg, ${a} 0 50%, ${b} 50% 100%)`;
};
const typeChips = (types) => types.map(t => `<span class="type" style="background:${TYPES[t].color}">${TYPES[t].name}</span>`).join('');
const avatar = (id, cls = '') => `<span class="avatar ${cls}" style="${typeBg(SPECIES[id].types)}">${SPECIES[id].short}</span>`;
const hpBar = (r) => `<span class="hp ${r <= 0.3 ? 'low' : r <= 0.6 ? 'mid' : ''}"><i style="width:${(r * 100).toFixed(1)}%"></i></span>`;

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;

// フィールドの一部（y0〜y1 の行、横は全部）。units：[{ id, seat, x, y, cls }]。blocks：[[x, y]]
function field(y0, y1, { units = [], blocks = [], reach = new Set(), range = new Set() } = {}) {
    const rock = new Set(blocks.map(([x, y]) => `${x},${y}`));
    const cells = [];
    for (let y = y0; y <= y1; y++) {
        for (let x = 0; x < W; x++) {
            const k = `${x},${y}`;
            const u = units.find(p => p.x === x && p.y === y);
            const cls = `cell${(x + y) % 2 ? ' alt' : ''}${rock.has(k) ? ' block' : ''}${reach.has(k) ? ' reach' : ''}${range.has(k) ? ' range' : ''}`;
            const body = u ? `<span class="unit ${u.seat === 0 ? 'own' : 'foe'} ${u.cls ?? ''}"><span class="ball" style="${typeBg(SPECIES[u.id].types)}">${SPECIES[u.id].short}</span>${hpBar(1)}</span>` : '';
            cells.push(`<span class="${cls}">${body}</span>`);
        }
    }
    return `<div class="board pic-field" style="grid-template-rows:repeat(${y1 - y0 + 1}, var(--cell))" aria-hidden="true">${cells.join('')}</div>`;
}

// 図のためのコマ（移動力は、特性を入れて数える）
const mover = (u) => ({ ...u, mov: moveRangeOf(u.id), stages: { spe: 0 }, ability: ABILITY_OF[u.id], fainted: false });

// 図のためのフィールドの状態（rules.js の reachable に渡す形）
const state = (units, blocks) => ({
    map: { blocks },
    sides: [0, 1].map(seat => ({ units: units.filter(u => u.seat === seat).map(mover) }))
});

const SCENES = {
    // 目的：6体ずつ。相手を全員たおせば勝ち
    goal: () => {
        const own = DEFAULT_TEAM.map(t => avatar(t.id, 'small own')).join('');
        const foe = ['dragonite', 'gyarados', 'lapras', 'alakazam', 'machamp', 'golem'].map(id => avatar(id, 'small foe')).join('');
        return row(`<div class="pic-teams"><span class="pic-side">相手</span><span class="pic-avs">${foe}</span><span class="pic-side">自分</span><span class="pic-avs">${own}</span></div>${caption([
            '相手の6体を全員たおせば<b>勝ち</b>',
            `${MAX_ROUNDS}ターンで決着しなければ、残りHPの割合の合計で判定`
        ])}`, 'pic-stack');
    },

    // 移動：青いマスへ動ける。味方は通り抜け、相手と岩は通れない
    move: () => {
        const units = [{ id: 'pikachu', seat: 0, x: 3, y: 8 }, { id: 'snorlax', seat: 0, x: 3, y: 7 }, { id: 'golem', seat: 1, x: 4, y: 5 }];
        const blocks = [[2, 6], [5, 7]];
        const reach = new Set([...reachable(state(units, blocks), 0, 0).values()].map(c => `${c.x},${c.y}`));
        reach.delete('3,8');
        units[0].cls = 'sel';
        return row(`${field(4, 9, { units, blocks, reach })}${caption([
            `${avatar('pikachu', 'small')} 移動${movOf(mover(units[0]))}：青いマスへ`,
            '味方は通り抜けられる。相手と岩は通れない'
        ])}`, 'pic-stack');
    },

    // 射程：動いた先から、縦横の歩数で数える
    range: () => {
        const move = 'flamethrower';
        const me = { id: 'charizard', seat: 0, x: 3, y: 7, cls: 'sel' };
        const units = [me, { id: 'venusaur', seat: 1, x: 3, y: 5, cls: 'pic-target' }, { id: 'machamp', seat: 1, x: 6, y: 6 }];
        const range = new Set();
        for (let y = 5; y <= 9; y++) for (let x = 0; x < W; x++) if (dist({ x, y }, me) <= MOVES[move].range && dist({ x, y }, me) > 0) range.add(`${x},${y}`);
        return row(`${field(5, 9, { units, range })}${caption([
            `${MOVES[move].name}：射程${MOVES[move].range}`,
            '赤いマスの相手を攻撃できる',
            `${SPECIES.venusaur.short}は届く・${SPECIES.machamp.short}は${dist(units[2], me)}歩で届かない（射程1は隣だけ）`
        ])}`, 'pic-stack');
    },

    // ダメージ：タイプ相性で倍になる
    damage: () => {
        const move = 'flamethrower';
        const a = { stats: statsOf('charizard'), types: SPECIES.charizard.types };
        const d = { stats: statsOf('venusaur'), types: SPECIES.venusaur.types };
        const lo = calcDamage(a, d, move, ROLL_MIN, 2);
        const hi = calcDamage(a, d, move, ROLL_MAX, 2);
        const hp = d.stats.hp;
        return row(`<div class="pic-line">${avatar('charizard')}${arrow}<span class="pic-move"><span class="type" style="background:${TYPES[MOVES[move].type].color}">${TYPES[MOVES[move].type].name}</span>${MOVES[move].name}</span>${arrow}${avatar('venusaur')}</div>${caption([
            `${typeChips(SPECIES.venusaur.types)} に ${TYPES[MOVES[move].type].name} ${arrow} <b>×${lo.eff}</b>（こうかばつぐん）。ほのお技をほのおタイプが使うので、さらに1.5倍`,
            `特殊技なので とくこう ÷ とくぼう。ダメージ <b>${lo.damage}〜${hi.damage}</b>`,
            `HP ${hp} ${arrow} <span class="pic-hp">${hpBar((hp - hi.damage) / hp)}</span> 残り${hp - hi.damage}〜${hp - lo.damage}`
        ])}`, 'pic-stack');
    },

    // 戦術ルール：上から順に見て、最初に合った行動をする
    rules: () => row(`<ol class="pic-rules">${START_RULES.map((r, i) => `<li class="${i === 1 ? 'on' : i === 0 ? 'ng' : ''}"><span class="pic-no">${'①②③'[i]}</span>${CONDITIONS2[r.cond]} ${arrow} ${ACTIONS5[r.act]}${i === 0 ? '<span class="pic-mark">✕ 合わない</span>' : i === 1 ? '<span class="pic-mark">○ これをする</span>' : ''}</li>`).join('')}</ol>${caption([
        'HPが多く、弱点をつける敵に届くとき：①は合わないので②。届かなければ③を見る'
    ])}`, 'pic-stack')
};

export const pic = (name) => SCENES[name]();
