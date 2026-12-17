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
