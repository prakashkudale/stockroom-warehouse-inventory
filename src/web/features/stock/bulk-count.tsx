import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Download, Upload } from 'lucide-react';
import { api, errorMessage } from '../../api.ts';
import { Dialog, Notice } from '../../components/common.tsx';
import { formatQuantity, parseQuantity } from '../../../shared/quantities.ts';

type PreviewRow = { rowNumber: number; code: string; countedMilli: number; productName?: string; unit?: string; beforeMilli?: number; reservedMilli?: number; revision?: number; error: string };
type JobRow = { rowNumber: number; productCode: string; productName: string; countedMilli: number; beforeMilli: number; status: string; error: string };
type Job = { id: string; status: string; total: number; succeeded: number; skipped: number; failed: number; createdAt: number; rows: JobRow[] };

function download(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function csvCell(value: string | number) {
  const safe = String(value).replace(/^[=+@-]/, "'$&");
  return `"${safe.replace(/"/g, '""')}"`;
}
function parseCsv(content: string) {
  const records: string[][] = []; let record: string[] = [], field = '', quoted = false;
  const value = content.replace(/^\uFEFF/, '');
  for (let i = 0; i < value.length; i++) {
    const char = value[i];
    if (quoted) {
      if (char === '"' && value[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') {
      if (field !== '') throw new Error('CSV quotes must start at the beginning of a cell.');
      quoted = true;
    } else if (char === ',') { record.push(field); field = ''; }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && value[i + 1] === '\n') i++;
      record.push(field); if (record.some(cell => cell.trim())) records.push(record); record = []; field = '';
    } else field += char;
  }
  if (quoted) throw new Error('CSV has an unclosed quoted cell.');
  record.push(field); if (record.some(cell => cell.trim())) records.push(record);
  if (records[0]?.length !== 2 || records[0][0].trim().toLowerCase() !== 'product code' || records[0][1].trim().toLowerCase() !== 'counted quantity')
    throw new Error('Use the columns Product Code,Counted Quantity in that order. Download the sample CSV for an example.');
  if (records.length < 2) throw new Error('Add at least one product row.');
  if (records.length > 2001) throw new Error('A job supports up to 2,000 product rows. Split a larger file into multiple jobs.');
  return records.slice(1).map((record, index) => {
    if (record.length !== 2 || !record[0].trim()) throw new Error(`Row ${index + 2}: enter a product code and counted quantity.`);
    const countedMilli = parseQuantity(record[1].trim());
    if (countedMilli === undefined) throw new Error(`Row ${index + 2}: enter a count from 0 to 999,999,999.999 with up to three decimal places.`);
    return { code: record[0].trim(), countedMilli };
  });
}

export function BulkCount({ organizationId, warehouseId, warehouseName, dismiss, refresh }: { organizationId: string; warehouseId: string; warehouseName: string; dismiss: () => void; refresh: () => void }) {
  const base = `/organizations/${organizationId}/warehouses/${warehouseId}/bulk-counts`;
  const [fileName, setFileName] = useState(''), [rows, setRows] = useState<PreviewRow[]>([]), [reason, setReason] = useState(''), [reference, setReference] = useState('');
  const [job, setJob] = useState<Job>(), [jobs, setJobs] = useState<Omit<Job, 'rows'>[]>([]), [error, setError] = useState(''), [busy, setBusy] = useState(false), [review, setReview] = useState(false);
  const requestId = useRef(crypto.randomUUID());
  const fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => { void api<Omit<Job, 'rows'>[]>(base).then(setJobs).catch(() => {}); }, [base]);
  useEffect(() => {
    if (!job || job.status === 'COMPLETED') return;
    const timer = window.setInterval(() => { void api<Job>(`${base}/${job.id}`).then(next => {
      setJob(next); if (next.status === 'COMPLETED') refresh();
    }).catch(e => setError(errorMessage(e))); }, 700);
    return () => window.clearInterval(timer);
  }, [base, job?.id, job?.status, refresh]);
  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file) return;
    setError(''); setRows([]); setReview(false); setFileName(file.name); requestId.current = crypto.randomUUID();
    if (file.size > 512_000) { setError('CSV is too large. Use up to 2,000 product rows.'); return; }
    setBusy(true);
    try { const parsed = parseCsv(await file.text()); const preview = await api<{ rows: PreviewRow[] }>(`${base}/preview`, { method: 'POST', body: { rows: parsed } }); setRows(preview.rows); }
    catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  }
  async function start() {
    if (!rows.length || rows.some(row => row.error || row.revision === undefined)) return;
    if (!reason.trim()) { setError('Enter a reason for this stock count.'); return; }
    setBusy(true); setError('');
    try {
      const created = await api<{ jobId: string }>(base, { method: 'POST', body: { rows: rows.map(row => ({ code: row.code, countedMilli: row.countedMilli, revision: row.revision })), reason: reason.trim(), reference: reference.trim(), requestId: requestId.current } });
      setJob(await api<Job>(`${base}/${created.jobId}`)); setReview(false);
    } catch (e) { setError(errorMessage(e)); setReview(false); }
    finally { setBusy(false); }
  }
  const failed = job?.rows.filter(row => row.status === 'FAILED') ?? [];
  return <Dialog title="Bulk Stock Count" wide busy={busy} dismiss={dismiss}>
    <div className="fields bulk-count-dialog">
      <p className="muted">Warehouse: <strong>{warehouseName}</strong>. Upload actual physical counts. This is for a stock check, not goods arriving or leaving.</p>
      <Notice error>{error}</Notice>
      {!job ? <>
        <div className="bulk-count-toolbar"><button type="button" className="button secondary" onClick={() => download('bulk-stock-count-example.csv', 'Product Code,Counted Quantity\r\nWTR-001,28\r\nBOX-002,14\r\n')}><Download size={16}/>Download Sample CSV</button>
          <button type="button" className="button secondary bulk-upload" disabled={busy} onClick={() => fileInput.current?.click()} title={fileName || 'Choose CSV'}><Upload size={16}/><span>{fileName || 'Choose CSV'}</span></button>
          <input ref={fileInput} className="sr-only" type="file" accept=".csv,text/csv" disabled={busy} onChange={chooseFile}/></div>
        <small>Replace the example product codes and counts with your own. Use one row per product. Maximum 2,000 rows.</small>
        {rows.length > 0 && <><p><strong>{rows.length} rows</strong> · {rows.filter(row => row.error).length} errors · {rows.filter(row => !row.error && row.beforeMilli === row.countedMilli).length} unchanged</p>
          <div className="table-wrap bulk-preview"><table><thead><tr><th>CSV row</th><th>Product</th><th>Current</th><th>Reserved</th><th>Counted</th><th>Result</th></tr></thead><tbody>{rows.map(row => <tr key={row.rowNumber}><td>{row.rowNumber}</td><td>{row.productName || row.code}<span className="product-code">{row.code}</span></td><td>{row.beforeMilli === undefined ? '—' : formatQuantity(row.beforeMilli)}</td><td>{row.reservedMilli === undefined ? '—' : formatQuantity(row.reservedMilli)}</td><td>{formatQuantity(row.countedMilli)} {row.unit}</td><td>{row.error ? <span className="bulk-error">{row.error}</span> : row.beforeMilli === row.countedMilli ? 'No change' : 'Ready'}</td></tr>)}</tbody></table></div>
          <label>Reason for this count<input name="bulkReason" required maxLength={300} value={reason} disabled={review || busy} onChange={e => setReason(e.target.value)} placeholder="e.g., Monthly physical stock count"/></label>
          <label>Reference (optional)<input name="bulkReference" maxLength={100} value={reference} disabled={review || busy} onChange={e => setReference(e.target.value)} placeholder="e.g., Count sheet DEC-2026"/></label>
          {review && <Notice>Confirm {rows.length} rows for {warehouseName}. This batch saves all count changes together. Unchanged counts are skipped. If any row changes or fails after preview, no stock in this batch will change.</Notice>}
          <div className="dialog-actions"><button type="button" className="button secondary" disabled={busy} onClick={review ? () => setReview(false) : dismiss}>{review ? 'Back' : 'Cancel'}</button><button type="button" className="button primary" disabled={busy || rows.some(row => !!row.error) || !reason.trim()} onClick={review ? () => void start() : () => setReview(true)}>{busy ? 'Working…' : review ? 'Start Background Job' : 'Review Bulk Count'}</button></div></>}
        {jobs.length > 0 && <section className="bulk-recent"><h3>Recent jobs</h3>{jobs.map(item => <button key={item.id} type="button" className="button secondary" onClick={() => void api<Job>(`${base}/${item.id}`).then(setJob).catch(e => setError(errorMessage(e)))}>{new Date(item.createdAt).toLocaleString()} · {item.status === 'COMPLETED' && item.failed ? 'Failed' : item.status} · {item.succeeded + item.skipped + item.failed}/{item.total}</button>)}</section>}
      </> : <>
        <p><strong>{job.status === 'COMPLETED' ? job.failed ? job.succeeded ? 'Older batch partly applied — review results' : 'Batch failed — no stock changed' : 'Job completed' : 'Processing in background'}</strong> · {job.succeeded + job.skipped + job.failed} / {job.total} rows</p>
        <div className="bulk-progress" role="progressbar" aria-valuenow={job.succeeded + job.skipped + job.failed} aria-valuemin={0} aria-valuemax={job.total}><span style={{ width: `${job.total ? (job.succeeded + job.skipped + job.failed) / job.total * 100 : 0}%` }}/></div>
        <p className="muted">{job.succeeded} updated · {job.skipped} unchanged · {job.failed} failed. {job.status === 'COMPLETED' && job.failed ? 'Resolve the failed row, then upload a fresh count file.' : 'You can close this window; the job continues.'}</p>
        {failed.length > 0 && <><div className="table-wrap bulk-preview"><table><thead><tr><th>CSV row</th><th>Product</th><th>Reason</th></tr></thead><tbody>{failed.map(row => <tr key={row.rowNumber}><td>{row.rowNumber}</td><td>{row.productName} · {row.productCode}</td><td className="bulk-error">{row.error}</td></tr>)}</tbody></table></div>
          <button type="button" className="button secondary" onClick={() => download('bulk-count-failed-rows.csv', ['CSV Row,Product Code,Counted Quantity,Error', ...failed.map(row => [row.rowNumber, row.productCode, row.countedMilli / 1000, row.error].map(csvCell).join(','))].join('\r\n'))}><Download size={16}/>Download Failed Rows</button></>}
        <div className="dialog-actions"><button type="button" className="button secondary" onClick={() => { setJob(undefined); setRows([]); setFileName(''); requestId.current = crypto.randomUUID(); void api<Omit<Job, 'rows'>[]>(base).then(setJobs).catch(() => {}); }}>New Bulk Count</button><button type="button" className="button primary" onClick={dismiss}>Close</button></div>
      </>}
    </div>
  </Dialog>;
}
