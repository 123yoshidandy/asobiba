/**
 * 遊び方の図：画面と同じ部品（1つの階の 4×4 の部屋・壁・泥棒・見張り・部屋の絵柄）で、小さな場面を描く（docs/help-pictures.md）
 * 盤は本物の floorHtml に、図のための階（ビューの形）を渡して描く。部屋は押せないよう button を span にする
 * 遊び方は help.js の文字列なので、pic(名前) が HTML の文字列を返し、help.js の中に直接入れる
 *   場面：goal / building / move / safe / guard / alarm
 */

import { floorHtml, guardHtml, ROOM_ICONS } from './board.js';
import { CELLS, ACTIONS_PER_TURN, START_STEALTH, wallKey, safeLine } from './data.js';

const ME = 'hacker'; // 図の中の泥棒

// 図のための1つの階。rooms：{ セル: 'type' か { type, num, cracked, alarm } }（書いていない部屋は裏向き）
function floor({ rooms = {}, walls = [], thieves = [], guard = null, dest = null, dice = 0, ...opts }) {
    const tiles = Array.from({ length: CELLS }, (_, c) => {
        const r = rooms[c];
        if (!r) return { revealed: false };
        const room = typeof r === 'string' ? { type: r } : r;
        return { revealed: true, num: 0, cracked: false, alarm: false, ...room };
    });
    const v = {
        floors: [{
            tiles,
            walls: walls.map(([a, b]) => wallKey(a, b)),
            guard: { active: guard !== null, cell: guard, dest },
            safe: { dice, cracked: false }
        }],
        players: thieves.map((char, i) => ({ id: i, char: char[0], floor: 0, cell: char[1], escaped: false })),
        current: 0
    };
    const html = floorHtml(v, 0, opts)
        .replace(/<button type="button"/g, '<span')
        .replace(/<\/button>/g, '</span>')
        .replace(/ aria-label="[^"]*"/g, '');
    return `<div class="floor-grid pic-floor" aria-hidden="true">${html}</div>`;
}

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const icon = (type) => `<span class="pic-ico">${ROOM_ICONS[type]}</span>`;
const pips = (n, on) => `<span class="pips pic-pips">${Array.from({ length: n }, (_, i) => `<i class="${i < on ? 'on' : ''}"></i>`).join('')}</span>`;

// 部屋の数字の例（金庫の行と列の6部屋）
const SAFE = 5;
const LINE_NUMS = [3, 1, 6, 2, 5, 4];

const SCENES = {
    // 目的：金庫をすべて開けて、最上階の階段から屋上へ。隠密の印が尽きて見つかると負け
    goal: () => row(caption([
        `${icon('safe')} 各階の金庫を開ける ${arrow} ${icon('stairs')} 最上階の階段から<b>屋上へ</b>`,
        `隠密の印 ${pips(START_STEALTH, START_STEALTH)} 見つかるたびに1つ減る`,
        `${pips(START_STEALTH, 0)} 0のときに見つかると<b>全員の負け</b>`
    ]), 'pic-plain'),

    // ビル：裏向きの部屋と、壁
    building: () => row(`${floor({
        rooms: { 0: 'stairs', 1: 'camera', 4: 'lab', 5: 'foyer' },
        walls: [[1, 2], [5, 9], [6, 10], [10, 11]],
        thieves: [[ME, 4]]
    })}${caption([
        '模様の部屋 ＝ まだ裏向き',
        '入るかのぞくと、めくれる',
        '太い白線 ＝ 壁（通れない）'
    ])}`),

    // 手番：壁のないとなりへ移動。のぞけば入らずにめくれる
    move: () => row(`${floor({
        rooms: { 5: 'foyer', 1: 'lab', 6: 'atrium' },
        walls: [[5, 4]],
        thieves: [[ME, 5]],
        targets: new Set([1, 6, 9]),
        mark: 'move'
    })}${caption([
        `金の枠へ<b>移動</b>（左は壁）`,
        '<b>のぞく</b>：入らずにめくる',
        `1手番に${ACTIONS_PER_TURN}アクションまで`
    ])}`),

    // 金庫：行と列の6部屋の数字をダイスで出す
    safe: () => {
        const line = safeLine(SAFE);
        const rooms = { [SAFE]: 'safe' };
        const types = ['lab', 'camera', 'foyer', 'atrium', 'lab', 'foyer'];
        line.forEach((c, i) => { rooms[c] = { type: types[i], num: LINE_NUMS[i], cracked: i < 2 }; });
        return row(`${floor({ rooms, dice: 3, thieves: [[ME, SAFE]] })}${caption([
            `金庫の行と列の${line.length}部屋に数字`,
            'ダイスの目と同じ数字の部屋に<b>印（緑）</b>',
            `${line.length}部屋そろえば<b>開く</b>`
        ])}`);
    },

    // 見張り：手番の終わりに ◎ へ向かって動く。通り道の泥棒は見つかる
    guard: () => row(`${floor({
        rooms: { 0: 'lab', 1: 'foyer', 2: 'camera', 3: 'stairs', 6: 'lab' },
        guard: 0,
        dest: 3,
        thieves: [[ME, 2]],
        path: new Set([1, 2, 3])
    })}${caption([
        `${guardHtml()} 見張りは ◎ へ向かう`,
        '赤い点線 ＝ この手番の終わりに通る部屋',
        `通り道の泥棒は見つかり、${pips(1, 1)} 隠密の印を1つ失う`
    ])}`),

    // 警報：警報の部屋に入ると鳴り、見張りが向かってくる。端末のハックで止められる
    alarm: () => row(`${floor({
        rooms: { 5: { type: 'fingerprint', alarm: true }, 4: 'lab', 10: 'fpComputer', 12: 'stairs' },
        guard: 15,
        dest: 5,
        thieves: [['peterman', 5]]
    })}${caption([
        '赤い部屋（指紋・光線・動体・熱）に入ると<b>警報</b>',
        '見張りは近い警報へ向かう（◎）',
        `${icon('fpComputer')} 端末のハックで1回止められる`
    ])}`)
};

export const pic = (name) => SCENES[name]();
