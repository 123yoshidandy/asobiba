/**
 * はじめの案内（js/first-steps.js）に渡す値：準備と、最初の行動
 */

import { suggest } from './cpu-player.js';

// 行動の種類ごとの、パネルのボタン
const OPENERS = { play: 'openHand', cardAction: 'openActions', standard: 'openStandard', milestone: 'openMilestones', award: 'openMilestones' };
const ACTION_TEXT = '自分の番は、行動を1回か2回します。光っているボタンを押してください。';

export default {
    game: 'terraforming-mars',
    before: '#mine',
    count: 4,
    helpDialog: 'help-dialog',
    helpButtonClass: 'secondary',
    playedKeys: ['tm.save.v1', 'tm.settings.v1.start'],
    hint: (controller) => suggest(controller.getView()),
    targets(c) {
        switch (c.type) {
            case 'setup':
                return [
                    [root => (root.querySelector('#sheet-body [data-corp].selected') ? null : root.querySelector(`#sheet-body [data-corp="${c.corp}"]`)), 'まず企業を1つ選びます。光っている企業を押してください。'],
                    ['#sheet-body [data-act="buyOk"]', '買うカードを押して選び（1枚3 M€）、「決定」を押します。選ばなくても始められます。'],
                    ['#panel [data-act="openBuy"]', '準備をします。光っているボタンを押してください。']
                ];
            case 'research':
                return [
                    ['#sheet-body [data-act="buyOk"]', '世代の始めは、買うカードを選んで「決定」を押します。'],
                    ['#panel [data-act="openBuy"]', 'カードを見ます。光っているボタンを押してください。']
                ];
            case 'play':
                return [
                    [`#sheet-body [data-play="${c.card}"]`, 'よければ、光っている「出す」を押してください。'],
                    ['#panel [data-act="openHand"]', ACTION_TEXT]
                ];
            case 'cardAction':
                return [
                    [`#sheet-body [data-caction="${c.card}"][data-variant="${c.variant ?? 0}"]`, 'カードの行動を使います。光っているボタンを押してください。'],
                    ['#panel [data-act="openActions"]', ACTION_TEXT]
                ];
            case 'standard':
                return [
                    [`#sheet-body [data-standard="${c.project}"]`, '標準プロジェクトは、手札がなくてもできます。光っているボタンを押してください。'],
                    [`#panel [data-act="${OPENERS.standard}"]`, ACTION_TEXT]
                ];
            case 'milestone':
            case 'award':
                return [
                    [`#sheet-body [data-${c.type}="${c.key}"]`, '光っているボタンを押すと、終了時の点につながります。'],
                    [`#panel [data-act="${OPENERS[c.type]}"]`, ACTION_TEXT]
                ];
            case 'convertPlants':
            case 'convertHeat':
            case 'unmi':
                return [[`#panel [data-act="${c.type}"]`, ACTION_TEXT]];
            case 'pass':
                return [['#panel [data-act="pass"]', 'することがなければ「パス」です。この世代の行動が終わります。']];
            case 'endTurn':
                return [['#panel [data-act="endTurn"]', '2回目の行動をしないときは、「手番を終える」を押します。']];
            case 'place':
                return [[`#map-inner [data-space="${c.space}"]`, 'タイルを置くマスを選びます。光っているマスを押してください。']];
            case 'choose':
                return [[`#panel [data-choose="${c.index}"]`, 'どちらかを選びます。光っているボタンを押してください。']];
            case 'target':
                return [[`#panel [data-target="${c.seat ?? 'none'}"]`, '相手を選びます。光っているボタンを押してください。']];
            default:
                return [];
        }
    }
};
