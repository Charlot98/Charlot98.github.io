(function () {
  const DAY = 86400000;
  const SERIES = [
    { key: 'reviews', name: 'CT 审核总数', color: '#f59e0b' },
    { key: 'reports', name: 'CT 报告总数', color: '#4a90d9' }
  ];
  const TOTAL = { name: '报告+审核总数', color: '#2679b8' };
  const XRAY = {
    shots: { key: 'shots', name: '拍摄量', color: '#2679b8', unit: '张' },
    exposures: { key: 'exposures', name: '曝光量', color: '#2b908f', unit: '次' }
  };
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

  function chartData(rows, axis, doctors, min, max, minimum = 2, metric = null) {
    // CT roles are additive. X-ray counts are independent measurements.
    const series = metric ? [metric] : SERIES;
    const sum = row => metric ? row[metric.key] : row.reports + row.reviews;
    const selected = doctors instanceof Set ? doctors : doctors ? new Set([doctors]) : null;
    const points = [];
    const byDoctor = new Map();
    if (!metric && selected && min <= max) {
      for (const doctor of selected) byDoctor.set(doctor, { reports: 0, reviews: 0 });
    }
    let doctorDays = 0;
    for (const row of rows) {
      const x = axis === 'tenure' ? row.tenure : row.date;
      if (!Number.isFinite(x) || (axis === 'tenure' && x < 0) || x < min || x > max) continue;
      if (selected && !selected.has(row.doctor)) continue;
      const total = sum(row);
      if (!Number.isFinite(total)) continue;
      const totals = byDoctor.get(row.doctor) || {};
      for (const { key } of series) totals[key] = (totals[key] || 0) + row[key];
      if (total >= minimum) {
        points.push({ x, y: total, custom: row });
      }
      doctorDays++;
      byDoctor.set(row.doctor, totals);
    }
    const values = [...byDoctor].sort(([, a], [, b]) => sum(b) - sum(a));
    return {
      doctorDays,
      scatter: { ...(metric || TOTAL), data: points.sort((a, b) => a.x - b.x) },
      categories: values.map(([doctor]) => doctor),
      columns: series.map(item => ({ ...item, data: values.map(([, totals]) => totals[item.key]) }))
    };
  }

  function doctorGroups(roster, points, onlyWithData = false) {
    const seen = new Set(points.map(row => row.doctor));
    const regular = new Set(['预备','初级','中级','副高级','高级']);
    const groups = { main: [], other: [] };
    for (const [name, person] of roster) {
      const level = person['等级'];
      if (!name || (!seen.has(name) && (onlyWithData || (level !== '预备' && level !== '初级')))) continue;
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
    module.exports = { chartData, doctorGroups, scatterSeries, DAY, XRAY };
    return;
  }

  function records(csv) {
    const [header, ...rows] = parseCSV(csv);
    if (!header) return [];
    return rows.map(row => Object.fromEntries(header.map((label, index) => [label, row[index]])));
  }

  async function loadDaily(xray) {
    if (xray) {
      const { roster, rows } = await DashData.loadXrayDaily();
      return { roster, rows: rows.map(row => ({
        doctor: row.doctor_name, date: Date.parse(row.stat_date),
        shots: row.shot_count, exposures: row.exposure_count
      })) };
    }
    const [rosterCSV, dailyCSV] = await Promise.all([
      DashData.loadCSV('csv/ct_doctor_list.csv'),
      DashData.loadCSV('csv/ct_doctor_daily.csv')
    ]);
    return {
      roster: new Map(records(rosterCSV).map(row => [row['医生'], row])),
      rows: records(dailyCSV).map(row => ({
        doctor: row['医生'], date: Date.parse(row['日期']),
        reports: Number(row['报告数量']), reviews: Number(row['审核数量'])
      })).filter(row => Number.isFinite(row.reports) && Number.isFinite(row.reviews))
    };
  }

  function addPerson(container, { name, level }) {
    const label = document.createElement('label');
    label.className = 'doctor-checkbox-label';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'doctor-filter';
    input.dataset.level = level;
    input.value = name;
    label.append(input, name);
    container.append(label);
    return input;
  }

  function buildXrayFilters(list, roster, groups, render) {
    const choices = [];
    const people = [...groups.main, ...groups.other];
    for (const role of ['助理', '医师']) {
      const staff = people.filter(person => roster.get(person.name)['类型'] === role);
      if (!staff.length) continue;
      const section = document.createElement('section');
      section.dataset.role = role;
      section.setAttribute('aria-label', role);
      const header = document.createElement('div');
      header.className = 'filters';
      const grades = document.createElement('div');
      grades.className = 'filter-group';
      const title = document.createElement('span');
      title.className = 'filter-label';
      title.textContent = role + '（' + staff.length + '）';
      grades.append(title);
      const actions = document.createElement('span');
      actions.className = 'doctor-actions';
      const button = document.createElement('button');
      button.type = 'button';
      actions.append(button);
      header.append(grades, actions);
      const names = document.createElement('div');
      names.className = 'doctor-checkbox-list-main';
      section.append(header, names);

      const levels = [];
      for (const level of ['预备', '初级', '中级', '副高级', '高级', '其它']) {
        const members = staff.filter(person => person.level === level);
        if (!members.length) continue;
        const label = document.createElement('label');
        label.className = 'chip';
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'level-filter';
        checkbox.value = level;
        checkbox.setAttribute('aria-label', level + role);
        label.append(checkbox, level);
        grades.append(label);
        const inputs = members.map(person => {
          const input = addPerson(names, person);
          input.checked = true;
          input.parentElement.title = level + role;
          return input;
        });
        checkbox.addEventListener('change', () => {
          inputs.forEach(input => { input.checked = checkbox.checked; });
        });
        levels.push({ checkbox, inputs });
        choices.push(...inputs);
      }

      function syncSelection() {
        for (const { checkbox, inputs } of levels) {
          const count = inputs.filter(input => input.checked).length;
          checkbox.checked = count === inputs.length;
          checkbox.indeterminate = count > 0 && count < inputs.length;
        }
        const all = levels.every(item => item.checkbox.checked);
        button.textContent = all ? '取消全选' : '全选';
        button.setAttribute('aria-pressed', String(all));
        button.setAttribute('aria-label', button.textContent + role);
      }
      button.addEventListener('click', () => {
        const select = !levels.every(item => item.checkbox.checked);
        for (const { inputs } of levels) inputs.forEach(input => { input.checked = select; });
        syncSelection();
        render();
      });
      section.addEventListener('change', syncSelection);
      syncSelection();
      list.append(section);
    }
    return choices;
  }

  function buildCTFilters(list, groups) {
    const choices = [];
    for (const [group, people] of Object.entries(groups)) {
      if (!people.length) continue;
      const row = document.createElement('div');
      row.className = 'doctor-checkbox-list-' + group;
      if (group === 'other') {
        const heading = document.createElement('div');
        heading.className = 'doctor-checkbox-other-title';
        heading.textContent = '其它';
        row.append(heading);
      }
      for (const person of people) choices.push(addPerson(row, person));
      list.append(row);
    }
    return choices;
  }

  async function main() {
    const metricSelect = document.getElementById('xray-metric');
    const xray = !!metricSelect;
    const axis = new URLSearchParams(location.search).get('axis') === 'tenure' ? 'tenure' : 'date';
    const tenure = axis === 'tenure';
    const axisLabel = tenure ? '入职时长（天）' : xray ? '拍摄日期' : '检查日期';
    const title = (xray ? 'X 线拍摄人员工作量' : 'CT 日报告与审核数') + (tenure ? '（入职时长）' : '（正常日期）');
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
    if (xray && await DashAuth.isGuest()) {
      status.textContent = '请使用个人账号登录后查看拍摄人员工作量。';
      return;
    }
    const { roster, rows } = await loadDaily(xray);
    const points = rows.map(row => ({
      ...row, tenure: (row.date - Date.parse(roster.get(row.doctor)?.['入职时间'])) / DAY
    })).filter(row => roster.has(row.doctor) && Number.isFinite(row.date) &&
      (!tenure || (Number.isFinite(row.tenure) && row.tenure >= 0)));
    if (!points.length) {
      status.textContent = tenure ? '暂无可按入职时长统计的数据。' : '暂无日统计数据。';
      return;
    }
    const minCtrl = createScatterMinimum({ select: 'scatter-minimum', onChange: () => render() });
    const { min, max } = points.reduce((range, point) => {
      const x = point[axis];
      return { min: Math.min(range.min, x), max: Math.max(range.max, x) };
    }, { min: Infinity, max: -Infinity });
    const formatDate = value => new Date(value).toISOString().slice(0, 10);
    const coverage = {};
    if (xray) {
      for (const { key, name } of Object.values(XRAY)) {
        const dates = points.filter(row => Number.isFinite(row[key])).map(row => row.date);
        coverage[key] = dates.length ? `${name}记录：${formatDate(dates[0])} 至 ${formatDate(dates[dates.length - 1])}` : '';
      }
    }
    const formatX = value => tenure ? value + ' 天' : formatDate(value);
    const escapeText = value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const inputValue = value => tenure ? String(value) : formatDate(value);
    start.min = end.min = inputValue(min);
    start.max = end.max = inputValue(max);
    start.value = inputValue(tenure ? min : Math.max(min, max - 29 * DAY));
    end.value = inputValue(tenure ? Math.min(max, min + 365) : max);
    const groups = doctorGroups(roster, points, xray);
    const choices = xray ? buildXrayFilters(list, roster, groups, render) : buildCTFilters(list, groups);

    const xAxis = { type: tenure ? 'linear' : 'datetime', title: { text: axisLabel } };
    const yAxis = { min: 0, allowDecimals: false, title: { text: xray ? '张' : '份数' } };
    const scatter = Highcharts.chart('daily-scatter', {
      chart: { type: 'scatter', zooming: { type: 'xy' } },
      title: { text: xray ? '每日拍摄量' : '当日报告与审核总数', align: 'left', x: 10 },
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
          const { doctor, date, reports, reviews, shots, exposures } = this.point.custom;
          const header = `${escapeText(doctor)} · ${formatDate(date)}${tenure ? ' · 入职 ' + formatX(this.x) : ''}`;
          if (xray) return header + `<br>拍摄量：<b>${shots ?? '未记录'}</b><br>曝光量：<b>${exposures ?? '未记录'}</b>`;
          return header + `<br>总数：<b>${this.y}</b><br>报告数：${reports}<br>审核数：${reviews}`;
        }
      },
      plotOptions: {
        scatter: { zIndex: 2, marker: { radius: 4, symbol: 'circle' }, turboThreshold: 0 }
      },
      series: []
    });
    const columns = Highcharts.chart('daily-columns', {
      chart: { type: 'column', zooming: { type: 'x' } },
      title: { text: null },
      legend: { enabled: !xray },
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
          if (!xray) lines.push(`合计：<b>${total}</b>`);
          return lines.join('<br>');
        }
      },
      plotOptions: { column: { stacking: 'normal', borderWidth: 0, maxPointWidth: 72 } },
      series: []
    });
    function render() {
      const startValue = start.valueAsNumber;
      const endValue = end.valueAsNumber;
      const valid = start.checkValidity() && end.checkValidity() &&
        Number.isFinite(startValue) && Number.isFinite(endValue) && startValue <= endValue;
      const selected = new Set(choices.filter(c => c.checked).map(c => c.value));
      const minimum = minCtrl.getValue();
      const metric = xray ? XRAY[metricSelect.value] : null;
      const result = chartData(points, axis, selected, valid ? startValue : Infinity, endValue, minimum, metric);
      const unit = metric ? metric.unit : '份数';
      if (!valid) {
        status.textContent = '请选择有效范围，开始不能晚于结束。';
      } else if (xray) {
        const summary = result.doctorDays
          ? `${result.categories.length} 人 · ${result.doctorDays} 条人日记录 · ${result.scatter.data.length} 个散点 · 下限不影响个人合计`
          : selected.size ? '所选范围内无记录' : '请选择拍摄人员';
        status.textContent = [coverage[metric.key], summary].filter(Boolean).join(' · ');
      } else {
        status.textContent = result.doctorDays
          ? `院内及远程 CT · ${result.doctorDays} 条医师日记录 · 报告与审核分别计数`
          : '所选范围内无数据。';
      }
      scatter.update({
        title: { text: xray ? '每日' + metric.name : '当日报告与审核总数' },
        yAxis: { min: minimum, startOnTick: false, title: { text: unit } },
        exporting: minCtrl.exportingOptions(),
        series: scatterSeries(result.scatter, selected)
      }, false, true, false);
      const range = tenure ? '入职 ' + start.value + '–' + end.value + ' 天' : start.value + ' 至 ' + end.value;
      const columnTitle = xray ? 'X 线个人' + metric.name + '合计' : 'CT 医师报告与审核总数';
      columns.update({
        title: { text: columnTitle + (valid ? '（' + range + '）' : '') },
        xAxis: { categories: result.categories },
        yAxis: { title: { text: unit } },
        series: result.columns
      }, false, true, false);
      scatter.xAxis[0].setExtremes(null, null, false);
      if (xray) scatter.yAxis[0].setExtremes(minimum, null, false);
      columns.xAxis[0].setExtremes(null, null, false);
      scatter.redraw();
      columns.redraw();
    }
    [start, end, list].forEach(field => field.addEventListener('change', render));
    document.getElementById('daily-reset').addEventListener('click', () => {
      start.value = inputValue(min);
      end.value = inputValue(max);
      render();
    });
    if (xray) {
      metricSelect.addEventListener('change', render);
      render();
      return;
    }
    const levels = [...document.querySelectorAll('.level-filter')];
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
    applyLevels();
  }
  main().catch(error => {
    console.error(error);
    document.getElementById('daily-status').textContent = '加载日统计失败，请刷新后重试。';
  });
})();
