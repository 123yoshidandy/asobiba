/**
 * はじめの案内（js/first-steps.js）に渡す値：家族を置く最初の3手
 */

import { suggest } from './cpu-player.js';

const LEADS = [
    '自分の番は、家族を1人置いて資源や行動を得ます。',
    '残りの家族も置きます。木は部屋と柵の材料です。',
    '収穫では、家族1人につき食料2が要ります。'
];

export default {
    game: 'agricola',
    before: '#players',
    count: LEADS.length,
    hint: (controller) => suggest(controller.getView()),
    targets(c, view, step) {
        if (c.type !== 'act') return [];
        const list = [['#actions [data-act="go"]', 'よければ、光っているボタンで決めてください。']];
        if (c.res) list.push([`#actions [data-act="res"][data-res="${c.res}"]`, 'もらう資源を押してください。']);
        const cell = c.cell ?? c.rooms?.[0] ?? c.stables?.[0] ?? c.sow?.[0]?.cell;
        if (cell !== undefined) list.push([`#farm.picking [data-cell="${cell}"]`, '農場の光っているマスを押してください。']);
        if (c.major) list.push([`#decide [data-act="buy"][data-id="${c.major}"]`, '建てる進歩の「買う」を押してください。']);
        list.push([`#board [data-space="${c.space}"]`, `${LEADS[step] ?? ''}光っているマスを押してください。`]);
        return list;
    }
};
