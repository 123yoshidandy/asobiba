/**
 * はじめの案内（js/first-steps.js）に渡す値：準備と、最初の行動の4手
 */

const HABITAT = { forest: '森林（餌を取る）', grassland: '草原（卵を産む）', wetland: '湿地（カードを引く）' };

export default {
    game: 'wingspan',
    before: '.shared',
    count: 4,
    hint: (controller) => controller.hint(),
    targets(c) {
        switch (c.type) {
            case 'setup':
                return [
                    ['#sheet [data-sheet="setup"]', '準備では残す鳥と餌を選びます。おまかせで選んであるので、「始める」を押せます。'],
                    ['#prompt [data-prompt="open-setup"]', '準備をします。光っているボタンを押してください。']
                ];
            case 'play':
                return [
                    ['#sheet [data-sheet="play"]', 'よければ、光っているボタンで鳥を出してください。'],
                    [`#hand [data-bird="${c.bird}"]`, 'あなたの番は、鳥を出すか、生息地の行動をします。光っている鳥を押してください。']
                ];
            case 'action':
                return [
                    ['#sheet [data-sheet="act-plain"]', '光っているボタンで行動してください。'],
                    [`#board [data-act="${c.habitat}"]`, `鳥を出さない番は、生息地の行動をします。${HABITAT[c.habitat]}を押してください。`]
                ];
            case 'take':
                return [[`#feeder [data-die="${c.die}"]`, '餌箱から餌を取ります。光っているさいころを押してください。']];
            case 'draw':
                return [
                    ['#prompt [data-prompt="confirm-draw"]', '「決定」を押してください。'],
                    [c.tray?.length ? `#tray [data-tray="${c.tray[0]}"]:not(.picked)` : '#deck', 'カードを引きます。光っているところを押してください。']
                ];
            case 'lay':
                return [['#prompt [data-prompt="auto-lay"]', '卵を産みます。「おまかせ」を押すか、光る鳥を押してください。']];
            case 'power':
                return [['#prompt [data-prompt="use"]', '鳥の能力を使えます。光っているボタンを押してください。']];
            case 'skip':
                return [['#prompt [data-prompt="skip"]', '使わないときは、光っているボタンを押してください。']];
            default:
                return [];
        }
    }
};
