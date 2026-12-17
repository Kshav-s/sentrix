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
