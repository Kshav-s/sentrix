import { Actor, log } from 'apify';
import { collect } from './boards.js';

await Actor.init();
const refusal = await collect(await Actor.getInput(), (item) => Actor.pushData(item), { log: (m) => log.info(m) });
if (refusal) await Actor.setStatusMessage(`Stopped: the site answered ${refusal.status}`);
await Actor.exit();
