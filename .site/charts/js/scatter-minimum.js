(function () {
  var langConfigured = false;

  function ensureChineseLang() {
    if (langConfigured || typeof Highcharts === 'undefined') return;
    langConfigured = true;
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
  }

  /**
   * 散点图纵轴最低下限控制器（默认 2，可调范围 1-10），
   * 与页面下拉框 #scatter-minimum 及 Highcharts 内置导出工具栏按钮双向同步。
   */
  window.createScatterMinimum = function createScatterMinimum(options) {
    options = options || {};
    ensureChineseLang();

    var min = options.min != null ? options.min : 1;
    var max = options.max != null ? options.max : 10;
    var defaultValue = options.defaultValue != null ? options.defaultValue : 2;
    var select = typeof options.select === 'string'
      ? document.getElementById(options.select)
      : (options.select || document.getElementById('scatter-minimum'));
    var onChange = typeof options.onChange === 'function' ? options.onChange : function () {};

    function clamp(val) {
      var n = parseInt(val, 10);
      if (isNaN(n)) return defaultValue;
      if (n < min) return min;
      if (n > max) return max;
      return n;
    }

    var current = clamp(select ? select.value : defaultValue);
    if (select) {
      select.value = String(current);
      select.addEventListener('change', function () {
        setValue(select.value);
      });
    }

    function setValue(val) {
      var next = clamp(val);
      current = next;
      if (select && Number(select.value) !== next) {
        select.value = String(next);
      }
      onChange(next);
    }

    function exportingOptions() {
      var menuItemDefinitions = {};
      var menuItems = [];
      for (var k = min; k <= max; k++) {
        (function (val) {
          var key = 'minThreshold' + val;
          menuItems.push(key);
          menuItemDefinitions[key] = {
            text: (val === current ? '✓ ' : '\u3000') + '最低下限 ≥ ' + val,
            onclick: function () {
              setValue(val);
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
            text: '下限刻度 ≥ ' + current + ' ▾',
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

    return {
      getValue: function () { return current; },
      setValue: setValue,
      exportingOptions: exportingOptions
    };
  };
})();
