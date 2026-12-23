// 先に読み込む（ui.js が使う document の代わりを置く）
import { testSoloRestart } from '../../../packages/test-kit/solo-restart.js';
import UI from '../public/js/ui.js';
import { normalizeStats } from '../public/js/stats.js';

testSoloRestart({
    UI,
    normalizeStats,
    row: s => s,
    start: ui => { ui.els.deal.value = ''; return ui.startNew(); },
    resume: ui => ui.resume()
});
