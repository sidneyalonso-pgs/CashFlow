"use client";
import { Area, AreaChart, CartesianGrid, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export type PontoSaldo = { dia: string; total: number; cliente: number; pagsmile: number };
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function SaldosChart({ data, nomeCliente, pct }: { data: PontoSaldo[]; nomeCliente: string; pct: number }) {
  return (
    <div style={{ width: "100%", height: 300 }}>
      <ResponsiveContainer>
        <AreaChart data={data} margin={{ top: 8, right: 16, left: 8, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E5E9EF" />
          <XAxis dataKey="dia" fontSize={11} />
          <YAxis fontSize={11} tickFormatter={(v) => brl(Number(v))} width={90} />
          <Tooltip formatter={(v: any) => brl(Number(v))} />
          <Legend />
          <Line type="monotone" dataKey="total" name="Rendimento total" stroke="#0B1F3A" strokeDasharray="5 4" dot={false} />
          <Area type="monotone" dataKey="cliente" name={`${nomeCliente} (${pct}%)`} stroke="#1FA37A" fill="#1FA37A22" />
          <Area type="monotone" dataKey="pagsmile" name={`Pagsmile IP (${100 - pct}%)`} stroke="#2F6FDE" fill="#2F6FDE22" />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
