// Reads how many readers marked each news item on a stock's page as recommended, bullish or bearish.
// Keeps no headlines or article text: AAStocks does not allow its content to be reproduced.
export function parseVotes(html) {
    const rows = [];
    for (const block of html.split('class="div_VoteTotal"').slice(1)) {
        const attr = (name) => (block.match(new RegExp(`data-${name}="([^"]*)"`)) || [])[1];
        const count = (cls) => {
            const m = block.match(new RegExp(`class='${cls}[^']*'>[\\s\\S]*?class='value'>(\\d*)<`));
            return m ? Number(m[1] || 0) : null;
        };
        rows.push({ id: attr('nid'), publishedHkt: attr('nt'), feed: attr('ns'),
            recommend: count('divRecommend'), bullish: count('divBullish'), bearish: count('divBearish') });
    }
    return rows;
}
