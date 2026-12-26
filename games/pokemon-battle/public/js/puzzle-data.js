/**
 * 詰め問題の一覧（易しい順）。自分の1フェイズで、相手を全員たおす
 * 技はそのポケモンのいつもの4つ。hp を省くと満タン。解があることは test/puzzle.test.js の手順で確かめる
 */

export const PUZZLES = [
    {
        id: 1, title: '相性で分担する', note: '2匹で2体。どちらがどちらを相手にするかを決めます。',
        first: 0,
        map: { blocks: [[0,7],[4,5],[2,6],[1,3]] },
        own: [{ id: 'milotic', x: 6, y: 4 }, { id: 'crobat', x: 2, y: 4 }],
        foe: [{ id: 'venusaur', x: 3, y: 1, hp: 89 }, { id: 'rhyperior', x: 4, y: 4, hp: 164 }]
    },
    {
        id: 2, title: '空いたマスを使う', note: '相手をたおすと、そのマスに入れるようになります。',
        first: 0,
        map: { blocks: [[7,6],[5,2],[7,7],[0,6],[0,7],[0,3],[6,6],[4,3],[3,6]] },
        own: [{ id: 'jolteon', x: 2, y: 8 }, { id: 'garchomp', x: 3, y: 4 }],
        foe: [{ id: 'blastoise', x: 2, y: 3, hp: 69 }, { id: 'metagross', x: 1, y: 3, hp: 72 }]
    },
    {
        id: 3, title: '2匹で1体を削る', note: '1回でたおせない相手は、2匹で続けて攻撃します。',
        first: 0,
        map: { blocks: [[7,4],[6,2],[3,7],[2,6],[0,5]] },
        own: [{ id: 'pikachu', x: 5, y: 5 }, { id: 'tyranitar', x: 5, y: 8 }, { id: 'charizard', x: 5, y: 4 }],
        foe: [{ id: 'sceptile', x: 3, y: 4, hp: 94 }, { id: 'skarmory', x: 3, y: 1, hp: 106 }]
    },
    {
        id: 4, title: '道を空ける', note: '通れない相手を先にたおすと、後ろへ回れます。',
        first: 0,
        map: { blocks: [[4,5],[4,2],[2,4],[7,5],[1,4],[5,2],[7,7],[7,3],[2,7],[2,6]] },
        own: [{ id: 'rhyperior', x: 3, y: 4 }, { id: 'scizor', x: 5, y: 7 }, { id: 'tyranitar', x: 3, y: 5 }],
        foe: [{ id: 'breloom', x: 2, y: 1, hp: 26 }, { id: 'excadrill', x: 3, y: 2, hp: 140 }, { id: 'metagross', x: 4, y: 3, hp: 34 }]
    },
    {
        id: 5, title: '高台の射程', note: '高台から撃つ、射程2以上の技は、1マス遠くまで届きます。',
        first: 0,
        map: { blocks: [[2,5],[3,2],[1,6]], high: [[6,6],[4,4],[5,5]] },
        own: [{ id: 'togekiss', x: 3, y: 8 }, { id: 'magnezone', x: 1, y: 5 }],
        foe: [{ id: 'snorlax', x: 4, y: 3, hp: 39 }, { id: 'breloom', x: 6, y: 4, hp: 68 }]
    },
    {
        id: 6, title: 'ふゆう', note: 'ふゆうの相手には、じめんの技が効きません。',
        first: 0,
        map: { blocks: [[5,5],[4,5],[2,6],[6,5],[3,3],[0,7]] },
        own: [{ id: 'mamoswine', x: 4, y: 4 }, { id: 'magnezone', x: 5, y: 4 }, { id: 'blissey', x: 3, y: 4 }],
        foe: [{ id: 'gengar', moves: ['shadowball', 'sludgebomb', 'focusblast', 'willowisp'], x: 5, y: 1, hp: 58 }, { id: 'excadrill', x: 6, y: 3, hp: 46 }, { id: 'milotic', x: 6, y: 1, hp: 82 }]
    },
    {
        id: 7, title: '技を吸う特性', note: 'ちくでんはでんき、ちょすいはみずの技を受けつけず、回復します。',
        first: 0,
        map: { blocks: [[4,5],[0,7],[7,7],[0,5],[7,4],[3,3],[6,3]] },
        own: [{ id: 'blastoise', x: 4, y: 4 }, { id: 'magnezone', x: 2, y: 6 }, { id: 'crobat', x: 1, y: 4 }],
        foe: [{ id: 'lapras', x: 4, y: 2, hp: 46 }, { id: 'jolteon', x: 4, y: 3, hp: 27 }, { id: 'lucario', x: 3, y: 1, hp: 67 }]
    },
    {
        id: 8, title: 'がんじょう', note: 'HPが満タンのがんじょうは、1回ではたおれません。',
        first: 0,
        map: { blocks: [[1,2],[4,6],[0,5],[2,6],[4,2],[4,3]] },
        own: [{ id: 'skarmory', x: 3, y: 6 }, { id: 'venusaur', x: 5, y: 6 }, { id: 'garchomp', x: 6, y: 6 }],
        foe: [{ id: 'golem', x: 3, y: 2 }, { id: 'breloom', x: 3, y: 3, hp: 97 }]
    },
    {
        id: 9, title: 'ばけのかわ', note: 'ばけのかわは最初の1回を防ぎます。かたやぶりの攻撃は防げません。',
        first: 0,
        map: { blocks: [[1,5],[2,6],[0,3],[2,5],[5,7],[3,3],[3,7],[4,7],[0,6],[5,5],[7,5],[0,2]] },
        own: [{ id: 'magnezone', x: 1, y: 4 }, { id: 'excadrill', x: 4, y: 4 }, { id: 'skarmory', x: 6, y: 7 }],
        foe: [{ id: 'mimikyu', x: 1, y: 1, hp: 27 }, { id: 'gengar', moves: ['shadowball', 'sludgebomb', 'focusblast', 'willowisp'], x: 4, y: 2, hp: 60 }]
    },
    {
        id: 10, title: 'きあいのタスキ', note: 'HPが満タンなら1だけ残ってたえます。先に少しでも削ると、効きません。',
        first: 0,
        map: { blocks: [[3,6],[4,2],[4,6],[5,5],[1,6],[5,6],[0,3]] },
        own: [{ id: 'blissey', x: 4, y: 4 }, { id: 'mamoswine', x: 3, y: 4 }, { id: 'scizor', x: 2, y: 5 }],
        foe: [{ id: 'jolteon', x: 3, y: 2, item: 'sash' }, { id: 'milotic', x: 5, y: 4, hp: 50 }]
    },
    {
        id: 11, title: 'おいうち', note: '隣に仲間がいない相手には、おいうちの攻撃が強くなります。',
        first: 1,
        map: { blocks: [[5,3],[0,4],[3,4],[0,3],[1,6],[2,5]] },
        own: [{ id: 'weavile', x: 6, y: 5 }, { id: 'garchomp', x: 4, y: 7 }, { id: 'scizor', x: 3, y: 6 }],
        foe: [{ id: 'excadrill', x: 4, y: 4, hp: 74 }, { id: 'lapras', x: 5, y: 4, hp: 70 }, { id: 'gardevoir', x: 4, y: 5, hp: 124 }]
    },
    {
        id: 12, title: 'フレンドガード', note: 'フレンドガードの隣にいる相手は、受けるダメージが減ります。',
        first: 0,
        map: { blocks: [[4,3],[2,6],[7,6],[3,5],[6,5]] },
        own: [{ id: 'garchomp', x: 6, y: 6 }, { id: 'tyranitar', x: 5, y: 5 }, { id: 'lapras', x: 4, y: 8 }],
        foe: [{ id: 'jolteon', x: 3, y: 4, hp: 65 }, { id: 'sylveon', x: 3, y: 3, hp: 42 }, { id: 'rhyperior', x: 2, y: 4, hp: 139 }]
    },
    {
        id: 13, title: '草むらの力', note: 'ようりょくそは、草むらに立つとダメージが増えます。',
        first: 0,
        map: { blocks: [[4,4],[4,3],[6,4],[0,7],[6,7],[0,6],[4,7]], grass: [[1,6],[1,7],[4,2],[3,5]] },
        own: [{ id: 'venusaur', x: 3, y: 4 }, { id: 'pikachu', x: 2, y: 4 }, { id: 'sceptile', x: 2, y: 6 }],
        foe: [{ id: 'milotic', x: 3, y: 1, hp: 67 }, { id: 'scizor', x: 5, y: 2, hp: 38 }, { id: 'magnezone', x: 2, y: 3, hp: 61 }]
    },
    {
        id: 14, title: 'ねらいうち', note: 'ねらいうちは、高台に立つとダメージが増えます。',
        first: 0,
        map: { blocks: [[2,2],[1,2],[5,2],[7,2]], high: [[5,7],[3,3],[4,4]] },
        own: [{ id: 'charizard', x: 2, y: 4 }, { id: 'jolteon', x: 2, y: 7 }, { id: 'sceptile', x: 3, y: 7 }],
        foe: [{ id: 'gengar', moves: ['shadowball', 'sludgebomb', 'focusblast', 'willowisp'], x: 6, y: 4, hp: 50 }, { id: 'mamoswine', x: 6, y: 2, hp: 79 }, { id: 'arcanine', x: 5, y: 1, hp: 24 }]
    },
    {
        id: 15, title: 'オボンのみ', note: 'HPが半分以下になると、1回だけ回復します。当てる順番を考えます。',
        first: 0,
        map: { blocks: [[7,7],[1,7],[5,7]] },
        own: [{ id: 'gyarados', x: 6, y: 4 }, { id: 'metagross', x: 6, y: 5 }, { id: 'magnezone', x: 5, y: 8 }],
        foe: [{ id: 'milotic', x: 5, y: 4, hp: 96, item: 'sitrus' }, { id: 'alakazam', moves: ['psychic', 'shadowball', 'dazzlinggleam', 'recover'], x: 3, y: 3, hp: 86 }]
    },
    {
        id: 16, title: 'いのちのたま', note: 'いのちのたまを持つと、ダメージが増えるかわりに自分も減ります。',
        first: 0,
        map: { blocks: [[1,2],[3,3],[3,5],[6,7],[5,2]] },
        own: [{ id: 'charizard', x: 1, y: 5, item: 'lifeorb' }, { id: 'tyranitar', x: 4, y: 6 }, { id: 'pikachu', x: 1, y: 8 }],
        foe: [{ id: 'garchomp', x: 6, y: 3, hp: 39 }, { id: 'golem', x: 1, y: 1, hp: 36 }, { id: 'metagross', x: 1, y: 4, hp: 34 }]
    },
    {
        id: 17, title: 'いかく', note: 'いかくを持つ相手の隣では、物理技のダメージが下がります。',
        first: 0,
        map: { blocks: [[5,6],[1,3],[6,2],[1,2]] },
        own: [{ id: 'weavile', x: 6, y: 7 }, { id: 'breloom', x: 4, y: 7 }, { id: 'magnezone', x: 3, y: 4 }],
        foe: [{ id: 'scizor', x: 4, y: 2, hp: 60 }, { id: 'gyarados', x: 5, y: 2, hp: 71 }, { id: 'arcanine', x: 4, y: 3, hp: 26 }]
    },
    {
        id: 18, title: 'かたやぶり', note: 'かたやぶりは、相手の特性を無視して攻撃します。',
        first: 0,
        map: { blocks: [[2,6],[6,7],[4,5],[7,7],[0,4]] },
        own: [{ id: 'excadrill', x: 5, y: 5 }, { id: 'arcanine', x: 2, y: 4 }, { id: 'sceptile', x: 3, y: 7 }],
        foe: [{ id: 'gengar', moves: ['shadowball', 'sludgebomb', 'focusblast', 'willowisp'], x: 4, y: 1 }, { id: 'sylveon', x: 3, y: 3, hp: 31 }, { id: 'breloom', x: 1, y: 4, hp: 45 }]
    },
    {
        id: 19, title: '水辺の総力戦', note: '地形と特性を見て、3匹の役目と順番を決めます。',
        first: 0,
        map: { blocks: [[6,7],[0,2],[7,3],[5,6],[7,4],[0,6],[1,7],[3,6],[6,3],[1,3],[2,3],[0,7],[7,5],[0,3],[5,5],[0,4],[1,6]], grass: [[4,4],[3,4],[3,5]], water: [[2,7],[5,3],[2,4],[4,3],[3,3],[5,2]] },
        own: [{ id: 'arcanine', x: 6, y: 4 }, { id: 'magnezone', x: 6, y: 6 }, { id: 'garchomp', x: 4, y: 5 }],
        foe: [{ id: 'lapras', x: 1, y: 4, hp: 32 }, { id: 'blastoise', x: 6, y: 2, hp: 30 }, { id: 'gyarados', x: 4, y: 2 }]
    },
    {
        id: 20, title: '4匹の詰め', note: 'どの1匹も欠かせません。',
        first: 0,
        map: { blocks: [[3,6],[4,7],[3,7],[7,3],[6,5],[5,6],[5,7],[7,7],[0,5],[1,2],[6,2],[0,3]], high: [[2,6],[1,5]] },
        own: [{ id: 'pikachu', x: 5, y: 4 }, { id: 'snorlax', x: 6, y: 4 }, { id: 'blaziken', x: 1, y: 4 }, { id: 'machamp', x: 5, y: 5 }],
        foe: [{ id: 'mamoswine', x: 4, y: 3, hp: 174 }, { id: 'scizor', x: 3, y: 3, hp: 38 }, { id: 'sceptile', x: 2, y: 4, hp: 43 }]
    }
];
