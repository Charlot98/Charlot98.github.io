(function () {
  var langConfigured = false;
  var HOVER_BLUE = 'rgba(0, 156, 219, 0.85)';
  var STORAGE_KEY = 'vetvault.scatterMinimum';

  function readStored() {
    try {
      var raw = window.localStorage && window.localStorage.getItem(STORAGE_KEY);
      if (raw != null && raw !== '') return raw;
    } catch (e) {}
    return null;
  }

  function writeStored(val) {
    try {
      if (window.localStorage) window.localStorage.setItem(STORAGE_KEY, String(val));
    } catch (e) {}
  }

  function syncInitialSelect() {
    var stored = readStored();
    if (stored === null) return;
    var n = parseInt(stored, 10);
    if (isNaN(n) || n < 1 || n > 10) return;
    var el = document.getElementById('scatter-minimum');
    if (el) el.value = String(n);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', syncInitialSelect);
  } else {
    syncInitialSelect();
  }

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
      },
      navigation: {
        menuStyle: {
          border: 'none',
          background: '#ffffff',
          padding: '4px 0',
          boxShadow: '0 4px 16px rgba(17, 24, 39, 0.12)',
          borderRadius: '0'
        },
        menuItemStyle: {
          padding: '4px 14px',
          background: 'transparent',
          color: '#111827',
          fontSize: '14px',
          transition: 'background-color 0.15s ease, color 0.15s ease'
        },
        menuItemHoverStyle: {
          background: HOVER_BLUE,
          color: '#111827'
        }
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

    var stored = readStored();
    var current = clamp(stored !== null ? stored : (select ? select.value : defaultValue));
    if (select) {
      select.value = String(current);
      select.addEventListener('change', function () {
        setValue(select.value);
      });
    }

    function setValue(val, skipPersist) {
      var next = clamp(val);
      current = next;
      if (!skipPersist) {
        writeStored(next);
      }
      if (select && Number(select.value) !== next) {
        select.value = String(next);
      }
      onChange(next);
    }

    window.addEventListener('storage', function (ev) {
      if (!ev || ev.key !== STORAGE_KEY || ev.newValue == null) return;
      var next = clamp(ev.newValue);
      if (next !== current) {
        setValue(next, true);
      }
    });

    function exportingOptions() {
      var menuItemDefinitions = {};
      var menuItems = [];
      for (var k = min; k <= max; k++) {
        (function (val) {
          var key = 'minThreshold' + val;
          menuItems.push(key);
          menuItemDefinitions[key] = {
            text: String(val),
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
            verticalAlign: 'top',
            theme: {
              fill: 'transparent',
              stroke: 'none',
              'stroke-width': 0,
              r: 0,
              states: {
                hover: { fill: HOVER_BLUE, stroke: 'none' },
                select: { fill: HOVER_BLUE, stroke: 'none' }
              }
            }
          },
          minimumButton: {
            text: String(current),
            titleKey: 'minimumButtonTitle',
            className: 'highcharts-minimum-button',
            menuClassName: 'highcharts-minimum-menu',
            symbol: null,
            align: 'right',
            verticalAlign: 'top',
            y: -2,
            theme: {
              fill: 'transparent',
              stroke: 'none',
              'stroke-width': 0,
              r: 0,
              padding: 4,
              style: {
                color: '#111827',
                fontSize: '18px',
                fontWeight: '400',
                cursor: 'pointer'
              },
              states: {
                hover: {
                  fill: HOVER_BLUE,
                  stroke: 'none',
                  'stroke-width': 0,
                  style: { color: '#111827' }
                },
                select: {
                  fill: HOVER_BLUE,
                  stroke: 'none',
                  'stroke-width': 0,
                  style: { color: '#111827' }
                }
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
