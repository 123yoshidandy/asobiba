// 終わった1回を、入口のページの「記録」に送る。id は回ごとに決まるので、二重には数えない
import { recordResult } from './netplay/user-stats.js';

export function sendResult(state) {
    const outcome = state.place === 1 && state.cars[0].finish ? 'win' : 'lose';
    return recordResult({ game: 'top-racer', id: `top-racer-${state.seed}`, outcome });
}
