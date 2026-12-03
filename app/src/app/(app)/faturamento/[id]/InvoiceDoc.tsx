import { formatBRL } from "@/lib/calculations/money";

const N = formatBRL;

export function fmtDate(d: string | null | undefined) {
  if (!d) return "—";
  const [y, m, day] = String(d).split("-");
  return `${day}/${m}/${y}`;
}

export function fmtDateBR(d: string | null | undefined) {
  if (!d) return "—";
  const s = String(d);
  if (s.match(/^\d{2}-\d{2}-\d{4}$/)) {
    const [day, m, y] = s.split("-");
    return `${day}/${m}/${y}`;
  }
  return fmtDate(d);
}

export function fmtCompetencia(c: string | null) {
  if (!c) return "—";
  const months = ["Janeiro","Fevereiro","Março","Abril","Maio","Junho","Julho","Agosto","Setembro","Outubro","Novembro","Dezembro"];
  const [y, m] = c.split("-");
  return `${months[parseInt(m) - 1]}/${y}`;
}

export function parseInvoiceData(inv: any) {
  const client = inv.billing_clients as any;
  const isBets = ["bet", "bets"].includes(inv.modelo);
  const isMensalidade = ["mensalidade", "mensalidade_intro"].includes(inv.modelo);
  const rawDet = inv.subcontas_detalhe;

  let det: any = null;
  let subcontas: any[] = [];

  if (rawDet) {
    if (Array.isArray(rawDet)) {
      subcontas = rawDet;
    } else if (typeof rawDet === "object") {
      if (isBets) {
        det = rawDet;
      } else if (rawDet.subcontas) {
        subcontas = rawDet.subcontas;
      }
    }
  }

  if (!subcontas.length && !isBets && client?.billing_subcontas?.length) {
    subcontas = client.billing_subcontas.filter((s: any) => s.status === "ativa");
  }

  return { client, isBets, isMensalidade, det, subcontas };
}

function Logo() {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/logos/pagsmile-ip-logo.png" alt="PagSmile IP" className="w-16 h-16 object-contain shrink-0" />
  );
}

export function MensalidadeDoc({ inv, client, subcontas }: { inv: any; client: any; subcontas: any[] }) {
  return (
    <div className="doc-navy bg-white p-10">
      <div className="flex justify-between items-start mb-6">
        <Logo />
        <div className="text-right">
          <h1 className="text-xl font-black text-ps-navy tracking-tight uppercase">Demonstrativo de Mensalidade</h1>
          <p className="text-xs text-ps-muted mt-1">Emissão: <strong className="text-ps-ink">{fmtDate(inv.data_emissao)}</strong></p>
          <p className="text-xs text-ps-muted">Competência: <strong className="text-ps-ink">{fmtCompetencia(inv.competencia)}</strong></p>
          {(inv.inicio || inv.fim) && (
            <div className="mt-2 border border-ps-navy/15 rounded px-3 py-1.5 text-right">
              <p className="text-[10px] text-ps-muted uppercase tracking-wide font-semibold">Período</p>
              <p className="text-xs font-bold text-ps-navy">{fmtDate(inv.inicio)} a {fmtDate(inv.fim)}</p>
            </div>
          )}
        </div>
      </div>
      <hr className="border-ps-navy/10 mb-5" />
      <div className="mb-5">
        <p className="text-[10px] text-ps-muted uppercase tracking-widest font-semibold mb-1">Razão Social</p>
        <p className="font-bold text-ps-ink text-base">{client?.razao ?? "—"}</p>
        {client?.cnpj && <p className="text-xs text-ps-muted">CNPJ: {client.cnpj}</p>}
        {(client?.agencia || client?.num_conta) && (
          <p className="text-xs text-ps-muted">
            {client.agencia ? `Ag. ${client.agencia}` : ""}
            {client.agencia && client.num_conta ? " | " : ""}
            {client.num_conta ? `CC ${client.num_conta}` : ""}
          </p>
        )}
      </div>
      <div className="bg-ps-navy text-white grid grid-cols-3 rounded-t text-xs font-semibold">
        <div className="px-4 py-3">
          <p className="text-white/60 uppercase tracking-wide text-[10px]">Competência</p>
          <p className="font-bold mt-0.5 text-ps-green">{fmtCompetencia(inv.competencia)}</p>
        </div>
        <div className="px-4 py-3 border-l border-white/10">
          <p className="text-white/60 uppercase tracking-wide text-[10px]">Período</p>
          <p className="font-bold mt-0.5 text-ps-green">{inv.inicio && inv.fim ? `${fmtDate(inv.inicio)} a ${fmtDate(inv.fim)}` : "—"}</p>
        </div>
        <div className="px-4 py-3 border-l border-white/10">
          <p className="text-white/60 uppercase tracking-wide text-[10px]">Data de Pagamento</p>
          <p className="font-bold mt-0.5">{fmtDate(inv.data_pgto ?? inv.data_vencimento)}</p>
        </div>
      </div>
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="bg-ps-navy/85 text-white">
            <th className="text-left px-4 py-2.5 font-semibold">Subconta</th>
            <th className="text-left px-4 py-2.5 font-semibold">CNPJ</th>
            <th className="text-left px-4 py-2.5 font-semibold">Nº Conta</th>
          </tr>
        </thead>
        <tbody>
          {subcontas.map((s, i) => (
            <tr key={i} className="border-b border-ps-navy/5">
              <td className="px-4 py-2.5 text-ps-ink">{s.razao ?? "—"}</td>
              <td className="px-4 py-2.5 text-ps-muted">{s.cnpj ?? "—"}</td>
              <td className="px-4 py-2.5 text-ps-muted">{s.num_conta ?? "—"}</td>
            </tr>
          ))}
          {subcontas.length === 0 && (
            <tr><td colSpan={3} className="px-4 py-4 text-center text-ps-muted">Nenhuma subconta registrada.</td></tr>
          )}
          <tr className="border-t-2 border-ps-navy/15 font-semibold">
            <td colSpan={2} className="px-4 py-3 text-ps-ink text-xs">Total de Subcontas Ativas</td>
            <td className="px-4 py-3 text-ps-ink text-xs text-right font-bold">{subcontas.length || inv.num_contas || 0} contas</td>
          </tr>
        </tbody>
      </table>
      <div className="mt-5 flex justify-end">
        <div className="min-w-[300px] space-y-2">
          <div className="flex justify-between text-sm text-ps-muted">
            <span>Mensalidade {inv.faixa_mens ? `— ${inv.faixa_mens}` : ""}</span>
            <span className="tabular-nums">{N(inv.total_faturado)}</span>
          </div>
          {Number(inv.desconto_val) > 0 && (
            <div className="flex justify-between text-sm text-ps-muted">
              <span>Desconto ({inv.desconto_perc}%)</span>
              <span className="tabular-nums text-amber-600">−{N(inv.desconto_val)}</span>
            </div>
          )}
          <div className="bg-ps-navy text-white rounded px-5 py-3.5 flex justify-between items-center font-bold mt-2">
            <span className="text-sm uppercase tracking-wide">Total a Receber</span>
            <span className="text-ps-green tabular-nums text-xl">{N(inv.total)}</span>
          </div>
        </div>
      </div>
      <div className="mt-6 pt-4 border-t border-ps-navy/10 flex justify-between items-end text-xs text-ps-muted">
        <div>{inv.obs && <><p className="font-semibold text-ps-ink uppercase tracking-wide text-[10px] mb-1">Observações</p><p>{inv.obs}</p></>}</div>
        {(inv.data_pgto || inv.data_baixa) && (
          <div className="text-right">
            <p className="font-semibold text-ps-ink uppercase tracking-wide text-[10px] mb-1">Data de Pagamento</p>
            <p className="font-bold text-ps-ink text-sm">{fmtDate(inv.data_pgto ?? inv.data_baixa)}</p>
          </div>
        )}
      </div>
    </div>
  );
}

export function TransacaoDoc({ inv, client, subcontas: rawSubcontas }: { inv: any; client: any; subcontas: any[] }) {
  const subcontas = rawSubcontas.filter((s: any) =>
    Number(s.qtdIn ?? s.tIn ?? 0) > 0 ||
    Number(s.qtdOut ?? s.tOut ?? 0) > 0 ||
    Number(s.volIn ?? 0) > 0 ||
    Number(s.volOut ?? 0) > 0 ||
    Number(s.feeIn ?? 0) > 0 ||
    Number(s.feeOut ?? 0) > 0
  );
  const totalApurado = subcontas.reduce((s: number, r: any) => {
    const fee = (r.feeIn != null || r.feeOut != null)
      ? Number(r.feeIn ?? 0) + Number(r.feeOut ?? 0)
      : Number(r.qtdIn ?? r.tIn ?? 0) * Number(r.valIn ?? 0) + Number(r.qtdOut ?? r.tOut ?? 0) * Number(r.valOut ?? 0);
    return s + fee;
  }, 0) || Number(inv.total_faturado);
  const totalRepasse = subcontas.reduce((s: number, r: any) => s + Number(r.repasse ?? 0), 0) || Number(inv.total_repasse);
  // transação sem repasse e com receita vinculada = valor a RECEBER (ex.: Grupo Pagsmile - CH):
  // o documento vira uma fatura, com dados bancários e vencimento no rodapé, como nas bets
  const aReceber = Number(inv.total_repasse ?? 0) === 0 && !!inv.revenue_id;
  const dadosBanc = "Banco Inter | Ag. 1 | CC 35635543-8 | CNPJ: 37.753.531/0001-65 | PIX: Pagsmile Instituição de Pagamento LTDA";

  return (
    <div className="doc-navy bg-white p-10">
      <div className="flex justify-between items-start mb-6">
        <Logo />
        <div className="text-right">
          <h1 className="text-xl font-black text-ps-navy tracking-tight uppercase">{aReceber ? "Fatura" : "Demonstrativo de Repasse"}</h1>
          <p className="text-xs text-ps-muted mt-1">Emissão: <strong className="text-ps-ink">{fmtDate(inv.data_emissao)}</strong></p>
          <p className="text-xs text-ps-muted">Competência: <strong className="text-ps-ink">{fmtCompetencia(inv.competencia)}</strong></p>
          {(inv.inicio || inv.fim) && (
            <div className="mt-2 border border-ps-navy/15 rounded px-3 py-1.5 text-right">
              <p className="text-[10px] text-ps-muted uppercase tracking-wide font-semibold">Período</p>
              <p className="text-xs font-bold text-ps-navy">{fmtDate(inv.inicio)} a {fmtDate(inv.fim)}</p>
            </div>
          )}
        </div>
      </div>
      <hr className="border-ps-navy/10 mb-5" />
      <div className="mb-5">
        <p className="text-[10px] text-ps-muted uppercase tracking-widest font-semibold mb-1">Razão Social</p>
        <p className="font-bold text-ps-ink text-base">{client?.razao ?? "—"}</p>
        {client?.cnpj && <p className="text-xs text-ps-muted">CNPJ: {client.cnpj}</p>}
        {(client?.agencia || client?.num_conta) && (
          <p className="text-xs text-ps-muted">
            {client.agencia ? `Ag. ${client.agencia}` : ""}
            {client.agencia && client.num_conta ? " | " : ""}
            {client.num_conta ? `CC ${client.num_conta}` : ""}
          </p>
        )}
      </div>
      <div className="bg-ps-navy text-white grid grid-cols-3 rounded-t text-xs font-semibold">
        <div className="px-4 py-3">
          <p className="text-white/60 uppercase tracking-wide text-[10px]">Competência</p>
          <p className="font-bold mt-0.5 text-ps-green">{fmtCompetencia(inv.competencia)}</p>
        </div>
        <div className="px-4 py-3 border-l border-white/10">
          <p className="text-white/60 uppercase tracking-wide text-[10px]">Período</p>
          <p className="font-bold mt-0.5 text-ps-green">{inv.inicio && inv.fim ? `${fmtDate(inv.inicio)} a ${fmtDate(inv.fim)}` : "—"}</p>
        </div>
        <div className="px-4 py-3 border-l border-white/10">
          <p className="text-white/60 uppercase tracking-wide text-[10px]">{inv.status === "pago" ? (aReceber ? "Data de Pagamento" : "Data de Repasse") : "Vencimento"}</p>
          <p className="font-bold mt-0.5">{inv.status === "pago" ? fmtDate(inv.data_pgto ?? inv.data_baixa ?? inv.data_repasse) : fmtDate(inv.data_vencimento ?? inv.data_repasse)}</p>
        </div>
      </div>
      <div className="text-[10px] text-ps-muted uppercase tracking-widest font-semibold bg-ps-bg-2 px-4 py-2 border-b border-ps-navy/10">
        Detalhamento por Subconta
      </div>
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="bg-ps-navy/85 text-white">
            <th className="text-left px-3 py-2.5 font-semibold">Subconta</th>
            <th className="text-left px-3 py-2.5 font-semibold">Nº Conta</th>
            <th className="text-right px-3 py-2.5 font-semibold">Qtd IN | Movimentado</th>
            <th className="text-right px-3 py-2.5 font-semibold">Qtd OUT | Movimentado</th>
            <th className="text-right px-3 py-2.5 font-semibold">Apurado</th>
            <th className="text-right px-3 py-2.5 font-semibold">{aReceber ? "Tarifa IN | OUT" : "Valor de Repasse"}</th>
          </tr>
        </thead>
        <tbody>
          {subcontas.length > 0 ? subcontas.map((s: any, i: number) => {
            const qIn = Number(s.qtdIn ?? s.tIn ?? 0);
            const qOut = Number(s.qtdOut ?? s.tOut ?? 0);
            const apurado = s.feeIn != null || s.feeOut != null
              ? Number(s.feeIn ?? 0) + Number(s.feeOut ?? 0)
              : qIn * Number(s.valIn ?? 0) + qOut * Number(s.valOut ?? 0);
            return (
              <tr key={i} className="border-b border-ps-navy/5">
                <td className="px-3 py-2.5"><p className="font-semibold text-ps-ink">{s.razao ?? "—"}</p>{s.cnpj && <p className="text-ps-muted text-[10px]">{s.cnpj}</p>}</td>
                <td className="px-3 py-2.5 text-ps-muted">{s.num_conta ?? "—"}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-ps-muted">
                  {Number(s.volIn ?? 0) > 0 ? N(s.volIn) : (s.qtdIn ?? s.tIn ?? 0).toLocaleString("pt-BR")}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums text-ps-muted">
                  {Number(s.volOut ?? 0) > 0 ? N(s.volOut) : (s.qtdOut ?? s.tOut ?? 0).toLocaleString("pt-BR")}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums text-ps-ink">{N(apurado)}</td>
                {aReceber ? (
                  <td className="px-3 py-2.5 text-right tabular-nums text-ps-muted">{N(s.valIn ?? 0)} | {N(s.valOut ?? 0)}</td>
                ) : (
                  <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-ps-green-700">{N(s.repasse ?? 0)}</td>
                )}
              </tr>
            );
          }) : (
            <tr className="border-b border-ps-navy/5">
              <td className="px-3 py-2.5"><p className="font-semibold text-ps-ink">{client?.razao ?? "—"}</p>{client?.cnpj && <p className="text-ps-muted text-[10px]">{client.cnpj}</p>}</td>
              <td className="px-3 py-2.5 text-ps-muted">{client?.num_conta ?? "—"}</td>
              <td className="px-3 py-2.5 text-right tabular-nums text-ps-muted">{Number(inv.qtd_in ?? 0).toLocaleString("pt-BR")}</td>
              <td className="px-3 py-2.5 text-right tabular-nums text-ps-muted">{Number(inv.qtd_out ?? 0).toLocaleString("pt-BR")}</td>
              <td className="px-3 py-2.5 text-right tabular-nums text-ps-ink">{N(inv.total_faturado)}</td>
              <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-ps-green-700">{N(inv.total_repasse)}</td>
            </tr>
          )}
          <tr className="bg-ps-bg-2 font-bold border-t-2 border-ps-navy/15">
            <td colSpan={4} className="px-3 py-2.5 text-ps-ink text-xs">TOTAL</td>
            <td className="px-3 py-2.5 text-right tabular-nums text-ps-ink">{N(totalApurado)}</td>
            <td className="px-3 py-2.5 text-right tabular-nums text-ps-green-700">{aReceber ? "" : N(totalRepasse)}</td>
          </tr>
        </tbody>
      </table>
      {!aReceber && (Number(client?.in_val) > 0 || Number(client?.out_val) > 0) && (
        <div className="border border-t-0 border-ps-navy/10 px-4 py-2 flex gap-6 text-[10px] text-ps-muted bg-white">
          {Number(client.in_val) > 0 && <span>Tarifa PIX IN: R$ {Number(client.in_val).toFixed(2).replace(".", ",")}/tx</span>}
          {Number(client.out_val) > 0 && <span>Tarifa PIX OUT: R$ {Number(client.out_val).toFixed(2).replace(".", ",")}/tx</span>}
        </div>
      )}
      <div className="mt-5 flex justify-end">
        <div className="min-w-[300px] space-y-2">
          <div className="flex justify-between text-sm text-ps-muted">
            <span>Total Apurado</span><span className="tabular-nums">{N(totalApurado)}</span>
          </div>
          {Number(inv.desconto_val) > 0 && (
            <div className="flex justify-between text-sm text-ps-muted">
              <span>Desconto ({inv.desconto_perc}%)</span>
              <span className="tabular-nums text-amber-600">−{N(inv.desconto_val)}</span>
            </div>
          )}
          <div className="bg-ps-navy text-white rounded px-5 py-3.5 flex justify-between items-center font-bold mt-2">
            <span className="text-sm uppercase tracking-wide">{aReceber ? "Valor a Receber" : "Valor de Repasse"}</span>
            <span className="text-ps-green tabular-nums text-xl">{N(aReceber ? inv.total : totalRepasse)}</span>
          </div>
        </div>
      </div>
      {aReceber ? (
        <div className="mt-6 pt-4 border-t border-ps-navy/10 grid grid-cols-2 gap-8 text-xs text-ps-muted">
          <div>
            <p className="font-semibold text-ps-ink uppercase tracking-wide text-[10px] mb-1">Observações</p>
            <p className="leading-relaxed">Dados bancários para pagamento: {dadosBanc}</p>
            {inv.obs && <p className="mt-1">{inv.obs}</p>}
          </div>
          <div className="text-right space-y-1">
            <div><span className="text-ps-muted">Data de emissão da fatura: </span><span className="font-semibold text-ps-ink">{fmtDate(inv.data_emissao)}</span></div>
            <div><span className="text-ps-muted">Data de vencimento: </span><span className="font-semibold text-ps-ink">{fmtDate(inv.data_vencimento)}</span></div>
            {(inv.data_pgto || inv.data_baixa) && (
              <div><span className="text-ps-muted">Data de pagamento: </span><span className="font-semibold text-ps-ink">{fmtDate(inv.data_pgto ?? inv.data_baixa)}</span></div>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-6 pt-4 border-t border-ps-navy/10 flex justify-between items-end text-xs text-ps-muted">
          <div>{inv.obs && <><p className="font-semibold text-ps-ink uppercase tracking-wide text-[10px] mb-1">Observações</p><p>{inv.obs}</p></>}</div>
          {(inv.data_pgto || inv.data_baixa) && (
            <div className="text-right">
              <p className="font-semibold text-ps-ink uppercase tracking-wide text-[10px] mb-1">Data de Repasse</p>
              <p className="font-bold text-ps-ink text-sm">{fmtDate(inv.data_pgto ?? inv.data_baixa)}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function BetsDoc({ inv, client, det }: { inv: any; client: any; det: any }) {
  const compName = "Pagsmile Instituição de Pagamento Ltda";
  const companyCnpj = "37.753.531/0001-65";
  const qi = Number(det?.qi ?? inv.qtd_in ?? 0);
  const qo = Number(det?.qo ?? inv.qtd_out ?? 0);
  const qbt = Number(det?.qbt ?? 0);
  const qob = Number(det?.qob ?? 0);
  const qneg = Number(det?.qneg ?? 0);
  const qr = Number(det?.qr ?? 0);
  const tPixIn = Number(det?.tPixIn ?? inv.fee_in ?? 0);
  const tPixOut = Number(det?.tPixOut ?? inv.fee_out ?? 0);
  const tOpenBank = Number(det?.tOpenBank ?? 0);
  const tBankTransfer = Number(det?.tBankTransfer ?? 0);
  const tNegadas = Number(det?.tNegadas ?? 0);
  const tRefund = Number(det?.tRefund ?? 0);
  const tRemessa = Number(det?.tRemessa ?? 0);
  const subtotal = Number(det?.subtotal ?? inv.total_faturado ?? 0);
  const vencimento = det?.vencimento ? fmtDateBR(det.vencimento) : fmtDate(inv.data_vencimento);
  const dadosBanc = det?.dadosBanc ?? "Banco Inter | Ag. 1 | CC 35635543-8 | CNPJ: 37.753.531/0001-65 | PIX: Pagsmile Instituição de Pagamento LTDA";
  const valPixIn = Number(det?.val_pix_in ?? client?.in_val ?? 0);
  const valPixOut = Number(det?.val_pix_out ?? client?.out_val ?? 0);
  const valOpenBank = Number(det?.val_open_bank ?? 0);
  const valBankTransfer = Number(det?.val_bank_transfer ?? 0);
  const valNegadas = Number(det?.val_negadas ?? 0.10);
  const valRefund = Number(det?.val_refund ?? 5.00);
  const valRemessaPerc = Number(det?.val_remessa_perc ?? 0);

  return (
    <div className="doc-navy bg-white p-10">
      <div className="flex justify-between items-start mb-6">
        <Logo />
        <div className="text-right">
          <h1 className="text-2xl font-black text-ps-navy tracking-tight uppercase">Fatura</h1>
          <p className="text-xs text-ps-muted mt-1">Emissão: <strong className="text-ps-ink">{fmtDate(inv.data_emissao)}</strong></p>
          <p className="text-xs text-ps-muted">Competência: <strong className="text-ps-ink">{fmtCompetencia(inv.competencia)}</strong></p>
          {(inv.inicio || inv.fim) && (
            <div className="mt-2 border border-ps-navy/15 rounded px-3 py-1.5 text-right">
              <p className="text-[10px] text-ps-muted uppercase tracking-wide font-semibold">Período</p>
              <p className="text-xs font-bold text-ps-navy">{fmtDate(inv.inicio)} a {fmtDate(inv.fim)}</p>
            </div>
          )}
        </div>
      </div>
      <hr className="border-ps-navy/10 mb-5" />
      <div className="grid grid-cols-2 gap-8 mb-5">
        <div>
          <p className="text-[10px] text-ps-muted uppercase tracking-widest font-semibold mb-1">Emitente</p>
          <p className="font-bold text-ps-ink">{compName}</p>
          <p className="text-xs text-ps-muted">CNPJ: {companyCnpj}</p>
        </div>
        <div>
          <p className="text-[10px] text-ps-muted uppercase tracking-widest font-semibold mb-1">Cliente</p>
          <p className="font-bold text-ps-ink">{client?.razao ?? "—"}</p>
          {client?.cnpj && <p className="text-xs text-ps-muted">CNPJ: {client.cnpj}</p>}
        </div>
      </div>
      <div className="bg-ps-navy text-white grid grid-cols-3 rounded-t text-xs font-semibold">
        <div className="px-4 py-3"><p className="text-white/60 uppercase tracking-wide text-[10px]">Competência</p><p className="font-bold mt-0.5 text-ps-green">{fmtCompetencia(inv.competencia)}</p></div>
        <div className="px-4 py-3 border-l border-white/10"><p className="text-white/60 uppercase tracking-wide text-[10px]">Período</p><p className="font-bold mt-0.5 text-ps-green">{inv.inicio && inv.fim ? `${fmtDate(inv.inicio)} a ${fmtDate(inv.fim)}` : "—"}</p></div>
        <div className="px-4 py-3 border-l border-white/10"><p className="text-white/60 uppercase tracking-wide text-[10px]">Vencimento</p><p className="font-bold mt-0.5">{vencimento}</p></div>
      </div>
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="bg-ps-navy/85 text-white">
            <th className="text-left px-4 py-2.5 font-semibold">Tipo de Cobrança</th>
            <th className="text-left px-4 py-2.5 font-semibold">Moeda</th>
            <th className="text-right px-4 py-2.5 font-semibold">Qtd</th>
            <th className="text-right px-4 py-2.5 font-semibold">Valor Unit.</th>
            <th className="text-right px-4 py-2.5 font-semibold">Valor Total</th>
          </tr>
        </thead>
        <tbody>
          {/* Todas as linhas sempre aparecem; sem movimento, qtd/valor/total ficam em branco (—) */}
          <tr className="bg-ps-bg-2"><td colSpan={5} className="px-4 py-2 font-bold text-ps-ink text-[10px] uppercase tracking-wide">Recebimentos</td></tr>
          <tr className="border-b border-ps-navy/5"><td className="px-4 py-2.5 text-ps-ink">PIX</td><td className="px-4 py-2.5 text-ps-muted">BRL</td><td className="px-4 py-2.5 text-right tabular-nums text-ps-muted">{qi > 0 ? qi.toLocaleString("pt-BR") : "—"}</td><td className="px-4 py-2.5 text-right tabular-nums text-ps-muted">{qi > 0 ? N(valPixIn) : "—"}</td><td className="px-4 py-2.5 text-right tabular-nums font-semibold">{qi > 0 ? N(tPixIn) : "—"}</td></tr>
          <tr className="border-b border-ps-navy/5"><td className="px-4 py-2.5 text-ps-ink">Open Bank OpenFinance, Iniciador de Pagamento</td><td className="px-4 py-2.5 text-ps-muted">BRL</td><td className="px-4 py-2.5 text-right tabular-nums text-ps-muted">{qob > 0 ? qob.toLocaleString("pt-BR") : "—"}</td><td className="px-4 py-2.5 text-right tabular-nums text-ps-muted">{qob > 0 ? N(valOpenBank) : "—"}</td><td className="px-4 py-2.5 text-right tabular-nums font-semibold">{qob > 0 ? N(tOpenBank) : "—"}</td></tr>
          <tr className="bg-ps-bg-2/50 border-b border-ps-navy/10"><td colSpan={4} className="px-4 py-2 text-right text-ps-muted font-semibold">Subtotal Recebimentos</td><td className="px-4 py-2 text-right tabular-nums font-bold text-ps-ink">{N(tPixIn + tOpenBank)}</td></tr>

          <tr className="bg-ps-bg-2"><td colSpan={5} className="px-4 py-2 font-bold text-ps-ink text-[10px] uppercase tracking-wide">Pagamentos Lote</td></tr>
          <tr className="border-b border-ps-navy/5"><td className="px-4 py-2.5 text-ps-ink">Bank Transfer</td><td className="px-4 py-2.5 text-ps-muted">BRL</td><td className="px-4 py-2.5 text-right tabular-nums text-ps-muted">{qbt > 0 ? qbt.toLocaleString("pt-BR") : "—"}</td><td className="px-4 py-2.5 text-right tabular-nums text-ps-muted">{qbt > 0 ? N(valBankTransfer) : "—"}</td><td className="px-4 py-2.5 text-right tabular-nums font-semibold">{qbt > 0 ? N(tBankTransfer) : "—"}</td></tr>
          <tr className="border-b border-ps-navy/5"><td className="px-4 py-2.5 text-ps-ink">PIX</td><td className="px-4 py-2.5 text-ps-muted">BRL</td><td className="px-4 py-2.5 text-right tabular-nums text-ps-muted">{qo > 0 ? qo.toLocaleString("pt-BR") : "—"}</td><td className="px-4 py-2.5 text-right tabular-nums text-ps-muted">{qo > 0 ? N(valPixOut) : "—"}</td><td className="px-4 py-2.5 text-right tabular-nums font-semibold">{qo > 0 ? N(tPixOut) : "—"}</td></tr>
          <tr className="bg-ps-bg-2/50 border-b border-ps-navy/10"><td colSpan={4} className="px-4 py-2 text-right text-ps-muted font-semibold">Subtotal Pagamentos</td><td className="px-4 py-2 text-right tabular-nums font-bold text-ps-ink">{N(tBankTransfer + tPixOut)}</td></tr>

          <tr className="bg-ps-bg-2"><td colSpan={5} className="px-4 py-2 font-bold text-ps-ink text-[10px] uppercase tracking-wide">Outras Taxas</td></tr>
          {/* Negadas: sem cobrança nesse contrato (ou qtd zerada) fica tudo em branco — nunca mostra o valor unitário sozinho */}
          <tr className="border-b border-ps-navy/5"><td className="px-4 py-2.5 text-ps-ink">Transações Negadas</td><td className="px-4 py-2.5 text-ps-muted">BRL</td><td className="px-4 py-2.5 text-right tabular-nums text-ps-muted">{qneg > 0 ? qneg.toLocaleString("pt-BR") : "—"}</td><td className="px-4 py-2.5 text-right tabular-nums text-ps-muted">{qneg > 0 ? N(valNegadas) : "—"}</td><td className="px-4 py-2.5 text-right tabular-nums font-semibold">{qneg > 0 ? N(tNegadas) : "—"}</td></tr>
          <tr className="border-b border-ps-navy/5"><td className="px-4 py-2.5 text-ps-ink">Refund/Estorno</td><td className="px-4 py-2.5 text-ps-muted">BRL</td><td className="px-4 py-2.5 text-right tabular-nums text-ps-muted">{qr > 0 ? qr.toLocaleString("pt-BR") : "—"}</td><td className="px-4 py-2.5 text-right tabular-nums text-ps-muted">{qr > 0 ? N(valRefund) : "—"}</td><td className="px-4 py-2.5 text-right tabular-nums font-semibold">{qr > 0 ? N(tRefund) : "—"}</td></tr>
          <tr className="border-b border-ps-navy/5"><td className="px-4 py-2.5 text-ps-ink">Remessas Internacionais – Taxa de Câmbio</td><td className="px-4 py-2.5 text-ps-muted">BRL</td><td className="px-4 py-2.5 text-right text-ps-muted">—</td><td className="px-4 py-2.5 text-right tabular-nums text-ps-muted">{tRemessa > 0 && valRemessaPerc > 0 ? `${valRemessaPerc}%` : "—"}</td><td className="px-4 py-2.5 text-right tabular-nums font-semibold">{tRemessa > 0 ? N(tRemessa) : "—"}</td></tr>
        </tbody>
      </table>
      <div className="mt-5 flex justify-end">
        <div className="min-w-[300px] space-y-2">
          <div className="flex justify-between text-sm text-ps-muted"><span>Subtotal</span><span className="tabular-nums">{N(subtotal)}</span></div>
          {Number(inv.desconto_val) > 0 && (
            <div className="flex justify-between text-sm text-ps-muted">
              <span>Desconto ({inv.desconto_perc}%)</span><span className="tabular-nums text-amber-600">−{N(inv.desconto_val)}</span>
            </div>
          )}
          <div className="bg-ps-navy text-white rounded px-5 py-3.5 flex justify-between items-center font-bold mt-2">
            <span className="text-sm uppercase tracking-wide">Total a Pagar</span>
            <span className="text-ps-green tabular-nums text-xl">{N(inv.total)}</span>
          </div>
        </div>
      </div>
      <div className="mt-6 pt-4 border-t border-ps-navy/10 grid grid-cols-2 gap-8 text-xs text-ps-muted">
        <div>
          <p className="font-semibold text-ps-ink uppercase tracking-wide text-[10px] mb-1">Observações</p>
          <p className="leading-relaxed">Dados bancários para pagamento: {dadosBanc}</p>
          {inv.obs && <p className="mt-1">{inv.obs}</p>}
        </div>
        <div className="text-right space-y-1">
          <div><span className="text-ps-muted">Data de emissão: </span><span className="font-semibold text-ps-ink">{fmtDate(inv.data_emissao)}</span></div>
          {det?.aceite && <div><span className="text-ps-muted">Data limite de aceite: </span><span className="font-semibold text-ps-ink">{fmtDateBR(det.aceite)}</span></div>}
          <div><span className="text-ps-muted">Data de vencimento: </span><span className="font-semibold text-ps-ink">{vencimento}</span></div>
        </div>
      </div>
    </div>
  );
}

// Combo de contas: mensalidade da conta Master + criação/manutenção de subcontas + PIX/TED por transação.
// O repasse ao parceiro é interno e não aparece no documento do cliente.
export function ComboDoc({ inv, client, subcontas }: { inv: any; client: any; subcontas: any[] }) {
  // itens marcados como já cobrados (ex.: Fee Pix de outra fatura) não entram no documento do cliente
  const itens: any[] = (Array.isArray(inv.subcontas_detalhe?.itens) ? inv.subcontas_detalhe.itens : []).filter((it: any) => !it.ja_cobrado).map((it: any) => (it.total_cobrado != null ? { ...it, qtd: it.qtd_cobrada ?? it.qtd, total: it.total_cobrado } : it));
  const dadosBanc = "Banco Inter | Ag. 1 | CC 35635543-8 | CNPJ: 37.753.531/0001-65 | PIX: Pagsmile Instituição de Pagamento LTDA";
  return (
    <div className="doc-navy bg-white p-10">
      <div className="flex justify-between items-start mb-6">
        <Logo />
        <div className="text-right">
          <h1 className="text-xl font-black text-ps-navy tracking-tight uppercase">Fatura</h1>
          <p className="text-xs text-ps-muted mt-1">Emissão: <strong className="text-ps-ink">{fmtDate(inv.data_emissao)}</strong></p>
          <p className="text-xs text-ps-muted">Competência: <strong className="text-ps-ink">{fmtCompetencia(inv.competencia)}</strong></p>
          {(inv.inicio || inv.fim) && (
            <div className="mt-2 border border-ps-navy/15 rounded px-3 py-1.5 text-right">
              <p className="text-[10px] text-ps-muted uppercase tracking-wide font-semibold">Período de apuração</p>
              <p className="text-xs font-bold text-ps-navy">{fmtDate(inv.inicio)} a {fmtDate(inv.fim)}</p>
            </div>
          )}
        </div>
      </div>
      <hr className="border-ps-navy/10 mb-5" />
      <div className="mb-5">
        <p className="text-[10px] text-ps-muted uppercase tracking-widest font-semibold mb-1">Razão Social</p>
        <p className="font-bold text-ps-ink text-base">{client?.razao ?? "—"}</p>
        {client?.cnpj && <p className="text-xs text-ps-muted">CNPJ: {client.cnpj}</p>}
        {(client?.agencia || client?.num_conta) && (
          <p className="text-xs text-ps-muted">
            {client.agencia ? `Ag. ${client.agencia}` : ""}
            {client.agencia && client.num_conta ? " | " : ""}
            {client.num_conta ? `Conta Master ${client.num_conta}` : ""}
          </p>
        )}
      </div>
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="bg-ps-navy text-white">
            <th className="text-left px-4 py-2.5 font-semibold">Descrição</th>
            <th className="text-right px-4 py-2.5 font-semibold">Qtd</th>
            <th className="text-right px-4 py-2.5 font-semibold">Valor unit.</th>
            <th className="text-right px-4 py-2.5 font-semibold">Valor</th>
          </tr>
        </thead>
        <tbody>
          {itens.map((it, i) => (
            <tr key={i} className="border-b border-ps-navy/5">
              <td className="px-4 py-2.5 text-ps-ink">{it.descricao}</td>
              <td className="px-4 py-2.5 text-right tabular-nums text-ps-muted">{Number(it.qtd).toLocaleString("pt-BR")}</td>
              <td className="px-4 py-2.5 text-right tabular-nums text-ps-muted">{N(it.valUnit)}</td>
              <td className="px-4 py-2.5 text-right tabular-nums text-ps-ink font-semibold">{N(it.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-5 flex justify-end">
        <div className="min-w-[300px]">
          {Number(inv.desconto_val) > 0 && (
            <div className="mb-2 space-y-1 text-xs text-ps-muted">
              <div className="flex justify-between"><span>Subtotal</span><span className="tabular-nums">{N(Number(inv.total) + Number(inv.desconto_val))}</span></div>
              <div className="flex justify-between"><span>Desconto ({Number(inv.desconto_perc)}%)</span><span className="tabular-nums text-amber-600">−{N(inv.desconto_val)}</span></div>
            </div>
          )}
          <div className="bg-ps-navy text-white rounded px-5 py-3.5 flex justify-between items-center font-bold">
            <span className="text-sm uppercase tracking-wide">Total a Pagar</span>
            <span className="text-ps-green tabular-nums text-xl">{N(inv.total)}</span>
          </div>
        </div>
      </div>
      {subcontas.length > 0 && (
        <div className="mt-6">
          <p className="text-[10px] text-ps-muted uppercase tracking-widest font-semibold mb-2">Subcontas ativas ({subcontas.length})</p>
          <table className="w-full border-collapse text-xs">
            <tbody>
              {subcontas.map((s, i) => (
                <tr key={i} className="border-b border-ps-navy/5">
                  <td className="py-1.5 text-ps-ink">{s.razao ?? "—"}</td>
                  <td className="py-1.5 text-ps-muted">{s.cnpj ?? ""}</td>
                  <td className="py-1.5 text-ps-muted text-right">{s.num_conta ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="mt-6 pt-4 border-t border-ps-navy/10 grid grid-cols-2 gap-8 text-xs text-ps-muted">
        <div>
          <p className="font-semibold text-ps-ink uppercase tracking-wide text-[10px] mb-1">Observações</p>
          <p className="leading-relaxed">Dados bancários para pagamento: {dadosBanc}</p>
          {inv.obs && <p className="mt-1">{inv.obs}</p>}
        </div>
        <div className="text-right space-y-1">
          <div><span className="text-ps-muted">Data de emissão: </span><span className="font-semibold text-ps-ink">{fmtDate(inv.data_emissao)}</span></div>
          <div><span className="text-ps-muted">Data de vencimento: </span><span className="font-semibold text-ps-ink">{fmtDate(inv.data_vencimento)}</span></div>
        </div>
      </div>
    </div>
  );
}

// Fee informado + % de divisão: demonstrativo simples do fee apurado e da parte do parceiro.
export function FeePercDoc({ inv, client }: { inv: any; client: any }) {
  const d = inv.subcontas_detalhe?.fee_perc ?? {};
  const fee = Number(d.fee ?? inv.total_faturado ?? 0);
  const repasse = Number(d.repasse ?? inv.total_repasse ?? 0);
  const perc = Number(d.perc ?? (fee > 0 ? (repasse / fee) * 100 : 0));
  // repasse de cada conta = (fee − custo de transação) × % da conta; a lista vai do maior para o menor repasse
  const repasseConta = (c: any) => (Number(c.fee ?? 0) - Number(c.qtd ?? 0) * Number(d.custo_tx ?? 0)) * Number(c.perc ?? perc) / 100;
  const contas: any[] = Array.isArray(d.contas) ? [...d.contas].sort((a, b) => repasseConta(b) - repasseConta(a)) : [];
  const percContaVaria = contas.some((c) => c.perc != null && Number(c.perc) !== perc);
  return (
    <div className="doc-navy bg-white p-10">
      <div className="flex justify-between items-start mb-6">
        <Logo />
        <div className="text-right">
          <h1 className="text-xl font-black text-ps-navy tracking-tight uppercase">Demonstrativo de Repasse</h1>
          <p className="text-xs text-ps-muted mt-1">Emissão: <strong className="text-ps-ink">{fmtDate(inv.data_emissao)}</strong></p>
          <p className="text-xs text-ps-muted">Competência: <strong className="text-ps-ink">{fmtCompetencia(inv.competencia)}</strong></p>
          {(inv.inicio || inv.fim) && (
            <div className="mt-2 border border-ps-navy/15 rounded px-3 py-1.5 text-right">
              <p className="text-[10px] text-ps-muted uppercase tracking-wide font-semibold">Período</p>
              <p className="text-xs font-bold text-ps-navy">{fmtDate(inv.inicio)} a {fmtDate(inv.fim)}</p>
            </div>
          )}
        </div>
      </div>
      <hr className="border-ps-navy/10 mb-5" />
      <div className="mb-5">
        <p className="text-[10px] text-ps-muted uppercase tracking-widest font-semibold mb-1">Razão Social</p>
        <p className="font-bold text-ps-ink text-base">{client?.razao ?? "—"}</p>
        {client?.cnpj && <p className="text-xs text-ps-muted">CNPJ: {client.cnpj}</p>}
      </div>
      {contas.length > 0 && (() => {
        // sem custo por transação ninguém informa quantidade: a coluna só aparece se alguma conta tiver
        const mostraQtd = contas.some((c: any) => Number(c.qtd ?? 0) > 0);
        return (
        <table className="w-full border-collapse text-xs mb-5">
          <thead>
            <tr className="bg-ps-navy text-white">
              <th className="text-left px-4 py-2 font-semibold">Conta</th>
              {mostraQtd && <th className="text-right px-4 py-2 font-semibold">Transações</th>}
              <th className="text-right px-4 py-2 font-semibold">Fee</th>
              {percContaVaria && <th className="text-right px-4 py-2 font-semibold">% repasse</th>}
              <th className="text-right px-4 py-2 font-semibold">Repasse</th>
            </tr>
          </thead>
          <tbody>
            {contas.map((c: any, i: number) => (
              <tr key={c.id ?? i} className="border-b border-ps-navy/5">
                <td className="px-4 py-2 text-ps-ink">{c.razao} <span className="text-ps-muted">· {c.num_conta}</span></td>
                {mostraQtd && <td className="px-4 py-2 text-right tabular-nums">{Number(c.qtd ?? 0).toLocaleString("pt-BR")}</td>}
                <td className="px-4 py-2 text-right tabular-nums">{N(Number(c.fee ?? 0))}</td>
                {percContaVaria && <td className="px-4 py-2 text-right tabular-nums text-ps-muted">{Number(c.perc ?? perc).toLocaleString("pt-BR", { maximumFractionDigits: 4 })}%</td>}
                <td className="px-4 py-2 text-right tabular-nums font-semibold text-ps-ink">{N(repasseConta(c))}</td>
              </tr>
            ))}
          </tbody>
        </table>
        );
      })()}
      <table className="w-full border-collapse text-xs">
        <tbody>
          <tr className="border-b border-ps-navy/5">
            <td className="px-4 py-3 text-ps-ink">Fee apurado no período</td>
            <td className="px-4 py-3 text-right tabular-nums font-semibold text-ps-ink">{N(fee)}</td>
          </tr>
          {Number(d.custo_tx ?? 0) > 0 && (
            <>
              <tr className="border-b border-ps-navy/5">
                <td className="px-4 py-3 text-ps-ink">(−) Custo de transação ({Number(d.qtd ?? 0).toLocaleString("pt-BR")} × {N(Number(d.custo_tx))})</td>
                <td className="px-4 py-3 text-right tabular-nums text-ps-muted">−{N(Number(d.custo ?? 0))}</td>
              </tr>
              <tr className="border-b border-ps-navy/5">
                <td className="px-4 py-3 text-ps-ink">Base de divisão (fee − custo)</td>
                <td className="px-4 py-3 text-right tabular-nums font-semibold text-ps-ink">{N(Number(d.base ?? 0))}</td>
              </tr>
            </>
          )}
          <tr className="border-b border-ps-navy/5">
            <td className="px-4 py-3 text-ps-ink">Percentual de divisão</td>
            <td className="px-4 py-3 text-right tabular-nums text-ps-muted">{percContaVaria ? "por conta (ver acima)" : `${perc.toLocaleString("pt-BR", { maximumFractionDigits: 4 })}%`}</td>
          </tr>
        </tbody>
      </table>
      <div className="mt-5 flex justify-end">
        <div className="min-w-[300px]">
          <div className="bg-ps-navy text-white rounded px-5 py-3.5 flex justify-between items-center font-bold">
            <span className="text-sm uppercase tracking-wide">Valor de Repasse</span>
            <span className="text-ps-green tabular-nums text-xl">{N(repasse)}</span>
          </div>
        </div>
      </div>
      <div className="mt-6 pt-4 border-t border-ps-navy/10 flex justify-between items-end text-xs text-ps-muted">
        <div>{inv.obs && <><p className="font-semibold text-ps-ink uppercase tracking-wide text-[10px] mb-1">Observações</p><p>{inv.obs}</p></>}</div>
        <div className="text-right">
          <p className="font-semibold text-ps-ink uppercase tracking-wide text-[10px] mb-1">{inv.status === "pago" ? "Data de Repasse" : "Vencimento"}</p>
          <p className="font-bold text-ps-ink text-sm">{fmtDate(inv.status === "pago" ? (inv.data_pgto ?? inv.data_repasse) : (inv.data_vencimento ?? inv.data_repasse))}</p>
        </div>
      </div>
    </div>
  );
}

// Combo de contas, via do introducer: mostra o débito do valor de repasse ao parceiro.
export function ComboIntroducerDoc({ inv, client }: { inv: any; client: any }) {
  // só as tarifas transacionais (PIX e TED) entram na base do repasse; mensalidade e contas ficam de fora
  const todos: any[] = Array.isArray(inv.subcontas_detalhe?.itens) ? inv.subcontas_detalhe.itens : [];
  const cfg = client?.faixas_mens ?? {};
  const itens = ["PIX IN", "PIX OUT", "TED IN", "TED OUT"].map((descricao) => {
    const it = todos.find((x: any) => x.descricao === descricao);
    const valUnit = Number(it?.valUnit ?? (descricao.startsWith("PIX") ? cfg.pix : cfg.ted) ?? 0);
    return { descricao, qtd: Number(it?.qtd ?? 0), valUnit, total: Number(it?.total ?? 0) };
  });
  const repasse = Number(inv.total_repasse ?? 0);
  const base = Number(inv.subcontas_detalhe?.base_repasse ?? itens.reduce((s, i) => s + i.total, 0));
  const perc = Number(inv.subcontas_detalhe?.repasse_perc ?? (base > 0 ? (repasse / base) * 100 : 0));
  const parceiro = inv.subcontas_detalhe?.parceiro ?? client?.faixas_mens?.parceiro ?? "—";
  return (
    <div className="doc-navy bg-white p-10">
      <div className="flex justify-between items-start mb-6">
        <Logo />
        <div className="text-right">
          <h1 className="text-xl font-black text-ps-navy tracking-tight uppercase">Demonstrativo de Repasse</h1>
          <p className="text-[10px] text-ps-muted uppercase tracking-widest font-semibold">Via Introducer</p>
          <p className="text-xs text-ps-muted mt-1">Emissão: <strong className="text-ps-ink">{fmtDate(inv.data_emissao)}</strong></p>
          <p className="text-xs text-ps-muted">Competência: <strong className="text-ps-ink">{fmtCompetencia(inv.competencia)}</strong></p>
          {(inv.inicio || inv.fim) && (
            <div className="mt-2 border border-ps-navy/15 rounded px-3 py-1.5 text-right">
              <p className="text-[10px] text-ps-muted uppercase tracking-wide font-semibold">Período de apuração</p>
              <p className="text-xs font-bold text-ps-navy">{fmtDate(inv.inicio)} a {fmtDate(inv.fim)}</p>
            </div>
          )}
        </div>
      </div>
      <hr className="border-ps-navy/10 mb-5" />
      <div className="grid grid-cols-2 gap-6 mb-5">
        <div>
          <p className="text-[10px] text-ps-muted uppercase tracking-widest font-semibold mb-1">Introducer</p>
          <p className="font-bold text-ps-ink text-base">{parceiro}</p>
        </div>
        <div>
          <p className="text-[10px] text-ps-muted uppercase tracking-widest font-semibold mb-1">Cliente indicado</p>
          <p className="font-bold text-ps-ink text-base">{client?.razao ?? "—"}</p>
          {client?.cnpj && <p className="text-xs text-ps-muted">CNPJ: {client.cnpj}</p>}
        </div>
      </div>
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="bg-ps-navy text-white">
            <th className="text-left px-4 py-2.5 font-semibold">Descrição</th>
            <th className="text-right px-4 py-2.5 font-semibold">Qtd</th>
            <th className="text-right px-4 py-2.5 font-semibold">Valor unit.</th>
            <th className="text-right px-4 py-2.5 font-semibold">Tarifa transacional</th>
          </tr>
        </thead>
        <tbody>
          {itens.map((it, i) => (
            <tr key={i} className="border-b border-ps-navy/5">
              <td className="px-4 py-2.5 text-ps-ink">{it.descricao}</td>
              <td className="px-4 py-2.5 text-right tabular-nums text-ps-muted">{Number(it.qtd).toLocaleString("pt-BR")}</td>
              <td className="px-4 py-2.5 text-right tabular-nums text-ps-muted">{N(it.valUnit)}</td>
              <td className="px-4 py-2.5 text-right tabular-nums text-ps-ink font-semibold">{N(it.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-5 flex justify-end">
        <div className="min-w-[320px] space-y-2">
          <div className="flex justify-between text-sm text-ps-muted">
            <span>Total de tarifas transacionais</span>
            <span className="tabular-nums">{N(base)}</span>
          </div>
          <div className="flex justify-between text-sm text-ps-muted">
            <span>Percentual de repasse</span>
            <span className="tabular-nums">{perc.toLocaleString("pt-BR", { maximumFractionDigits: 4 })}%</span>
          </div>
          <div className="bg-ps-navy text-white rounded px-5 py-3.5 flex justify-between items-center font-bold mt-2">
            <span className="text-sm uppercase tracking-wide">Valor de Repasse</span>
            <span className="text-ps-green tabular-nums text-xl">{N(repasse)}</span>
          </div>
        </div>
      </div>
      <div className="mt-6 pt-4 border-t border-ps-navy/10 flex justify-between items-end text-xs text-ps-muted">
        <div>{inv.obs && <><p className="font-semibold text-ps-ink uppercase tracking-wide text-[10px] mb-1">Observações</p><p>{inv.obs}</p></>}</div>
        <div className="text-right">
          <p className="font-semibold text-ps-ink uppercase tracking-wide text-[10px] mb-1">{inv.status === "pago" ? "Data de Repasse" : "Vencimento do repasse"}</p>
          <p className="font-bold text-ps-ink text-sm">{fmtDate(inv.status === "pago" ? (inv.data_pgto ?? inv.data_repasse) : (inv.data_repasse ?? inv.data_vencimento))}</p>
        </div>
      </div>
    </div>
  );
}

export function InvoiceDocument({ inv, via }: { inv: any; via?: string }) {
  const { client, isBets, isMensalidade, det, subcontas } = parseInvoiceData(inv);
  if (inv.modelo === "fee_perc") return <FeePercDoc inv={inv} client={client} />;
  if (inv.modelo === "saldos") return <SaldosDoc inv={inv} client={client} />;
  if (inv.modelo === "combo") {
    return via === "introducer"
      ? <ComboIntroducerDoc inv={inv} client={client} />
      : <ComboDoc inv={inv} client={client} subcontas={subcontas} />;
  }
  if (isMensalidade) return <MensalidadeDoc inv={inv} client={client} subcontas={subcontas} />;
  if (isBets) return <BetsDoc inv={inv} client={client} det={det} />;
  return <TransacaoDoc inv={inv} client={client} subcontas={subcontas} />;
}

// Remuneração de saldos: saldo de fim de dia × CDI do dia, parte do cliente. Espelha o modelo enviado ao cliente.
export function SaldosDoc({ inv, client }: { inv: any; client: any }) {
  const d = inv.subcontas_detalhe?.saldos ?? {};
  const dias: Array<{ data: string; saldo: number; rem: number }> = Array.isArray(d.dias) ? d.dias : [];
  // cliente com várias contas (ex.: Netlolo): uma linha de remuneração por conta, em vez do saldo dia a dia
  const nomeCurto = (() => { const p = String(client?.razao ?? "").replace(/\s*-\s*(CONTA\s+\S+|FLOAT)\s*$/i, "").trim().split(/\s+/)[0] ?? ""; return p ? p.charAt(0) + p.slice(1).toLowerCase() : "Cliente"; })();
  const contas: Array<{ conta: string; nome: string; dias: number; saldo_atual: number; rem: number; rem_total?: number }> | null = Array.isArray(d.contas) ? d.contas : null;
  const remCliente = Number(d.cliente ?? inv.total_repasse ?? 0);
  const saldoAtual = Number(d.saldo_atual ?? (dias.length ? dias[dias.length - 1].saldo : 0));
  const periodo = inv.inicio && inv.fim ? `${fmtDate(inv.inicio)} a ${fmtDate(inv.fim)}` : "—";
  const navy = "#0B1A2E";
  const verde = "#12A37A";
  const mesAno = (() => {
    const [y, m] = String(inv.competencia ?? "").split("-");
    const meses = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
    return y && m ? `${meses[parseInt(m) - 1]} de ${y}` : "—";
  })();
  return (
    <div className="bg-white overflow-hidden rounded-xl border border-ps-navy/10" style={{ fontFamily: "inherit" }}>
      <div className="flex items-center justify-between px-10 py-7" style={{ background: navy, color: "#fff" }}>
        <div className="flex items-center gap-5">
          <Logo />
          <h1 className="text-2xl font-black tracking-wide uppercase">Remuneração de saldos</h1>
        </div>
        <div className="text-right">
          <span className="inline-block rounded-md px-4 py-2 text-sm font-semibold" style={{ background: verde }}>Período: {periodo}</span>
          <p className="text-xs mt-2" style={{ color: "#9FB0C3" }}>Competência: {mesAno}</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-8 px-10 py-6" style={{ background: "#F6F8FB" }}>
        <div>
          <p className="text-[10px] uppercase tracking-widest" style={{ color: "#8795A8" }}>Emitente</p>
          <p className="font-semibold text-base" style={{ color: navy }}>Pagsmile Instituição de Pagamento Ltda</p>
          <p className="text-xs" style={{ color: "#8795A8" }}>CNPJ: 37.753.531/0001-65</p>
        </div>
        <div>
          <p className="text-[10px] uppercase tracking-widest" style={{ color: "#8795A8" }}>Cliente</p>
          <p className="font-semibold text-base" style={{ color: navy }}>{client?.razao ?? "—"}</p>
          {client?.cnpj && <p className="text-xs" style={{ color: "#8795A8" }}>CNPJ: {client.cnpj}</p>}
        </div>
      </div>
      <div className="grid grid-cols-3 gap-6 px-10 py-5" style={{ background: navy, color: "#fff" }}>
        <div>
          <p className="text-[10px] uppercase tracking-widest" style={{ color: "#9FB0C3" }}>Período</p>
          <p className="font-semibold text-sm">{periodo}</p>
        </div>
        <div>
          <p className="text-[10px] uppercase tracking-widest" style={{ color: "#9FB0C3" }}>{contas ? "Remuneração" : "Saldo atual"}</p>
          <p className="font-semibold text-sm tabular-nums">{N(contas ? Number(d.bruta ?? 0) : saldoAtual)}</p>
        </div>
        <div>
          <p className="text-[10px] uppercase tracking-widest" style={{ color: "#9FB0C3" }}>{contas ? `Remuneração (${nomeCurto})` : "Remuneração cliente"}</p>
          <p className="font-semibold text-sm tabular-nums" style={{ color: "#2FD3A0" }}>{N(remCliente)}</p>
        </div>
      </div>
      <div className="px-10 py-6">
        {contas ? (
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr style={{ background: navy, color: "#fff" }}>
                <th className="text-left px-4 py-3 text-xs font-semibold uppercase tracking-wide w-12">#</th>
                <th className="text-left px-4 py-3 text-xs font-semibold uppercase tracking-wide">Conta</th>
                <th className="text-left px-4 py-3 text-xs font-semibold uppercase tracking-wide">Razão social</th>
                <th className="text-right px-4 py-3 text-xs font-semibold uppercase tracking-wide">Dias</th>
                <th className="text-right px-4 py-3 text-xs font-semibold uppercase tracking-wide">Remuneração</th>
                <th className="text-right px-4 py-3 text-xs font-semibold uppercase tracking-wide">Remuneração ({nomeCurto})</th>
              </tr>
            </thead>
            <tbody>
              {contas.map((c, i) => (
                <tr key={c.conta} style={{ background: i % 2 ? "#F6F8FB" : "#fff", borderBottom: "1px solid #E8EDF3" }}>
                  <td className="px-4 py-2" style={{ color: "#8795A8" }}>{i + 1}</td>
                  <td className="px-4 py-2 tabular-nums" style={{ color: navy }}>{c.conta}</td>
                  <td className="px-4 py-2" style={{ color: navy }}>{c.nome}</td>
                  <td className="px-4 py-2 text-right tabular-nums" style={{ color: "#8795A8" }}>{c.dias}</td>
                  <td className="px-4 py-2 text-right tabular-nums" style={{ color: navy }}>{N(Number(c.rem_total ?? 0))}</td>
                  <td className="px-4 py-2 text-right tabular-nums font-semibold" style={{ color: verde }}>{N(Number(c.rem))}</td>
                </tr>
              ))}
              <tr style={{ background: "#E9F8F1" }}>
                <td className="px-4 py-3 font-bold uppercase text-xs" colSpan={3} style={{ color: navy }}>Total do período ({contas.length} contas)</td>
                <td className="px-4 py-3 text-right tabular-nums font-bold" style={{ color: navy }}>{N(Number(d.bruta ?? 0))}</td>
                <td className="px-4 py-3 text-right tabular-nums font-bold" style={{ color: verde }}>{N(remCliente)}</td>
              </tr>
            </tbody>
          </table>
        ) : (
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr style={{ background: navy, color: "#fff" }}>
              <th className="text-left px-4 py-3 text-xs font-semibold uppercase tracking-wide w-14">Dia</th>
              <th className="text-left px-4 py-3 text-xs font-semibold uppercase tracking-wide">Data</th>
              <th className="text-right px-4 py-3 text-xs font-semibold uppercase tracking-wide">Saldo em conta</th>
              <th className="text-right px-4 py-3 text-xs font-semibold uppercase tracking-wide">Remuneração</th>
            </tr>
          </thead>
          <tbody>
            {dias.map((x, i) => (
              <tr key={x.data} style={{ background: i % 2 ? "#F6F8FB" : "#fff", borderBottom: "1px solid #E8EDF3" }}>
                <td className="px-4 py-2.5" style={{ color: "#8795A8" }}>{i + 1}</td>
                <td className="px-4 py-2.5" style={{ color: navy }}>{fmtDate(x.data)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums" style={{ color: navy }}>{N(Number(x.saldo))}</td>
                <td className="px-4 py-2.5 text-right tabular-nums font-semibold" style={{ color: verde }}>{N(Number(x.rem))}</td>
              </tr>
            ))}
            <tr style={{ background: "#E9F8F1" }}>
              <td className="px-4 py-3 font-bold uppercase text-xs" colSpan={3} style={{ color: navy }}>Total do período</td>
              <td className="px-4 py-3 text-right tabular-nums font-bold" style={{ color: verde }}>{N(remCliente)}</td>
            </tr>
          </tbody>
        </table>
        )}
        {inv.obs && <p className="mt-4 text-xs" style={{ color: "#8795A8" }}>{inv.obs}</p>}
      </div>
      <p className="text-center text-xs px-10 py-4 border-t" style={{ color: "#8795A8", borderColor: "#E8EDF3" }}>
        Pagsmile Instituição de Pagamento Ltda · CNPJ 37.753.531/0001-65 · Documento gerado em {fmtDate(inv.data_emissao)}
      </p>
    </div>
  );
}
