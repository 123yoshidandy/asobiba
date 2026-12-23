// 先に読み込む（ui.js が使う document の代わりを置く）
import { testSoloRestart } from '../../../packages/test-kit/solo-restart.js';
import UI from '../public/js/ui.js';
import { normalizeStats } from '../public/js/stats.js';

testSoloRestart({
    UI,
    normalizeStats,
    settings: { redeals: 0 },
    row: s => Object.values(s.free).reduce((a, r) => ({ played: a.played + r.played, won: a.won + r.won }), { played: 0, won: 0 })
});
