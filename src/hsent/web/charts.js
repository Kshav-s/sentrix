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
