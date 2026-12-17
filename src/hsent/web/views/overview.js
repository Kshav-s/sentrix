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
