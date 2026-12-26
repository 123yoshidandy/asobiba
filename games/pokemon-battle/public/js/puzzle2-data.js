/**
 * 2手詰めの一覧（易しい順）。自分 → 相手 → 自分 の順に動き、2回目のフェイズの終わりまでに相手を全員たおす
 * 相手は、書いてある戦術ルールのとおりに番号順で動く。解の手順は test/puzzle2-solutions.js、確かめは scripts/puzzle2-check.mjs
 */

export const PUZZLES2 = [
    {
        id: 101, turns: 2, title: '間合い', note: '相手は番号順に動きます。どこまで近づいてくるかを読みます。',
        first: 0,
        map: { blocks: [[4, 7],[1, 7],[7, 3],[5, 4],[6, 1],[5, 8],[3, 7],[2, 6],[0, 7]] },
        own: [
            { id: 'weavile', x: 2, y: 7 },
            { id: 'magnezone', x: 5, y: 6 }
        ],
        foe: [
            { id: 'garchomp', x: 3, y: 4, rules: [{ cond: 'always', act: 'nearest' }], hp: 161 },
            { id: 'alakazam', x: 5, y: 1, rules: [{ cond: 'lowHp', act: 'kite' }, { cond: 'always', act: 'nearest' }], hp: 20 }
        ]
    },
    {
        id: 102, turns: 2, title: 'ようりょくそ', note: 'ようりょくそは、草むらに立つとダメージが増えます。',
        first: 0,
        map: { blocks: [[5, 6],[1, 5],[3, 3],[4, 7],[4, 8],[4, 3],[7, 7],[0, 7],[2, 5]], grass: [[3, 5],[4, 1],[2, 4],[1, 4]] },
        own: [
            { id: 'venusaur', x: 2, y: 6, hp: 75 },
            { id: 'pikachu', x: 6, y: 8, hp: 41 }
        ],
        foe: [
            { id: 'gyarados', x: 2, y: 1, rules: [{ cond: 'always', act: 'nearest' }], hp: 167 },
            { id: 'rhyperior', x: 1, y: 3, rules: [{ cond: 'always', act: 'weakest' }], hp: 177 }
        ]
    },
    {
        id: 103, turns: 2, title: '厚い壁', note: 'ハピナスは、HPがとても多いポケモンです。',
        first: 0,
        map: { blocks: [[3, 6],[2, 8],[3, 2],[3, 7],[5, 5],[7, 5],[2, 2],[0, 8],[1, 6]] },
        own: [
            { id: 'lucario', x: 2, y: 7 },
            { id: 'gyarados', x: 6, y: 7 }
        ],
        foe: [
            { id: 'blissey', x: 6, y: 4, rules: [{ cond: 'lowHp', act: 'heal' }, { cond: 'always', act: 'weakest' }], hp: 142 },
            { id: 'sylveon', x: 1, y: 2, rules: [{ cond: 'always', act: 'nearest' }], hp: 108 }
        ]
    },
    {
        id: 104, turns: 2, title: '2匹と3体', note: '数は相手が上です。2回のフェイズを、どう使うかを考えます。',
        first: 0,
        map: { blocks: [[6, 7],[0, 1],[5, 3],[7, 7],[1, 2]] },
        own: [
            { id: 'tyranitar', x: 4, y: 8, hp: 104 },
            { id: 'lapras', x: 3, y: 5, hp: 84 }
        ],
        foe: [
            { id: 'gengar', x: 2, y: 4, moves: ['shadowball', 'sludgebomb', 'focusblast', 'willowisp'], rules: [{ cond: 'always', act: 'weakest' }], hp: 63 },
            { id: 'sceptile', x: 6, y: 4, rules: [{ cond: 'always', act: 'nearest' }], hp: 69 },
            { id: 'arcanine', x: 5, y: 2, rules: [{ cond: 'inRange', act: 'weakest' }, { cond: 'always', act: 'wait' }], hp: 52 }
        ]
    },
    {
        id: 105, turns: 2, title: '上と下', note: '高台から撃つ、射程2以上の技は、1マス遠くまで届きます。',
        first: 0,
        map: { blocks: [[7, 3],[6, 1],[1, 6],[7, 7],[3, 7],[3, 2],[3, 3]], high: [[0, 5],[7, 6],[6, 4]] },
        own: [
            { id: 'charizard', x: 4, y: 6, hp: 104 },
            { id: 'togekiss', x: 6, y: 8, hp: 52 }
        ],
        foe: [
            { id: 'tyranitar', x: 5, y: 1, rules: [{ cond: 'always', act: 'nearest' }], hp: 134 },
            { id: 'scizor', x: 1, y: 3, rules: [{ cond: 'always', act: 'weakest' }], hp: 99 }
        ]
    },
    {
        id: 106, turns: 2, title: '重い一撃', note: '2匹とも、残りの体力は多くありません。相手の返しを考えます。',
        first: 0,
        map: { blocks: [[1, 5],[0, 2],[2, 4],[5, 5]] },
        own: [
            { id: 'metagross', x: 3, y: 6, hp: 46 },
            { id: 'greninja', x: 4, y: 7, hp: 53 }
        ],
        foe: [
            { id: 'machamp', x: 6, y: 2, rules: [{ cond: 'always', act: 'nearest' }], hp: 96 },
            { id: 'arcanine', x: 5, y: 2, rules: [{ cond: 'always', act: 'weakest' }], hp: 118 }
        ]
    },
    {
        id: 107, turns: 2, title: 'たえる相手', note: 'きあいのタスキは、HPが満タンなら1だけ残してたえる持ち物です。',
        first: 0,
        map: { blocks: [[1, 5],[6, 2],[6, 7],[6, 5],[7, 2],[2, 7],[2, 6]] },
        own: [
            { id: 'garchomp', x: 1, y: 8 },
            { id: 'greninja', x: 4, y: 5 }
        ],
        foe: [
            { id: 'jolteon', x: 2, y: 1, item: 'sash', rules: [{ cond: 'always', act: 'weakest' }] },
            { id: 'arcanine', x: 1, y: 2, rules: [{ cond: 'always', act: 'nearest' }], hp: 87 }
        ]
    },
    {
        id: 108, turns: 2, title: '追ってくる2匹', note: '相手はどちらも、いちばん近いポケモンを追ってきます。',
        first: 0,
        map: { blocks: [[0, 2],[1, 3],[1, 8],[7, 1]] },
        own: [
            { id: 'jolteon', x: 6, y: 8, hp: 80 },
            { id: 'mamoswine', x: 3, y: 7, hp: 97 }
        ],
        foe: [
            { id: 'gyarados', x: 2, y: 4, rules: [{ cond: 'always', act: 'nearest' }], hp: 115 },
            { id: 'machamp', x: 4, y: 4, rules: [{ cond: 'always', act: 'nearest' }], hp: 104 }
        ]
    }
];
