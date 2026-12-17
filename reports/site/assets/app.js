'use strict';

const $=i=>document.getElementById(i);
const el=(t,a={},...kids)=>{
  const e=document.createElement(t);
  for(const[k,v]of Object.entries(a)){
    if(v==null||v===false)continue;
    if(k==='class')e.className=v;
    else if(k==='style'&&typeof v==='object')Object.assign(e.style,v);
    else if(k.startsWith('on'))e[k]=v;
    else e.setAttribute(k,v===true?'':v);
  }
  for(const k of kids.flat())if(k!=null)e.append(k);
  return e;
};
const fill=(id,...k)=>$(id).replaceChildren(...k.flat().filter(x=>x!=null));
const esc=s=>String(s).replace(/[<>&]/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;'}[c]));

const TABS={
  overview:'Overview',
  stock:'Stock',
  mood:'Mood',
  news:'News',
  tests:'Model tests',
  audit:'Data audit',
  korean:'Korean model'
};

const A=Object.fromEntries(D.assets.map(a=>[a.symbol,a]));
const ASSET_IDX=Object.fromEntries(D.assets.map((a,i)=>[a.symbol,i]));
const ENG={lexicon:'Word list',xlmr:'XLM-R',finbert:'FinBERT',nli:'NLI',bge:'BGE-M3',forum:'XLM-R + BGE-M3',finetuned:'Fine-tuned'};

const SEG={
  ex:{all:'Both exchanges',HKEX:'Hong Kong',KRX:'Korea'},
  h:{hour:'Next hour',day:'Next close'},
  days:{1:'24 hours',3:'3 days',5:'5 days',10:'All 10 days'},
  range:{'10d':'10 days, hourly','1m':'1M','3m':'3M','6m':'6M','1y':'1Y','2y':'2Y'},
  step:{day:'By day',hour:'By hour'},
  heatKind:{posts:'Forum posts',news:'News'},
  heatWhat:{mood:'Mood',count:'Number'},
  who:{a:'Price only',b:'Price + sentiment'},
  split:{test:'Test posts',dev:'Development posts'},
  cmpMode:{price:'Price change %',mood:'Mood'}
};
const LAB={ex:'Exchange',h:'Predicting',days:'Posts and news from'};

const pct=(v,d=2)=>v==null?'–':sign(v,d)+'%';
const num=v=>v==null?'–':v.toLocaleString('en');
const sign=(v,d=2)=>{
  if(v==null)return'–';
  const t=Math.abs(v).toFixed(d);
  return(+t===0?'':v>0?'+':'−')+t;
};
const krw=s=>A[s].currency==='KRW';
const money=(v,s)=>v==null?'–':v.toLocaleString('en',{minimumFractionDigits:krw(s)?0:2,maximumFractionDigits:krw(s)?0:2});
const cap=s=>s?s[0].toUpperCase()+s.slice(1):'';
const hz=h=>h==='hour'?'next hour':'next close';
const exName=x=>x==='HKEX'?'Hong Kong':'Korea';
const dayName=(d,y)=>new Date(d.slice(0,10)+'T00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:y?'numeric':undefined,timeZone:'UTC'});

const END=D.mood.reduce((m,r)=>r[2]>m?r[2]:m,'');
const shift=(t,d)=>{const x=new Date(t.replace(' ','T')+'Z');x.setUTCDate(x.getUTCDate()-d);return x.toISOString().slice(0,16).replace('T',' ')};
const PERIOD={1:'last 24 hours',3:'last 3 days',5:'last 5 days',10:'all 10 days'};

const S={
  tab:'overview',
  ex:'all',
  h:'hour',
  days:'10',
  stock:D.assets[0].symbol,
  sessionStock:D.assets[0].symbol,
  metric:'sentiment',
  range:'3m',
  step:'day',
  heatKind:'posts',
  heatWhat:'mood',
  signal:'2',
  who:'b',
  run:'now',
  split:'test',
  engMetric:'accuracy',
  engPick:D.engine.ko,
  cmpMode:'price',
  cmp:null,
  sort:['posts',-1]
};

const inEx=x=>S.ex==='all'||S.ex===x;
const assets=()=>D.assets.filter(a=>inEx(a.exchange));
const EX=()=>Object.keys(D.exchanges).filter(inEx);
const FROM=()=>S.days==='10'||!END?'':shift(END,+S.days);

// Same Bayesian shrinkage rule as the model: pull small samples toward zero.
const agg=(kind,sym,toDate)=>{
  let n=0,t=0;
  const f=FROM();
  for(const r of D.mood){
    if(r[0]===kind&&r[1]===sym&&r[2]>f&&(!toDate||r[2].slice(0,10)<=toDate)){
      n+=r[3];
      t+=r[4];
    }
  }
  return{n,mood:n?t/(n+5):null};
};

const overallMood=(sym,toDate)=>{
  const p=agg('posts',sym,toDate);
  if(p.n>0)return{mood:p.mood,n:p.n,src:'posts'};
  const n=agg('news',sym,toDate);
  return{mood:n.mood,n:n.n,src:'news'};
};

const word=m=>m==null?'':m>D.edge?'Bullish':m<-D.edge?'Bearish':'Neutral';

const METRICS={
  sentiment:['Overall mood','Forum mood where posts exist, otherwise news mood (−1 to +1)',a=>overallMood(a.symbol).mood,v=>sign(v),true],
  mood:['Forum mood','Average score of posts, from −1 (bearish) to +1 (bullish)',a=>agg('posts',a.symbol).mood,v=>sign(v),true],
  newsmood:['News mood','Average score of articles, from −1 (bearish) to +1 (bullish)',a=>agg('news',a.symbol).mood,v=>sign(v),true],
  posts:['Forum posts','Number of forum posts',a=>agg('posts',a.symbol).n||null,v=>num(v),false],
  votes:['Reader votes','Share of AAStocks reader votes that are bullish (Hong Kong)',a=>a.bullish_share==null?null:a.bullish_share*100,v=>v.toFixed(0)+'%',false],
  ret:['5-session price change','Price now against 5 sessions ago',a=>a.ret5,v=>pct(v,1),true],
  move:['Predicted move','Predicted move, next hour or next close',a=>a[S.h+'_move_pct'],v=>pct(v),true]
};

const KEEP={tab:TABS,ex:SEG.ex,h:SEG.h,days:SEG.days,stock:A,metric:METRICS,range:SEG.range};
for(const[k,v]of new URLSearchParams(location.hash.slice(1))){
  if(Object.hasOwn(KEEP,k)&&Object.hasOwn(KEEP[k],v))S[k]=v;
}
S.sessionStock=S.stock;

const initials=name=>{
  const parts=String(name).trim().split(/\s+/).filter(Boolean);
  if(parts.length>=2)return(parts[0][0]+parts[1][0]).toUpperCase();
  return String(name).slice(0,2).toUpperCase();
};

function logo(sym,size=36){
  const a=A[sym],src=(D.logos||{})[sym];
  const sty={width:size+'px',height:size+'px',fontSize:Math.round(size*.36)+'px'};
  if(src){
    const img=document.createElement('img');
    img.src=src;
    img.alt=a?a.name:sym;
    return el('span',{class:'stk-badge has-logo',style:sty},img);
  }
  const col=typeof colorOf==='function'?colorOf(sym):'#55FFCC';
  return el('span',{class:'stk-badge',style:{...sty,background:col,color:'#0B0F19'}},initials(a?a.name:sym));
}

const table=(head,rows)=>el('table',{},
  el('thead',{},el('tr',{},head.map(h=>{
    const[t,c,k]=Array.isArray(h)?h:[h];
    return el('th',{class:c,scope:'col','aria-sort':k&&S.sort[0]===k?(S.sort[1]>0?'ascending':'descending'):null},
      k?el('button',{'data-sort':k,onclick:()=>{S.sort=[k,S.sort[0]===k?-S.sort[1]:-1];draw();document.querySelector(`[data-sort=${k}]`)?.focus()}},t):t);
  }))),
  el('tbody',{},rows)
);
const td=(v,c,sm,smc)=>el('td',{class:c},v,sm?el('small',{class:smc},sm):null);
const band=(lo,hi,f)=>lo==null?null:f(lo)+' to '+f(hi);

;
'use strict';

const css=k=>getComputedStyle(document.documentElement).getPropertyValue(k).trim();
const PALETTE=['#FF4D6D','#55FFCC','#FFD166','#9B7BFF','#4CC9F0','#FF9F45','#E85DFF','#7CFF6B','#F4F1DE','#5B8CFF'];
const colorOf=sym=>PALETTE[(ASSET_IDX[sym]??0)%PALETTE.length];
const EX_COLOR={HKEX:'#FF4D6D',KRX:'#55FFCC'};

function base(o={}){
  const ink=css('--ink')||'#EAF0FF';
  const ink2=css('--ink2')||'#8A93A8';
  const axX={
    showgrid:false,
    showline:false,
    zeroline:false,
    color:ink2,
    tickfont:{color:ink2,size:11.5},
    showspikes:true,
    spikemode:'across',
    spikethickness:1,
    spikecolor:'rgba(255,255,255,.25)',
    spikedash:'solid'
  };
  const axY={
    gridcolor:'rgba(255,255,255,.05)',
    showline:false,
    zeroline:false,
    zerolinecolor:'rgba(255,255,255,.14)',
    color:ink2,
    tickfont:{color:ink2,size:11.5}
  };
  const l={
    paper_bgcolor:'rgba(0,0,0,0)',
    plot_bgcolor:'rgba(0,0,0,0)',
    font:{family:'Outfit,system-ui,-apple-system,Segoe UI,Malgun Gothic,Microsoft JhengHei,sans-serif',color:ink2,size:12},
    hoverlabel:{
      bgcolor:'#182033',
      bordercolor:'rgba(255,255,255,.12)',
      font:{color:ink,family:'Outfit,system-ui,sans-serif',size:12.5}
    },
    showlegend:false,
    margin:{l:56,r:18,t:14,b:36},
    legend:{orientation:'h',y:1.03,yanchor:'bottom',x:0,font:{color:ink,size:12},bgcolor:'rgba(0,0,0,0)'},
    ...o
  };
  l.xaxis={...axX,...(o.xaxis||{})};
  l.yaxis={...axY,...(o.yaxis||{})};
  return l;
}

function glowLine(trace,color,opts={}){
  const pts=(trace.x||[]).length;
  const dim=!!opts.dim;
  const hi=!!opts.hi;
  const glow={
    ...trace,
    type:'scatter',
    mode:'lines',
    line:{...(trace.line||{}),color,width:hi?11:8},
    opacity:dim?.04:hi?.30:.18,
    hoverinfo:'skip',
    showlegend:false
  };
  const main={
    ...trace,
    type:'scatter',
    mode:pts>120?'lines':'lines+markers',
    opacity:dim?.22:1,
    line:{...(trace.line||{}),color,width:hi?2.8:2},
    marker:{color,size:pts<=2?9:hi?7:5.5,line:{color:'#0B0F19',width:1},...(trace.marker||{})}
  };
  return[glow,main];
}

function purgePlot(e){
  if(!e)return;
  e._plotGen=(e._plotGen||0)+1;
  if(e._fullLayout)Plotly.purge(e);
}

function plot(id,data,layout,click){
  const e=$(id);
  if(!e)return;
  const gen=(e._plotGen||0)+1;
  e._plotGen=gen;
  if(e.dataset.empty){e.replaceChildren();delete e.dataset.empty}
  const p=Plotly.react(e,data,layout,{displayModeBar:false,responsive:false});
  if(p&&p.catch)p.catch(()=>{});
  requestAnimationFrame(()=>{
    if(e._plotGen!==gen||!e._fullLayout||e.clientWidth<=0||e.clientHeight<=0)return;
    if(Math.abs(e._fullLayout.width-e.clientWidth)>2||Math.abs(e._fullLayout.height-e.clientHeight)>2){
      const r=Plotly.Plots.resize(e);
      if(r&&r.catch)r.catch(()=>{});
    }
  });
  if(e.removeAllListeners)e.removeAllListeners('plotly_click');
  if(click)e.on('plotly_click',click);
}

function empty(id,msg){
  const e=$(id);
  if(!e)return;
  purgePlot(e);
  e.dataset.empty=1;
  e.style.height='auto';
  e.replaceChildren(el('p',{class:'sub',style:{padding:'16px 4px'}},msg));
}

const size=(id,h)=>{
  const e=$(id);
  if(e&&!e.closest('.panel.max'))e.style.height=h+'px';
};

// Template 1 dot-column matrix: stacked fading range dots from low to high + bright glowing close dot
function plotSessionDots(id,sym,height=320){
  const a=A[sym],p=D.prices[sym];
  if(!a||!p||!p.day.length){empty(id,'No daily price sessions available.');return}
  size(id,height);
  const n=Math.min(20,p.day.length);
  const days=p.day.slice(-n);
  const open=p.open?p.open.slice(-n):p.close.slice(-n);
  const high=p.high.slice(-n);
  const low=p.low.slice(-n);
  const close=p.close.slice(-n);
  const c=a.currency;
  const pink=css('--graph')||'#FF4D6D';
  const tickIdx=days.map((_,i)=>i).filter(i=>i%Math.max(1,Math.ceil(n/5))===0||i===n-1);

  // Build stacked dot columns spanning low -> high for each session (4 fading intermediate rungs)
  const colX=[],colY=[],colOp=[];
  const rungs=4;
  for(let i=0;i<n;i++){
    const lo=low[i],hi=high[i],cl=close[i];
    if(lo==null||hi==null)continue;
    for(let k=0;k<=rungs;k++){
      const yVal=lo+(hi-lo)*(k/rungs);
      if(cl!=null&&hi>lo&&Math.abs(yVal-cl)/(hi-lo)<0.14)continue;
      const dist=cl!=null&&hi>lo?Math.abs(yVal-cl)/(hi-lo):0.5;
      colX.push(days[i]);
      colY.push(yVal);
      colOp.push(Number((0.40-dist*0.24).toFixed(2)));
    }
  }

  const cd=days.map((d,i)=>{
    const chg=open[i]?((close[i]/open[i])-1)*100:null;
    return[dayName(d),money(open[i],sym),money(high[i],sym),money(low[i],sym),money(close[i],sym),pct(chg,1)];
  });

  const traces=[
    {
      type:'scatter',mode:'markers',name:'Session range',x:colX,y:colY,
      marker:{color:pink,opacity:colOp,size:9},
      hoverinfo:'skip',showlegend:false
    },
    {
      type:'scatter',mode:'markers',name:'Close halo',x:days,y:close,
      marker:{color:pink,opacity:.22,size:24},
      hoverinfo:'skip',showlegend:false
    },
    {
      type:'scatter',mode:'markers',name:'Close',x:days,y:close,
      customdata:cd,
      marker:{color:pink,size:11.5,line:{color:'rgba(255,255,255,.45)',width:1.2}},
      hovertemplate:`<b>%{customdata[0]}</b> (%{customdata[5]})<br>Open %{customdata[1]} ${c}<br>High %{customdata[2]} ${c}<br>Low %{customdata[3]} ${c}<br><b>Close %{customdata[4]} ${c}</b><extra></extra>`
    }
  ];

  plot(id,traces,base({
    margin:{l:14,r:74,t:14,b:34},
    hovermode:'closest',
    xaxis:{
      type:'category',
      showgrid:true,
      gridcolor:'rgba(255,255,255,.04)',
      tickvals:tickIdx.map(i=>days[i]),
      ticktext:tickIdx.map(i=>dayName(days[i]))
    },
    yaxis:{
      side:'right',
      tickformat:krw(sym)?',.0f':',.2f',
      gridcolor:'rgba(255,255,255,.04)'
    }
  }));
}

;
'use strict';

let raceTimer=null;
let raceDays=[];
let raceDayIdx=0;
let raceSpeedMs=900;
let raceRowsMap=new Map();
let cmpHover=null;
let cmpCollapsed=false;

function stopRace(){
  if(raceTimer){
    clearInterval(raceTimer);
    raceTimer=null;
  }
  const btn=$('racePlay');
  if(btn)btn.textContent='Play';
}

function moodClass(m){
  if(m==null)return'mood-flat';
  if(m>D.edge)return'mood-bull';
  if(m<-D.edge)return'mood-bear';
  if(m>0.005)return'mood-bull-soft';
  if(m<-0.005)return'mood-bear-soft';
  return'mood-flat';
}

function renderCards(){
  const[name,,get,fmt,signed]=METRICS[S.metric];
  const list=assets().map(a=>({a,v:get(a),om:overallMood(a.symbol).mood}));
  list.sort((x,y)=>{
    if(x.v==null&&y.v==null)return 0;
    if(x.v==null)return 1;
    if(y.v==null)return -1;
    return y.v-x.v;
  });

  const maxAbs=Math.max(1e-9,...list.map(x=>x.v==null?0:Math.abs(x.v)));
  const topN=list.length<=5?Math.min(3,list.length):5;
  const topItems=list.slice(0,topN);
  const rem=list.slice(topN).filter(x=>x.v!=null);
  const botSource=rem.length>=2?rem:list.slice(topN);
  const botItems=[...botSource].sort((x,y)=>{
    if(x.v==null&&y.v==null)return 0;
    if(x.v==null)return 1;
    if(y.v==null)return -1;
    return x.v-y.v;
  }).slice(0,2);

  $('bullGroupTitle').textContent=signed?'Most bullish':'Highest '+name.toLowerCase();
  $('bearGroupTitle').textContent=signed?'Most bearish':'Lowest '+name.toLowerCase();

  const sortCol={sentiment:'mood',mood:'mood',newsmood:'news',posts:'posts',votes:'votes',ret:'trend',move:'pred'}[S.metric]||'posts';
  const jumpToTable=dir=>{
    S.sort=[sortCol,dir];
    renderAssetsTable();
    $('assetsPanel')?.scrollIntoView({behavior:'smooth',block:'start'});
  };
  if($('seeAllBull'))$('seeAllBull').onclick=()=>jumpToTable(-1);
  if($('seeAllBear'))$('seeAllBear').onclick=()=>jumpToTable(1);

  const makeCard=(item,wide)=>{
    const{a,v,om}=item;
    const cls=moodClass(om);
    const barW=v==null?0:Math.max(8,Math.min(100,Math.round(Math.abs(v)/maxAbs*100)));
    const chipCls=v==null?'flat':signed?(v>0?'up':v<0?'down':'flat'):'up';
    const arrow=v==null?'':signed?(v>0?'▲ ':v<0?'▼ ':''):'● ';
    const chipTxt=v==null?'No data':arrow+fmt(v);
    const dayCls=a.day_pct>0?'up':a.day_pct<0?'down':'';

    if(wide){
      return el('button',{type:'button',class:`stk-card wide ${cls}`,onclick:()=>open(a.symbol)},
        el('div',{class:'wide-main'},
          el('div',{class:'wide-left'},
            logo(a.symbol,38),
            el('div',{class:'card-meta'},
              el('div',{class:'card-code'},a.code+' · '+a.name),
              el('div',{class:'card-price-row'},
                el('span',{class:'card-price'},money(a.price,a.symbol)),
                el('span',{class:`card-day ${dayCls}`},`(${pct(a.day_pct,1)})`)
              )
            )
          ),
          el('span',{class:`chip ${chipCls}`},chipTxt)
        ),
        el('div',{class:'card-bar'},el('i',{style:{width:barW+'%'}}))
      );
    }

    return el('button',{type:'button',class:`stk-card ${cls}`,onclick:()=>open(a.symbol)},
      el('div',{class:'card-top'},
        logo(a.symbol,38),
        el('span',{class:`chip ${chipCls}`},chipTxt)
      ),
      el('div',{class:'card-meta'},
        el('div',{class:'card-code'},a.code),
        el('div',{class:'card-name'},a.name),
        el('div',{class:'card-price-row'},
          el('span',{class:'card-price'},money(a.price,a.symbol)),
          el('span',{class:`card-day ${dayCls}`},`(${pct(a.day_pct,1)})`)
        )
      ),
      el('div',{class:'card-bar'},el('i',{style:{width:barW+'%'}}))
    );
  };

  const bullBox=$('bullCards');
  bullBox.style.setProperty('--cols',String(Math.max(1,topItems.length)));
  fill('bullCards',topItems.map(x=>makeCard(x,false)));
  fill('bearCards',botItems.length?botItems.map(x=>makeCard(x,true)):[el('p',{class:'sub'},'Not enough stocks to split.')]);
}

function renderMentionsMap(){
  const list=assets().map(a=>{
    const p=agg('posts',a.symbol),n=agg('news',a.symbol);
    const total=p.n+n.n;
    const om=overallMood(a.symbol);
    return{a,total,posts:p.n,news:n.n,mood:om.mood,src:om.src};
  }).sort((x,y)=>y.total-x.total);

  $('mentionsNote').textContent=`Posts + news articles (${PERIOD[S.days]}). Tile size = volume, tint = mood.`;

  const tiles=list.map((item,i)=>{
    const spanCls=i<2?'span-22':i<4?'span-21':'';
    const m=item.mood;
    let bg='linear-gradient(150deg,rgba(91,100,120,.22),rgba(19,26,41,.94))';
    let bdr='rgba(255,255,255,.08)';
    if(m!=null&&Math.abs(m)>0.005){
      const strong=Math.abs(m)>=D.edge;
      const alpha=(strong?0.16+Math.min(1,Math.abs(m))*0.24:0.08+Math.abs(m)*0.6).toFixed(2);
      if(m>0){
        bg=`linear-gradient(150deg,rgba(85,255,204,${alpha}),rgba(17,31,38,.95))`;
        bdr=strong?'rgba(85,255,204,.28)':'rgba(85,255,204,.16)';
      }else{
        bg=`linear-gradient(150deg,rgba(255,77,109,${alpha}),rgba(36,18,29,.95))`;
        bdr=strong?'rgba(255,77,109,.30)':'rgba(255,77,109,.17)';
      }
    }
    return el('button',{
      type:'button',
      class:`m-tile ${spanCls}`,
      style:{background:bg,borderColor:bdr},
      title:`${item.a.name}: ${num(item.posts)} posts, ${num(item.news)} articles, mood ${sign(m)}`,
      onclick:()=>open(item.a.symbol)
    },
      el('div',{class:'m-tile-top'},
        logo(item.a.symbol,i<2?30:i<4?24:19),
        el('span',{class:'m-tile-code'},i<4?item.a.name:item.a.code)
      ),
      el('div',{class:'m-tile-bot'},
        el('span',{class:'m-tile-val'},num(item.total)),
        el('span',{class:'m-tile-sub'},m==null?'–':sign(m))
      )
    );
  });
  fill('mentionsMap',tiles);
}

function renderSessionPanel(){
  const vis=assets();
  const sel=$('sessionStock');
  if(!vis.some(a=>a.symbol===S.sessionStock))S.sessionStock=vis[0].symbol;
  sel.replaceChildren(...vis.map(a=>el('option',{value:a.symbol},a.name)));
  sel.value=S.sessionStock;
  if(typeof syncSelect==='function')syncSelect(sel);
  const a=A[S.sessionStock];
  $('sessionTitle').textContent=`${a.name} · Price by session`;
  plotSessionDots('sessionChart',S.sessionStock,310);
}

function raceMetricValue(a,dayStr,firstDay){
  const sym=a.symbol;
  if(S.metric==='sentiment')return overallMood(sym,dayStr).mood;
  if(S.metric==='mood')return agg('posts',sym,dayStr).mood;
  if(S.metric==='newsmood')return agg('news',sym,dayStr).mood;
  if(S.metric==='posts')return agg('posts',sym,dayStr).n||null;
  if(S.metric==='ret'){
    const p=D.prices[sym];
    if(!p||!p.day.length)return null;
    let baseClose=null,curClose=null;
    for(let i=0;i<p.day.length;i++){
      if(p.day[i]<=firstDay)baseClose=p.close[i];
      if(p.day[i]<=dayStr)curClose=p.close[i];
    }
    if(baseClose==null)baseClose=p.close[0];
    return baseClose&&curClose!=null?((curClose/baseClose)-1)*100:null;
  }
  return METRICS[S.metric][2](a);
}

function computeRaceRowH(count){
  const stage=$('raceStage');
  const isMax=!!(stage&&stage.closest('.panel.max'));
  if(isMax&&stage.clientHeight>200){
    return Math.max(46,Math.floor((stage.clientHeight-8)/Math.max(1,count)));
  }
  return 42;
}

function layoutRaceRows(){
  const stage=$('raceStage');
  const count=raceRowsMap.size;
  if(!stage||!count)return;
  const isMax=!!stage.closest('.panel.max');
  if(isMax){
    stage.style.height='auto';
  }else{
    stage.style.height=(count*42+4)+'px';
  }
  updateRaceFrame(raceDayIdx);
}

function updateRaceFrame(idx){
  const list=assets();
  const[,,get,fmt,signed]=METRICS[S.metric];
  const isReplay=raceDays.length>0&&!['votes','move'].includes(S.metric);
  const d=isReplay?raceDays[idx]:null;
  const firstDay=isReplay?raceDays[0]:null;

  if($('raceDay'))$('raceDay').textContent=d?dayName(d):'';
  if($('raceSlider'))$('raceSlider').value=String(idx);

  const vals=list.map(a=>({
    a,
    v:isReplay?raceMetricValue(a,d,firstDay):get(a)
  }));
  vals.sort((x,y)=>{
    if(x.v==null&&y.v==null)return x.a.name.localeCompare(y.a.name);
    if(x.v==null)return 1;
    if(y.v==null)return -1;
    return y.v-x.v;
  });

  const maxAbs=Math.max(1e-9,...vals.map(x=>x.v==null?0:Math.abs(x.v)));
  const rowH=computeRaceRowH(vals.length);
  const stage=$('raceStage');
  if(stage)stage.style.setProperty('--row-h',rowH+'px');
  const mint=css('--accent')||'#55FFCC',pink=css('--graph')||'#FF4D6D',slate=css('--slate')||'#5B6478';

  vals.forEach((item,rank)=>{
    const row=raceRowsMap.get(item.a.symbol);
    if(!row)return;
    row.style.transform=`translateY(${rank*rowH}px)`;
    const fillEl=row.querySelector('.race-bar-fill');
    const valEl=row.querySelector('.race-val');
    const w=item.v==null?4:Math.max(12,Math.min(100,Math.round(Math.abs(item.v)/maxAbs*100)));
    const col=item.v==null?slate:signed?(item.v>=0?mint:pink):mint;
    fillEl.style.width=w+'%';
    fillEl.style.background=col;
    valEl.textContent=item.v==null?'–':fmt(item.v);
    valEl.style.color=item.v==null?'var(--ink2)':col;
  });
}

function renderRace(){
  stopRace();
  const list=assets();
  const[name]=METRICS[S.metric];
  const staticOnly=['votes','move'].includes(S.metric);
  const f=FROM(),syms=new Set(list.map(a=>a.symbol));
  raceDays=staticOnly?[]:[...new Set(D.mood.filter(r=>syms.has(r[1])&&r[2]>f).map(r=>r[2].slice(0,10)))].sort();

  $('raceTitle').textContent=`Ranking race · ${name}`;
  const stage=$('raceStage');
  const ctrls=$('raceControls');
  const playBtn=$('racePlay');
  const speedBtn=$('raceSpeed');

  if(!list.length){
    stage.replaceChildren(el('p',{class:'sub'},'No stocks to rank.'));
    ctrls.hidden=true;
    playBtn.hidden=true;
    if(speedBtn)speedBtn.hidden=true;
    return;
  }

  if(staticOnly||raceDays.length<=1){
    ctrls.hidden=true;
    playBtn.hidden=true;
    if(speedBtn)speedBtn.hidden=true;
    $('raceNote').textContent=staticOnly?'Current snapshot (no daily history for this measure).':'Single-day snapshot in this window.';
  }else{
    ctrls.hidden=false;
    playBtn.hidden=false;
    if(speedBtn){
      speedBtn.hidden=false;
      speedBtn.textContent=raceSpeedMs===450?'2x':'1x';
      speedBtn.onclick=()=>{
        const wasPlaying=!!raceTimer;
        stopRace();
        raceSpeedMs=raceSpeedMs===900?450:900;
        speedBtn.textContent=raceSpeedMs===450?'2x':'1x';
        if(wasPlaying)playBtn.click();
      };
    }
    $('raceNote').textContent=`Cumulative day-by-day replay (${PERIOD[S.days]}). Press Play to step through each day.`;
    const slider=$('raceSlider');
    slider.min='0';
    slider.max=String(raceDays.length-1);
    raceDayIdx=raceDays.length-1;
    slider.value=String(raceDayIdx);
    slider.oninput=()=>{
      stopRace();
      raceDayIdx=+slider.value;
      updateRaceFrame(raceDayIdx);
    };
    playBtn.onclick=()=>{
      if(raceTimer){stopRace();return}
      if(raceDayIdx>=raceDays.length-1)raceDayIdx=0;
      updateRaceFrame(raceDayIdx);
      playBtn.textContent='Pause';
      raceTimer=setInterval(()=>{
        raceDayIdx++;
        if(raceDayIdx>=raceDays.length){
          raceDayIdx=raceDays.length-1;
          stopRace();
          return;
        }
        updateRaceFrame(raceDayIdx);
      },raceSpeedMs);
    };
  }

  const rowH=42;
  if(!stage.closest('.panel.max'))stage.style.height=(list.length*rowH+4)+'px';
  raceRowsMap=new Map();
  const rows=list.map(a=>{
    const r=el('div',{class:'race-row',tabindex:0,role:'button',onclick:()=>open(a.symbol),onkeydown:e=>{if(e.key==='Enter')open(a.symbol)}},
      el('div',{class:'race-bar-track'},
        el('div',{class:'race-bar-fill'}),
        el('div',{class:'race-row-inner'},
          el('div',{class:'race-row-left'},logo(a.symbol,26),el('span',{class:'race-name'},a.name)),
          el('span',{class:'race-val'},'–')
        )
      )
    );
    raceRowsMap.set(a.symbol,r);
    return r;
  });
  stage.replaceChildren(...rows);
  updateRaceFrame(raceDays.length?raceDays.length-1:0);
}

function renderDistChart(){
  const syms=new Set(assets().map(a=>a.symbol)),f=FROM();
  let kind='posts';
  let hits=D.mood.filter(r=>r[0]==='posts'&&syms.has(r[1])&&r[2]>f);
  if(!hits.length){
    kind='news';
    hits=D.mood.filter(r=>r[0]==='news'&&syms.has(r[1])&&r[2]>f);
  }
  const byDay=new Map();
  for(const r of hits){
    const d=r[2].slice(0,10),c=byDay.get(d)||[0,0];
    c[0]+=r[5];
    c[1]+=r[6];
    byDay.set(d,c);
  }
  const days=[...byDay.keys()].sort();
  $('distTitle').textContent=kind==='posts'?'Bullish and bearish posts by day':'Bullish and bearish articles by day';
  $('distNote').textContent=kind==='posts'
    ?`Bullish (mint) above zero, bearish (pink) below zero (${PERIOD[S.days]}).`
    :`No forum posts for this selection — showing bullish and bearish news articles by day (${PERIOD[S.days]}).`;

  if(!days.length){empty('distChart','No bullish or bearish items in this window.');return}
  const raceH=Math.max(410,assets().length*42+52);
  size('distChart',raceH);
  const mint=css('--accent')||'#55FFCC',pink=css('--graph')||'#FF4D6D';
  const ups=days.map(d=>byDay.get(d)[0]);
  const downs=days.map(d=>-byDay.get(d)[1]);

  plot('distChart',[
    {
      type:'bar',name:'Bullish',x:days,y:ups,
      marker:{color:mint,cornerradius:6},
      hovertemplate:'<b>%{y:,}</b> bullish<br>%{x}<extra></extra>'
    },
    {
      type:'bar',name:'Bearish',x:days,y:downs,
      customdata:days.map(d=>byDay.get(d)[1]),
      marker:{color:pink,cornerradius:6},
      hovertemplate:'<b>%{customdata:,}</b> bearish<br>%{x}<extra></extra>'
    }
  ],base({
    showlegend:true,
    barmode:'relative',
    bargap:.22,
    margin:{l:48,r:10,t:34,b:32},
    hovermode:'x unified',
    xaxis:{type:'category',tickvals:days,ticktext:days.map(d=>dayName(d)),showgrid:false},
    yaxis:{zeroline:true,zerolinecolor:'rgba(255,255,255,.16)'}
  }));
}

function parseLocalToUtcMs(str,ex){
  const off=ex==='HKEX'?'+08:00':'+09:00';
  return Date.parse(str.replace(' ','T')+off);
}
function formatUtcMsInOffset(ms,offsetHours){
  const d=new Date(ms+offsetHours*3600000);
  return d.toISOString().slice(0,16).replace('T',' ');
}

function plotCompareLines(vis){
  const sel=vis.filter(a=>S.cmp.includes(a.symbol));
  if(!sel.length){
    $('cmpNote').textContent='Select one or more stocks on the right to compare.';
    empty('cmpChart','No stocks selected.');
    return;
  }

  size('cmpChart',390);
  const hiOn=cmpHover&&S.cmp.includes(cmpHover);

  if(S.cmpMode==='price'){
    const hasKRX=sel.some(a=>a.exchange==='KRX');
    const tzOff=hasKRX?9:8;
    const tzLabel=hasKRX?'KST':'HKT';
    const daySpan=+S.days;
    let maxMs=0;
    const parsed=new Map();
    for(const a of sel){
      const p=D.prices[a.symbol];
      if(!p||!p.hour||!p.hour.length)continue;
      const pts=p.hour.map((h,i)=>[parseLocalToUtcMs(h,a.exchange),p.hour_close[i]]).filter(x=>Number.isFinite(x[0])&&x[1]!=null);
      if(pts.length){
        const last=pts[pts.length-1][0];
        if(last>maxMs)maxMs=last;
        parsed.set(a.symbol,pts);
      }
    }
    const cutoffMs=maxMs-daySpan*86400000;
    const traces=[];
    for(const a of sel){
      const pts=(parsed.get(a.symbol)||[]).filter(x=>x[0]>=cutoffMs);
      if(!pts.length)continue;
      const baseP=pts[0][1];
      if(!baseP)continue;
      const x=pts.map(pt=>formatUtcMsInOffset(pt[0],tzOff));
      const y=pts.map(pt=>((pt[1]/baseP)-1)*100);
      traces.push(...glowLine({
        x,y,name:a.name,
        hovertemplate:'<b>%{y:+.2f}%</b>'
      },colorOf(a.symbol),{hi:hiOn&&cmpHover===a.symbol,dim:hiOn&&cmpHover!==a.symbol}));
    }
    $('cmpNote').textContent=`Hourly price change rebased to 0% at the start of the ${PERIOD[S.days]} window (${tzLabel}). Hover a stock in the list to isolate it.`;
    if(!traces.length){empty('cmpChart','No hourly price bars in this window.');return}
    plot('cmpChart',traces,base({
      hovermode:'x unified',
      margin:{l:58,r:24,t:18,b:44},
      xaxis:{type:'date',tickformat:'%d %b'},
      yaxis:{ticksuffix:'%',zeroline:true,zerolinecolor:'rgba(255,255,255,.14)'}
    }));
  }else{
    const f=FROM();
    const traces=[];
    for(const a of sel){
      let kind='posts';
      let rows=D.mood.filter(r=>r[0]==='posts'&&r[1]===a.symbol&&r[2]>f);
      if(!rows.length){
        kind='news';
        rows=D.mood.filter(r=>r[0]==='news'&&r[1]===a.symbol&&r[2]>f);
      }
      const byDay=new Map();
      for(const r of rows){
        const d=r[2].slice(0,10),c=byDay.get(d)||[0,0];
        c[0]+=r[3];c[1]+=r[4];
        byDay.set(d,c);
      }
      const days=[...byDay.keys()].sort();
      if(!days.length)continue;
      traces.push(...glowLine({
        x:days,
        y:days.map(d=>byDay.get(d)[1]/(byDay.get(d)[0]+5)),
        name:a.name+(kind==='news'?' (news)':''),
        hovertemplate:'<b>%{y:+.2f}</b>'
      },colorOf(a.symbol),{hi:hiOn&&cmpHover===a.symbol,dim:hiOn&&cmpHover!==a.symbol}));
    }
    $('cmpNote').textContent=`Daily average mood per stock (${PERIOD[S.days]}). Uses forum posts where available, otherwise news.`;
    if(!traces.length){empty('cmpChart','No mood data in this window.');return}
    plot('cmpChart',traces,base({
      hovermode:'x unified',
      margin:{l:58,r:24,t:18,b:44},
      xaxis:{type:'date',tickformat:'%d %b'},
      yaxis:{tickformat:'+.2f',zeroline:true,zerolinecolor:'rgba(255,255,255,.14)'}
    }));
  }
}

function renderCompare(){
  const vis=assets();
  if(!S.cmp){S.cmp=vis.map(a=>a.symbol)}
  const visSet=new Set(vis.map(a=>a.symbol));
  S.cmp=S.cmp.filter(s=>visSet.has(s));

  const drawer=$('cmpDrawer');
  drawer.classList.toggle('collapsed',cmpCollapsed);
  $('cmpDrawerTitle').textContent=`Select stocks (${S.cmp.length})`;
  const colBtn=$('cmpCollapse');
  colBtn.setAttribute('aria-expanded',String(!cmpCollapsed));
  colBtn.onclick=()=>{
    cmpCollapsed=!cmpCollapsed;
    drawer.classList.toggle('collapsed',cmpCollapsed);
    colBtn.setAttribute('aria-expanded',String(!cmpCollapsed));
  };

  const allOn=S.cmp.length===vis.length;
  $('cmpToggleAll').textContent=allOn?'None':'All';
  $('cmpToggleAll').onclick=()=>{
    S.cmp=allOn?[]:vis.map(a=>a.symbol);
    renderCompare();
  };

  const presets=$('cmpPresets');
  if(S.ex==='all'){
    presets.replaceChildren(
      el('button',{type:'button',class:'cmp-preset',onclick:()=>{S.cmp=vis.filter(a=>a.exchange==='HKEX').map(a=>a.symbol);renderCompare()}},'Hong Kong'),
      el('button',{type:'button',class:'cmp-preset',onclick:()=>{S.cmp=vis.filter(a=>a.exchange==='KRX').map(a=>a.symbol);renderCompare()}},'Korea')
    );
  }else{
    presets.replaceChildren();
  }

  const listEl=$('cmpList');
  listEl.replaceChildren(...vis.map(a=>{
    const on=S.cmp.includes(a.symbol);
    const cb=el('input',{type:'checkbox',checked:on,onchange:()=>{
      if(cb.checked){if(!S.cmp.includes(a.symbol))S.cmp=[...S.cmp,a.symbol]}
      else S.cmp=S.cmp.filter(x=>x!==a.symbol);
      renderCompare();
    }});
    return el('label',{
      class:'cmp-opt',
      onmouseenter:()=>{if(S.cmp.includes(a.symbol)){cmpHover=a.symbol;plotCompareLines(vis)}},
      onmouseleave:()=>{if(cmpHover){cmpHover=null;plotCompareLines(vis)}}
    },
      cb,
      el('span',{class:'cmp-dot',style:{background:colorOf(a.symbol)}}),
      el('span',{},a.name)
    );
  }));

  plotCompareLines(vis);
}

function renderAssetsTable(){
  const val={
    name:a=>a.name,
    price:a=>a.day_pct,
    trend:a=>a.ret5,
    posts:a=>agg('posts',a.symbol).n,
    mood:a=>agg('posts',a.symbol).mood,
    news:a=>agg('news',a.symbol).mood,
    votes:a=>a.bullish_share,
    pred:a=>a[S.h+'_move_pct']
  };
  const[k,dir]=S.sort,g=val[k]||val.posts,h=S.h;
  const list=[...assets()].sort((a,b)=>{
    const x=g(a),y=g(b);
    if(x==null||y==null)return(x==null)-(y==null);
    return(typeof x==='string'?x.localeCompare(y):x-y)*dir;
  });

  fill('assets',table(
    [['Stock','','name'],['Price','n','price'],['Market direction','','trend'],['Posts','n','posts'],['Forum mood','','mood'],['News mood','','news'],['Reader votes','n','votes'],['Support','n'],['Resistance','n'],['Predicted '+hz(h),'n','pred'],'Position'],
    list.map(a=>{
      const p=agg('posts',a.symbol),n=agg('news',a.symbol);
      const pmCls=p.mood>D.edge?'up':p.mood<-D.edge?'down':'';
      const nmCls=n.mood>D.edge?'up':n.mood<-D.edge?'down':'';
      return el('tr',{class:'go',tabindex:0,onclick:()=>open(a.symbol),onkeydown:e=>{if(e.key==='Enter')open(a.symbol)}},
        td(el('div',{class:'cell-stk'},logo(a.symbol,28),el('div',{},el('b',{},a.name),el('small',{},a.code+' · '+a.local)))),
        td(money(a.price,a.symbol),'n',pct(a.day_pct,1)+' on the day',a.day_pct>0?'up':a.day_pct<0?'down':''),
        td(el('span',{class:{Up:'up',Down:'down'}[a.trend]},{Up:'▲ Up',Down:'▼ Down',Mixed:'◆ Mixed'}[a.trend]),'',pct(a.ret5,1)+' in 5 sessions'),
        td(num(p.n),'n'),
        p.n?td(el('span',{class:pmCls},word(p.mood)),'',sign(p.mood)):td('No posts','none'),
        n.n?td(el('span',{class:nmCls},word(n.mood)),'',sign(n.mood)+', '+n.n+' articles'):td('No articles','none'),
        a.bullish_share==null?td('–','n none'):td((a.bullish_share*100).toFixed(0)+'% bullish','n',num(a.votes)+' votes'),
        td(money(a.support,a.symbol),'n'),
        td(money(a.resistance,a.symbol),'n'),
        td(money(a[h+'_predicted'],a.symbol)+' ('+pct(a[h+'_move_pct'])+')','n',money(a[h+'_low'],a.symbol)+' to '+money(a[h+'_high'],a.symbol)),
        td(a[h+'_position'])
      );
    })
  ));
}

function overview(){
  renderCards();
  renderMentionsMap();
  renderSessionPanel();
  renderRace();
  renderDistChart();
  renderCompare();
  renderAssetsTable();
}

;
'use strict';

function series(kind,sym){
  const f=FROM(),m=new Map();
  for(const r of D.mood){
    if(r[0]===kind&&r[1]===sym&&r[2]>f){
      const k=S.step==='day'?r[2].slice(0,10)+' 12:00':r[2],x=m.get(k)||[0,0];
      x[0]+=r[3];x[1]+=r[4];m.set(k,x);
    }
  }
  return[...m].sort((a,b)=>a[0]<b[0]?-1:1);
}

function stock(){
  const a=A[S.stock],p=D.prices[S.stock],c=a.currency,s=a.symbol,zone=D.exchanges[a.exchange].zone,h=S.h;
  const pink=css('--graph')||'#FF4D6D',mint=css('--accent')||'#55FFCC',slate=css('--slate')||'#5B6478';

  // Quick 10-stock pill switcher strip
  fill('stockStrip',D.assets.map(item=>el('button',{
    type:'button',
    class:'strip-pill',
    role:'listitem',
    'aria-current':item.symbol===s?'true':null,
    onclick:()=>set('stock',item.symbol)
  },logo(item.symbol,20),el('span',{},item.name))));

  // Header panel
  $('stockHeroLogo').replaceChildren(logo(s,52));
  $('stockTitle').textContent=a.name;
  $('stockCodeLocal').textContent=`${a.code} · ${a.local} · ${exName(a.exchange)}`;
  const om=overallMood(s);
  const mc=$('stockMoodChip');
  if(om.mood==null){
    mc.className='chip flat';
    mc.textContent='No mood data';
  }else{
    mc.className='chip '+(om.mood>D.edge?'up':om.mood<-D.edge?'down':'flat');
    mc.textContent=`${word(om.mood)} ${sign(om.mood)} (${om.src})`;
  }
  $('stockPrice').textContent=money(a.price,s);
  $('stockCurrency').textContent=c;
  const dc=$('stockDayChip');
  dc.className='chip '+(a.day_pct>0?'up':a.day_pct<0?'down':'flat');
  dc.textContent=(a.day_pct>0?'▲ ':a.day_pct<0?'▼ ':'')+pct(a.day_pct,1)+' today';
  $('stockAsOf').textContent=`As of ${a.as_of} ${zone} · 5-session move ${pct(a.ret5,1)}`;

  // AAStocks reader votes gauge bar (Hong Kong stocks)
  const vb=$('stockVotesBar');
  if(a.bullish_share!=null&&a.votes){
    const bullPct=Math.round(a.bullish_share*100);
    const bearPct=100-bullPct;
    vb.hidden=false;
    vb.replaceChildren(
      el('span',{class:'votes-bar-meta'},el('strong',{},'AAStocks reader votes'),' · ',num(a.votes),' total'),
      el('div',{class:'votes-bar-track',title:`${bullPct}% bullish / ${bearPct}% bearish`},
        el('div',{class:'votes-bar-fill',style:{width:bullPct+'%'}})
      ),
      el('span',{class:'votes-bar-meta'},
        el('span',{class:'up'},bullPct+'% bullish'),
        ' · ',
        el('span',{class:'down'},bearPct+'% bearish')
      )
    );
  }else{
    vb.hidden=true;
    vb.replaceChildren();
  }

  const move=a[h+'_move_pct'];
  const moveCls=move>0?'up':move<0?'down':'';
  const metricChip=(k,v,sub,vCls='')=>el('div',{class:'metric-chip'},
    el('span',{class:'metric-chip-k'},k),
    el('span',{class:'metric-chip-v '+vCls},v),
    sub?el('span',{class:'metric-chip-s'},sub):null
  );
  fill('stockMetrics',
    metricChip('Predicted '+hz(h),money(a[h+'_predicted'],s)+' ('+pct(move)+')',`Range ${money(a[h+'_low'],s)} to ${money(a[h+'_high'],s)}`,moveCls),
    metricChip('Support',money(a.support,s),a.support==null?'None in 6 months':'6-month floor'),
    metricChip('Resistance',money(a.resistance,s),a.resistance==null?'None in 6 months':'6-month ceiling'),
    metricChip('Position',a[h+'_position'],'Target '+a[h+'_target_utc']+' '+zone)
  );

  // Price history + forecast chart (template 2 style)
  $('stockNote').textContent=`${c} close prices. Target ${a[h+'_target_utc']} ${zone}: ${money(a[h+'_predicted'],s)} (${money(a[h+'_low'],s)} to ${money(a[h+'_high'],s)}).`;
  const hourly=S.range==='10d',n={'10d':70,'1m':22,'3m':64,'6m':126,'1y':246,'2y':9999}[S.range];
  const x=(hourly?p.hour:p.day).slice(-n),y=(hourly?p.hour_close:p.close).slice(-n),f=krw(s)?',.0f':',.2f';
  const tr=[...glowLine({x,y,name:'Price',hovertemplate:`<b>%{y:${f}} ${c}</b><extra></extra>`},pink)],shapes=[],ann=[];
  if($('showPred').checked){
    const t=cap(hz(h)),v=a[h+'_predicted'];
    tr.push({
      x:[t],y:[v],mode:'markers',name:'Prediction & range',
      marker:{color:mint,size:10,line:{color:'#0B0F19',width:1.5}},
      error_y:{type:'data',symmetric:false,array:[a[h+'_high']-v],arrayminus:[v-a[h+'_low']],color:mint,thickness:2,width:6},
      hovertemplate:`<b>${money(v,s)} ${c}</b><br>Predicted, ${hz(h)}<extra></extra>`
    });
  }
  if($('showLevels').checked){
    for(const[k,l]of[['support','Support'],['resistance','Resistance']]){
      if(a[k]!=null){
        shapes.push({type:'line',xref:'paper',x0:0,x1:1,y0:a[k],y1:a[k],line:{color:slate,width:1.5,dash:'6px,4px'}});
        ann.push({xref:'paper',x:1.008,y:a[k],xanchor:'left',align:'left',showarrow:false,text:l+'<br>'+money(a[k],s),font:{color:css('--ink'),size:11.5}});
      }
    }
    if(ann.length===2&&(a.resistance-a.support)/(Math.max(...y,a.resistance)-Math.min(...y,a.support))<.12){
      ann[0].yanchor='top';ann[1].yanchor='bottom';
    }
  }
  const gap=Math.ceil(x.length/($('price').clientWidth<560?2:7)),ticks=x.filter((_,i)=>i%gap===0);
  size('price',420);
  plot('price',tr,base({
    margin:{l:74,r:100,t:32,b:40},
    showlegend:tr.length>2,
    hovermode:'x unified',
    shapes,annotations:ann,
    xaxis:{
      type:'category',
      range:[-.5,x.length+(tr.length>2?Math.max(1,x.length*.03):0)],
      showgrid:false,tickangle:0,tickvals:ticks,
      ticktext:ticks.map(t=>n>200?new Date(t+'T00:00Z').toLocaleDateString('en-GB',{month:'short',year:'numeric',timeZone:'UTC'}):dayName(t))
    },
    yaxis:{zeroline:false,tickformat:krw(s)?',.0f':',~f'}
  }));

  // Price by session dot chart for this stock
  plotSessionDots('stockSession',s,270);

  // Mood over time & Posts/articles over time
  const P=series('posts',s),N=series('news',s),src=P.length?P:N,byDay=S.step==='day',when=byDay?'%d %b':'%d %b, %H:%M',w=byDay?864e5*.6:36e5*.8;
  const xa=+S.days===1&&!byDay
    ?{type:'date',showgrid:false,tickformat:'%H:%M<br>%d %b',nticks:6}
    :{type:'date',showgrid:false,tickformat:'%d %b',dtick:+S.days>3?1728e5:864e5};
  $('moodNote').textContent=(P.length?'Average score of forum posts, ':'No forum posts in this period — showing news articles, ')+PERIOD[S.days]+'. Above zero is bullish.';
  if(!src.length){
    empty('moodTime','No posts or articles in this period.');
    empty('countTime','No posts or articles in this period.');
  }else{
    size('moodTime',270);size('countTime',260);
    if(byDay){
      plot('moodTime',[{
        type:'bar',x:src.map(r=>r[0]),y:src.map(r=>r[1][1]/(r[1][0]+5)),customdata:src.map(r=>r[1][0]),width:w,
        marker:{color:src.map(r=>r[1][1]<0?pink:mint),cornerradius:5},
        hovertemplate:`<b>%{y:+.2f}</b><br>%{x|${when}}<br>%{customdata:,} items<extra></extra>`
      }],base({margin:{l:52,r:12,t:10,b:34},xaxis:xa,yaxis:{tickformat:'+.2f',zeroline:true}}));
    }else{
      plot('moodTime',glowLine({
        x:src.map(r=>r[0]),y:src.map(r=>r[1][1]/(r[1][0]+5)),customdata:src.map(r=>r[1][0]),name:'Mood',
        hovertemplate:`<b>%{y:+.2f}</b> (%{customdata:,} items)<extra></extra>`
      },pink),base({margin:{l:52,r:12,t:10,b:34},hovermode:'x unified',xaxis:xa,yaxis:{tickformat:'+.2f',zeroline:true}}));
    }
    plot('countTime',[['Forum posts',P,pink],['News articles',N,mint]].filter(q=>q[1].length).map(([name,q,col])=>({
      type:'bar',name,x:q.map(r=>r[0]),y:q.map(r=>r[1][0]),
      marker:{color:col,cornerradius:4},
      hovertemplate:`<b>%{y:,}</b> ${name.toLowerCase()}<br>%{x|${when}}<extra></extra>`
    })),base({showlegend:true,barmode:'group',bargap:.3,margin:{l:52,r:12,t:30,b:34},xaxis:xa,yaxis:{rangemode:'tozero'}}));
  }
  fill('stockNews',newsTable(D.news.filter(r=>r.s===s&&r.at>FROM()),false));
}

;
'use strict';

const SIGNALS={2:'Mood of news, last 3 days',0:'Mood of posts, last 24 hours',1:'Post volume against usual'};

function mood(){
  const list=assets(),syms=new Set(list.map(a=>a.symbol)),f=FROM();
  const hits=D.mood.filter(r=>r[0]===S.heatKind&&syms.has(r[1])&&r[2]>f);
  const days=[...new Set(hits.map(r=>r[2].slice(0,10)))].sort(),cell={};
  for(const r of hits){const k=r[1]+r[2].slice(0,10),c=cell[k]||(cell[k]=[0,0]);c[0]+=r[3];c[1]+=r[4]}
  const isM=S.heatWhat==='mood',z=list.map(a=>days.map(d=>{const c=cell[a.symbol+d];return c?isM?c[1]/(c[0]+5):c[0]:null})),flat=z.flat().filter(v=>v!=null),m=Math.max(.1,...flat.map(Math.abs));
  const pink=css('--graph')||'#FF4D6D',mint=css('--accent')||'#55FFCC';
  $('heatTitle').textContent=(S.heatKind==='posts'?'Forum ':'News ')+(isM?'mood':S.heatKind==='posts'?'posts':'articles')+' by stock and day';

  const activeStocks=new Set(hits.map(r=>r[1])).size;
  const hn=$('heatNote');
  if(S.ex==='HKEX'&&S.heatKind==='posts'&&activeStocks>0&&activeStocks<list.length){
    hn.replaceChildren(
      'Hong Kong has LIHKG forum posts for HSBC only. ',
      el('button',{type:'button',class:'inline-action',onclick:()=>set('heatKind','news')},'Switch to News (all 5 HK stocks)')
    );
  }else{
    hn.textContent='Choose a cell to open that stock. Blank cells have no items.';
  }

  if(!flat.length){
    const box=$('heat');
    purgePlot(box);
    box.dataset.empty=1;
    box.style.height='auto';
    box.replaceChildren(el('p',{class:'sub',style:{padding:'16px 4px'}},
      'No items for this choice in this window. ',
      S.heatKind==='posts'?el('button',{type:'button',class:'inline-action',onclick:()=>set('heatKind','news')},'Switch to News'):null
    ));
  }else{
    size('heat',Math.max(240,60+list.length*42));
    plot('heat',[{
      type:'heatmap',x:days,y:list.map(a=>a.name),
      z:z.map(r=>r.map(v=>v==null||isM?v:Math.log10(v+1))),
      xgap:3,ygap:3,
      text:z.map(r=>r.map(v=>v==null?'':isM?sign(v):num(v))),
      customdata:list.map(a=>days.map(()=>a.symbol)),
      texttemplate:'%{text}',textfont:{color:css('--ink'),size:12},hoverongaps:false,
      hovertemplate:'<b>%{text}</b><br>%{y}, %{x}<extra></extra>',showscale:false,
      ...(isM?{zmin:-m*1.4,zmax:m*1.4,colorscale:[[0,pink],[.5,'#1B2233'],[1,mint]]}:{zmin:0,colorscale:[[0,'#161D2E'],[1,pink]]})
    }],base({
      margin:{l:150,r:10,t:8,b:34},
      xaxis:{type:'category',tickvals:days,ticktext:days.map(d=>dayName(d)),showgrid:false,showspikes:false},
      yaxis:{autorange:'reversed',showgrid:false,tickfont:{color:css('--ink')}}
    }),e=>open(e.points[0].customdata));
  }

  const i=+S.signal,key=['sent_24h','mentions_rel','news_72h'][i],pts=D.links.filter(r=>r[0]===S.h&&inEx(r[1])&&r[4+i]!=null),r=D.ranks.filter(r=>r.horizon===S.h&&r.feature===key&&inEx(r.exchange));
  $('linkNote').textContent=`Each dot is one stock at one moment: the signal then, and the price move over the ${hz(S.h)}. If the signal worked, dots would rise from left to right.`;
  if(!pts.length){
    const box=$('scatter');
    purgePlot(box);
    box.dataset.empty=1;
    box.style.height='auto';
    box.replaceChildren(el('p',{class:'sub',style:{padding:'16px 4px'}},
      'Hong Kong has too few forum posts for this signal. ',
      el('button',{type:'button',class:'inline-action',onclick:()=>set('signal','2')},'Switch to News mood (3 days)')
    ));
    fill('linkTable');
  }else{
    size('scatter',420);
    plot('scatter',EX().map(x=>{
      const q=pts.filter(p=>p[1]===x);
      return{
        x:q.map(p=>p[4+i]),y:q.map(p=>p[7]),
        customdata:q.map(p=>[esc(A[p[2]].name),p[3]]),
        name:exName(x),mode:'markers',
        marker:{color:EX_COLOR[x],size:8,opacity:.8,line:{color:'#0B0F19',width:1}},
        hovertemplate:'<b>%{y:+.2f}%</b> price move<br>Signal %{x:+.2f}<br>%{customdata[0]}, %{customdata[1]}<extra></extra>'
      };
    }).filter(t=>t.x.length),base({
      showlegend:true,hovermode:'closest',margin:{l:64,r:20,t:34,b:48},
      xaxis:{title:{text:SIGNALS[S.signal]},zeroline:true,zerolinecolor:'rgba(255,255,255,.15)'},
      yaxis:{title:{text:'Price move, %'},zeroline:true,zerolinecolor:'rgba(255,255,255,.15)'}
    }));
    fill('linkTable',table(['Exchange',['Rows','n'],['Link (−1 to +1)','n'],'Reading'],r.map(q=>el('tr',{},
      td(exName(q.exchange)),td(num(q.n),'n','at '+q.n_cutoffs+' times'),
      td(sign(q.link),'n',band(q.link_lo,q.link_hi,sign)),
      td(q.link_lo==null?'Too few different times to judge':q.link_lo>0||q.link_hi<0?'A link is visible':'No visible link')
    ))));
  }
}

;
'use strict';

let shown=[];

function newsTable(rows,withStock=true){
  if(!rows.length)return el('p',{class:'sub'},'No articles match.');
  return table(
    [withStock?'Stock':null,'Headline','Date',['Mood','n']].filter(Boolean),
    rows.map(r=>el('tr',{},
      withStock?td(el('div',{class:'cell-stk'},logo(r.s,24),el('span',{},A[r.s].name)),'w'):null,
      td(r.url?el('a',{href:r.url,target:'_blank',rel:'noopener noreferrer'},r.title):r.title,'wide',r.site),
      td(r.timed?r.at:r.at.slice(0,10),'w'),
      td(el('span',{class:r.score>D.edge?'up':r.score<-D.edge?'down':'none'},word(r.score)),'n',sign(r.score))
    ))
  );
}

function news(){
  const q=$('q').value.trim().toLowerCase(),f=FROM(),st=$('newsStock').value,m=$('newsMood').value;

  // Instant single-letter stock matches pill strip when typing in News search
  const qh=$('newsQuickHits');
  if(qh){
    if(q){
      const matched=assets().filter(a=>{
        const name=a.name.toLowerCase(),code=a.code.toLowerCase(),local=(a.local||'').toLowerCase(),sym=a.symbol.toLowerCase();
        return name.startsWith(q)||code.startsWith(q)||local.startsWith(q)||name.split(/\s+/).some(w=>w.startsWith(q))||`${name} ${code} ${local} ${sym}`.includes(q);
      }).sort((x,y)=>{
        const xs=x.name.toLowerCase().startsWith(q)||x.code.toLowerCase().startsWith(q)?0:1;
        const ys=y.name.toLowerCase().startsWith(q)||y.code.toLowerCase().startsWith(q)?0:1;
        return xs-ys||x.name.localeCompare(y.name);
      });
      if(matched.length){
        qh.hidden=false;
        qh.replaceChildren(
          el('span',{class:'news-quick-label'},'Matching stocks:'),
          ...matched.map(a=>el('button',{
            type:'button',
            class:'strip-pill',
            'aria-current':st===a.symbol?'true':null,
            onclick:()=>{
              $('newsStock').value=st===a.symbol?'':a.symbol;
              if(typeof syncSelect==='function')syncSelect('newsStock');
              news();
            }
          },logo(a.symbol,18),el('span',{},a.name)))
        );
      }else{
        qh.hidden=true;
        qh.replaceChildren();
      }
    }else{
      qh.hidden=true;
      qh.replaceChildren();
    }
  }

  const baseRows=D.news.filter(r=>{
    const a=A[r.s];
    if(!inEx(a.exchange)||r.at<=f)return false;
    if(st&&r.s!==st)return false;
    if(!q)return true;
    return`${r.title} ${r.site} ${a.name} ${a.code} ${a.local} ${r.s}`.toLowerCase().includes(q);
  });

  const bullN=baseRows.filter(r=>word(r.score)==='Bullish').length;
  const neutN=baseRows.filter(r=>word(r.score)==='Neutral').length;
  const bearN=baseRows.filter(r=>word(r.score)==='Bearish').length;
  const total=baseRows.length;

  const kpi=(label,val,moodVal,valCls,sub)=>el('button',{
    type:'button',
    class:'kpi-card',
    'aria-pressed':String(m===moodVal),
    onclick:()=>{
      $('newsMood').value=m===moodVal?'':moodVal;
      if(typeof syncSelect==='function')syncSelect('newsMood');
      news();
    }
  },
    el('span',{class:'kpi-card-label'},label),
    el('span',{class:'kpi-card-val '+valCls},num(val)),
    el('span',{class:'kpi-card-sub'},sub)
  );
  fill('newsKpis',
    kpi('All matching',total,'','',PERIOD[S.days]),
    kpi('Bullish',bullN,'Bullish','up',total?Math.round(bullN/total*100)+'% of matching':'–'),
    kpi('Neutral',neutN,'Neutral','none',total?Math.round(neutN/total*100)+'% of matching':'–'),
    kpi('Bearish',bearN,'Bearish','down',total?Math.round(bearN/total*100)+'% of matching':'–')
  );

  shown=m?baseRows.filter(r=>word(r.score)===m):baseRows;
  $('newsCount').textContent=`${shown.length} of ${D.news.length} articles. Search matches stock name, code, headline, or site.`;
  fill('newsTable',newsTable(shown));
}

;
'use strict';

const MODEL={no:['No change','#5B6478'],price_only:['Price only','#55FFCC'],price_sentiment:['Price + sentiment','#FF4D6D']};
const RUN={'2026-12-16_finbert-nli':'First baseline','2026-12-16_audit-fixes':'After the audit fixes','2026-12-16_dated-news':'After dropping news with false dates','2026-12-16_forum-engine':'With the candidate Korean engine'};

function tests(){
  const run=D.baselines.find(b=>b.name===S.run),rows=(run?run.rows:D.window).filter(r=>r.horizon===S.h&&inEx(r.exchange));
  const ps=rows.filter(r=>r.model==='price_sentiment'),judged=ps.filter(r=>r.gain_lo!=null),better=judged.filter(r=>r.gain_lo>0);
  fill('testLead',
    el('p',{},el('strong',{},!judged.length?`There is not enough data to judge the ${hz(S.h)} test.`:better.length?'Sentiment improved these predictions: '+better.map(r=>exName(r.exchange)).join(', ')+'.':`No evidence that sentiment improves ${hz(S.h)} predictions.`)),
    el('p',{class:'sub'},!judged.length?ps.map(r=>`${exName(r.exchange)} has ${r.n} test predictions at ${r.n_cutoffs} different times`).join('; ')+'. At least 30 at 8 times are needed.':better.length?'The tests are short, so confirm this on more days before relying on it.':'The range for the change after adding sentiment includes or falls below zero.')
  );
  $('missTitle').textContent=`Average miss, ${hz(S.h)}`;
  if(!rows.length){empty('miss','No test rows.');fill('missTable')}
  else{
    const xs=EX().filter(x=>rows.some(r=>r.exchange===x));
    const get=(x,m)=>{const r=rows.find(r=>r.exchange===x&&r.model===(m==='no'?'price_only':m));return m==='no'?r.mae_no_change:r.mae};
    size('miss',90+xs.length*88);
    plot('miss',Object.entries(MODEL).map(([m,[name,c]])=>({
      type:'bar',orientation:'h',name,y:xs.map(exName),x:xs.map(x=>get(x,m)),
      text:xs.map(x=>get(x,m).toFixed(3)+'%'),textposition:'outside',cliponaxis:false,
      textfont:{color:css('--ink')},marker:{color:c,cornerradius:5},
      hovertemplate:'<b>%{x:.3f}%</b><br>'+name+', %{y}<extra></extra>'
    })),base({
      showlegend:true,barmode:'group',bargap:.3,margin:{l:92,r:68,t:34,b:30},
      xaxis:{ticksuffix:'%',rangemode:'tozero',showgrid:true,gridcolor:'rgba(255,255,255,.05)',showspikes:false},
      yaxis:{autorange:'reversed',showgrid:false,tickfont:{color:css('--ink')}}
    }));
    const p1=v=>pct(v*100,1);
    fill('missTable',table(['Exchange','Model',['Predictions','n'],['Average miss','n'],['No-change miss','n'],['Skill against no change','n'],['Gain from sentiment','n'],'Result'],rows.map(r=>el('tr',{},
      td(exName(r.exchange)),td(MODEL[r.model][0]),td(num(r.n),'n','at '+r.n_cutoffs+' times'),
      td(r.mae.toFixed(3)+'%','n'),td(r.mae_no_change.toFixed(3)+'%','n'),
      td(p1(r.skill),'n',band(r.skill_lo,r.skill_hi,p1)),
      td(r.gain==null||r.model==='price_only'?'–':p1(r.gain),'n',r.model==='price_only'?null:band(r.gain_lo,r.gain_hi,p1)),
      td(cap(r.verdict))
    ))));
  }
  const j=S.who==='a'?6:7,pts=D.preds.filter(r=>r[0]===S.h&&inEx(r[1])&&r[j]!=null);
  if(!pts.length)empty('dots','No test predictions.');
  else{
    size('dots',340);
    const m=Math.max(...pts.map(r=>Math.max(Math.abs(r[j]),Math.abs(r[8]))))*1.08;
    plot('dots',EX().map(x=>{
      const q=pts.filter(r=>r[1]===x);
      return{
        x:q.map(r=>r[j]),y:q.map(r=>r[8]),name:exName(x),mode:'markers',
        customdata:q.map(r=>[esc(A[r[2]].name),r[3]]),
        marker:{color:EX_COLOR[x],size:8,opacity:.8,line:{color:'#0B0F19',width:1}},
        hovertemplate:'<b>%{y:+.2f}%</b> real move<br>%{x:+.2f}% predicted<br>%{customdata[0]}, %{customdata[1]}<extra></extra>'
      };
    }).filter(t=>t.x.length),base({
      showlegend:true,hovermode:'closest',margin:{l:60,r:16,t:34,b:48},
      shapes:[{type:'line',x0:-m,x1:m,y0:-m,y1:m,line:{color:'rgba(255,255,255,.22)',width:1.5,dash:'4px,4px'},layer:'below'}],
      xaxis:{range:[-m,m],title:{text:'Predicted move, %'}},
      yaxis:{range:[-m,m],title:{text:'Real move, %'}}
    }));
  }
  const sen=D.findings.sensitivity||[];
  if(!sen.length)empty('sense','Not measured yet.');
  else{
    size('sense',340);
    plot('sense',EX().flatMap(x=>glowLine({
      x:sen.map(r=>r.link),y:sen.map(r=>r[x]*100),name:exName(x),
      hovertemplate:'<b>%{y:.0f}%</b> '+exName(x)+'<extra></extra>'
    },EX_COLOR[x])),base({
      showlegend:true,hovermode:'x unified',margin:{l:64,r:16,t:34,b:48},
      xaxis:{title:{text:'Strength of the planted link (0 to 1)'},tickvals:sen.map(r=>r.link)},
      yaxis:{range:[0,105],ticksuffix:'%',title:{text:'Trials where it was noticed'}}
    }));
  }
  fill('longTable',table(['Exchange',['Predictions','n'],['Average miss','n'],['No-change miss','n'],['Direction right','n'],'Result'],
    D.long.filter(r=>r.horizon===S.h&&r.exchange!=='All'&&inEx(r.exchange)).map(r=>el('tr',{},
      td(exName(r.exchange)),td(num(r.n),'n'),td(r.mae.toFixed(3)+'%','n'),td(r.mae_no_change.toFixed(3)+'%','n'),
      td((r.accuracy*100).toFixed(0)+'%','n'),td(cap(r.verdict))
    ))));
  const fw=D.forward.filter(r=>r.horizon===S.h&&inEx(A[r.symbol].exchange)),due=assets()[0];
  fill('forward',fw.length?table(['Stock',['Predicted','n'],['Real price','n'],['Miss','n'],['No-change miss','n'],'Inside range'],
    fw.map(r=>el('tr',{},td(A[r.symbol].name),td(money(r.predicted,r.symbol),'n'),td(money(r.actual,r.symbol),'n'),
      td(r.err_pct.toFixed(2)+'%','n'),td(r.no_change_err_pct.toFixed(2)+'%','n'),td(r.in_range?'Yes':'No'))))
    :el('p',{class:'sub'},`No logged ${hz(S.h)} prediction had reached its target time when this page was built. The next one for ${exName(due.exchange)} is due ${due[S.h+'_target_utc']} ${D.exchanges[due.exchange].zone}.`));
}

;
'use strict';

const GROUP={labels:'Sentiment label quality',leakage:'Historical data leakage',testing:'Insufficient testing period',sources:'Data source quality'};
const TAG={fixed:['Fixed','ok'],passed:['Passed','ok'],open:['Open','bad'],ok:['OK','ok'],warn:['Limit','warn'],fail:['Problem','bad']};
const tag=s=>el('span',{class:'tag '+TAG[s][1]},TAG[s][0]);

function audit(){
  const F=D.findings.findings||[],g=$('aGroup').value,s=$('aStatus').value;
  const list=F.filter(f=>(!g||f.group===g)&&(!s||f.status===s)),c=k=>F.filter(f=>f.status===k).length;
  $('auditNote').textContent=`Audit of ${D.findings.date}: ${F.length} findings. ${c('fixed')} fixed, ${c('passed')} passed, ${c('open')} still open. Choose one to read more.`;
  fill('findings',Object.keys(GROUP).filter(k=>list.some(f=>f.group===k)).map(k=>el('div',{style:{marginBottom:'18px'}},
    el('h3',{},GROUP[k]),
    list.filter(f=>f.group===k).map(f=>el('details',{open:list.length<7},
      el('summary',{},el('b',{},f.title),el('span',{class:'sub'},cap(f.severity)+' importance'),tag(f.status)),
      el('p',{},f.found),
      f.example?el('p',{class:'sub'},'Example: '+f.example):null,
      el('p',{},(f.status==='open'?'Next: ':f.status==='fixed'?'Fix: ':'')+f.action)
    ))
  )),list.length?null:el('p',{class:'sub'},'No findings match.'));
  fill('checks',D.audit.length?table(['Category','Check',['Result','n'],'Status'],
    D.audit.filter(r=>!g||r.group===g).map(r=>el('tr',{},td(GROUP[r.group]),td(r.check),td(r.result,'n'),el('td',{},tag(r.status)))))
    :el('p',{class:'sub'},'Not run yet.'));
  fill('sources',table(['Exchange','Source',['Items, 10 days','n'],'Status'],
    D.sources.filter(r=>inEx(r.exchange)).map(r=>el('tr',{},td(exName(r.exchange)),td(r.source),td(num(r.items),'n'),td(r.note)))));
}

;
'use strict';

const EM={accuracy:'Agreement with the labels',macro_f1:'Balanced score (macro F1, 0 to 1)',recall_bearish:'Bearish posts found',recall_neutral:'Neutral posts found',recall_bullish:'Bullish posts found'};

function korean(){
  const tot=D.labels.reduce((a,l)=>[a[0]+l.checked,a[1]+l.total],[0,0]);
  const E=D.engines.filter(e=>e.split===S.split).sort((a,b)=>a[S.engMetric]-b[S.engMetric]);
  const T=D.engines.filter(e=>e.split==='test'),now=T.find(e=>e.engine===D.engine.ko),neu=T.find(e=>e.engine==='forum'),P=v=>(v*100).toFixed(0)+'%';
  const pink=css('--graph')||'#FF4D6D',mint=css('--accent')||'#55FFCC',slate=css('--slate')||'#5B6478';

  fill('steps',
    el('li',{},el('b',{},'Improve the existing models: '),neu&&now?`${ENG[D.engine.ko]} stays in use, and ${ENG.forum} is the benchmark. The benchmark agrees with ${P(neu.accuracy)} of the test labels, against ${P(now.accuracy)} for ${ENG[D.engine.ko]}. Always answering "bearish" agrees with ${P(neu.always_bearish)}.${D.baselines.some(b=>b.name==='2026-12-16_forum-engine')?' The benchmark did not make the Korean price predictions measurably better: see "Results" under Model tests.':''}`:'not measured yet.'),
    el('li',{},el('b',{},'Check labels by hand: '),`${num(tot[0])} of ${num(tot[1])} posts checked. There is no Korean reviewer at the moment, so work continues with measures that need no labels, shown below. The checking page stays ready.`),
    el('li',{},el('b',{},'Fine-tune a pre-trained Korean model: '),'KF-DeBERTa is the chosen starting model. Training stays locked until a person has checked 500 training, 100 development and 200 test posts. It never learns from AI-drafted labels.')
  );
  $('engTitle').textContent=EM[S.engMetric]+' on Naver forum posts';
  $('engNote').textContent=(E[0]?E[0].n+' posts, ':'')+(S.split==='test'?'used once to confirm the choice. ':'used to choose between engines. ')+'The labels are AI drafts that no person has checked, so this shows agreement with an AI, not proven accuracy.';

  if(!E.length)empty('engines','Not measured yet.');
  else{
    size('engines',290);
    const v=E.map(e=>e[S.engMetric]*100),f1=S.engMetric==='macro_f1',ab=S.engMetric==='accuracy'?E[0].always_bearish*100:null;
    const narrow=$('engines').clientWidth<460;
    plot('engines',[{
      type:'bar',orientation:'h',y:E.map(e=>ENG[e.engine]+(e.engine===D.engine.ko?' (in use)':'')),x:v,width:.6,
      text:E.map((e,i)=>f1?e.macro_f1.toFixed(2):v[i].toFixed(0)+'%'),textposition:'outside',cliponaxis:false,
      textfont:{color:css('--ink')},marker:{color:E.map(e=>e.engine===S.engPick?pink:slate),cornerradius:5},
      customdata:E.map(e=>e.engine),
      hovertemplate:E.map((e,i)=>`<b>${f1?e.macro_f1.toFixed(2)+'</b> ('+e.f1_lo.toFixed(2)+' to '+e.f1_hi.toFixed(2)+')':v[i].toFixed(0)+'%</b>'}<br>${ENG[e.engine]}<extra></extra>`)
    }],base({
      margin:{l:narrow?124:170,r:narrow?44:56,t:28,b:30},
      xaxis:{range:[0,100],tickvals:narrow?[0,50,100]:[0,25,50,75,100],ticktext:narrow?(f1?['0','0.5','1']:['0%','50%','100%']):(f1?['0','0.25','0.5','0.75','1']:['0%','25%','50%','75%','100%']),showgrid:true,gridcolor:'rgba(255,255,255,.05)',showspikes:false},
      yaxis:{showgrid:false,tickfont:{color:css('--ink'),size:narrow?10.5:11.5}},
      shapes:ab==null?[]:[{type:'line',x0:ab,x1:ab,yref:'paper',y0:0,y1:1,line:{color:mint,width:1.5,dash:'6px,4px'}}],
      annotations:ab==null?[]:[{x:ab,yref:'paper',y:1,yanchor:'bottom',showarrow:false,text:'Always "bearish": '+ab.toFixed(0)+'%',font:{color:mint,size:narrow?10.5:11.5}}]
    }),e=>set('engPick',e.points[0].customdata));
  }

  const e=E.find(x=>x.engine===S.engPick)||E[E.length-1];
  if(!e)empty('matrix','Not measured yet.');
  else{
    size('matrix',290);
    const m=JSON.parse(e.matrix),n=['Bearish','Neutral','Bullish'],sh=m.map(r=>{const t=r.reduce((a,b)=>a+b,0)||1;return r.map(v=>v/t)});
    plot('matrix',[{
      type:'heatmap',x:n,y:n,z:sh,zmin:0,zmax:1,xgap:4,ygap:4,showscale:false,
      colorscale:[[0,'#161D2E'],[1,pink]],
      text:m.map((r,i)=>r.map((v,j)=>`${v} (${(sh[i][j]*100).toFixed(0)}%)`)),
      texttemplate:'%{text}',textfont:{color:css('--ink')},
      hovertemplate:'Label %{y}, answer %{x}<br><b>%{text}</b><extra></extra>'
    }],base({margin:{l:84,r:10,t:50,b:10},xaxis:{side:'top',showgrid:false,showspikes:false,title:{text:"Engine's answer"}},yaxis:{autorange:'reversed',showgrid:false,title:{text:'Label'}}}));
  }

  $('pilotNote').textContent=D.pilot.length?`KF-DeBERTa is the chosen starting model. This one trial learned from ${D.pilot[0].n} AI-drafted labels and was scored against them too.`:'';
  const nm={'kf-deberta':['KF-DeBERTa','KakaoBank, finance text, MIT licence'],'kr-finbert':['KR-FinBERT','Seoul National University, finance news, no licence stated'],kcelectra:['KcELECTRA','Trained on Korean news comments, MIT licence']};
  fill('pilot',D.pilot.length?table(['Starting model',['Balanced score','n'],['Agreement','n']],[...D.pilot].sort((a,b)=>b.macro_f1-a.macro_f1).map(p=>el('tr',{},
    td((nm[p.base]||[p.base])[0],'wide',(nm[p.base]||[])[1]),td(p.macro_f1.toFixed(2),'n',band(p.f1_lo,p.f1_hi,v=>v.toFixed(2))),td(P(p.accuracy),'n')
  ))):el('p',{class:'sub'},'The trial run has not been done yet.'));

  const K=D.korean;$('unsure').hidden=!K;$('identity').closest('.panel').hidden=!K;if(!K)return;
  const sp=Object.fromEntries(K.speed.map(r=>[r.engine,r])),role={[D.engine.ko]:'In use',forum:'Benchmark'},perDay=K.n/10;
  $('idNote').textContent='Agreement is with the '+(T[0]?T[0].n:'')+' test labels.'+(K.speed[0]?` Speed was measured on this computer (${K.speed[0].device}). A day brings about ${num(Math.round(perDay/100)*100)} Korean posts, so every engine here is fast enough.`:'');
  fill('identity',table(['Engine','Made from',['Agreement','n'],['Balanced score','n'],['Posts a second','n'],['GPU memory','n']],
    ['nli','forum','bge','xlmr','finbert','lexicon'].map(k=>{
      const t=T.find(x=>x.engine===k),s=sp[k];
      return el('tr',{},td(el('b',{},ENG[k]),'w',role[k]),td(K.identity[k].learned,'wide',K.identity[k].id),
        td(t?P(t.accuracy):'–','n'),td(t?t.macro_f1.toFixed(2):'–','n',t?band(t.f1_lo,t.f1_hi,v=>v.toFixed(2)):null),
        td(s?s.posts_per_second.toFixed(0):'–','n'),td(s&&s.gpu_gb!=null?s.gpu_gb.toFixed(1)+' GB':'–','n'));
    })));
  const low=[...K.answers].filter(a=>a.agree!=null).sort((a,b)=>a.agree-b.agree)[0];
  fill('unsureLead',
    el('p',{},el('strong',{},low?`NLI is least reliable when it answers "${low.answer}".`:'How sure are the engines?')),
    low?el('p',{class:'sub'},`Only ${P(low.agree)} of its ${low.labelled} "${low.answer}" answers agree with the labels${low.answer!=='bearish'?`, and ${P(low.bearish/low.labelled)} of them are labelled bearish`:''}.`):null,
    el('p',{class:'sub'},`Across all ${num(K.n)} Korean posts, NLI and the benchmark give different answers on ${P(K.differ)} and opposite ones (bullish against bearish) on ${P(K.opposite)}.${K.high!=null?` ${P(K.high)} of posts are highly uncertain.`:''}`)
  );
  $('answerNote').textContent="NLI's answers on all posts, and how often they agree with the labels on "+(K.answers.reduce((a,r)=>a+r.labelled,0))+' labelled posts.';
  fill('answers',table(["NLI's answer",['Posts','n'],['Uncertainty','n'],['Agreement','n']],K.answers.map(a=>el('tr',{},
    td(cap(a.answer)),td(num(a.n),'n',P(a.n/K.n)+' of posts'),
    td(a.uncertainty==null?'–':a.uncertainty.toFixed(2),'n'),
    td(a.agree==null?'–':P(a.agree),'n','of '+a.labelled)
  ))));
  $('bandNote').textContent='Yes, if agreement falls as uncertainty rises. Labelled posts, split into three equal groups.';
  if(!K.bands.length)empty('bands','No labelled posts yet.');
  else{
    size('bands',260);
    plot('bands',[['nli',pink],['forum',mint]].map(([k,c])=>({
    type:'bar',name:k==='nli'?'NLI':'Benchmark',x:K.bands.map(b=>cap(b.band)),y:K.bands.map(b=>b[k]*100),
    text:K.bands.map(b=>P(b[k])),textposition:'outside',cliponaxis:false,textfont:{color:css('--ink')},
    marker:{color:c,cornerradius:5},
    hovertemplate:K.bands.map(b=>`<b>${P(b[k])}</b> agreement, ${b.n} posts<br>Uncertainty ${b.lo.toFixed(2)} to ${b.hi.toFixed(2)}<extra></extra>`)
  })),base({showlegend:true,barmode:'group',bargap:.35,bargroupgap:.06,margin:{l:50,r:12,t:34,b:44},xaxis:{showgrid:false,showspikes:false,title:{text:'Uncertainty'}},yaxis:{range:[0,108],ticksuffix:'%'}}));
  }

  size('cross',290);
  const n=['Bearish','Neutral','Bullish'],sh=K.cross.map(r=>r.map(v=>v/K.n));
  plot('cross',[{
    type:'heatmap',x:n,y:n,z:sh,zmin:0,xgap:4,ygap:4,showscale:false,colorscale:[[0,'#161D2E'],[1,pink]],
    text:K.cross.map((r,i)=>r.map((v,j)=>$('cross').clientWidth<420?P(sh[i][j]):`${num(v)} (${P(sh[i][j])})`)),
    customdata:K.unsure.map(r=>r.map(v=>v==null?'–':v.toFixed(2))),
    texttemplate:'%{text}',textfont:{color:css('--ink')},
    hovertemplate:'NLI %{y}, benchmark %{x}<br><b>%{text}</b><br>Uncertainty %{customdata}<extra></extra>'
  }],base({margin:{l:84,r:10,t:50,b:10},xaxis:{side:'top',showgrid:false,showspikes:false,title:{text:"Benchmark's answer"}},yaxis:{autorange:'reversed',showgrid:false,title:{text:"NLI's answer"}}}));

  fill('byStock',table(['Stock',['NLI','n'],['Benchmark','n'],['Highly uncertain','n'],['Opposite answers','n']],[...K.stocks].sort((a,b)=>b.now-a.now).map(r=>el('tr',{class:'go',tabindex:0,onclick:()=>open(r.symbol),onkeydown:e=>{if(e.key==='Enter')open(r.symbol)}},
    td(el('div',{class:'cell-stk'},logo(r.symbol,24),el('div',{},el('b',{},A[r.symbol].name),el('small',{},num(r.n)+' posts')))),
    td(sign(r.now),'n'),td(sign(r.benchmark),'n'),td(r.high==null?'–':P(r.high),'n'),td(P(r.opposite),'n')
  ))));
  $('worstNote').textContent=`The ${K.posts.length} highest uncertainty scores, all close to 1. Dates are in Korean time and link to the post.`;
  fill('worst',table(['Stock','Posted','What it says, in short','Why it is hard','NLI','XLM-R','BGE-M3'],K.posts.map(r=>el('tr',{},
    td(A[r.symbol].name,'w'),
    td(r.url?el('a',{href:r.url,target:'_blank',rel:'noopener noreferrer'},r.at):r.at,'w'),
    td(r.english||'No summary yet',r.english?'wide':'none'),
    td(r.hard||'–','wide'),
    td(cap(r.nli)),td(cap(r.xlmr)),td(cap(r.bge))
  ))));
}

;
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
