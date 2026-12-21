import { useEffect, useState } from "react";
import { listStockBalances } from "../../lib/api";

export default function StockBalances() {
  const [balances, setBalances] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setLoading(true);
    listStockBalances().then((result) => {
      setBalances(result.items || []);
      setLoading(false);
    });
  }, []);

  return (
    <div>
      <h2>Stock Balances</h2>
      {loading ? <span>Loading...</span> : null}
      <table>
        <thead>
          <tr>
            <th>Item</th>
            <th>Location</th>
            <th>Quantity</th>
            <th>Reorder Level</th>
          </tr>
        </thead>
        <tbody>
          {balances.map((row) => (
            <tr key={row.itemId + row.locationId}>
              <td>{row.itemName}</td>
              <td>{row.locationName}</td>
              <td>{row.balance}</td>
              <td>{row.reorderLevel}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
