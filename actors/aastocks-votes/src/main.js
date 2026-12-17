import { Actor, log } from 'apify';
import { parseVotes } from './votes.js';

await Actor.init();
const { codes, delayMs = 2000 } = await Actor.getInput();
for (const code of codes) {
    const r = await fetch(`https://www.aastocks.com/tc/stocks/analysis/stock-aafn/${code}/0/hk-stock-news/1`, {
        headers: { 'user-agent': 'aastocks-reader-votes/0.1 (research script)' }, signal: AbortSignal.timeout(40000),
    });
    const html = await r.text();
    const rows = r.ok ? parseVotes(html) : [];
    if (!rows.length) {
        // A refusal or an unexpected page ends the run: no retries and no proxy.
        await Actor.pushData({ '#error': true, code, status: r.status, message: r.ok ? 'no vote data on the page' : html.slice(0, 200) });
        await Actor.setStatusMessage(`Stopped at ${code}: HTTP ${r.status}`);
        break;
    }
    log.info(`${code}: ${rows.length} news items`);
    await Actor.pushData({ code, fetchedAt: new Date().toISOString(), rows });
    await new Promise((done) => { setTimeout(done, delayMs); });
}
await Actor.exit();
