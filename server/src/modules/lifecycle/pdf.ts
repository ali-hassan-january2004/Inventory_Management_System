export type ClearancePdfData = {
  employeeCode: string;
  name: string;
  departmentName: string | null;
  designation: string | null;
  exitDate: string;
  status: "PENDING" | "COMPLETED";
  completedAt: string | null;
  loginDisabledAt: string | null;
  unresolvedItems: Array<{ label: string; quantity: number; status: string }>;
  resolvedItems: Array<{ label: string; quantity: number; resolution: string }>;
  notes: string | null;
};

function escapePdfText(value: string): string {
  return value
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function wrapLine(text: string, maxChars = 84): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let current = words[0] ?? "";
  for (let i = 1; i < words.length; i++) {
    const word = words[i] ?? "";
    if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  lines.push(current);
  return lines;
}

/**
 * Generates a compact, standards-compliant PDF 1.4 exit clearance certificate
 * without external binary or npm dependencies.
 */
export function buildClearancePdf(data: ClearancePdfData): Buffer {
  const commands: string[] = [];
  let y = 780;

  const drawText = (text: string, x: number, size = 10, bold = false) => {
    if (y < 55) return;
    const font = bold ? "/F2" : "/F1";
    commands.push(
      `BT ${font} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${escapePdfText(text)}) Tj ET`,
    );
  };

  drawText("Inventory Management System (IMS)", 50, 16, true);
  y -= 20;
  drawText("Employee Exit Clearance Certificate", 50, 13, true);
  y -= 10;
  commands.push(`0.7 0.7 0.7 RG 1 w 50 ${y} m 545 ${y} l S`);
  y -= 22;

  const metaLines: Array<[string, string]> = [
    ["Employee:", `${data.name} (${data.employeeCode})`],
    ["Department:", data.departmentName ?? "Unassigned"],
    ["Designation:", data.designation ?? "—"],
    ["Exit Date:", data.exitDate],
    ["Clearance Status:", data.status],
    ["Completed At:", data.completedAt ?? "Pending"],
    ["Login Disabled:", data.loginDisabledAt ?? "Pending"],
  ];

  for (const [label, value] of metaLines) {
    drawText(label, 50, 10, true);
    drawText(value, 170, 10, false);
    y -= 16;
  }

  y -= 10;
  drawText("Unresolved Items", 50, 11, true);
  y -= 15;
  if (data.unresolvedItems.length === 0) {
    drawText(
      "None — all held assets and returnable items are resolved.",
      60,
      10,
    );
    y -= 15;
  } else {
    for (const item of data.unresolvedItems) {
      drawText(
        `- ${item.label} (qty: ${item.quantity}) [${item.status}]`,
        60,
        10,
      );
      y -= 14;
    }
  }

  y -= 10;
  drawText("Resolved Items", 50, 11, true);
  y -= 15;
  if (data.resolvedItems.length === 0) {
    drawText("No asset or quantity allocation history recorded.", 60, 10);
    y -= 15;
  } else {
    for (const item of data.resolvedItems) {
      drawText(
        `- ${item.label} (qty: ${item.quantity}) — ${item.resolution}`,
        60,
        10,
      );
      y -= 14;
    }
  }

  if (data.notes) {
    y -= 10;
    drawText("Notes", 50, 11, true);
    y -= 15;
    for (const line of wrapLine(data.notes)) {
      drawText(line, 60, 10);
      y -= 14;
    }
  }

  y = Math.min(y - 30, 140);
  if (y < 80) y = 80;
  commands.push(`0.5 0.5 0.5 RG 0.8 w 50 ${y} m 240 ${y} l S`);
  commands.push(`0.5 0.5 0.5 RG 0.8 w 330 ${y} m 520 ${y} l S`);
  y -= 14;
  drawText("HR Representative Signature", 50, 9, false);
  drawText("IT / Store Sign-off", 330, 9, false);

  const stream = commands.join("\n");
  const objects: string[] = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n",
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n",
    `6 0 obj\n<< /Length ${Buffer.byteLength(stream, "utf8")} >>\nstream\n${stream}\nendstream\nendobj\n`,
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += obj;
  }

  const xrefOffset = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, "utf8");
}
