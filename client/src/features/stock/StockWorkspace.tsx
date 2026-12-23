import { useEffect, useState } from "react";
import { listStockBalances, listStockMovements, listStockCounts, type StockBalanceRow, type StockMovementRow, type StockCountRow } from "../../lib/api";

export function StockWorkspace() {
  const [tab, setTab] = useState<"balances"|"movements"|"counts">("balances");

  return (
    <div>
      <h1>Stock Workspace</h1>
      <div className="flex gap-6 mb-6">
        <button onClick={() => setTab("balances")}>Balances</button>
        <button onClick={() => setTab("movements")}>Movements</button>
        <button onClick={() => setTab("counts")}>Physical Counts</button>
      </div>
      {tab === "balances" && <StockBalances />}
      {tab === "movements" && <StockMovements />}
      {tab === "counts" && <StockCounts />}
    </div>
  );
}

function StockBalances() {
  const [balances, setBalances] = useState<StockBalanceRow[]>([]);
  useEffect(() => {
    listStockBalances().then(({items}) => setBalances(items));
  }, []);
  return (
    <section>
      <h2>Stock Balances</h2>
      <table>
        <thead><tr><th>Item</th><th>Location</th><th>Qty</th><th>Reorder</th><th>Status</th></tr></thead>
        <tbody>
          {balances.map((row) => (
            <tr key={row.itemId+row.locationId}>
              <td>{row.item.name}</td>
              <td>{row.location.name}</td>
              <td>{row.balance}</td>
              <td>{row.item.reorderLevel}</td>
              <td>{row.lowStock ? "Low" : "OK"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function StockMovements() {
  const [movements, setMovements] = useState<StockMovementRow[]>([]);
  useEffect(() => {
    listStockMovements().then(({items}) => setMovements(items));
  }, []);
  return (
    <section>
      <h2>Stock Movements</h2>
      <table>
        <thead><tr><th>Date</th><th>Item</th><th>Location</th><th>Type</th><th>Qty</th><th>Reason</th></tr></thead>
        <tbody>{movements.map((m) => (
          <tr key={m.id}><td>{new Date(m.createdAt).toLocaleDateString()}</td><td>{m.item.name}</td><td>{m.location.name}</td><td>{m.type}</td><td>{m.quantity}</td><td>{m.reason}</td></tr>
        ))}</tbody>
      </table>
    </section>
  );
}

function StockCounts() {
  const [counts, setCounts] = useState<StockCountRow[]>([]);
  useEffect(() => {
    listStockCounts().then(({items}) => setCounts(items));
  }, []);
  return (
    <section>
      <h2>Physical Counts</h2>
      <table>
        <thead><tr><th>Item</th><th>Location</th><th>System</th><th>Counted</th><th>Status</th><th>Variance</th></tr></thead>
        <tbody>{counts.map(c => (
          <tr key={c.id}><td>{c.item.name}</td><td>{c.location.name}</td><td>{c.systemQuantity}</td><td>{c.countedQuantity}</td><td>{c.status}</td><td>{c.variance}</td></tr>
        ))}</tbody>
      </table>
    </section>
  );
}
