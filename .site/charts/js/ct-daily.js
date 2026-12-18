(function () {
  const DAY = 86400000;
  const SERIES = [
    { key: 'reviews', name: 'CT 审核总数', color: '#f59e0b' },
    { key: 'reports', name: 'CT 报告总数', color: '#4a90d9' }
  ];
  const TOTAL = { name: '报告+审核总数', color: '#2679b8' };
  // Same selection order, threshold and palette as the CT monthly scatter plot.
  const DOCTOR_COLORS = [
    '#7cb5ec', '#f7a35c', '#90ed7d', '#f45b5b', '#2b908f', '#8085e9',
    '#7798bf', '#aaeeee', '#ff0066', '#eeaaee', '#55bf3b', '#df5353',
    '#434348', '#91e8e1', '#e4d354', '#7f7f7f', '#f15c80', '#2e7d32'
  ];

  // Same quadratic least-squares fit and 120 samples as the ultrasound charts.
  function trend(points) {
    if (points.length < 3) return [];
    const start = points[0].x;
    const span = points[points.length - 1].x - start;
    if (!span) return [];
    const matrix = [[0,0,0,0], [0,0,0,0], [0,0,0,0]];
    for (const {x, y} of points) {
      const t = (x - start) / span;
      const terms = [1, t, t * t, y];
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 4; j++) matrix[i][j] += terms[i] * terms[j];
      }
    }
    for (let i = 0; i < 3; i++) {
      let pivot = i;
      for (let j = i + 1; j < 3; j++) {
        if (Math.abs(matrix[j][i]) > Math.abs(matrix[pivot][i])) pivot = j;
      }
      [matrix[i], matrix[pivot]] = [matrix[pivot], matrix[i]];
      const scale = matrix[i][i];
      if (Math.abs(scale) < 1e-12) return [];
      for (let k = i; k < 4; k++) matrix[i][k] /= scale;
      for (let j = 0; j < 3; j++) {
        if (j === i) continue;
        const factor = matrix[j][i];
        for (let k = i; k < 4; k++) matrix[j][k] -= factor * matrix[i][k];
      }
    }
    const [a,b,c] = matrix.map(row => row[3]);
    return Array.from({length: 120}, (_, i) => {
      const t = i / 119;
      return [start + span * t, a + b * t + c * t * t];
    });
  }

  function scatterSeries(scatter, selected) {
    if (!scatter.data.length || selected.size >= 18) {
      return [{ ...scatter, id: 'daily-all', type: 'scatter', showInLegend: false, visible: true }];
    }
    const groups = new Map();
    for (const name of selected) {
      groups.set(name, { name, color: DOCTOR_COLORS[groups.size], data: [], showInLegend: true, visible: true });
    }
    for (const point of scatter.data) groups.get(point.custom.doctor).data.push(point);
    const series = [];
    for (const group of groups.values()) {
      if (!group.data.length) continue;
      const id = 'daily-doctor-' + group.name;
      series.push({ ...group, id, type: 'scatter' });
      const data = trend(group.data);
      if (data.length) series.push({
        id: 'daily-trend-' + group.name, linkedTo: id, type: 'spline',
        name: group.name + ' 回归曲线', color: group.color, data,
        marker: { enabled: false }, lineWidth: 2, showInLegend: false, visible: true
      });
    }
    return series;
  }

  function chartData(rows, axis, doctors, min, max, minimum = 2) {
    const selected = doctors instanceof Set ? doctors : doctors ? new Set([doctors]) : null;
    const points = [];
    const byDoctor = new Map();
    if (selected && min <= max) {
      for (const doctor of selected) byDoctor.set(doctor, { reports: 0, reviews: 0 });
    }
    let doctorDays = 0;
    for (const row of rows) {
      const x = axis === 'tenure' ? row.tenure : row.date;
      if (!Number.isFinite(x) || (axis === 'tenure' && x < 0) || x < min || x > max) continue;
      if (selected && !selected.has(row.doctor)) continue;
      const totals = byDoctor.get(row.doctor) || { reports: 0, reviews: 0 };
      for (const { key } of SERIES) totals[key] += row[key];
      const total = row.reports + row.reviews;
      if (total >= minimum) {
        points.push({ x, y: total, custom: { doctor: row.doctor, date: row.date, reports: row.reports, reviews: row.reviews } });
      }
      doctorDays++;
      byDoctor.set(row.doctor, totals);
    }
    const values = [...byDoctor].sort(([, a], [, b]) => (b.reports + b.reviews) - (a.reports + a.reviews));
    return {
      doctorDays,
      scatter: { ...TOTAL, data: points.sort((a, b) => a.x - b.x) },
      categories: values.map(([doctor]) => doctor),
      columns: SERIES.map(series => ({ ...series, data: values.map(([, totals]) => totals[series.key]) }))
    };
  }

  function doctorGroups(roster, points) {
    const seen = new Set(points.map(row => row.doctor));
    const regular = new Set(['预备','初级','中级','副高级','高级']);
    const groups = { main: [], other: [] };
    for (const [name, person] of roster) {
      const level = person['等级'];
      if (!name || (level !== '预备' && level !== '初级' && !seen.has(name))) continue;
      const group = regular.has(level) ? 'main' : 'other';
      groups[group].push({name, level:group === 'main' ? level : '其它', hire:Date.parse(person['入职时间'])});
    }
    for (const group of Object.values(groups)) {
      group.sort((a,b) => Number.isFinite(a.hire) && Number.isFinite(b.hire) ? a.hire - b.hire :
        Number.isFinite(a.hire) ? -1 : Number.isFinite(b.hire) ? 1 : a.name.localeCompare(b.name,'zh-CN'));
    }
    return groups;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { chartData, doctorGroups, scatterSeries, DAY };
    return;
  }

  function records(csv) {
    const [header, ...rows] = parseCSV(csv);
    if (!header) return [];
    return rows.map(row => Object.fromEntries(header.map((label, index) => [label, row[index]])));
  }

  async function main() {
    const axis = new URLSearchParams(location.search).get('axis') === 'tenure' ? 'tenure' : 'date';
    const tenure = axis === 'tenure';
    const axisLabel = tenure ? '入职时长（天）' : '检查日期';
    const title = 'CT 日报告与审核数（' + (tenure ? '入职时长' : '正常日期') + '）';
    const start = document.getElementById('daily-start');
    const end = document.getElementById('daily-end');
    const list = document.getElementById('doctor-checkboxes');
    const status = document.getElementById('daily-status');
    document.title = title;
    document.getElementById('daily-title').textContent = title;
    document.getElementById(axis + '-link').setAttribute('aria-current', 'page');
    start.type = end.type = tenure ? 'number' : 'date';
    start.setAttribute('aria-label', '开始' + axisLabel);
    end.setAttribute('aria-label', '结束' + axisLabel);
    if (tenure) start.step = end.step = 1;

    await window.DashBootstrap;
    const [rosterCSV, dailyCSV] = await Promise.all([
      DashData.loadCSV('csv/ct_doctor_list.csv'),
      DashData.loadCSV('csv/ct_doctor_daily.csv')
    ]);
    const roster = new Map(records(rosterCSV).map(row => [row['医生'], row]));
    const points = records(dailyCSV).map(row => {
      const doctor = row['医生'];
      const date = Date.parse(row['日期']);
      const person = roster.get(doctor);
      return {
        doctor, date, tenure: (date - Date.parse(person?.['入职时间'])) / DAY,
        reports: Number(row['报告数量']), reviews: Number(row['审核数量'])
      };
    }).filter(row => roster.has(row.doctor) && Number.isFinite(row.date) &&
      Number.isFinite(row.reports) && Number.isFinite(row.reviews) &&
      (!tenure || (Number.isFinite(row.tenure) && row.tenure >= 0)));
    if (!points.length) {
      status.textContent = tenure ? '暂无可按入职时长统计的数据。' : '暂无 CT 日统计数据。';
      return;
    }
    const minCtrl = createScatterMinimum({ select: 'scatter-minimum', onChange: () => render() });
    const { min, max } = points.reduce((range, point) => {
      const x = point[axis];
      return { min: Math.min(range.min, x), max: Math.max(range.max, x) };
    }, { min: Infinity, max: -Infinity });
    const formatDate = value => new Date(value).toISOString().slice(0, 10);
    const formatX = value => tenure ? value + ' 天' : formatDate(value);
    const escapeText = value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const inputValue = value => tenure ? String(value) : formatDate(value);
    start.min = end.min = inputValue(min);
    start.max = end.max = inputValue(max);
    start.value = inputValue(tenure ? min : Math.max(min, max - 29 * DAY));
    end.value = inputValue(tenure ? Math.min(max, min + 365) : max);
    const levels = [...document.querySelectorAll('.level-filter')];
    const choices = [];
    for (const [group, people] of Object.entries(doctorGroups(roster, points))) {
      if (!people.length) continue;
      const row = document.createElement('div');
      row.className = 'doctor-checkbox-list-' + group;
      if (group === 'other') {
        const heading = document.createElement('div');
        heading.className = 'doctor-checkbox-other-title';
        heading.textContent = '其它';
        row.append(heading);
      }
      for (const {name, level} of people) {
        const label = document.createElement('label');
        label.className = 'doctor-checkbox-label';
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.className = 'doctor-filter';
        input.dataset.level = level;
        input.value = name;
        label.append(input, name);
        choices.push(input);
        row.append(label);
      }
      list.append(row);
    }

    const xAxis = { type: tenure ? 'linear' : 'datetime', title: { text: axisLabel } };
    const yAxis = { min: 0, allowDecimals: false, title: { text: '份数' } };
    const scatter = Highcharts.chart('daily-scatter', {
      chart: { type: 'scatter', zooming: { type: 'xy' } },
      title: { text: '当日报告与审核总数', align: 'left', x: 10 },
      legend: { layout: 'horizontal', align: 'center', verticalAlign: 'top' },
      exporting: minCtrl.exportingOptions(),
      credits: { enabled: false },
      xAxis,
      yAxis: { ...yAxis, min: minCtrl.getValue(), startOnTick: false },
      tooltip: {
        formatter() {
          if (this.series.type === 'spline') {
            const when = tenure ? '入职 ' + formatX(Math.round(this.x)) : formatDate(this.x);
            return `${escapeText(this.series.name)} · ${when}<br>拟合总数：<b>${this.y.toFixed(2)}</b>`;
          }
          const { doctor, date, reports, reviews } = this.point.custom;
          return `${escapeText(doctor)} · ${formatDate(date)}${tenure ? ' · 入职 ' + formatX(this.x) : ''}` +
            `<br>总数：<b>${this.y}</b><br>报告数：${reports}<br>审核数：${reviews}`;
        }
      },
      plotOptions: {
        scatter: { zIndex: 2, marker: { radius: 4, symbol: 'circle' }, turboThreshold: 0 }
      },
      series: []
    });
    const columns = Highcharts.chart('daily-columns', {
      chart: { type: 'column', zooming: { type: 'x' } },
      title: { text: 'CT 医师报告与审核总数' },
      exporting: { enabled: false },
      credits: { enabled: false },
      xAxis: { categories: [] },
      yAxis: {
        ...yAxis,
        stackLabels: { enabled: true, style: { color: '#374151', fontSize: '10px', fontWeight: '600', textOutline: 'none' } }
      },
      tooltip: {
        shared: true,
        formatter() {
          const lines = ['<b>' + escapeText(this.x) + '</b>'];
          let total = 0;
          for (const point of this.points) {
            total += point.y;
            lines.push(`<span style="color:${point.color}">●</span> ${point.series.name}：<b>${point.y}</b>`);
          }
          lines.push(`合计：<b>${total}</b>`);
          return lines.join('<br>');
        }
      },
      plotOptions: { column: { stacking: 'normal', borderWidth: 0, maxPointWidth: 72 } },
      series: SERIES.map(series => ({ name: series.name, color: series.color, data: [] }))
    });
    function render() {
      const startValue = start.valueAsNumber;
      const endValue = end.valueAsNumber;
      const valid = start.checkValidity() && end.checkValidity() &&
        Number.isFinite(startValue) && Number.isFinite(endValue) && startValue <= endValue;
      const selected = new Set(choices.filter(c => c.checked).map(c => c.value));
      const minimum = minCtrl.getValue();
      const result = chartData(points, axis, selected, valid ? startValue : Infinity, endValue, minimum);
      status.textContent = !valid ? '请选择有效范围，开始不能晚于结束。' : result.doctorDays
        ? `院内及远程 CT · ${result.doctorDays} 条医师日记录 · 报告与审核分别计数`
        : '所选范围内无数据。';
      scatter.update({
        yAxis: { min: minimum, startOnTick: false },
        exporting: minCtrl.exportingOptions(),
        series: scatterSeries(result.scatter, selected)
      }, false, true, false);
      const range = tenure ? '入职 ' + start.value + '–' + end.value + ' 天' : start.value + ' 至 ' + end.value;
      columns.setTitle({ text: 'CT 医师报告与审核总数' + (valid ? '（' + range + '）' : '') }, undefined, false);
      columns.xAxis[0].setCategories(result.categories, false);
      SERIES.forEach((_, index) => columns.series[index].setData(result.columns[index].data, false));
      scatter.xAxis[0].setExtremes(null, null, false);
      columns.xAxis[0].setExtremes(null, null, false);
      scatter.redraw();
      columns.redraw();
    }
    const toggle = initDoctorSelectionToggle({
      button: document.getElementById('doctor-select-all'),
      getCheckboxes: () => choices.filter(c => c.dataset.level !== '其它'),
      selectAll() {
        levels.forEach(c => { if (c.value !== '其它') c.checked = true; });
        applyLevels();
      },
      clear() {
        levels.forEach(c => { c.checked = false; });
        applyLevels();
      }
    });
    function applyLevels() {
      const selected = new Set(levels.filter(c => c.checked).map(c => c.value));
      choices.forEach(c => { c.checked = selected.has(c.dataset.level); });
      toggle.update();
      render();
    }
    levels.forEach(c => c.addEventListener('change', applyLevels));
    [start, end, list].forEach(field => field.addEventListener('change', render));
    document.getElementById('daily-reset').addEventListener('click', () => {
      start.value = inputValue(min);
      end.value = inputValue(max);
      render();
    });
    applyLevels();
  }
  main().catch(error => {
    console.error(error);
    document.getElementById('daily-status').textContent = '加载 CT 日统计失败，请刷新后重试。';
  });
})();
