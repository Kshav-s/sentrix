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
