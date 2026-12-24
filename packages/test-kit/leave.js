// 対戦の途中の局面で席を CPU に替え、保存→復元してもビューが変わらないかを確かめる（test-kit/online.js が使う。vitest に頼らない）
// 早い段階で抜ける試験だけでは、「記録の再現が、あとから替わった isCPU を見てしまう」不具合を見つけられないので、途中の局面で試す
import { isDeepStrictEqual } from 'node:util';

export const LEAVE_POINTS = [6, 24, 70]; // 何手打った局面で確かめるか（CI の時間を延ばさないように絞る）

const json = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

// 過去の出来事（events）に写した isCPU と、それで決まる手番（actors）は、抜ける前の値が残る。再現では今の値になるが、画面の演出に使う過去の写しなので比べない
const withoutPastSeats = (value, inEvents = false) => {
    if (Array.isArray(value)) return value.map((item) => withoutPastSeats(item, inEvents));
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value)
        .filter(([key]) => !(inEvents && (key === 'isCPU' || key === 'actors')))
        .map(([key, item]) => [key, withoutPastSeats(item, inEvents || key === 'events')]));
};
const viewOf = (view) => withoutPastSeats(json(view));

// seats の席を1つずつ、部屋の写しの上で「CPU に替えた」ことにする（本物の部屋は変えない）。食い違えば例外
export async function checkLeaveRestore({ definition, server, clients, seats }) {
    const { service } = server;
    for (const seat of seats) {
        const room = await service.loadRoom(clients.code); // 保存先の写し
        if (room.status !== 'playing') return;
        room.players[seat].left = true;
        room.players[seat].connectionId = null;
        let game = null;
        service.runHook(room, seat, {}, (ctx) => {
            definition.onPlayerGone(ctx, { seat, reason: 'left', takeover: true });
            if (!ctx.ignored) game = ctx.game;
        });
        if (!game) continue;
        const saved = json(room.game);
        const restored = definition.restore ? definition.restore(saved, room) : saved;
        const lobby = service.lobbyState(room);
        const viewsOf = (target) => [
            ...room.players.map((_, i) => viewOf(definition.view(target, i, { since: 0, room: lobby }))),
            viewOf(definition.spectatorView?.(target, { since: 0, room: lobby }))
        ];
        const before = viewsOf(game);
        const after = viewsOf(restored);
        const wrong = before.findIndex((view, i) => !isDeepStrictEqual(view, after[i]));
        if (wrong >= 0) throw new Error(`席 ${seat} が抜けたあと、保存から復元したビューが変わった（${wrong < room.players.length ? `席 ${wrong}` : '観戦者'}のビュー）`);
    }
}
