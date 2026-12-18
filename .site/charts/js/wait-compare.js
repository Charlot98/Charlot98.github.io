(() => {
  'use strict';
  const DAY = 86400000;
  const iso = ms => new Date(ms).toISOString().slice(0,10);
  const shift = (day, n) => iso(Date.parse(day) + n * DAY);
  const weekday = day => (new Date(day).getUTCDay() + 6) % 7;
  const hourText = h => String(h).padStart(2,'0') + ':00';
  const fmt = (n, sign = false, unit = '') => n == null ? '—' :
    (sign && n >= .05 ? '+' : '') + (Math.abs(n) < .05 ? 0 : n).toFixed(1) + unit;
  const delta = (a, b) => a == null || b == null ? null : a - b;
  const relative = (a, b) => a == null || !b ? null : (a - b) / b * 100;
  // Round interpolated half-seconds consistently after conversion from minutes.
  const displaySeconds = minutes => Math.round(Math.abs(minutes) * 60 + 1e-8);
  const colors = ['#e75492','#2878cf'];
  const names = ['心超','腹超'];
  const daysCN = [...'一二三四五六日'].map(d => '周' + d);
  const limits = [30,60,90,120,150,180,210,240,Infinity];
  const binLabels = limits.map(m => m === Infinity ? '4h+' : m/60 + 'h');
  const reportLimits = [0,1,3,5,10,15,30,60,Infinity];
  const reportLabels = ['0秒','≤1','1–3','3–5','5–10','10–15','15–30','30–60','>60'];
  let reporting = false;

  function stats(values, report=reporting) {
    const n = values.length;
    const bounds = report ? reportLimits : limits;
    const bins = bounds.map(() => 0);
    if (!n) return {n, bins};
    const a = values.slice().sort((x,y) => x-y);
    const quantile = p => {
      const i = (n-1)*p, lo = Math.floor(i);
      return a[lo] + (a[Math.ceil(i)] - a[lo]) * (i-lo);
    };
    let total = 0, within30 = 0, over60 = 0;
    for (const m of a) {
      total += m;
      if (m <= 30) within30++;
      if (m > 60) over60++;
      bins[bounds.findIndex(limit => m <= limit)]++;
    }
    const q1 = quantile(.25), q3 = quantile(.75), fence = 1.5 * (q3-q1);
    const low = a.find(v => v >= q1-fence);
    let last = n-1;
    while (a[last] > q3+fence) last--;
    return {n, bins, mean:total/n, median:quantile(.5), p90:quantile(.9),
      within:within30*100/n, over:over60*100/n, zero:a.filter(m=>m===0).length*100/n,
      max:a[n-1], q1, q3, low, high:a[last],
      outliers:a.filter(v => v < low || v > a[last])};
  }

  function select(days, filter) {
    const rows = [];
    let excluded = 0;
    for (const [date, entries] of Object.entries(days)) {
      if (date < filter.start || date > filter.end) continue;
      const w = weekday(date);
      if (filter.weekday && filter.weekday !== (w < 5 ? 'work' : 'rest')) continue;
      for (const [hour, kind, doctor, urgent, seconds, n] of entries) {
        if (filter.doctor && +filter.doctor !== doctor) continue;
        if (filter.positive && seconds === 0) continue;
        if (filter.urgent && +filter.urgent !== urgent) continue;
        if (filter.period && filter.period !== (hour < 12 ? 'am' : hour < 18 ? 'pm' : 'night')) continue;
        if (seconds > 86400 && !filter.long) { excluded += n; continue; }
        rows.push({date, w, hour, kind, minutes:seconds/60, n});
      }
    }
    return {rows, excluded};
  }

  function summarize(rows) {
    const groups = [[],[],[]];
    for (const r of rows) for (let i=0;i<r.n;i++) groups[r.kind].push(r.minutes);
    return groups.map(values=>stats(values));
  }

  function group(rows, key) {
    const groups = new Map();
    for (const r of rows) {
      const id = key(r);
      if (!groups.has(id)) groups.set(id,[]);
      groups.get(id).push(r);
    }
    return groups;
  }

  function timeline(rows, start, end, grain) {
    const key = date => grain === 'month' ? date.slice(0,7) :
      grain === 'week' ? shift(date,-weekday(date)) : date;
    const groups = group(rows,r => key(r.date));
    const times = [];
    for (let date=start;date<=end;date=shift(date,1)) {
      const id = key(date);
      if (times.length && times[times.length-1].id === id) {
        times[times.length-1].end = date;
      } else {
        const bucket = groups.get(id) || [];
        times.push({id,start:date,end:date,rows:bucket,stats:summarize(bucket)});
      }
    }
    for (const t of times) {
      t.label = grain !== 'week' ? t.id : t.start===t.end ? t.start : t.start+' 至 '+t.end.slice(5);
    }
    return times;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {stats, select, summarize, timeline, delta, relative, displaySeconds};
    return;
  }
  const $ = id => document.getElementById(id);
  const value = id => $(id).value;
  const charts = new Map();
  let dataset, first, latest, times, selected, totals, metric, sorted, headers;
  let order = 0, direction = -1;
  const metricName = () => $('metric').selectedOptions[0].text;
  const gap = s => delta(s[0][metric],s[1][metric]);

  function chart(id, options) {
    charts.get(id)?.destroy();
    charts.delete(id);
    if (!options) {
      $(id).innerHTML = '<div class="empty">暂无可比数据</div>';
      return;
    }
    const config = Highcharts.merge({
      chart:{animation:false,spacing:[8,12,8,8]},
      title:{text:null}, credits:{enabled:false}, accessibility:{enabled:false},
      legend:{enabled:false,align:'center',verticalAlign:'top'}, colors,
      xAxis:{categories:times.map(t=>t.label),labels:{autoRotation:[-35]}},
      yAxis:{title:{text:null},min:0},
      tooltip:{shared:true,valueDecimals:1,valueSuffix:' 分钟'},
      plotOptions:{series:{animation:false,turboThreshold:0,marker:{enabled:times.length<15,radius:3},lineWidth:2},
        column:{borderWidth:0,borderRadius:0,maxPointWidth:40}},
    }, options);
    charts.set(id,Highcharts.chart(id,config));
  }

  function dateAxis() {
    const monthly=value('grain')==='month';
    const short=!monthly && times[0].start.slice(0,4)===times[times.length-1].end.slice(0,4);
    return {
      tickPositioner() {
        const width=short ? 64 : monthly ? 78 : 104;
        const step=Math.max(1,Math.ceil(this.categories.length/Math.max(1,Math.floor(this.len/width))));
        return this.categories.map((_,i)=>i).filter(i=>i%step===0);
      },
      labels:{rotation:0,formatter() {
        const date=String(this.value).split(' ')[0];
        return short ? date.slice(5) : date;
      }}
    };
  }

  function timeCharts() {
    const xAxis = dateAxis();
    const axis = {marginLeft:48,marginRight:14};
    chart('trend',{chart:axis,xAxis,legend:{enabled:true},
      series:names.map((name,k)=>({name,type:'line',data:times.map(t=>t.stats[k][metric] ?? null)}))});
    const diffs = times.map(t=>gap(t.stats));
    chart('gap',diffs.some(v=>v!=null) ? {
      chart:axis,xAxis,
      yAxis:{min:null,softMin:0,softMax:0,plotLines:[{value:0,width:1,color:'#94a5bb',zIndex:4}]},
      series:[{name:'心超 − 腹超',type:'column',color:colors[0],negativeColor:colors[1],data:diffs}]
    } : null);
  }

  function distribution() {
    const pct = value('unit') === 'pct';
    chart('bins',{
      legend:{enabled:true},xAxis:{categories:reporting ? reportLabels : binLabels,labels:{step:1,autoRotation:[-45]}},
      yAxis:{labels:{format:pct?'{value}%':'{value}'}},
      tooltip:{formatter() {
        const i = this.points[0].point.index;
        const range = reporting ? (i===0 ? '0 秒' : i===8 ? '> 60 分钟' :
          reportLimits[i-1]+' < 用时 ≤ '+reportLimits[i]+' 分钟') :
          i === 0 ? '≤ 0.5h' : i === limits.length - 1 ? '> 4h' :
          binLabels[i-1] + ' < 等待 ≤ ' + binLabels[i];
        return '<b>' + range + '</b><br>' + this.points.map(p =>
          '<span style="color:' + p.color + '">●</span> ' + p.series.name + '：<b>' +
          (pct ? fmt(p.y,false,'%') : p.y + ' 例') + '</b>').join('<br>');
      }},
      series:names.map((name,k)=>({name,type:'column',data:totals[k].bins.map(n =>
        !totals[k].n ? null : pct ? n*100/totals[k].n : n)}))
    });
  }

  // Draw Tukey boxes with the bundled Highcharts core, without network modules.
  function boxes() {
    function draw() {
      this.boxes?.destroy();
      const g = this.boxes = this.renderer.g().attr({zIndex:3}).add();
      const px = y => this.yAxis[0].toPixels(y);
      totals.slice(0,2).forEach((s,i) => {
        if (!s.n) return;
        const x = this.xAxis[0].toPixels(i), half = Math.min(42,this.plotWidth/9);
        const stroke = {stroke:colors[i],'stroke-width':1.7};
        const line = (x1,y1,x2,y2) => this.renderer.path(['M',x1,px(y1),'L',x2,px(y2)]).attr(stroke).add(g);
        line(x,s.low,x,s.high);
        for (const y of [s.low,s.high]) line(x-half/2,y,x+half/2,y);
        this.renderer.rect(x-half,px(s.q3),half*2,px(s.q1)-px(s.q3),3)
          .attr({...stroke,fill:i?'#dcecff':'#fce0ec'}).add(g);
        line(x-half,s.median,x+half,s.median).attr({'stroke-width':3});
      });
    }
    const data = totals.slice(0,2).flatMap((s,i) => {
      if (!s.n) return [];
      const marks = [s.low,s.q1,s.median,s.q3,s.high].map(y=>({x:i,y,marker:{radius:0}}));
      const outliers = [...new Set(s.outliers.map(y=>Math.round(y)))].map(y=>({x:i,y,color:colors[i]+'80'}));
      return marks.concat(outliers);
    });
    chart('box',{chart:{events:{render:draw}},xAxis:{categories:names,min:0,max:1},
      tooltip:{shared:false,formatter(){
        const s = totals[this.x === names[1] || this.point.x === 1 ? 1 : 0];
        return '<b>'+names[this.point.x]+'</b><br>上须 '+fmt(s.high)+'<br>Q3 '+fmt(s.q3)+
          '<br>中位数 '+fmt(s.median)+'<br>Q1 '+fmt(s.q1)+'<br>下须 '+fmt(s.low)+'<br>离群 '+s.outliers.length+' 例';
      }},
      series:[{type:'scatter',lineWidth:0,marker:{enabled:true,radius:2},data}]});
  }

  function volume() {
    const k = +value('volumeKind');
    chart('volume',totals[k].n ? {
      legend:{enabled:true},
      xAxis:dateAxis(),
      yAxis:[{min:0,title:{text:'例'},gridLineColor:'#edf1f6',allowDecimals:false},
        {min:0,title:{text:'分钟'},opposite:true,gridLineWidth:0}],
      series:[{name:'检查量',type:'column',color:colors[k]+'55',data:times.map(t=>reporting && !t.rows.length ? null : t.stats[k].n),
        tooltip:{valueDecimals:0,valueSuffix:' 例'}},
        {name:metricName(),type:'line',color:colors[k],yAxis:1,data:times.map(t=>t.stats[k][metric]??null)}]
    } : null);
  }
  function heatmap() {
    const which = value('heatKind');
    const cells = group(selected,r=>r.hour*7+r.w);
    const hours = [...new Set(selected.filter(r=>r.kind<2).map(r=>r.hour))].sort((a,b)=>a-b);
    const grid = hours.map(h=>daysCN.map((_,w)=>{
      const s = summarize(cells.get(h*7+w) || []);
      const n = which === 'gap' ? gap(s) : s[which][metric];
      return {n,tip:n==null?'暂无可比数据':fmt(n)+' 分钟 · 心超 '+s[0].n+' 例 / 腹超 '+s[1].n+' 例'};
    }));
    const max = Math.max(1,...grid.flat().map(c=>Math.abs(c.n || 0)));
    const cell = c => {
      if (c.n==null) return '<td>—</td>';
      const ratio = Math.abs(c.n)/max;
      const color = which==='1' || c.n<0 ? '23,102,179' : '194,46,115';
      const style = 'background:rgba('+color+','+(.07+.93*ratio)+');color:'+(ratio>.76?'white':'#101522');
      return '<td title="'+c.tip+'" style="'+style+'">'+(which==='gap' && c.n>=.5?'+':'')+Math.round(c.n)+'</td>';
    };
    $('heat').innerHTML='<table><thead><tr><th>'+(reporting?'检查':'登记')+'</th>'+daysCN.map(d=>'<th>'+d+'</th>').join('')+
      '</tr></thead><tbody>'+grid.map((row,i)=>'<tr><td>'+hourText(hours[i])+'</td>'+row.map(cell).join('')+'</tr>').join('')+'</tbody></table>';
  }

  function cards(previous) {
    const a=totals[0][metric], b=totals[1][metric], diff=gap(totals), prior=gap(previous);
    const change = delta(diff==null?null:Math.abs(diff),prior==null?null:Math.abs(prior));
    const trend = change==null ? '上期不可比' : Math.abs(change)<.05 ? '差距持平' :
      '较上期'+(change>0?'扩大 ':'缩小 ')+fmt(Math.abs(change))+' 分钟';
    const label = diff==null ? '缺少可比数据' : Math.abs(diff)<.05 ? '两者持平' : (diff>0?'心超':'腹超')+(reporting?'用时更长':'等待更长');
    const card = (title,number,unit,sub) => '<article>'+title+'<strong>'+number+
      '<span>'+unit+'</span></strong><small>'+sub+'</small></article>';
    $('cards').innerHTML = names.map((name,k)=>card(name+' · '+metricName(),fmt(totals[k][metric]),'分钟',
      totals[k].n.toLocaleString()+' 例 · '+(reporting?'0 秒 '+fmt(totals[k].zero,false,'%'):'超 60 分钟 '+fmt(totals[k].over,false,'%')))).join('')+
      card('心超 − 腹超',fmt(diff,true),'分钟',trend)+card('相对差距',fmt(relative(a,b),true,'%'),'',label);
  }

  function comparison() {
    const fields = [['n','例数'],['mean','平均'],['median','中位数'],['p90','P90'],
      ['within','≤30 分钟'],['over','>60 分钟'],['max','最长']];
    if (reporting) fields.splice(1,0,['zero','0 秒占比']);
    const rows = fields.map(([key,label])=>{
      const pct = key==='within' || key==='over' || key==='zero';
      const [a,b] = totals.map(s=>s[key]);
      const show = n=>key==='n'?n:fmt(n,false,pct?'%':'');
      const diff = key==='n' ? a-b : fmt(delta(a,b),true,pct?' 个百分点':'');
      return '<tr><td>'+label+'</td><td>'+show(a)+'</td><td>'+show(b)+'</td><td>'+diff+'</td></tr>';
    });
    $('compare').innerHTML='<thead><tr><th>指标</th><th class="heart">心超</th><th class="abd">腹超</th><th>心超 − 腹超</th></tr></thead><tbody>'+rows.join('')+'</tbody>';
    $('combined').textContent = '双项单列 '+totals[2].n+' 例'+(totals[2].n?' · 均值 '+fmt(totals[2].mean)+' 分钟':'');
  }

  function columns(label,s) {
    const row=[label,s[0].n,s[1].n,s[0][metric],s[1][metric],gap(s),metric==='p90'?s[0].mean:s[0].p90,metric==='p90'?s[1].mean:s[1].p90];
    if (!reporting) row.push(s[2].n);
    return row;
  }
  function present(row, csv=false) {
    return row.map((v,i)=>{
      if (i<3 || i>7) return v;
      if (!reporting) return fmt(v,i===5);
      if (v==null) return '—';
      if (csv) return v.toFixed(3);
      const seconds=displaySeconds(v);
      const sign=i===5 && seconds ? (v<0?'−':'+') : '';
      return sign+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
    });
  }
  function detail(t) {
    $('detailTitle').textContent=t.label+(reporting?' · 检查时段（分:秒）':' · 登记时段');
    const grouped=[...group(t.rows,r=>r.hour)].sort(([a],[b])=>a-b);
    const rows=grouped.map(([h,rs])=>present(columns(hourText(h),summarize(rs))));
    $('hours').innerHTML='<thead><tr>'+['时段',...headers.slice(1)].map(h=>'<th>'+h+'</th>').join('')+
      '</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody>';
    const extreme=t.rows.filter(r=>r.minutes>240).sort((a,b)=>b.minutes-a.minutes);
    $('extreme').textContent = extreme.length ? '超过 4 小时 · '+extreme.map(r=>
      r.date.slice(5)+' '+r.hour+' 时 '+(names[r.kind]||'双项')+' '+fmt(r.minutes)+' 分钟'+(r.n>1?' ×'+r.n:'')).join('，') : '无超过 4 小时的记录';
    $('detail').showModal();
  }
  function table() {
    const suffix = metricName();
    headers=['日期','心超例数','腹超例数','心超'+suffix,'腹超'+suffix,'差距','心超 P90','腹超 P90'];
    if (metric==='p90') headers.splice(6,2,'心超均值','腹超均值');
    if (!reporting) headers.push('双项例数');
    sorted=times.filter(t=>t.rows.length).map(t=>{
      const values=columns(t.label,t.stats);
      return {t,values};
    }).sort((a,b)=>{
      const x=a.values[order],y=b.values[order];
      if (x==null || y==null) return Number(x==null)-Number(y==null);
      return direction*(x>y ? 1 : x<y ? -1 : 0);
    });
    $('table').innerHTML='<thead><tr>'+headers.map((h,i)=>'<th><button data-sort="'+i+'">'+h+
      (i===order ? (direction===1?' ↑':' ↓') : '')+'</button></th>').join('')+'</tr></thead><tbody>'+
      sorted.map(({values},idx)=>'<tr>'+present(values).map((v,i)=>i===0?'<td><button data-row="'+idx+'">'+v+'</button></td>':
        '<td class="'+(i===5 && values[i]!=null ? values[i]>0?'heart':values[i]<0?'abd':'':'')+'">'+v+'</td>').join('')+'</tr>').join('')+'</tbody>';
  }
  function download() {
    const fields=[headers.map((h,i)=>reporting && i>=3 && i<=7 ? h+'（分钟）' : h),...sorted.map(({values})=>present(values,true))];
    const csv='\ufeff'+fields.map(row=>row.join(',')).join('\r\n');
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    link.download=(reporting?'心腹超出报告用时_'+$('zeroMode').selectedOptions[0].text+'_':'心腹超等待_')+value('start')+'_'+value('end')+'_'+metricName()+'.csv';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  }

  function render() {
    const filter = Object.fromEntries(['start','end','weekday','period','doctor','urgent'].map(k=>[k,value(k)]));
    filter.long=$('long').checked;
    filter.positive=reporting && value('zeroMode')==='positive';
    const {start,end}=filter;
    const year=start.slice(0,4);
    if (reporting) {
      const fullYear=start===(year===first.slice(0,4)?first:year+'-01-01') &&
        end===(year===latest.slice(0,4)?latest:year+'-12-31');
      $('reportYear').value=start===first && end===latest?'all':fullYear?year:'';
    }
    const invalid = !start || !end || end<start || start<first || end>latest;
    $('graphs').hidden = $('cards').hidden = $('download').disabled = true;
    if (invalid) {
      $('summary').textContent='请选择数据范围内的有效起止日期';
      return;
    }
    metric=value('metric');
    const result=select(dataset.days,filter);
    selected=result.rows;
    totals=summarize(selected);
    const excluded=result.excluded?' · 已排除超过 24 小时 '+result.excluded+' 例':'';
    if (!selected.length) {
      $('summary').textContent=reporting && start>='2025-01-01' && end<='2025-12-31'
        ? '2025 年缺少独立检查时间，无法计算出报告用时。' : '当前条件下暂无记录'+excluded;
      return;
    }
    const days=1+(Date.parse(end)-Date.parse(start))/DAY;
    const before=shift(start,-days);
    const previous=summarize(before<first?[]:select(dataset.days,{...filter,start:before,end:shift(start,-1)}).rows);
    times=timeline(selected,start,end,value('grain'));
    $('graphs').hidden = $('cards').hidden = $('download').disabled = false;
    const diff=gap(totals);
    const statement=diff==null?'缺少可比数据':Math.abs(diff)<.05?'心超与腹超持平':
      (diff>0?'心超比腹超':'腹超比心超')+(reporting?'多用 ':'多等 ')+fmt(Math.abs(diff))+' 分钟';
    const filters=['weekday','period','doctor','urgent'].filter(id=>value(id)).map(id=>$(id).selectedOptions[0].text);
    if (filter.long) filters.push('含超过 24 小时');
    if (reporting && start<='2025-12-31' && end>='2025-01-01') filters.push('2025 年缺少独立检查时间，未计入');
    $('summary').textContent=[statement,...filters].join(' · ')+excluded;
    cards(previous);
    timeCharts();
    distribution();
    boxes();
    heatmap();
    volume();
    comparison();
    table();
  }

  function preset(key) {
    for (const button of document.querySelectorAll('#filters [data-range]')) {
      const active=button.dataset.range===key;
      button.classList.toggle('active',active);
      button.setAttribute('aria-pressed',String(active));
    }
    if (!key) return;
    const start=key==='all'?first:key==='year'?latest.slice(0,4)+'-01-01':shift(latest,1-Number(key));
    $('start').value=start<first?first:start;
    $('end').value=latest;
    $('grain').value=key==='all'||key==='year'?'month':key==='90'?'week':'day';
  }

  function activate(data, isReport) {
    const dates=Object.keys(data.days).sort();
    if (!dates.length) throw new Error('缺少统计数据');
    dataset=data;
    reporting=isReport;
    first=dates[0];
    latest=dates[dates.length-1];
    $('coverage').textContent='数据截至 '+latest;
    for (const id of ['start','end']) { $(id).min=first; $(id).max=latest; }
    $('doctor').options.length=1;
    $('doctor').hidden=!Object.keys(dataset.doctors).length;
    Object.entries(dataset.doctors).sort((a,b)=>a[1].localeCompare(b[1],'zh')).forEach(([id,name])=>
      $('doctor').add(new Option(name,id)));
    $('waitMode').setAttribute('aria-pressed',String(!reporting));
    $('reportMode').setAttribute('aria-pressed',String(reporting));
    $('zeroMode').hidden=!reporting;
    $('reportYear').hidden=!reporting;
    if (reporting) {
      const years=new Set(dates.map(day=>day.slice(0,4)));
      $('reportYear').options.length=2;
      for (let y=Number(latest.slice(0,4));y>=Number(first.slice(0,4));y--) {
        const missing=!years.has(String(y));
        const option=new Option(y+(missing?' 年（缺数据）':' 年'),String(y));
        option.disabled=missing;
        $('reportYear').add(option);
      }
    }
    const stage=reporting?'出报告用时':'等待';
    $('basis').textContent=reporting?'检查至报告（分钟）':'登记至检查记录（分钟）';
    $('trendTitle').textContent=stage+'趋势';
    $('gapTitle').textContent=stage+'差距（心超 − 腹超）';
    $('binsTitle').textContent=stage+'分布'+(reporting?'（分钟）':'');
    $('boxTitle').textContent=stage+'箱线图';
    $('hourTitle').textContent=reporting?'检查时段':'登记时段';
    $('period').setAttribute('aria-label',$('hourTitle').textContent);
    $('volumeTitle').textContent='检查量与'+stage;
    $('table').closest('section').querySelector('h2').textContent=reporting?'统计明细（分:秒）':'统计明细';
    document.querySelectorAll('#contents a[href^="#chart-"] .nav-sidebar-text').forEach((el,i)=>{
      el.textContent=document.querySelectorAll('#graphs h2')[i].textContent.split('（')[0];
    });
  }

  function defaults() {
    order=0;
    direction=-1;
    $('metric').value=reporting?'p90':'mean';
    preset(reporting?'year':'30');
  }

  async function init() {
    $('method').onclick=()=>$('info').showModal();
    await window.DashBootstrap;
    if (!await DashAuth.isAuthenticated()) return;
    const guest=await DashAuth.isGuest();
    const client=await DashAuth.getClient();
    const roster=guest?null:DashData.loadCSV('csv/doctor_list.csv');
    async function loadData(report) {
      const [monthly,peopleCSV]=await Promise.all([
        client.from(report?'ultrasound_report_monthly':'ultrasound_wait_monthly')
          .select('stat_month,days').eq('scope',guest?'department':'staff').order('stat_month',{ascending:true}),
        roster
      ]);
      if (monthly.error) throw monthly.error;
      const data={days:{},doctors:{}};
      for (const row of monthly.data) Object.assign(data.days,row.days);
      if (peopleCSV) {
        const used=new Set();
        for (const day of Object.values(data.days)) for (const row of day) used.add(row[2]);
        const [header,...people]=parseCSV(peopleCSV);
        const code=header.indexOf('医生编号'), name=header.indexOf('医生');
        for (const person of people) {
          const id=Number(person[code]);
          if (id && used.has(id) && person[name]) data.doctors[id]=person[name];
        }
      }
      return data;
    }
    const cache=[await loadData(false),null];
    const states=[];
    activate(cache[0],false);
    async function switchMode(next) {
      if (next===reporting) return;
      $('waitMode').disabled=$('reportMode').disabled=true;
      $('status').hidden=false;
      $('status').textContent='正在加载…';
      try {
        const data=cache[+next] || await loadData(next);
        if (!data || !Object.keys(data.days).length) throw new Error('缺少用时数据');
        cache[+next]=data;
        const fields=['start','end','grain','metric','doctor','period','weekday','urgent','unit','zeroMode','heatKind','volumeKind'];
        states[+reporting]={values:fields.map(value),long:$('long').checked,
          range:document.querySelector('#filters [data-range].active')?.dataset.range};
        activate(data,next);
        const saved=states[+next];
        defaults();
        if (saved) {
          preset(saved.range);
          fields.forEach((id,i)=>$(id).value=saved.values[i]);
          $('long').checked=saved.long;
        } else {
          for (const id of fields.slice(4)) $(id).selectedIndex=0;
          $('long').checked=false;
        }
        render();
        $('status').hidden=true;
      } catch(error) {
        console.error(error);
        $('status').textContent='切换失败，请重试。';
      } finally {
        $('waitMode').disabled=$('reportMode').disabled=false;
      }
    }
    $('waitMode').onclick=()=>switchMode(false);
    $('reportMode').onclick=()=>switchMode(true);
    $('zeroMode').onchange=render;
    $('reportYear').onchange=()=>{
      const y=value('reportYear');
      if (y==='all') preset('all');
      else {
        preset(y===latest.slice(0,4)?'year':null);
        $('start').value=y===first.slice(0,4)?first:y+'-01-01';
        $('end').value=y===latest.slice(0,4)?latest:y+'-12-31';
        $('grain').value='month';
      }
      render();
    };
    $('table').onclick=e=>{
      const {sort,row}=e.target.dataset;
      if (sort!=null) {
        direction=order===+sort?-direction:-1;
        order=+sort;
        table();
      }
      if (row!=null) detail(sorted[+row].t);
    };
    $('download').onclick=download;
    for (const button of document.querySelectorAll('#filters [data-range]')) {
      button.onclick=()=>{ preset(button.dataset.range); render(); };
    }
    $('more').onchange=render;
    $('filters').onchange=e=>{
      if (['start','end'].includes(e.target.id)) preset(null);
      render();
    };
    $('reset').onclick=()=>{
      for (const el of $('board').querySelectorAll('select')) el.selectedIndex=0;
      $('long').checked=false;
      $('more').open=false;
      defaults();
      render();
    };
    $('unit').onchange=distribution;
    $('heatKind').onchange=heatmap;
    $('volumeKind').onchange=volume;
    $('status').hidden=true;
    $('board').hidden=false;
    if (document.fonts) {
      await Promise.allSettled([document.fonts.load('14px "Noto Serif SC"','心超腹超0123456789'),
                                document.fonts.load('600 16px "Noto Serif SC"','等待趋势')]);
    }
    defaults();
    render();
    if (location.hash==='#report') await switchMode(true);
  }
  init().catch(error=>{
    console.error(error);
    $('status').hidden=false;
    $('status').textContent='加载超声等待统计失败，请刷新重试。';
  });
})();
