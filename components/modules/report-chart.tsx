'use client';

import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { BoardChart } from '@/lib/reports/board/types';

const chartColors = ['#148d7b', '#193c50', '#d49c38', '#d55b4c'];
const formatNumber = (value: number) =>
  new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(value);

export function ReportChart({
  chart,
  compact = false,
}: {
  chart: BoardChart;
  compact?: boolean;
}) {
  const rows = chart.labels.map((label, index) => ({
    label,
    ...Object.fromEntries(
      chart.series.map((series, seriesIndex) => [
        `series${seriesIndex}`,
        series.values[index] ?? 0,
      ]),
    ),
  }));
  const common = {
    data: rows,
    margin: { top: 14, right: 12, left: 12, bottom: 6 },
    accessibilityLayer: true,
  };
  const grid = <CartesianGrid vertical={false} stroke="#e4eaec" />;
  const xAxis = (
    <XAxis
      dataKey="label"
      tick={{ fill: '#526572', fontSize: 12 }}
      axisLine={false}
      tickLine={false}
      interval="preserveStartEnd"
      minTickGap={8}
      height={38}
    />
  );
  const yAxis = (
    <YAxis
      tick={{ fill: '#526572', fontSize: 12 }}
      tickFormatter={formatNumber}
      axisLine={false}
      tickLine={false}
      width={76}
      allowDecimals={!['PO', 'proyek'].includes(chart.unit)}
    />
  );
  const tooltip = (
    <Tooltip
      formatter={(value, name) => [
        `${formatNumber(Number(value))} ${chart.unit}`,
        String(name),
      ]}
      contentStyle={{
        border: '1px solid #dbe4e8',
        borderRadius: 8,
        fontSize: 13,
        color: '#17364a',
      }}
    />
  );
  const legend = (
    <Legend
      iconType="circle"
      iconSize={9}
      wrapperStyle={{ fontSize: 13, paddingTop: 8 }}
    />
  );
  return (
    <section aria-label={chart.title} className="min-w-0">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[clamp(0.85rem,1.5cqw,1.1rem)] font-semibold text-[#17364a]">
          {chart.title}
        </h3>
        <span className="text-xs text-slate-500">Satuan: {chart.unit}</span>
      </div>
      <div
        className={`${compact ? 'h-[clamp(180px,22cqw,260px)]' : 'h-[clamp(230px,30cqw,380px)]'} min-w-0`}
      >
        <ResponsiveContainer
          width="100%"
          height="100%"
          minWidth={1}
          initialDimension={{ width: 900, height: 300 }}
        >
          {chart.kind === 'line' ? (
            <LineChart {...common}>
              {grid}
              {xAxis}
              {yAxis}
              {tooltip}
              {legend}
              {chart.series.map((series, index) => (
                <Line
                  key={`${index}-${series.name}`}
                  name={series.name}
                  dataKey={`series${index}`}
                  stroke={
                    series.color ?? chartColors[index % chartColors.length]
                  }
                  strokeWidth={3}
                  dot={{ r: 3 }}
                  type="linear"
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          ) : (
            <BarChart {...common} barGap={4}>
              {grid}
              {xAxis}
              {yAxis}
              {tooltip}
              {legend}
              {chart.series.map((series, index) => (
                <Bar
                  key={`${index}-${series.name}`}
                  name={series.name}
                  dataKey={`series${index}`}
                  fill={series.color ?? chartColors[index % chartColors.length]}
                  radius={[3, 3, 0, 0]}
                  maxBarSize={44}
                  isAnimationActive={false}
                />
              ))}
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
      <details className="mt-2 text-xs text-slate-600 print:hidden">
        <summary className="w-fit cursor-pointer rounded py-1 focus-visible:outline-2 focus-visible:outline-teal-700">
          Lihat angka grafik
        </summary>
        <div className="mt-2 max-h-52 overflow-auto rounded border border-slate-200">
          <table className="w-full text-left text-xs">
            <caption className="sr-only">
              {chart.title}, dalam {chart.unit}
            </caption>
            <thead className="bg-slate-50">
              <tr>
                <th scope="col" className="px-3 py-2">
                  Periode / kategori
                </th>
                {chart.series.map((series, index) => (
                  <th key={index} scope="col" className="px-3 py-2 text-right">
                    {series.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {chart.labels.map((label, index) => (
                <tr key={index} className="border-t border-slate-100">
                  <th scope="row" className="px-3 py-2 font-medium">
                    {label}
                  </th>
                  {chart.series.map((series, seriesIndex) => (
                    <td
                      key={seriesIndex}
                      className="px-3 py-2 text-right tabular-nums"
                    >
                      {formatNumber(series.values[index] ?? 0)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
