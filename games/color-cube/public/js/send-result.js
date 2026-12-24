// 完成した1回を、入口のページの「記録」に送る。id は問題ごとに決まるので、二重には数えない
import { recordResult } from './netplay/user-stats.js';

export function sendResult(game) {
    return recordResult({ game: 'color-cube', id: `color-cube-${game.seed}-${game.n}-${game.level}`, outcome: 'win' });
}
