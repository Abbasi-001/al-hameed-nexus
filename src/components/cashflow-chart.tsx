"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export function CashflowChart({ data }: { data: { month: string; income: number; expense: number }[] }) {
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="#e8e6e2" />
          <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fill: "#7b8089", fontSize: 12 }} />
          <YAxis tickLine={false} axisLine={false} width={64} tick={{ fill: "#7b8089", fontSize: 12 }} tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} />
          <Tooltip cursor={{ fill: "#faf8f5" }} contentStyle={{ borderRadius: 12, border: "1px solid #e8e6e2", boxShadow: "none" }} />
          <Bar dataKey="income" name="Revenue" fill="#f06422" radius={[6, 6, 0, 0]} />
          <Bar dataKey="expense" name="Expenses" fill="#c9ccd1" radius={[6, 6, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
