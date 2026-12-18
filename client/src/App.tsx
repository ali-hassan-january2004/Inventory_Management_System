import { useEffect, useState } from "react";
import { getHealth } from "./lib/api";

export function App() {
  const [health, setHealth] = useState("checking");

  useEffect(() => {
    getHealth()
      .then((body) => {
        setHealth(body.status);
      })
      .catch(() => {
        setHealth("unavailable");
      });
  }, []);

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <div className="mx-auto max-w-3xl px-4 py-16">
        <h1 className="text-3xl font-semibold">Inventory Management System</h1>
        <p className="mt-3 text-slate-600">API health: {health}</p>
      </div>
    </main>
  );
}
