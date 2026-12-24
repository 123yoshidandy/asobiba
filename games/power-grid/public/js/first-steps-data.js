/**
 * はじめの案内（js/first-steps.js）に渡す値：競り、燃料、都市の最初の5手
 */

export default {
    game: 'power-grid',
    before: '#players',
    count: 5,
    hint: (controller) => controller.hint(),
    targets(c) {
        switch (c.type) {
            case 'choose':
                return [
                    ['#phase [data-act="choose"]', '金額を決めて「競る」を押してください。'],
                    [`#market [data-plant="${c.plant}"]`, 'まず発電所を競り落とします。光っている発電所を押してください。']
                ];
            case 'bid':
                return [['#phase [data-act="bid"]', '発電所の競りです。欲しければ金額を決めて「入札」を押してください。']];
            case 'pass':
                return [['#phase [data-act="pass"]', '発電所の競りです。高いと思ったら「降りる」を押してください。']];
            case 'skip':
                return [['#phase [data-act="skip"]', '発電所を買わないときは「見送る」を押してください。']];
            case 'discard':
                return [
                    ['#phase [data-act="discard"]', '「手放す」を押してください。'],
                    [`#mine [data-plant="${c.plant}"]`, '持てる数を超えました。手放す発電所を押してください。']
                ];
            case 'buy':
                return c.coal || c.oil || c.garbage || c.uranium
                    ? [['#phase .res-grid', '発電所の燃料を買います。ここの「＋」で数を決めて、下の「買う」を押してください。']]
                    : [['#phase [data-act="buy"]', '今は燃料を買わなくてよい番です。下のボタンを押してください。']];
            case 'build':
                return [
                    ['#phase [data-act="build"]', '費用を確かめて「建てる」を押してください。'],
                    [`#map [data-city="${c.city}"]`, '都市に家を建てて、送電先を増やします。光っている都市を押してください。']
                ];
            case 'done':
                return [['#phase [data-act="done"]', '建て終わったら「終える」を押してください。']];
            default:
                return [];
        }
    }
};
