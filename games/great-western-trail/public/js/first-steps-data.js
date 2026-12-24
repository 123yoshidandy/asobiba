/**
 * はじめの案内（js/first-steps.js）に渡す値：進んで場所を使う、最初の5手
 */

import { suggest } from './cpu-player.js';

// キーの順によらず命令を比べる
const canonical = (value) => JSON.stringify(value, (key, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));
const TEXT = {
    move: 'カンザスシティへ向けて、牧場主を進めます。光っている行き先を押してください。',
    local: '止まった場所のアクションを使えます。光っているボタンを押してください。',
    aux: '補助アクションは1つだけ使えます。光っているボタンを押してください。',
    choose: '使い方を選びます。光っているところを押してください。',
    skip: '使わずに進められます。光っているボタンを押してください。',
    end: 'することが済んだら手番を終えます。光っているボタンを押してください。'
};

// 命令と同じ選択肢のボタン（進む手は、行き先が同じならよい）
export const commandButton = (command) => (root) => {
    const want = canonical(command);
    const buttons = [...root.querySelectorAll('#work button[data-cmd]')].map(button => [button, JSON.parse(decodeURIComponent(button.dataset.cmd))]);
    const same = buttons.find(([, c]) => canonical(c) === want)
        ?? (command.type === 'move' ? buttons.find(([, c]) => c.type === 'move' && c.path.at(-1) === command.path.at(-1)) : undefined);
    return same?.[0] ?? null;
};

export default {
    game: 'great-western-trail',
    before: '#players',
    count: 5,
    hint: (controller) => suggest(controller.game, controller.getView().seat),
    targets(c) {
        if (!TEXT[c.type]) return [];
        const list = [[commandButton(c), TEXT[c.type]]];
        if (c.cards?.length) list.push([`#hand [data-card="${c.cards[0]}"]:not(.selected)`, '手札の光っているカードを押してください。']);
        return list;
    }
};
