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
