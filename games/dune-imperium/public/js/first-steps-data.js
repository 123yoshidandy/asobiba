/**
 * はじめの案内（js/first-steps.js）に渡す値：エージェントを送る、公開する、買うまでの5手
 */

export default {
    game: 'dune-imperium',
    before: '#players',
    count: 5,
    hint: (controller) => controller.suggest(),
    targets(c) {
        switch (c.type) {
            case 'agent':
                return [
                    ['#actions [data-act="send"]', 'よければ「送る」を押してください。'],
                    [`#hand [data-card="${c.card}"]:not(.sel)`, 'あなたの番は、カードを使ってエージェントを送ります。光っているカードを押してください。'],
                    [`#board [data-space="${c.space}"]`, 'このカードで送る場所を選びます。光っている場所を押してください。']
                ];
            case 'choose':
                return [
                    [`#decide [data-act="choose"][data-index="${c.index}"]`, '効果を選びます。光っているものを押してください。'],
                    ['#actions [data-act="decide"]', '「選ぶ」を押してください。']
                ];
            case 'reveal':
                return [['#actions [data-act="reveal"]', '残りの手札を公開すると、カードを買う力と剣になります。「公開」を押してください。']];
            case 'buy':
                return [
                    [`#market [data-act="buy"][data-slot="${c.slot}"]`, '説得の分だけカードを買えます。光っているカードを買ってください。'],
                    ['#actions [data-act="market"]', '説得の分だけカードを買えます。「買う」を押してください。']
                ];
            case 'done':
                return [['#market [data-act="done"]', '買い物が済んだら「買い終える」を押してください。'], ['#actions [data-act="done"]', '買い物が済んだら「終える」を押してください。']];
            case 'pass':
                return [['#actions [data-act="pass"]', '戦いで使うカードがなければ、「パス」を押してください。']];
            default:
                return [];
        }
    }
};
