// Reads the JSON that the Naver and Daum stock boards serve. No proxy, no retries and no borrowed
// browser headers: if a site refuses a request, collection stops and the refusal is reported.
const USER_AGENT = 'korean-stock-boards/0.1 (research script)';

export const SITES = {
    naver: {
        first: (code, size) => `https://m.stock.naver.com/front-api/discussion/list?discussionType=domesticStock&itemCode=${code}&pageSize=${size}`,
        next: (url, body) => `${url}&offset=${body.result.lastOffset}`,
        parse(body) {
            if (!body.isSuccess || !body.result || !Array.isArray(body.result.posts)) throw new Error('Unexpected Naver response');
            return body.result.posts.map((p) => ({
                id: p.id, writtenAt: p.writtenAt, title: p.title, text: p.contentSwReplacedButImg || '',
                likes: p.recommendCount, dislikes: p.notRecommendCount, views: p.viewCount, comments: p.commentCount,
                holder: p.isHolderVerified, clean: p.isCleanbotPassed, depth: p.replyDepth,
                type: p.postType, author: p.writer && p.writer.profileId,
            }));
        },
        time: (p) => p.writtenAt,
    },
    daum: {
        first: (code, size) => `https://finance.daum.net/content/debates/A${code}?perPage=${size}&notice=false&page=1`,
        next: (url, body, page) => url.replace(/page=1$/, `page=${page}`),
        parse(body) {
            if (!body.data || !Array.isArray(body.data.posts)) throw new Error('Unexpected Daum response');
            return body.data.posts.map((p) => ({
                id: p.id, createdAt: p.createdAt, title: p.title, text: p.content || '',
                likes: p.agreeCount, dislikes: p.disagreeCount, views: p.readCount,
                comments: p.commentCount, depth: p.depth, author: p.daumName,
            }));
        },
        time: (p) => p.createdAt,
    },
};

const pause = (ms) => new Promise((done) => { setTimeout(done, ms); });

/** Collect pages for each stock. `push` receives one item per page; returns the refusal, if any. */
export async function collect(input, push, { fetchJson = request, log = console.log } = {}) {
    const { source, codes, cutoffLocal, maxPagesPerCode = 1, pageSize = 20, delayMs = 1500 } = input;
    const site = SITES[source];
    for (const code of codes) {
        const first = site.first(code, pageSize);
        let url = first;
        for (let page = 1; page <= maxPagesPerCode; page++) {
            const answer = await fetchJson(url);
            if (!answer.ok) {
                const refusal = { '#error': true, code, page, status: answer.status, message: answer.text.slice(0, 300) };
                await push(refusal);
                log(`${code}: the site answered ${answer.status}; stopping`);
                return refusal;
            }
            const posts = site.parse(answer.body);
            const last = posts[posts.length - 1];
            const reached = !last || site.time(last) < cutoffLocal;
            await push({ code, page, reached, posts, fetchedAt: new Date().toISOString() });
            log(`${code}: page ${page}, ${posts.length} posts back to ${last && site.time(last)}`);
            await pause(delayMs);
            if (reached) break;
            url = site.next(first, answer.body, page + 1);
        }
    }
    return null;
}

async function request(url) {
    const r = await fetch(url, { headers: { 'user-agent': USER_AGENT, accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
    const text = await r.text();
    if (!r.ok) return { ok: false, status: r.status, text };
    try {
        return { ok: true, body: JSON.parse(text) };
    } catch {
        return { ok: false, status: r.status, text: `Not JSON: ${text}` };
    }
}
