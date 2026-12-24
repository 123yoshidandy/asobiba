/**
 * はじめの案内（js/first-steps.js）に渡す値：カードを選んで、建てる・段階・捨てるを決める。最初の3手
 */

const ACTIONS = {
    build: '「建てる」で自分の都市に置きます。押すと、手札の残りは隣の人へ回ります。',
    wonder: '「段階」で不思議を1段進めます。カードは伏せて使います。',
    discard: '建てられないカードは「捨てる」と3コインになります。'
};

export default {
    game: 'seven-wonders',
    before: '#neighbors',
    count: 3,
    helpDialog: 'help-dialog',
    helpButtonClass: 'secondary',
    playedKeys: ['sevenwonders.save.v1', 'sevenwonders.settings.v1.start'],
    hint: (controller) => controller.hint(),
    targets(c) {
        if (c.type !== 'play') return [];
        const card = `#hand [data-card="${c.card}"]`;
        return [
            [root => (root.querySelector(`${card}.selected`) ? root.querySelector(`#action [data-act="${c.action}"]`) : null), ACTIONS[c.action]],
            [card, '毎手番、手札から1枚を使います。光っているカードを押してください。']
        ];
    }
};
