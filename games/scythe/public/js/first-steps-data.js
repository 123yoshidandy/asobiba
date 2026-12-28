/**
 * はじめの案内（js/first-steps.js）に渡す値：区画を選んで上段と下段を行う、最初の5手
 */

const PRIMARY = '#actions .btn.primary';
// 文字でボタンを探す（操作の欄のボタンには目印がない）
export const actionButton = (word) => (root) => [...root.querySelectorAll('#actions button')].find(b => b.textContent.includes(word)) ?? null;

// 地図の外に出ている所は指さず、全体表示のボタンを指す（印は地図の動きに付いていく）
const onMap = (selector, map) => (root) => {
    const el = root.querySelector(selector);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const box = root.querySelector(map).getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    return x > box.left && x < box.right && y > box.top && y < box.bottom ? el : null;
};
const offMap = (selector, map) => (root) => (root.querySelector(selector) && !onMap(selector, map)(root) ? root.querySelector('#zoom-fit') : null);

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
                    [onMap(`#board .hl[data-hex="${move?.to}"]`, '#board'), '行き先を選びます。光っている領地を押してください。'],
                    [offMap(`#board .hl[data-hex="${move?.to}"]`, '#board'), '光っている領地は画面の外です。全体表示のボタンを押してください。'],
                    [onMap(`#board .hl[data-hex="${from}"]`, '#board'), 'ユニットを動かします。光っている領地を押してください。'],
                    [offMap(`#board .hl[data-hex="${from}"]`, '#board'), '光っている領地は画面の外です。全体表示のボタンを押してください。']
                ];
            }
            case 'produce':
                return [
                    [PRIMARY, '領地を選んだら「生産する」を押してください。'],
                    [onMap(`#board .hl[data-hex="${c.hexes?.[0]}"]`, '#board'), '労働者のいる領地で資源を作ります。光っている領地を押してください。'],
                    [offMap(`#board .hl[data-hex="${c.hexes?.[0]}"]`, '#board'), '光っている領地は画面の外です。全体表示のボタンを押してください。']
                ];
            case 'trade':
                return [[PRIMARY, '資源をもらいます。「資源をもらう」を押してください。'], ['#choices', '交易です。資源を2つ選ぶか、下の「人気+」のボタンを押してください。']];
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
