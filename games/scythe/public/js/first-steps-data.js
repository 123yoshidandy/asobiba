/**
 * はじめの案内（js/first-steps.js）に渡す値：区画を選んで上段と下段を行う、最初の5手
 */

const PRIMARY = '#actions .btn.primary';
// 文字でボタンを探す（操作の欄のボタンには目印がない）
export const actionButton = (word) => (root) => [...root.querySelectorAll('#actions button')].find(b => b.textContent.includes(word)) ?? null;

export default {
    game: 'scythe',
    before: '#players',
    count: 5,
    hint: (controller) => controller.hint(),
    targets(c, view) {
        switch (c.type) {
            case 'section':
                return [[`#mat-row .sec[data-index="${c.index}"]`, 'あなたの番は、下の区画を1つ選びます。光っている区画を押してください。']];
            case 'move':
            case 'factoryMove': {
                const move = c.moves?.[0];
                const from = view.units.find(u => u.id === move?.unit)?.hex;
                return [
                    [PRIMARY, '動かし終わったら、光っているボタンを押してください。'],
                    [`#board .hl[data-hex="${move?.to}"]`, '行き先を選びます。光っている領地を押してください。'],
                    [`#board .hl[data-hex="${from}"]`, 'ユニットを動かします。光っている領地を押してください。']
                ];
            }
            case 'produce':
                return [
                    [PRIMARY, '領地を選んだら「生産する」を押してください。'],
                    [`#board .hl[data-hex="${c.hexes?.[0]}"]`, '労働者のいる領地で資源を作ります。光っている領地を押してください。']
                ];
            case 'trade':
                return [[PRIMARY, '資源をもらいます。「資源をもらう」を押してください。'], ['#choices', '交易です。資源を2つ選ぶか、下の「人気」を押してください。']];
            case 'bolster':
                return [[actionButton(c.choice === 'power' ? '力+' : 'カード+'), '支持で戦いに備えます。光っているボタンを押してください。']];
            case 'gain':
                return [[actionButton('代わりに金'), '移動の代わりに金をもらえます。光っているボタンを押してください。']];
            case 'skip':
                return [[actionButton('とばす'), '行わないときは、とばせます。光っているボタンを押してください。']];
            case 'upgrade':
            case 'deploy':
            case 'build':
            case 'enlist':
                return [[PRIMARY, '光っているボタンで決めてください。'], ['#choices', '下段の行動です。ここで選んでください（しないなら「下段をとばす」）。']];
            default:
                return [];
        }
    }
};
