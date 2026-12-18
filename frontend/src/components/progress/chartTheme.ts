/** Chart styling for the dark theme. Validated pair on the card surface (#141716):
 * green #16a34a and blue #338ced (CVD ΔE 24.8). A single series uses the brand accent. */
export const CHART = {
  accent: '#22c55e',
  primary: '#16a34a',
  secondary: '#338ced',
  muted: '#6b736f',
  grid: '#2a2f2c',
  axis: '#9aa39e',
  surface: '#141716',
  tooltipBg: '#1d211f',
} as const

export const axisProps = {
  stroke: CHART.axis,
  tick: { fill: CHART.axis, fontSize: 12 },
  tickLine: false,
  axisLine: false,
} as const

export const tooltipProps = {
  contentStyle: {
    background: CHART.tooltipBg,
    border: `1px solid ${CHART.grid}`,
    borderRadius: 12,
    color: '#f5f5f5',
    fontSize: 13,
  },
  labelStyle: { color: CHART.axis },
  itemStyle: { color: '#f5f5f5' },
  cursor: { stroke: CHART.grid, fill: 'rgba(255,255,255,0.04)' },
} as const
