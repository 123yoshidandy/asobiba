/**
 * はじめの案内（js/first-steps.js）に渡す値：最初の5手（エージェントを置く・出てきた決めごとに答える）
 */

const CUBES = ['f', 'r', 'w', 'c'];

// 置く場所ごとの「なぜ押すか」
const placeReason = (space) => {
    if (space.startsWith('b:')) return '建物の効果を受けられます。';
    if (space.startsWith('inn')) return 'クエストを達成すると点になります。';
    if (space.startsWith('harbor')) return '港では陰謀カードを使えます。';
    if (space === 'builders') return '建物を建てると点などが得られます。';
    if (space === 'castle') return '次の先手番と陰謀カードがもらえます。';
    if (space === 'shop') return '金貨を集めます。';
    return 'クエストに使う冒険者を集めます。';
};

// 決めごとの窓で押す所。窓を閉じて盤を見ているときは「選ぶ」
const decide = (targets) => [...targets, ['#actions [data-act="decide"]', '「選ぶ」を押すと、選ぶ画面が開きます。']];

// 冒険者を選ぶ窓：おすすめより少なければ＋、多ければ−、そろえば「決定」
const cubeButton = (doc, act, cube, need) => {
    const plus = doc.querySelector(`#decide-body [data-act="plus"][data-cube="${cube}"]`);
    if (!plus) return null;
    const count = Number(plus.previousElementSibling.textContent);
    if (act === 'plus') return count < need ? plus : null;
    return count > need ? doc.querySelector(`#decide-body [data-act="minus"][data-cube="${cube}"]`) : null;
};

export default {
    game: 'lords-of-waterdeep',
    before: '#players',
    count: 5,
    hint: (controller) => controller.suggest(),
    targets(c) {
        switch (c.type) {
            case 'place': {
                const tile = `#board [data-space="${c.space}"]`;
                return [
                    // 場所を選んだあとは、下の「置く」
                    [(doc) => (doc.querySelector(`${tile}.sel`) ? doc.querySelector('#actions [data-act="place"]') : null), '「置く」を押すと、そこの効果を受けます。'],
                    [tile, `${placeReason(c.space)}光っている場所を押してください。`]
                ];
            }
            case 'quest':
                return decide([[`#decide-body [data-act="quest"][data-index="${c.index}"]`, '達成すると点になります。光っているクエストを押してください。']]);
            case 'pick':
                return decide([
                    ...CUBES.map((k) => [(doc) => cubeButton(doc, 'minus', k, c.cubes[k] ?? 0), '数を合わせます。光っている「−」を押してください。']),
                    ...CUBES.map((k) => [(doc) => cubeButton(doc, 'plus', k, c.cubes[k] ?? 0), 'クエストに使う冒険者を選びます。「＋」を押してください。']),
                    ['#decide-buttons [data-act="pick"]', '選び終わりました。「決定」を押してください。']
                ]);
            case 'buy':
                return decide([[`#decide-body [data-act="buy"][data-building="${c.building}"]`, '建てた建物は、人が使うと自分も得をします。押してください。']]);
            case 'intrigue':
                return decide([[`#decide-body [data-act="intrigue"][data-index="${c.index}"]`, '港ではカードを1枚使います。光っているカードを押してください。']]);
            case 'opponent':
                return decide([[`#decide-body [data-act="opponent"][data-seat="${c.seat}"]`, 'カードの相手を選びます。光っている人を押してください。']]);
            case 'option':
                return decide([[`#decide-body [data-act="option"][data-index="${c.index}"]`, '受け取る物を1つ選びます。光っている行を押してください。']]);
            case 'target':
                return decide([[`#decide-body [data-act="target"][data-space="${c.space}"]`, '相手の置いた場所を使えます。光っている場所を押してください。']]);
            case 'complete':
                return decide([c.quest
                    ? [`#decide-body [data-act="complete"][data-quest="${c.quest}"]`, '冒険者がそろいました。クエストを押すと点が入ります。']
                    : ['#decide-buttons [data-act="complete"]', '今は冒険者を残します。「達成しない」を押してください。']]);
            default:
                return [];
        }
    }
};
