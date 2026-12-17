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
