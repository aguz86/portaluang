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
import { formatRupiah } from '../types';

export interface CashFlowPoint {
  month: string;
  income: number;
  expense: number;
}

export interface ExpenseSlice {
  name: string;
  value: number;
}

const CHART_COLORS = ['#2563EB', '#10B981', '#F59E0B', '#6366F1', '#EC4899', '#06B6D4', '#EF4444'];

const tooltipStyle = {
  backgroundColor: 'var(--ut-tooltip-bg)',
  borderColor: 'var(--ut-tooltip-border)',
  borderRadius: '14px',
  boxShadow: '0 8px 24px rgba(15,23,42,0.12)',
  fontSize: '12px',
  color: 'var(--ut-ink)',
};

const axisTickFormatter = (val: number) => {
  const n = Number.isFinite(val) ? val : 0;
  const abs = Math.abs(n);
  if (abs >= 1000000) {
    const jt = n / 1000000;
    return `${Number.isInteger(jt) ? jt.toFixed(0) : jt.toFixed(1).replace('.', ',')}Jt`;
  }
  if (abs >= 1000) return `${Math.round(n / 1000)}rb`;
  return `${Math.round(n)}`;
};

const tooltipFormatter = (val: number) => formatRupiah(Number.isFinite(val) ? val : 0);

export const CashFlowChart: React.FC<{
  data: CashFlowPoint[];
  style: 'area' | 'bar';
  incomeLabel: string;
  expenseLabel: string;
}> = ({ data, style, incomeLabel, expenseLabel }) => (
  <ResponsiveContainer width="100%" height="100%">
    {style === 'bar' ? (
      <BarChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--ut-chart-grid)" vertical={false} />
        <XAxis dataKey="month" stroke="var(--ut-chart-tick)" fontSize={11} tickLine={false} axisLine={false} />
        <YAxis stroke="var(--ut-chart-tick)" fontSize={11} tickLine={false} axisLine={false} tickFormatter={axisTickFormatter} />
        <Tooltip contentStyle={tooltipStyle} formatter={tooltipFormatter} />
        <Bar dataKey="income" name={incomeLabel} fill="var(--ut-accent)" radius={[6, 6, 0, 0]} maxBarSize={24} />
        <Bar dataKey="expense" name={expenseLabel} fill="#94A3B8" radius={[6, 6, 0, 0]} maxBarSize={24} />
      </BarChart>
    ) : (
      <AreaChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
        <defs>
          <linearGradient id="cobaltIncomeGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#2563EB" stopOpacity={0.26} />
            <stop offset="95%" stopColor="#2563EB" stopOpacity={0} />
          </linearGradient>
          <linearGradient id="slateExpenseGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#94A3B8" stopOpacity={0.24} />
            <stop offset="95%" stopColor="#94A3B8" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--ut-chart-grid)" vertical={false} />
        <XAxis dataKey="month" stroke="var(--ut-chart-tick)" fontSize={11} tickLine={false} axisLine={false} />
        <YAxis stroke="var(--ut-chart-tick)" fontSize={11} tickLine={false} axisLine={false} tickFormatter={axisTickFormatter} />
        <Tooltip contentStyle={tooltipStyle} formatter={tooltipFormatter} />
        <Area type="monotone" dataKey="income" name={incomeLabel} stroke="#2563EB" fillOpacity={1} fill="url(#cobaltIncomeGrad)" strokeWidth={2.5} />
        <Area type="monotone" dataKey="expense" name={expenseLabel} stroke="#64748B" fillOpacity={1} fill="url(#slateExpenseGrad)" strokeWidth={2.5} />
      </AreaChart>
    )}
  </ResponsiveContainer>
);

export const ExpenseDonutChart: React.FC<{ data: ExpenseSlice[] }> = ({ data }) => {
  const safeData = (Array.isArray(data) ? data : []).filter(
    (slice) => slice && Number.isFinite(slice.value) && slice.value > 0
  );
  return (
  <ResponsiveContainer width="100%" height="100%">
    <PieChart>
      <Pie
        data={safeData}
        cx="50%"
        cy="50%"
        innerRadius={52}
        outerRadius={76}
        paddingAngle={3}
        dataKey="value"
        stroke="none"
      >
        {safeData.map((_, index) => (
          <Cell key={`cell-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />
        ))}
      </Pie>
      <Tooltip
        contentStyle={{ ...tooltipStyle, borderRadius: '12px' }}
        formatter={tooltipFormatter}
      />
    </PieChart>
  </ResponsiveContainer>
  );
};
