loadCSV('csv/doctor_workload_by_level.csv', function (csv) {
  var rows = parseCSV(csv);
  if (rows.length <= 1) {
    alert('csv/doctor_workload_by_level.csv 内容为空或只有表头');
    return;
  }

  var header = rows[0].map(function (h) { return (h || '').trim(); });
  var idxDate = header.indexOf('日期');
  var idxLevel = header.indexOf('医生等级');
  var idxCount = header.indexOf('每日人均病例量');
  if (idxCount === -1) idxCount = header.indexOf('每日病例量'); // 兼容旧表头
  var idxFee = header.indexOf('每日人均费用');
  if (idxFee === -1) idxFee = header.indexOf('每日总费用'); // 兼容旧表头
  var idxRatio = header.indexOf('每日费用病例比');
  var idxCntLv = header.indexOf('该等级医生数量');
  var idxNature = header.indexOf('日期性质');
  if (idxNature === -1) idxNature = header.indexOf('工作日/周末'); // 兼容旧表头

  if (idxDate === -1 || idxLevel === -1 || idxCount === -1) {
    alert('CSV 表头中缺少 必要列：日期 / 医生等级 / 每日人均病例量');
    return;
  }

  var seriesMap = {};
  var overallDaily = {};
  var rawRows = [];

  for (var i = 1; i < rows.length; i++) {
    var cols = rows[i];
    if (!cols || !cols.length) continue;
    var dateStr = cols[idxDate];
    var level = cols[idxLevel] || '';
    var count = parseFloat(cols[idxCount] || '0');
    var fee = idxFee >= 0 ? parseFloat(cols[idxFee] || '0') : 0;
    var ratio = idxRatio >= 0 ? parseFloat(cols[idxRatio] || '0') : 0;
    var lvlCnt = idxCntLv >= 0 ? parseInt(cols[idxCntLv] || '0', 10) : 0;
    var nature = idxNature >= 0 ? (cols[idxNature] || '') : '';

    if (!dateStr || !level) continue;
    var monthKey = dateStr.substring(0, 7);
    rawRows.push({ cols: cols, _monthKey: monthKey });
    var parts = dateStr.split('-');
    if (parts.length < 3) continue;
    var year = parseInt(parts[0], 10);
    var month = parseInt(parts[1], 10) - 1;
    var day = parseInt(parts[2], 10);
    if (isNaN(year) || isNaN(month) || isNaN(day)) continue;
    var xVal = Date.UTC(year, month, day);

    if (!seriesMap[level]) seriesMap[level] = [];
    seriesMap[level].push({
      x: xVal, y: count, level: level, fee: fee, ratio: ratio,
      levelCount: lvlCnt, dateNature: nature
    });

    var dateKey = dateStr;
    if (!overallDaily[dateKey]) {
      overallDaily[dateKey] = { x: xVal, sumCases: 0, sumDocs: 0, sumFees: 0 };
    }
    overallDaily[dateKey].sumCases += count * lvlCnt;
    overallDaily[dateKey].sumDocs += lvlCnt;
    overallDaily[dateKey].sumFees += fee * lvlCnt;
  }

  var overallSeries = [];
  Object.keys(overallDaily).sort().forEach(function (k) {
    var o = overallDaily[k];
    var avg = o.sumDocs ? (o.sumCases / o.sumDocs) : 0;
    var avgFee = o.sumDocs ? (o.sumFees / o.sumDocs) : 0;
    overallSeries.push({
      x: o.x, y: avg, level: '全部', fee: avgFee,
      ratio: avg > 0 ? (avgFee / avg) : 0, levelCount: o.sumDocs, dateNature: ''
    });
  });
  if (overallSeries.length) seriesMap['全部'] = overallSeries;

  var monthSet = {};
  Object.keys(seriesMap).forEach(function (lvl) {
    seriesMap[lvl].forEach(function (p) {
      var d = new Date(p.x);
      p._monthKey = d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2);
      monthSet[p._monthKey] = true;
    });
  });
  var months = Object.keys(monthSet).sort();

  var minStartMonth = '2023-10';
  if (months.length && months[0] > minStartMonth) {
    var filled = [];
    var y = 2023, m = 10;
    var target = months[0];
    while (true) {
      var key = y + '-' + ('0' + m).slice(-2);
      if (key >= target) break;
      filled.push(key);
      m++; if (m > 12) { m = 1; y++; }
    }
    months = filled.concat(months);
  }

  Highcharts.setOptions({
    lang: {
      contextButtonTitle: '图表菜单',
      minimumButtonTitle: '切换纵轴最低下限刻度（1-10）',
      viewFullscreen: '全屏查看',
      exitFullscreen: '退出全屏',
      printChart: '打印图表',
      downloadPNG: '下载 PNG 图片',
      downloadJPEG: '下载 JPEG 图片',
      downloadPDF: '下载 PDF 文档',
      downloadSVG: '下载 SVG 矢量图',
      resetZoom: '重置缩放',
      resetZoomTitle: '重置缩放比例为 1:1'
    }
  });

  var MIN_THRESHOLD_LOWER = 1;
  var MIN_THRESHOLD_UPPER = 10;
  var DEFAULT_MIN_THRESHOLD = 2;
  var minimumSelect = document.getElementById('scatter-minimum');
  var chartInstance = null;

  function clampMinimum(val) {
    var n = parseInt(val, 10);
    if (isNaN(n)) return DEFAULT_MIN_THRESHOLD;
    if (n < MIN_THRESHOLD_LOWER) return MIN_THRESHOLD_LOWER;
    if (n > MIN_THRESHOLD_UPPER) return MIN_THRESHOLD_UPPER;
    return n;
  }

  var currentMinimum = clampMinimum(minimumSelect ? minimumSelect.value : DEFAULT_MIN_THRESHOLD);
  if (minimumSelect) {
    minimumSelect.value = String(currentMinimum);
    minimumSelect.addEventListener('change', function () {
      setMinimum(minimumSelect.value);
    });
  }

  function setMinimum(val) {
    var next = clampMinimum(val);
    currentMinimum = next;
    if (minimumSelect && Number(minimumSelect.value) !== next) {
      minimumSelect.value = String(next);
    }
    renderCharts();
  }

  var startSel = document.getElementById('start-month');
  var endSel = document.getElementById('end-month');
  months.forEach(function (m) {
    var opt1 = document.createElement('option');
    opt1.value = m; opt1.textContent = m; startSel.appendChild(opt1);
    var opt2 = document.createElement('option');
    opt2.value = m; opt2.textContent = m; endSel.appendChild(opt2);
  });
  if (months.length) {
    startSel.value = months.indexOf(minStartMonth) >= 0 ? minStartMonth : months[0];
    endSel.value = months[months.length - 1];
  }
  initMonthQuickRange({
    months: months,
    startSel: startSel,
    endSel: endSel,
    onApply: renderCharts
  });

  var order = ['预备', '初级', '中级', '副高级', '高级'];
  var levelColors = { '预备': '#7cb5ec', '初级': '#434348', '中级': '#90ed7d', '副高级': '#b784d7', '高级': '#f7a35c', '全部': '#95a5a6' };

  function buildSeriesFromMap(map, visibleById) {
    var result = [];
    order.forEach(function (lvl) {
      if (!map[lvl]) return;
      var dataArr = map[lvl].slice();
      dataArr.sort(function (a, b) { return a.x - b.x; });
      var id = 'level-' + lvl;
      var item = { name: lvl, id: id, data: dataArr };
      if (visibleById && Object.prototype.hasOwnProperty.call(visibleById, id)) {
        item.visible = visibleById[id];
      }
      result.push(item);
    });
    Object.keys(map).forEach(function (lvl) {
      if (order.indexOf(lvl) !== -1) return;
      var dataArr = map[lvl].slice();
      dataArr.sort(function (a, b) { return a.x - b.x; });
      var id = lvl === '全部' ? 'level-全部' : undefined;
      var key = id || lvl;
      var item = { name: lvl, id: id, data: dataArr };
      if (visibleById && Object.prototype.hasOwnProperty.call(visibleById, key)) {
        item.visible = visibleById[key];
      }
      result.push(item);
    });
    return result;
  }

  function filterMapByRange(map, startMonth, endMonth, minimum) {
    var out = {};
    Object.keys(map).forEach(function (lvl) {
      var pts = map[lvl].filter(function (p) {
        return p._monthKey >= startMonth && p._monthKey <= endMonth && p.y >= minimum;
      });
      if (pts.length) out[lvl] = pts;
    });
    return out;
  }

  /** 多项式回归曲线：data = [{x, y}...]，degree=2 时 y ≈ a + b*t + c*t²，t 为归一化 x */
  function polynomialRegression(data, xKey, yKey, degree) {
    xKey = xKey || 'x'; yKey = yKey || 'y';
    degree = degree || 2;
    var n = data.length;
    if (n <= degree) return null;
    var xs = data.map(function (p) { return p[xKey]; });
    var xMin = Math.min.apply(null, xs);
    var xMax = Math.max.apply(null, xs);
    var xRange = xMax - xMin;
    if (xRange < 1e-10) return null;
    var pow = function (t, k) { var r = 1; while (k--) r *= t; return r; };
    var order = degree + 1;
    var A = []; for (var i = 0; i < order; i++) { A[i] = []; for (var j = 0; j < order; j++) A[i][j] = 0; }
    var B = []; for (i = 0; i < order; i++) B[i] = 0;
    for (i = 0; i < n; i++) {
      var t = (data[i][xKey] - xMin) / xRange;
      var y = data[i][yKey];
      for (var r = 0; r < order; r++) {
        for (var c = 0; c < order; c++) A[r][c] += pow(t, r + c);
        B[r] += y * pow(t, r);
      }
    }
    var coeffs = solve3(A, B);
    if (!coeffs) return null;
    return { coeffs: coeffs, xMin: xMin, xMax: xMax, xRange: xRange };
  }

  function solve3(A, B) {
    var n = 3;
    var m = [];
    for (var i = 0; i < n; i++) {
      m[i] = [];
      for (var j = 0; j < n; j++) m[i][j] = A[i][j];
      m[i][n] = B[i];
    }
    for (var k = 0; k < n; k++) {
      var max = 0, idx = -1;
      for (i = k; i < n; i++) { var v = Math.abs(m[i][k]); if (v > max) { max = v; idx = i; } }
      if (idx < 0 || max < 1e-12) return null;
      if (idx !== k) { var tmp = m[k]; m[k] = m[idx]; m[idx] = tmp; }
      for (i = k + 1; i < n; i++) {
        var f = m[i][k] / m[k][k];
        for (j = k; j <= n; j++) m[i][j] -= f * m[k][j];
      }
    }
    var x = [];
    for (i = n - 1; i >= 0; i--) {
      var s = m[i][n];
      for (j = i + 1; j < n; j++) s -= m[i][j] * x[j];
      x[i] = s / m[i][i];
    }
    return x;
  }

  /** 根据多项式回归系数生成曲线数据点 */
  function regressionCurveData(data, result, xKey, yKey, numPoints) {
    xKey = xKey || 'x'; yKey = yKey || 'y';
    numPoints = numPoints || 120;
    if (!result || !result.coeffs || data.length < 2) return [];
    var xMin = result.xMin, xRange = result.xRange, c = result.coeffs;
    var out = [];
    for (var i = 0; i < numPoints; i++) {
      var x = xMin + (i / (numPoints - 1)) * xRange;
      var t = (x - xMin) / xRange;
      var y = c[0] + c[1] * t + c[2] * t * t;
      out.push([x, y]);
    }
    return out;
  }

  /** 为 levels 等级生成回归曲线序列（病例量 y） */
  function buildRegressionSeries(filteredMap, levels, visibleById) {
    levels = levels || order.concat(['全部']);
    var arr = [];
    levels.forEach(function (lvl) {
      var pts = filteredMap[lvl];
      if (!pts || pts.length < 3) return;
      var result = polynomialRegression(pts, 'x', 'y', 2);
      if (!result) return;
      var lineData = regressionCurveData(pts, result, 'x', 'y');
      var parentId = 'level-' + lvl;
      var item = {
        id: 'reg-' + lvl,
        name: lvl + ' 回归曲线',
        type: 'spline',
        data: lineData,
        marker: { enabled: false },
        lineWidth: 2,
        color: levelColors[lvl] || '#666',
        showInLegend: false,
        linkedTo: parentId,
        enableMouseTracking: true
      };
      if (visibleById && Object.prototype.hasOwnProperty.call(visibleById, parentId)) {
        item.visible = visibleById[parentId];
      }
      arr.push(item);
    });
    return arr;
  }

  /** 构建 Highcharts 内置导出工具栏（含纵轴最低下限刻度 1-10 切换菜单） */
  function buildExportingOptions(minimum) {
    var menuItemDefinitions = {};
    var menuItems = [];
    for (var k = MIN_THRESHOLD_LOWER; k <= MIN_THRESHOLD_UPPER; k++) {
      (function (val) {
        var key = 'minThreshold' + val;
        menuItems.push(key);
        menuItemDefinitions[key] = {
          text: (val === minimum ? '✓ ' : '\u3000') + '最低下限 ≥ ' + val,
          onclick: function () {
            setMinimum(val);
          }
        };
      })(k);
    }
    return {
      enabled: true,
      menuItemDefinitions: menuItemDefinitions,
      buttons: {
        contextButton: {
          align: 'right',
          verticalAlign: 'top'
        },
        minimumButton: {
          text: '下限刻度 ≥ ' + minimum + ' ▾',
          titleKey: 'minimumButtonTitle',
          className: 'highcharts-minimum-button',
          menuClassName: 'highcharts-minimum-menu',
          symbol: null,
          align: 'right',
          verticalAlign: 'top',
          y: -1,
          theme: {
            fill: '#f7f9fc',
            stroke: '#d0d7de',
            'stroke-width': 1,
            r: 4,
            padding: 6,
            style: {
              color: '#24292f',
              fontSize: '12px',
              fontWeight: '500'
            },
            states: {
              hover: { fill: '#eaeef2', stroke: '#afb8c1' },
              select: { fill: '#e2e8f0', stroke: '#8c959f' }
            }
          },
          menuItems: menuItems
        }
      }
    };
  }

  function renderCharts() {
    if (!months.length) return;
    var startMonth = startSel.value;
    var endMonth = endSel.value;
    if (startMonth > endMonth) {
      var tmp = startMonth; startMonth = endMonth; endMonth = tmp;
    }
    var sameMonthRange = (startMonth === endMonth);
    var minimum = currentMinimum;

    var visibleById = {};
    if (chartInstance && chartInstance.series) {
      chartInstance.series.forEach(function (s) {
        if (s.type === 'scatter') {
          visibleById[s.options.id || s.name] = s.visible;
        }
      });
    }

    var filteredMap = filterMapByRange(seriesMap, startMonth, endMonth, minimum);
    var seriesForCounts = buildSeriesFromMap(filteredMap, visibleById);
    var regressionCounts = buildRegressionSeries(filteredMap, null, visibleById);
    var allSeriesCounts = seriesForCounts.concat(regressionCounts);

    var xAxisOpts = {
      type: 'datetime',
      title: { text: null },
      tickInterval: sameMonthRange ? 24 * 3600 * 1000 * 10 : 30 * 24 * 3600 * 1000,
      labels: {
        formatter: function () {
          return sameMonthRange
            ? Highcharts.dateFormat('%Y-%m-%d', this.value)
            : Highcharts.dateFormat('%Y-%m', this.value);
        }
      }
    };
    var yAxisOpts = {
      title: { text: '平均病例数' },
      min: minimum,
      startOnTick: false,
      allowDecimals: false
    };
    var exportingOpts = buildExportingOptions(minimum);

    if (chartInstance) {
      chartInstance.update({
        xAxis: xAxisOpts,
        yAxis: yAxisOpts,
        exporting: exportingOpts,
        series: allSeriesCounts
      }, true, true, false);
      return;
    }

    chartInstance = Highcharts.chart('container-levels', {
      chart: { type: 'scatter', zooming: { type: 'xy' } },
      title: { text: null },
      xAxis: xAxisOpts,
      yAxis: yAxisOpts,
      exporting: exportingOpts,
      legend: { layout: 'horizontal', align: 'left', verticalAlign: 'top', x: 36, y: 0 },
      credits: { enabled: false },
      tooltip: {
        useHTML: true, headerFormat: '',
        pointFormatter: function () {
          if (this.level == null) {
            return '日期：<b>' + Highcharts.dateFormat('%Y-%m-%d', this.x) + '</b><br/>预测病例量：<b>' + this.y.toFixed(2) + '</b>';
          }
          return '日期：<b>' + Highcharts.dateFormat('%Y-%m-%d', this.x) + '</b><br/>' +
            '医生等级：' + this.level + '<br/>每日人均病例量：<b>' + this.y + '</b><br/>' +
            '每日总费用（人均）：' + this.fee.toFixed(2) + '<br/>' +
            '每日费用病例比：' + this.ratio.toFixed(2) + '<br/>' +
            '该等级医生数量：' + this.levelCount + '<br/>日期性质：' + (this.dateNature || '');
        }
      },
      plotOptions: {
        scatter: { marker: { enabled: true, radius: 3, symbol: 'circle' } },
        series: { turboThreshold: 0 }
      },
      series: allSeriesCounts
    });

  }

  renderCharts();
  startSel.addEventListener('change', renderCharts);
  endSel.addEventListener('change', renderCharts);

  document.getElementById('export-excel-btn').onclick = function () {
    var startMonth = startSel.value;
    var endMonth = endSel.value;
    if (startMonth > endMonth) { var t = startMonth; startMonth = endMonth; endMonth = t; }
    var filtered = rawRows.filter(function (r) {
      return r._monthKey >= startMonth && r._monthKey <= endMonth;
    });
    var rows = filtered.map(function (r) { return r.cols; });
    if (!rows.length) {
      alert('当前日期范围内没有数据可导出');
      return;
    }
    downloadExcel(header, rows, 'doctor_workload_by_level_' + startMonth + '_' + endMonth + '.xlsx');
  };
});
