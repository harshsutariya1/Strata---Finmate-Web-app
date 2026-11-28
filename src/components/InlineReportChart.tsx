import React from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChartSpec, CurrencyCode, formatCurrency } from '../types/finance';

const SERIES_PALETTE = [
  '#10B981',
  '#3B82F6',
  '#F59E0B',
  '#8B5CF6',
  '#06B6D4',
  '#F97316',
  '#EC4899',
  '#64748B',
];

interface InlineReportChartProps {
  spec: ChartSpec;
  currency: CurrencyCode;
}

export const InlineReportChart: React.FC<InlineReportChartProps> = ({ spec, currency }) => {
  if (!spec.data || spec.data.length === 0) return null;

  const hasSecondary = spec.data.some((d) => typeof d.secondaryValue === 'number');
  const formatVal = (v: number) =>
    spec.unit === '%' ? `${v.toFixed(1)}%` : formatCurrency(v, currency, true);

  return (
    <div className="mt-3 rounded-xl border border-[#E5E7EB] dark:border-[#23272B] bg-[#FAFAFA] dark:bg-[#090A0B] p-4">
      <div className="flex items-baseline justify-between gap-4 mb-3">
        <div>
          <h4 className="text-sm font-semibold text-[#111315] dark:text-[#F4F5F6]">{spec.title}</h4>
          {spec.subtitle && (
            <p className="text-xs text-[#5C636E] dark:text-[#8E959E] mt-0.5">{spec.subtitle}</p>
          )}
        </div>
        <span className="text-xs font-mono text-[#5C636E] dark:text-[#8E959E] whitespace-nowrap">
          {spec.type === 'area' ? 'Trend' : spec.type === 'pie' ? 'Share' : 'Comparison'}
        </span>
      </div>

      <div className="h-52 w-full">
        <ResponsiveContainer width="100%" height="100%">
          {spec.type === 'area' ? (
            <AreaChart data={spec.data} margin={{ top: 6, right: 8, left: -12, bottom: 0 }}>
              <defs>
                <linearGradient id="strataAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10B981" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#10B981" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(142,149,158,0.16)" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#8E959E' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: '#8E959E' }} axisLine={false} tickLine={false} tickFormatter={formatVal} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#111315',
                  borderColor: '#23272B',
                  borderRadius: '10px',
                  fontSize: '12px',
                  color: '#F4F5F6',
                }}
                formatter={(val: unknown) => [formatVal(Number(val) || 0), 'Amount']}
              />
              <Area type="monotone" dataKey="value" stroke="#10B981" strokeWidth={2} fill="url(#strataAreaGrad)" />
              {hasSecondary && (
                <Area type="monotone" dataKey="secondaryValue" stroke="#64748B" strokeWidth={1.5} fill="none" strokeDasharray="4 4" />
              )}
            </AreaChart>
          ) : spec.type === 'pie' ? (
            <PieChart>
              <Pie
                data={spec.data}
                dataKey="value"
                nameKey="label"
                cx="50%"
                cy="50%"
                innerRadius={48}
                outerRadius={78}
                paddingAngle={2}
              >
                {spec.data.map((entry, idx) => (
                  <Cell key={entry.label} fill={SERIES_PALETTE[idx % SERIES_PALETTE.length]} />
                ))}
              </Pie>
              <Tooltip
                contentStyle={{
                  backgroundColor: '#111315',
                  borderColor: '#23272B',
                  borderRadius: '10px',
                  fontSize: '12px',
                  color: '#F4F5F6',
                }}
                formatter={(val: unknown) => [formatVal(Number(val) || 0), 'Spend']}
              />
            </PieChart>
          ) : (
            <BarChart data={spec.data} margin={{ top: 6, right: 8, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(142,149,158,0.16)" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#8E959E' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: '#8E959E' }} axisLine={false} tickLine={false} tickFormatter={formatVal} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#111315',
                  borderColor: '#23272B',
                  borderRadius: '10px',
                  fontSize: '12px',
                  color: '#F4F5F6',
                }}
                formatter={(val: unknown) => [formatVal(Number(val) || 0), 'Amount']}
              />
              <Bar dataKey="value" fill="#10B981" radius={[5, 5, 0, 0]} maxBarSize={38} />
              {hasSecondary && (
                <Bar dataKey="secondaryValue" fill="#475569" radius={[5, 5, 0, 0]} maxBarSize={38} />
              )}
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>

      {spec.type === 'pie' && (
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-[#5C636E] dark:text-[#8E959E]">
          {spec.data.slice(0, 6).map((d, idx) => (
            <div key={d.label} className="inline-flex items-center gap-1.5">
              <span
                className="w-2 h-2 rounded-xs shrink-0"
                style={{ backgroundColor: SERIES_PALETTE[idx % SERIES_PALETTE.length] }}
              />
              <span>{d.label}</span>
              <span className="font-mono text-[#111315] dark:text-[#F4F5F6]">{formatVal(d.value)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
