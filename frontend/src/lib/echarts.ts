/** ECharts 按需模块加载：只有页面出现图表时才下载对应模块。 */

type CoreModule = typeof import("echarts/core");

let loader: Promise<CoreModule> | null = null;

export function loadECharts(): Promise<CoreModule> {
  if (!loader) {
    loader = Promise.all([
      import("echarts/core"),
      import("echarts/charts"),
      import("echarts/components"),
      import("echarts/renderers"),
    ])
      .then(([core, charts, components, renderers]) => {
        core.use([
          charts.LineChart,
          charts.BarChart,
          charts.PieChart,
          charts.ScatterChart,
          charts.RadarChart,
          charts.FunnelChart,
          charts.GaugeChart,
          charts.HeatmapChart,
          charts.BoxplotChart,
          charts.CandlestickChart,
          components.TitleComponent,
          components.TooltipComponent,
          components.GridComponent,
          components.LegendComponent,
          components.DataZoomComponent,
          components.VisualMapComponent,
          components.AriaComponent,
          // 图表 annotations 依赖 markLine / markArea / markPoint，按需模式下必须显式注册，否则会被静默忽略
          components.MarkLineComponent,
          components.MarkAreaComponent,
          components.MarkPointComponent,
          renderers.CanvasRenderer,
        ]);
        return core;
      })
      .catch((error) => {
        loader = null;
        throw error;
      });
  }
  return loader;
}
