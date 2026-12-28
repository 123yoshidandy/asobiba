// online-e2e.mjs のうち、vobaca-break だけの追加：部屋で「持ち込み」を選び、2人がデッキを持ち込んでから打つ
// A（部屋を作った人）は青葉城西の単品14種が入った自作デッキ、B は稲荷崎の既製デッキを使う。打ったあとに、通った選ぶ場面の種類を出す
// 自作デッキで決着まで通すとき：node scripts/online-e2e.mjs vobaca-break --finish
import { join } from 'node:path';

export const E2E_DECK = {
    id: 'd1',
    name: '単品入り',
    cards: Object.fromEntries([
        ...['01-034', '01-036', '01-037', '01-038', '01-039', '01-042', '02-058', '03-006', '03-008', '03-058', '03-059', '01-086', '01-087', '01-088'].map((no) => [`HV-P${no}`, 2]),
        ...[['001', 4], ['002', 4], ['003', 2], ['013', 2]].map(([no, n]) => [`HV-D04-${no}`, n])
    ])
};

// 持ち込むときに押すボタンの値と、相手にも見えるデッキの名前
export const E2E_PICKS = [{ value: 'my:d1', label: '単品入り' }, { value: 'inarizaki', label: '稲荷崎' }];
const SETTING_LABELS = { deckA: '部屋を作った人のデッキ', deckB: 'もう1人のデッキ' };

export function createExtra({ definition, check, shotDir }) {
    const seen = new Map();   // 選ぶ場面の種類 → 回数
    const restore = (room) => definition.restore(structuredClone(room.game), room);
    return {
        // 自作デッキは端末の保存にある。入れてから開き直す
        async prepare(page, url, ready) {
            await page.eval(`localStorage.setItem('vobaca-break.decks', ${JSON.stringify(JSON.stringify([E2E_DECK]))}); true`);
            await page.goto(url, { ready });
        },
        async lobby(a, roomNow) {
            for (const [key, label] of Object.entries(SETTING_LABELS)) {
                const button = `[...[...document.querySelectorAll('.netplay-lobby [data-ref=settings] .np-setting')].find((el) => el.querySelector('span').textContent === ${JSON.stringify(label)})?.querySelectorAll('button') ?? []].find((el) => el.textContent === '持ち込み' && !el.disabled)`;
                await a.waitFor(`Boolean(${button})`);
                await a.eval(`${button}.click(); true`);
                for (let i = 0; i < 50 && roomNow().settings[key] !== 'custom'; i++) await new Promise((resolve) => setTimeout(resolve, 100));
                check.ok(`A: 「${label}」を持ち込みにできる`, roomNow().settings[key] === 'custom');
            }
        },
        async started(pages, roomNow) {
            for (const [seat, { value }] of E2E_PICKS.entries()) {
                const page = pages[seat];
                const button = `dialog.deck-pick[open] [data-value="${value}"]:not([disabled])`;
                await page.cdp('Page.bringToFront');
                await page.waitFor(`Boolean(document.querySelector('${button}'))`);
                if (seat === 0) await page.shot(join(shotDir, 'vobaca-break-deck-pick-A.png'));
                await page.waitFor('!window.__app.online.controller.awaitingResponse');
                await page.eval(`document.querySelector('${button}').click(); true`);
                await page.waitFor(`!window.__app.online.controller.awaitingResponse && !document.querySelector('dialog.deck-pick[open]')`);
            }
            for (const page of pages) await page.waitFor(`window.__app.online.controller.view.wait !== 'deck'`);
            const game = restore(roomNow());
            const labels = E2E_PICKS.map((_, seat) => game.deckLabel(seat));
            check.ok('2人が持ち込んだデッキで始まる', labels.every((label, seat) => label === E2E_PICKS[seat].label), labels.join('・'));
            console.log(`持ち込んだデッキ：あお＝${labels[0]}（自作・青葉城西の単品入り）、みどり＝${labels[1]}`);
        },
        // 打つ前の部屋と、通った操作
        moved(room, command) {
            if (command.type !== 'choose') return;
            const { kind } = restore(room).match.choice;
            seen.set(kind, (seen.get(kind) ?? 0) + 1);
        },
        report() {
            console.log(`通った選ぶ場面：${[...seen].map(([kind, n]) => `${kind} ${n}回`).join('、') || 'なし'}`);
        }
    };
}
