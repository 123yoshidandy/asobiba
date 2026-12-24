/**
 * はじめの案内（js/first-steps.js）に渡す値：最初の住居2つ、ボーナスカード、最初の行動
 */

const PANEL = { power: 'power', special: 'power', priest: 'cult', cultist: 'cult', ship: 'upgrade', dig: 'upgrade', convert: 'convert', pass: 'pass' };
const HEX_TEXT = {
    place: '準備では、最初の住居を置きます。光っている土地を押してください。',
    build: 'あなたの番です。住居を建てるため、光っている土地を押してください。',
    transform: 'あなたの番です。地形を変えるため、光っている土地を押してください。',
    upgrade: 'あなたの番です。建物を改良するため、光っている土地を押してください。'
};

export default {
    game: 'terra-mystica',
    before: '#players',
    count: 5,
    hint: (controller) => controller.hint(),
    targets(c) {
        if (c.type === 'bonus') {
            return [
                [`#sheet [data-bonus="${c.id}"]`, 'ラウンドで使うボーナスカードを選びます。光っているカードを押してください。'],
                ['#status-buttons .btn.primary', 'ボーナスカードを選びます。「選ぶ」を押してください。']
            ];
        }
        if (c.type === 'leech') {
            return [['#sheet-buttons', `隣に建物ができたので、点を払って魔力を受け取れます。今のおすすめは「${c.accept ? '受け取る' : '受け取らない'}」です。`]];
        }
        if (c.hex !== undefined) {
            const list = [[`#sheet .opt[data-type="${c.type}"]`, '光っている行動を押すと、決まります。']];
            list.push([`#board [data-hex="${c.hex}"]`, HEX_TEXT[c.type] ?? '光っている土地を押してください。']);
            return list;
        }
        if (c.type === 'pass') {
            return [
                [`#sheet [data-bonus="${c.bonus}"]`, '次のラウンドのボーナスカードを選んでください。'],
                ['#actions [data-panel="pass"]', 'できることがなくなったら、そのラウンドは終わりです。「パス」を押してください。']
            ];
        }
        const panel = PANEL[c.type];
        return panel ? [[`#actions [data-panel="${panel}"]`, '土地のほかにも、下の行動が使えます。光っているボタンを押してください。']] : [];
    }
};
