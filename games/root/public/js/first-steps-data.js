/**
 * はじめの案内（js/first-steps.js）に渡す値：準備と、最初の番の数手
 */

const at = (id) => `#board [data-clearing="${id}"]`;
const has = (v) => v !== undefined && v !== null;

export default {
    game: 'root',
    before: '#status',
    count: 8,
    hint: (controller) => controller.hint(),
    targets(c, view) {
        const setup = view.phase === 'setup';
        const place = setup ? '準備です。光っている場所を押してください。' : '場所を選びます。光っている空き地を押してください。';
        if (c.type === 'next') return [['#next', 'この段でやることが終わったら、このボタンで次へ進みます。']];
        if (c.type === 'discard') {
            return [
                ['#next', '光っているボタンで捨てます。'],
                ...c.cards.map(id => [`#hand [data-mk="card-${id}"]:not(.picked)`, '手札が多いので捨てます。光っているカードを押してください。'])
            ];
        }
        const targets = [
            ['#choice-list [data-index="0"]', 'どれか1つを選びます。'],
            [`#actions [data-type="${c.type}"]:not(.on)`, '自分の番は、下のボタンから行動を選びます。光っているボタンを押してください。']
        ];
        if (has(c.card)) targets.push([`#hand [data-mk="card-${c.card}"]`, '使うカードを押してください。']);
        ['from', 'to', 'clearing'].forEach(k => {
            if (has(c[k])) targets.push([`${at(c[k])}.glow`, place]);
        });
        if (has(c.forest)) targets.push([`#board [data-forest="${c.forest}"]`, '光っている森を押してください。']);
        targets.push(['#board .clearing.glow', place], ['#hand .card.glow', '光っているカードを押してください。']);
        return targets;
    }
};
