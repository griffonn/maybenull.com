/*
 * maybenull chart theme for Plotly. Load it in a post before the chart script:
 *
 *   <script src="https://cdn.plot.ly/plotly-2.35.2.min.js"></script>
 *   <script src="/js/chart-theme.js"></script>
 *
 * Then:
 *
 *   var t = mnChart.theme();                // colors and fonts from the design tokens
 *   var lay = mnChart.layout(t, {height: 420, title: 'Validation loss'});
 *   lay.xaxis = mnChart.axis(t, {title: mnChart.axisTitle(t, 'step')});
 *   trace.line = {color: t.series[0], width: 2};   // series in fixed order, never cycled
 *   Plotly.react(el, traces, lay, mnChart.config);
 *   mnChart.onThemeChange(redraw);           // redraw when the OS flips light/dark
 *
 * Colors come from src/styles/tokens.css (--chart-1 … --chart-8, --fg, --muted,
 * --line, …). See DESIGN.md, "Charts".
 */
(function () {
  function css(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  function theme() {
    var series = [];
    for (var i = 1; i <= 8; i++) series.push(css('--chart-' + i));
    return {
      fg: css('--fg'),
      muted: css('--muted'),
      grid: css('--line'),
      axis: css('--line-strong'),
      bg: css('--bg'),
      raised: css('--raised'),
      ref: css('--chart-ref'),
      accent: css('--accent'),
      font: css('--sans') || 'system-ui, sans-serif',
      mono: css('--mono') || 'ui-monospace, monospace',
      series: series,
    };
  }

  function axis(t, extra) {
    return Object.assign(
      {
        gridcolor: t.grid,
        linecolor: t.axis,
        zerolinecolor: t.axis,
        tickfont: { color: t.muted, family: t.font },
        automargin: true,
      },
      extra || {},
    );
  }

  function axisTitle(t, text) {
    return { text: text, font: { color: t.muted, size: 12 }, standoff: 6 };
  }

  /* opts: height, title, narrow (bool), bottom (px for the legend under the plot) */
  function layout(t, opts) {
    opts = opts || {};
    var lay = {
      height: opts.height || 420,
      paper_bgcolor: 'rgba(0,0,0,0)',
      plot_bgcolor: 'rgba(0,0,0,0)',
      hovermode: 'closest',
      font: { family: t.font, color: t.fg, size: 12 },
      hoverlabel: { bgcolor: t.raised, bordercolor: t.grid, font: { family: t.font, color: t.fg, size: 12 } },
      margin: { l: 56, r: 10, t: opts.title ? 34 : 10, b: opts.bottom || 110 },
      legend: { orientation: 'h', x: 0, y: opts.narrow ? -0.2 : -0.22, yanchor: 'top', font: { color: t.fg } },
      annotations: [],
      shapes: [],
    };
    if (opts.title) lay.title = { text: opts.title, font: { size: 14, color: t.fg }, x: 0, xanchor: 'left' };
    return lay;
  }

  /* A dashed horizontal reference line with a right-aligned label, e.g. a baseline. */
  function refLine(t, lay, y, label) {
    lay.shapes.push({ type: 'line', xref: 'x domain', x0: 0, x1: 1, yref: 'y', y0: y, y1: y, line: { color: t.ref, width: 1.5, dash: 'dash' } });
    if (label) {
      lay.annotations.push({ text: label, xref: 'x domain', x: 1, xanchor: 'right', yref: 'y', y: y, yanchor: 'bottom', showarrow: false, font: { color: t.muted, size: 11 } });
    }
  }

  function onThemeChange(fn) {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', fn);
  }

  window.mnChart = {
    theme: theme,
    axis: axis,
    axisTitle: axisTitle,
    layout: layout,
    refLine: refLine,
    onThemeChange: onThemeChange,
    config: { responsive: true, displayModeBar: false },
  };
})();
