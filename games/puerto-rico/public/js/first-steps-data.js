/**
 * はじめの案内（js/first-steps.js）に渡す値：役割を選んで行う、最初の4手
 */

export default {
    game: 'puerto-rico',
    before: '#opponents',
    helpDialog: 'help-dialog',
    helpButtonClass: 'secondary',
    playedKeys: ['puertorico.save.v1', 'puertorico.settings.v1.start'],
    count: 4,
    hint: (controller) => controller.suggest(),
    targets(c, view) {
        switch (c.type) {
            case 'role':
                return [
                    ['#panel [data-act="role"]', '「決定」を押してください。'],
                    [`#panel [data-role="${c.role}"]`, '役割を1つ選ぶと、全員がその行動をします。光っている役割を押してください。']
                ];
            case 'settle':
                return [[c.take === null ? '#panel [data-act="settlePass"]' : `#panel [data-take="${c.take}"]`, '開拓者です。島に置く農園を選びます。光っているところを押してください。']];
            case 'mayor':
                return [
                    ['#panel [data-act="mayor"]', '「決定」を押してください。'],
                    ['#panel [data-act="mayorAuto"]', '市長です。入植者のいる所だけが働きます。「おまかせ」を押してください。']
                ];
            case 'build':
                if (!c.building) return [['#panel [data-act="buildPass"]', '建築家です。建てないときは「建てない」を押してください。']];
                return [
                    [`#build-dialog [data-build="${c.building}"]`, '建てる建物を押してください。'],
                    ['#panel [data-act="build"]', '「建てる」を押してください。'],
                    ['#panel [data-act="openBuild"]', '建築家です。建物を1つ建てられます。「建物を見る」を押してください。']
                ];
            case 'privilege':
                return [[`#panel [data-good="${c.good}"]`, 'もう1つ取る品を押してください。']];
            case 'sell':
                return [[c.good ? `#panel [data-sell="${c.good}"]` : '#panel [data-act="sellPass"]', '商人です。品を売るとお金になります。光っているところを押してください。']];
            case 'ship': {
                const load = c.pass ? -1 : view.decision.options.findIndex(o => o.good === c.good && o.ship === c.ship);
                return [[c.pass ? '#panel [data-act="shipPass"]' : `#panel [data-load="${load}"]`, '船長です。品を船に積むと点になります。光っているところを押してください。']];
            }
            case 'store':
                return [['#panel [data-act="store"]', 'とっておく品を選んだら「決定」を押してください。'], ['#panel .store-list', '残す品を選びます。残りは腐ります。ここで選んでください。']];
            default:
                return [];
        }
    }
};
