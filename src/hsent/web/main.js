'use strict';

const TAB_ICONS={
  overview:'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
  stock:'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 17l5-5 4 3 9-9"/><path d="M16 6h5v5"/></svg>',
  mood:'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12h4l3-7 4 14 3-7h4"/></svg>',
  news:'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 9h8"/><path d="M8 13h8"/><path d="M8 17h4"/></svg>',
  tests:'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3h6"/><path d="M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3"/><path d="M8 15h8"/></svg>',
  audit:'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4 7v5c0 5 3.5 8.5 8 9 4.5-.5 8-4 8-9V7z"/><path d="m9 12 2 2 4-4"/></svg>',
  korean:'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h7v6c0 2-1.5 4-4 5"/><path d="M16 4v16"/><path d="M16 11h4"/></svg>'
};

const EXP_SVG='<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="m21 3-7 7"/><path d="m3 21 7-7"/></svg>';
const CLOSE_SVG='<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
const CHEV_SVG='<svg class="c-select-chev" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';

const SCOPE={
  overview:['ex','h','days'],
  stock:['h','days'],
  mood:['ex','h','days'],
  news:['ex','days'],
  tests:['ex','h'],
  audit:['ex'],
  korean:[]
};
const VIEW={overview,stock,mood,news,tests,audit,korean};

const buttons=k=>Object.entries(SEG[k]).map(([v,t])=>el('button',{type:'button','data-k':k,'data-v':v,'aria-pressed':String(S[k]===v),onclick:()=>set(k,v)},t));
const seg=k=>el('span',{class:'seg',role:'group','aria-label':LAB[k]},buttons(k));

/* ---------- Custom dark-glass dropdowns (replaces native OS <select> menus site-wide) ---------- */
let openSelectState=null;

function closeCustomSelect(refocus=false){
  if(!openSelectState)return;
  const{wrap,btn,menu}=openSelectState;
  openSelectState=null;
  wrap.classList.remove('open');
  btn.setAttribute('aria-expanded','false');
  menu.remove();
  if(refocus)btn.focus();
}

function syncSelect(idOrEl){
  const sel=typeof idOrEl==='string'?$(idOrEl):idOrEl;
  if(!sel||!sel._cVal)return;
  const opt=sel.options[sel.selectedIndex]||sel.options[0];
  const val=opt?opt.value:'';
  const txt=opt?opt.textContent:'Select';
  const kids=[];
  if(val&&A[val])kids.push(logo(val,18));
  kids.push(el('span',{},txt));
  sel._cVal.replaceChildren(...kids);
}

function upgradeSelect(sel){
  if(!sel||sel._cWrap)return;
  sel.classList.add('c-native');
  sel.tabIndex=-1;
  sel.setAttribute('aria-hidden','true');

  const wrap=el('span',{class:'c-select'});
  const valBox=el('span',{class:'c-select-val'});
  const btn=el('button',{
    type:'button',
    class:'c-select-btn',
    'aria-haspopup':'listbox',
    'aria-expanded':'false',
    'aria-label':sel.id||'Select option'
  },valBox);
  btn.insertAdjacentHTML('beforeend',CHEV_SVG);

  sel.parentNode.insertBefore(wrap,sel);
  wrap.append(sel,btn);
  sel._cWrap=wrap;
  sel._cBtn=btn;
  sel._cVal=valBox;

  const openMenu=()=>{
    if(openSelectState&&openSelectState.sel===sel){closeCustomSelect(false);return}
    closeCustomSelect(false);
    const menu=el('div',{class:'c-select-menu',role:'listbox'});
    const items=[...sel.options];
    let hiIdx=Math.max(0,sel.selectedIndex);

    const choose=idx=>{
      const chosen=items[idx];
      if(!chosen)return;
      sel.value=chosen.value;
      syncSelect(sel);
      closeCustomSelect(true);
      if(typeof sel.onchange==='function')sel.onchange();
      else sel.dispatchEvent(new Event('change',{bubbles:true}));
    };

    const optBtns=items.map((opt,i)=>{
      const selected=i===sel.selectedIndex;
      const leftKids=[];
      if(opt.value&&A[opt.value])leftKids.push(logo(opt.value,20));
      leftKids.push(el('span',{},opt.textContent));
      const b=el('button',{
        type:'button',
        class:'c-select-opt'+(selected?' active':''),
        role:'option',
        'aria-selected':String(selected),
        onclick:e=>{e.stopPropagation();choose(i)}
      },
        el('span',{class:'c-select-opt-l'},leftKids),
        selected?el('span',{class:'c-select-check'},'✓'):null
      );
      return b;
    });
    menu.replaceChildren(...optBtns);
    document.body.append(menu);

    const r=btn.getBoundingClientRect();
    const mw=Math.max(r.width,215);
    menu.style.minWidth=mw+'px';
    const mh=Math.min(290,menu.scrollHeight+12);
    const spaceBelow=window.innerHeight-r.bottom-12;
    const top=spaceBelow>=mh||spaceBelow>=160?r.bottom+6:Math.max(12,r.top-mh-6);
    const left=Math.max(12,Math.min(r.left,window.innerWidth-Math.max(mw,menu.offsetWidth)-12));
    menu.style.top=top+'px';
    menu.style.left=left+'px';

    wrap.classList.add('open');
    btn.setAttribute('aria-expanded','true');
    const moveHi=delta=>{
      hiIdx=(hiIdx+delta+optBtns.length)%optBtns.length;
      optBtns.forEach((b,j)=>b.classList.toggle('active',j===hiIdx));
      optBtns[hiIdx]?.scrollIntoView({block:'nearest'});
    };
    openSelectState={sel,wrap,btn,menu,moveHi,choose:()=>choose(hiIdx)};
    optBtns[hiIdx]?.scrollIntoView({block:'nearest'});
  };

  btn.onclick=e=>{e.preventDefault();e.stopPropagation();openMenu()};
  btn.onkeydown=e=>{
    if(e.key==='ArrowDown'){e.preventDefault();if(!openSelectState||openSelectState.sel!==sel)openMenu();else openSelectState.moveHi(1)}
    else if(e.key==='ArrowUp'){e.preventDefault();if(!openSelectState||openSelectState.sel!==sel)openMenu();else openSelectState.moveHi(-1)}
    else if(e.key==='Enter'||e.key===' '){
      e.preventDefault();
      if(openSelectState&&openSelectState.sel===sel)openSelectState.choose();
      else openMenu();
    }else if(e.key==='Escape'&&openSelectState){e.preventDefault();closeCustomSelect(true)}
  };

  syncSelect(sel);
}

function set(k,v){
  closeCustomSelect(false);
  if(k==='tab'&&S.tab==='overview'&&v!=='overview'&&typeof stopRace==='function')stopRace();
  if(k==='ex'&&S.ex!==v){
    S.ex=v;
    S.cmp=null;
    const vis=assets();
    if(vis.length&&!vis.some(a=>a.symbol===S.sessionStock))S.sessionStock=vis[0].symbol;
  }else{
    S[k]=v;
  }
  draw();
}

function open(sym){
  closeCustomSelect(false);
  if(typeof stopRace==='function')stopRace();
  S.stock=sym;
  S.tab='stock';
  draw();
  scrollTo({top:0});
}

function opts(id,o,v,k){
  const s=$(id);
  if(!s)return;
  s.replaceChildren(...o.map(([a,b])=>el('option',{value:a},b)));
  s.value=v;
  s.onchange=()=>{syncSelect(s);k?set(k,s.value):draw()};
  upgradeSelect(s);
  syncSelect(s);
}

let firstDraw=true;

function draw(){
  closeCustomSelect(false);
  const at=document.activeElement?.dataset||{},k=at.k,v=at.v;
  $('pageTitle').textContent=TABS[S.tab];
  const isOver=S.tab==='overview';
  if($('siteHero'))$('siteHero').hidden=!isOver;
  if($('overviewDivider'))$('overviewDivider').hidden=!isOver;
  for(const b of document.querySelectorAll('[role=tab]')){
    const on=b.dataset.t===S.tab;
    b.setAttribute('aria-selected',String(on));
    b.tabIndex=on?0:-1;
  }
  for(const t in TABS)$('p-'+t).hidden=t!==S.tab;
  fill('filters',SCOPE[S.tab].map(k=>el('span',{class:'f-group'},el('span',{},LAB[k]),seg(k))));
  for(const segKey of['range','step','heatKind','heatWhat','who','split','cmpMode']){
    if($(segKey))fill(segKey,buttons(segKey));
  }
  for(const id of['metric','stock','sessionStock','signal','run','engMetric','engPick','newsStock','newsMood','aGroup','aStatus']){
    if($(id)&&S[id]!=null)$(id).value=S[id];
    syncSelect(id);
  }
  if(firstDraw){
    document.body.classList.add('anim-intro');
  }
  VIEW[S.tab]();
  if(firstDraw){
    document.querySelectorAll('#p-'+S.tab+' .stk-card, #p-'+S.tab+' .panel').forEach((n,i)=>n.style.setProperty('--i',Math.min(i,10)));
    setTimeout(()=>document.body.classList.remove('anim-intro'),900);
    firstDraw=false;
  }
  if(k)document.querySelector(`[data-k="${k}"][data-v="${v}"]`)?.focus();
  try{history.replaceState(null,'','#'+new URLSearchParams(Object.keys(KEEP).map(key=>[key,S[key]])))}catch(e){}
}

// Build sidebar navigation
const bar=document.querySelector('[role=tablist]');
for(const[t,n]of Object.entries(TABS)){
  const b=el('button',{type:'button',class:'nav-btn',role:'tab','data-t':t,'data-tip':n,'aria-controls':'p-'+t,'aria-label':n,title:n,onclick:()=>set('tab',t)});
  b.innerHTML=TAB_ICONS[t];
  bar.append(b);
  $('p-'+t).setAttribute('aria-label',n);
}
bar.onkeydown=e=>{
  const ks=Object.keys(TABS),i=ks.indexOf(S.tab);
  const j={ArrowDown:i+1,ArrowRight:i+1,ArrowUp:i-1,ArrowLeft:i-1,Home:0,End:ks.length-1}[e.key];
  if(j==null)return;
  e.preventDefault();
  set('tab',ks[(j+ks.length)%ks.length]);
  bar.querySelector('[aria-selected=true]')?.focus();
};
$('brandBtn').onclick=()=>set('tab','overview');

// Mount custom Sentrix brand logo mark (keeps static HTML free of external img src for offline tests)
if(D.brand_logo){
  const makeBrandImg=()=>{const img=document.createElement('img');img.src=D.brand_logo;img.alt='Sentrix';return img};
  const bb=$('brandBtn');
  bb.classList.add('has-mark');
  bb.replaceChildren(makeBrandImg());
  const tb=$('topbarLogo');
  if(tb){tb.classList.add('ready');tb.replaceChildren(makeBrandImg())}
  const hm=$('heroLogo');
  if(hm){hm.classList.add('ready');hm.replaceChildren(makeBrandImg())}
}

// Freshness, hero live stats & bell badge
$('freshMain').textContent=END?'Data to '+dayName(END,true):'Offline snapshot';
$('freshSub').textContent='Built '+D.generated;

if($('heroStats')){
  const totalPosts=D.mood.filter(r=>r[0]==='posts').reduce((s,r)=>s+r[3],0);
  const totalNews=D.news.length;
  const stat=(v,l)=>el('div',{class:'hero-stat'},el('strong',{},v),el('span',{},l));
  $('heroStats').replaceChildren(
    stat(String(D.assets.length),'HKEX & KRX stocks'),
    stat(num(totalPosts),'Forum posts'),
    stat(num(totalNews),'News articles')
  );
}

const openCount=(D.findings?.findings||[]).filter(f=>f.status==='open').length;
const badge=$('bellBadge');
if(openCount>0){
  badge.textContent=String(openCount);
  badge.hidden=false;
  $('bellBtn').title=`${openCount} open audit finding${openCount===1?'':'s'}`;
}
$('bellBtn').onclick=()=>{
  $('aStatus').value='open';
  $('aGroup').value='';
  syncSelect('aStatus');
  syncSelect('aGroup');
  set('tab','audit');
};

// Expand / fullscreen panel controls (clean layering above scrim)
let expandedPanel=null;
function resizePanelCharts(p){
  const doResize=()=>{
    if(p.dataset.panel==='race'&&typeof layoutRaceRows==='function')layoutRaceRows();
    p.querySelectorAll('.chart').forEach(c=>{
      if(c._fullLayout&&c.clientWidth>0&&c.clientHeight>0){
        const r=Plotly.Plots.resize(c);
        if(r&&r.catch)r.catch(()=>{});
      }
    });
  };
  requestAnimationFrame(doResize);
  setTimeout(doResize,120);
}
function closeExpand(){
  if(!expandedPanel)return;
  closeCustomSelect(false);
  const p=expandedPanel;
  expandedPanel=null;
  p.classList.remove('max');
  document.body.classList.remove('has-modal');
  const btn=p.querySelector('[data-expand]');
  if(btn){btn.innerHTML=EXP_SVG;btn.setAttribute('aria-label','Expand panel');btn.title='Expand'}
  $('scrim').hidden=true;
  resizePanelCharts(p);
}
document.querySelectorAll('[data-expand]').forEach(btn=>{
  btn.innerHTML=EXP_SVG;
  btn.onclick=e=>{
    e.stopPropagation();
    closeCustomSelect(false);
    const p=btn.closest('.panel');
    if(expandedPanel===p){closeExpand();return}
    if(expandedPanel)closeExpand();
    document.body.classList.remove('anim-intro');
    expandedPanel=p;
    p.classList.add('max');
    document.body.classList.add('has-modal');
    btn.innerHTML=CLOSE_SVG;
    btn.setAttribute('aria-label','Close expanded panel');
    btn.title='Close';
    $('scrim').hidden=false;
    resizePanelCharts(p);
  };
});
$('scrim').onclick=closeExpand;

// Global Search combobox (prioritizes starts-with stock matches even on a single letter)
const searchInput=$('globalSearch'),searchList=$('searchList');
let searchHits=[],searchIdx=-1;

function closeSearch(){
  searchList.hidden=true;
  searchInput.setAttribute('aria-expanded','false');
  searchIdx=-1;
}

function matchStocks(q){
  const ql=q.toLowerCase();
  const scored=[];
  for(const a of D.assets){
    const name=a.name.toLowerCase(),code=a.code.toLowerCase(),local=(a.local||'').toLowerCase(),sym=a.symbol.toLowerCase();
    const words=name.split(/\s+/);
    let rank=99;
    if(name.startsWith(ql)||code.startsWith(ql)||local.startsWith(ql))rank=0;
    else if(words.some(w=>w.startsWith(ql)))rank=1;
    else if(`${name} ${code} ${local} ${sym}`.includes(ql))rank=2;
    if(rank<99)scored.push([rank,a]);
  }
  scored.sort((x,y)=>x[0]-y[0]||x[1].name.localeCompare(y[1].name));
  return scored.map(x=>x[1]);
}

function renderSearch(){
  const raw=searchInput.value.trim();
  const q=raw.toLowerCase();
  if(!q){closeSearch();return}
  const stks=matchStocks(q).slice(0,10);
  const nws=D.news.filter(r=>{
    const a=A[r.s];
    return`${r.title} ${r.site} ${a.name} ${a.code} ${a.local} ${r.s}`.toLowerCase().includes(q);
  }).slice(0,6);
  searchHits=[];
  const nodes=[];
  if(stks.length){
    nodes.push(el('div',{class:'search-cat'},'Stocks'));
    stks.forEach(a=>{
      const idx=searchHits.length;
      searchHits.push({kind:'stock',sym:a.symbol});
      nodes.push(el('button',{type:'button',class:'search-item',role:'option','data-idx':idx,'aria-selected':'false',onclick:()=>{closeSearch();searchInput.value='';open(a.symbol)}},
        el('div',{class:'search-item-main'},logo(a.symbol,28),el('div',{class:'search-item-txt'},
          el('span',{class:'search-item-title'},a.name),
          el('span',{class:'search-item-sub'},a.code+' · '+a.local+' · '+exName(a.exchange))
        )),
        el('span',{class:'n',style:{fontSize:'12.5px',fontWeight:600}},money(a.price,a.symbol))
      ));
    });
  }
  if(nws.length){
    nodes.push(el('div',{class:'search-cat'},'Headlines'));
    nws.forEach(r=>{
      const idx=searchHits.length;
      searchHits.push({kind:'news',q:raw});
      nodes.push(el('button',{type:'button',class:'search-item',role:'option','data-idx':idx,'aria-selected':'false',onclick:()=>{
        closeSearch();
        $('q').value=raw;
        $('newsStock').value='';
        $('newsMood').value='';
        syncSelect('newsStock');
        syncSelect('newsMood');
        searchInput.value='';
        set('tab','news');
      }},
        el('div',{class:'search-item-main'},logo(r.s,24),el('div',{class:'search-item-txt'},
          el('span',{class:'search-item-title'},r.title),
          el('span',{class:'search-item-sub'},A[r.s].name+' · '+r.site)
        ))
      ));
    });
  }
  if(!nodes.length)nodes.push(el('div',{class:'search-empty'},'No matching stocks or headlines.'));
  searchList.replaceChildren(...nodes);
  searchList.hidden=false;
  searchInput.setAttribute('aria-expanded','true');
  searchIdx=-1;
}

function moveSearch(delta){
  if(!searchHits.length)return;
  searchIdx=(searchIdx+delta+searchHits.length)%searchHits.length;
  searchList.querySelectorAll('.search-item').forEach((n,i)=>{
    n.setAttribute('aria-selected',String(i===searchIdx));
    if(i===searchIdx)n.scrollIntoView({block:'nearest'});
  });
}

searchInput.oninput=renderSearch;
searchInput.onfocus=()=>{if(searchInput.value.trim())renderSearch()};
searchInput.onkeydown=e=>{
  if(e.key==='ArrowDown'){e.preventDefault();moveSearch(1)}
  else if(e.key==='ArrowUp'){e.preventDefault();moveSearch(-1)}
  else if(e.key==='Enter'&&searchIdx>=0){
    e.preventDefault();
    searchList.querySelector(`.search-item[data-idx="${searchIdx}"]`)?.click();
  }else if(e.key==='Enter'&&searchHits.length){
    e.preventDefault();
    searchList.querySelector('.search-item[data-idx="0"]')?.click();
  }else if(e.key==='Escape'){closeSearch();searchInput.blur()}
};
document.addEventListener('click',e=>{
  if(!$('searchWrap').contains(e.target))closeSearch();
  if(openSelectState&&!openSelectState.wrap.contains(e.target)&&!openSelectState.menu.contains(e.target)){
    closeCustomSelect(false);
  }
});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){
    if(openSelectState){closeCustomSelect(true);return}
    if(expandedPanel){closeExpand();return}
    closeSearch();
    return;
  }
  const tag=(document.activeElement?.tagName||'').toLowerCase();
  if(tag==='input'||tag==='select'||tag==='textarea'||e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.key==='/'){
    e.preventDefault();
    searchInput.focus();
    return;
  }
  const idx=+e.key-1;
  const tabKeys=Object.keys(TABS);
  if(e.key>='1'&&e.key<='7'&&tabKeys[idx]){
    set('tab',tabKeys[idx]);
  }
});

// Dropdowns & checkboxes (all upgraded to custom dark glass dropdowns)
opts('metric',Object.entries(METRICS).map(([k,v])=>[k,v[0]]),S.metric,'metric');
opts('stock',D.assets.map(a=>[a.symbol,a.name]),S.stock,'stock');
opts('sessionStock',D.assets.map(a=>[a.symbol,a.name]),S.sessionStock,'sessionStock');
opts('signal',['2','0','1'].map(k=>[k,SIGNALS[k]]),S.signal,'signal');
opts('run',[['now','Current results'],...D.baselines.map(b=>[b.name,RUN[b.name]||b.name])],'now','run');
opts('engMetric',Object.entries(EM),S.engMetric,'engMetric');
opts('engPick',[...new Set(D.engines.map(e=>e.engine))].map(e=>[e,ENG[e]]),S.engPick,'engPick');
opts('newsStock',[['','All stocks'],...D.assets.map(a=>[a.symbol,a.name])],'');
opts('newsMood',['','Bullish','Neutral','Bearish'].map(x=>[x,x||'All moods']),'');
opts('aGroup',[['','All categories'],...Object.entries(GROUP)],'');
opts('aStatus',[['','All statuses'],['open','Open'],['fixed','Fixed'],['passed','Passed']],'');
$('q').oninput=()=>news();
$('showLevels').onchange=$('showPred').onchange=()=>draw();

// CSV export (neutralise spreadsheet formula prefixes)
const save=(name,rows)=>{
  const q=v=>{let s=v==null?'':String(v);if(typeof v==='string'&&/^[=+\-@\t\r]/.test(s))s="'"+s;return'"'+s.replace(/"/g,'""')+'"'};
  const u=URL.createObjectURL(new Blob(['\ufeff'+rows.map(r=>r.map(q).join(',')).join('\r\n')],{type:'text/csv'}));
  el('a',{href:u,download:name}).click();
  setTimeout(()=>URL.revokeObjectURL(u),1000);
};
document.querySelector('[data-csv=assets]').onclick=()=>save('stocks.csv',[
  ['symbol','name','exchange','price','day_change_pct','posts','forum_mood','news_mood','bullish_vote_share','support','resistance','predicting','predicted','low','high','position'],
  ...assets().map(a=>{
    const p=agg('posts',a.symbol),n=agg('news',a.symbol);
    return[a.symbol,a.name,a.exchange,a.price,a.day_pct,p.n,p.mood,n.mood,a.bullish_share,a.support,a.resistance,hz(S.h),a[S.h+'_predicted'],a[S.h+'_low'],a[S.h+'_high'],a[S.h+'_position']];
  })
]);
document.querySelector('[data-csv=unsure]')?.addEventListener('click',()=>save('least_certain_korean_posts.csv',[
  ['symbol','posted_kst','url','uncertainty','summary_by_ai','why_hard','nli','xlmr','bge'],
  ...D.korean.posts.map(r=>[r.symbol,r.at,r.url,r.uncertainty,r.english,r.hard,r.nli,r.xlmr,r.bge])
]));
document.querySelector('[data-csv=news]').onclick=()=>save('news.csv',[
  ['symbol','headline','url','site','language','date','score'],
  ...shown.map(r=>[r.s,r.title,r.url,r.site,r.lang,r.timed?r.at:r.at.slice(0,10),r.score])
]);

let wait;
window.addEventListener('resize',()=>{closeCustomSelect(false);clearTimeout(wait);wait=setTimeout(()=>{draw();if(expandedPanel)resizePanelCharts(expandedPanel)},200)});
window.addEventListener('scroll',()=>{if(openSelectState)closeCustomSelect(false)},{passive:true});

draw();
