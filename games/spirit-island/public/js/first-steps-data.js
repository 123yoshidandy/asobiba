/**
 * はじめの案内（js/first-steps.js）に渡す値：成長 → 存在を置く → カードを使う → 力を使う
 */

const land = (id) => `#map [data-land="${id}"]`;

// 案内は「人1人と CPU の対戦」にだけ出る作りなので、全部の精霊を1人で動かす遊び方も、1人の対戦として渡す
// オンラインはそのまま（案内は出ない）
export function adapt(controller) {
    if (!controller || controller.isOnline) return controller;
    if (!controller.guide) {
        const send = controller.send.bind(controller);
        const guide = {
            send,
            game: {
                players: [{ isCPU: false }, { isCPU: true }],
                get options() { return controller.game.options; },
                get commands() { return controller.game.commands; }
            },
            getView: () => controller.getView(),
            suggest: () => controller.suggest()
        };
        controller.send = (...args) => guide.send(...args);
        controller.guide = guide;
    }
    return controller.guide;
}

export default {
    game: 'spirit-island',
    before: '.panel',
    count: 6,
    hint: (controller) => controller.suggest(),
    targets({ seat, command: c }, view) {
        const act = (selector) => `#actions ${selector}`;
        // 別の精霊の番なら、まず上の札で切り替える
        const tab = [`#tabs [data-seat="${seat}"]:not(.on)`, '次はこの精霊です。光っている札を押してください。'];
        const list = (() => {
            switch (c.type) {
                case 'growth':
                    return [[act(`[data-act="growth"][data-i="${c.option}"]`), 'ターンの始めは、成長を1つ選びます。']];
                case 'presence':
                    return [
                        [act('[data-act="place-here"]'), '「ここに置く」を押してください。'],
                        [act(`[data-track="${c.track}"]:not(.on)`), '存在を出す列を選びます。'],
                        [land(c.land), '存在を置く土地を押してください。']
                    ];
                case 'deck':
                    return [[act(`[data-deck="${c.deck}"]`), '新しい力のカードを得ます。']];
                case 'pick':
                case 'forget':
                    return [
                        [act('[data-act="confirm-card"]'), '選んだら、このボタンを押してください。'],
                        [act(`[data-card="${c.card}"]:not(.chosen)`), c.type === 'pick' ? '取るカードを選びます。' : '忘れるカードを選びます。']
                    ];
                case 'play':
                    return [
                        ...c.cards.map(id => [act(`[data-card="${id}"]:not(.chosen)`), 'このターンに使うカードを選びます。エネルギーを払います。']),
                        [act('[data-act="play"]'), '選び終えたら、このボタンを押してください。']
                    ];
                case 'power': {
                    const i = view.spirits[seat].powers.findIndex(p => p.power === c.power);
                    const targets = [['#sheet [data-i]', '対象を選びます。'], [act(`[data-act="power"][data-i="${i}"]`), '力を使います。光っているカードを押してください。']];
                    // 押し出す力は、対象の土地を選んだあと（.selected がある間）に押し出す先を指す
                    if (c.dest !== undefined) targets.push([root => (root.querySelector('#map .land.selected') ? root.querySelector(land(c.dest)) : null), '押し出す先の土地を押してください。']);
                    if (c.land !== undefined) targets.push([`#map .land.pick[data-land="${c.land}"]`, '対象の土地を押してください。']);
                    return targets;
                }
                case 'done':
                    return [[act('[data-act="done"]'), '使う力がなくなったら、このフェイズを終えます。']];
                default:
                    return [];
            }
        })();
        return list.length ? [tab, ...list] : [];
    }
};
