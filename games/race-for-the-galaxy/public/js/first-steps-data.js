/**
 * はじめの案内（js/first-steps.js）に渡す値：最初の手札を捨てる → 行動を選ぶ → 開発・入植
 */

const card = (id) => `#hand .card[data-hand="${id}"]`;
// 「払う・捨てる」カードのうち、まだ選んでいない1枚
const unpicked = (ids) => (ids ?? []).map(id => [`${card(id)}:not(.selected)`, 'このカードを払います。光っているカードを押してください。']);

export default {
    game: 'race-for-the-galaxy',
    before: '.mine',
    count: 4,
    helpDialog: 'help-dialog',
    helpButtonClass: 'secondary',
    playedKeys: ['rftg.save.v1', 'rftg.settings.v1.start'],
    hint: (controller) => controller.suggest(),
    targets(c) {
        switch (c.type) {
            case 'startDiscard':
            case 'discard':
                return [
                    ['#panel [data-act="discard"]', '「捨てる」を押してください。'],
                    ...c.cards.map(id => [`${card(id)}:not(.selected)`, c.type === 'startDiscard' ? '最初に手札を捨てます。光っているカードを押して選んでください。' : '手札が多いので、光っているカードを捨てます。'])
                ];
            case 'action':
                return [
                    ['#panel [data-act="chooseAction"]', '「決定」を押してください。全員の選んだ行動が、このラウンドに行われます。'],
                    ...c.actions.map(a => [`#panel [data-action="${a}"]:not(.selected)`, 'ラウンドの始めは行動を選びます。選んだ人だけがボーナスをもらえます。'])
                ];
            case 'explore':
                return [
                    ['#explore-ok', '「決定」を押してください。'],
                    ...c.keep.map(id => [`#explore-cards .explore-item[data-keep="${id}"]:not(.selected)`, '引いたカードから残す分を選びます。光っているカードを押してください。']),
                    ['#panel [data-act="openExplore"]', '引いたカードを見ます。']
                ];
            case 'develop':
            case 'settle': {
                const word = c.type === 'develop' ? '開発' : '入植';
                if (!c.card) return [['#panel [data-act="pass"]', `置けるカードがないときは「置かない」を押します（${word}）。`]];
                const placing = (root) => root.querySelector('#hand .card.placing');
                return [
                    ['#panel [data-act="place"]', '「置く」を押してください。'],
                    [root => (placing(root) ? null : root.querySelector(card(c.card))), `${word}では、手札から1枚を場に置けます。光っているカードを押してください。`],
                    ...unpicked(c.pay).map(([target, message]) => [root => (placing(root) ? root.querySelector(target) : null), message])
                ];
            }
            case 'trade':
                return [['#panel [data-act="trade"]', '「売る」を押してください。'], [`#tableau .card[data-tab="${c.good}"]:not(.selected)`, '商品を売ってカードを引きます。光っている場札を押してください。']];
            case 'windfall':
                return [['#panel [data-act="windfall"]', '「商品を置く」を押してください。'], [`#tableau .card[data-tab="${c.world}"]:not(.selected)`, '商品を置く世界を選びます。光っている場札を押してください。']];
            case 'consume':
                if (c.done) return [['#panel [data-act="consumeDone"]', '「消費を終える」を押してください。']];
                return [
                    ['#panel [data-act="consumeUse"]', '「使う」を押してください。'],
                    [`#panel [data-use="${c.use}"]`, '商品を使って勝利点やカードを得ます。光っている力を押してください。'],
                    ...(c.goods ?? []).map(id => [`#tableau .card[data-tab="${id}"]:not(.selected)`, '使う商品を選びます。']),
                    ...unpicked(c.cards)
                ];
            default:
                return [];
        }
    }
};
