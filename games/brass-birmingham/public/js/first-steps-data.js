/**
 * はじめの案内（js/first-steps.js）に渡す値：最初の4アクション
 */

const NAMES = { build: '建てる', network: 'ネットワーク', sell: '売る', develop: '開発', loan: '借りる', scout: '偵察', pass: 'パス' };

export default {
    game: 'brass-birmingham',
    before: '#players',
    count: 4,
    hint: (controller) => controller.hint(),
    targets(c) {
        if (!NAMES[c.type]) return [];
        const list = [['#work [data-act="confirm"]', '支払いを確かめて、「決める」を押してください。']];
        if (c.type === 'build') {
            list.push([`#hand .can[data-card="${c.card}"]`, '捨てるカードを、下の手札から選んでください。']);
            list.push([`#work [data-act="build"][data-arg="${c.slot}"][data-arg2="${c.industry}"]`, '建てる場所と産業を選びます。光っている行を押してください。']);
        }
        if (c.type === 'network') list.push([`#work [data-act="link"][data-arg="${c.links?.[0]}"]`, '線を引くところを押してください。']);
        if (c.type === 'sell') list.push([`#work [data-act="sale"][data-arg="${c.sales?.[0]?.slot}"]`, '売るタイルを押してください。']);
        if (c.type === 'develop') list.push([`#work [data-act="develop"][data-arg="${c.industries?.[0]}"]`, '外すタイルを押してください。']);
        if (c.type === 'scout') list.push(...(c.cards ?? []).map(id => [`#hand [data-card="${id}"]:not(.chosen)`, '捨てる手札を3枚選んでください。']));
        list.push([`#work [data-act="mode"][data-arg="${c.type}"]`, `あなたの番は、アクションを選んでカードを1枚使います。「${NAMES[c.type] ?? c.type}」を押してください。`]);
        return list;
    }
};
