/**
 * はじめの案内（js/first-steps.js）に渡す値：準備、起床時間、ワーカーを置く最初の5手
 */

export default {
    game: 'viticulture',
    before: '#players',
    count: 5,
    hint: (controller) => controller.hint(),
    targets(c) {
        switch (c.type) {
            case 'choose':
                return [
                    [`#decide-body [data-index="${c.index}"]`, 'どれかを選びます。光っているものを押してください。'],
                    ['#actions [data-act="decide"]', '「選ぶ」を押してください。']
                ];
            case 'wake':
                return [[`#board [data-row="${c.row}"]`, '春は起きる時間を選びます。早いほど先に動けます。光っている段を押してください。']];
            case 'place':
                return [
                    ...(c.grande ? [['#actions [data-act="grande"][aria-pressed="false"]', '大きいワーカーは埋まった場所にも置けます。光っているボタンを押してください。']] : []),
                    [`#board [data-action="${c.action}"]`, 'ワーカーを置いて行動します。光っている場所を押してください。']
                ];
            case 'pass':
                return [['#actions [data-act="pass"]', 'この季節に置かないときは、「パス」を押してください。']];
            default:
                return [];
        }
    }
};
