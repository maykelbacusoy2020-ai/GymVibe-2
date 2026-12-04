import { useEffect, useState, type ReactNode, type ButtonHTMLAttributes } from 'react';
import { Activity, Box, Download, type LucideIcon } from 'lucide-react';
import { supabase } from './data';
import { exportTable, type ExportTable } from './export';

export function Button({ icon: Icon, primary = false, className = '', children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { icon?: LucideIcon; primary?: boolean }) {
  return <button type="button" {...props} className={'button ' + (primary ? 'primary ' : 'secondary ') + className}>{Icon && <Icon aria-hidden="true" />}{children}</button>;
}
export function Panel({ title, description, actions, children }: { title: string; description?: string; actions?: ReactNode; children: ReactNode }) {
  return <section className="panel"><header className="panel-head"><div><h2>{title}</h2>{description && <p>{description}</p>}</div>{actions}</header>{children}</section>;
}
export function Empty({ title = 'Sin registros', description, icon: Icon = Box, action }: { title?: string; description?: string; icon?: LucideIcon; action?: ReactNode }) {
  return <div className="empty"><span className="empty-icon"><Icon aria-hidden="true" /></span><strong>{title}</strong>{description && <p>{description}</p>}{action}</div>;
}
export function Stat({ title, value, note, icon: Icon = Activity, featured }: { title: string; value: ReactNode; note?: string; icon?: LucideIcon; featured?: boolean }) {
  return <div className={'stat' + (featured ? ' featured' : '')}><div className="stat-top">{title}<span className="stat-icon"><Icon aria-hidden="true" /></span></div><strong>{value}</strong>{note && <small>{note}</small>}</div>;
}
export function Table({ headers, rows, empty }: { headers: string[]; rows: { id: string; cells: ReactNode[] }[]; empty?: ReactNode }) {
  if (!rows.length) return empty || <Empty title="Sin registros para mostrar" />;
  return <div className="table-wrap" tabIndex={0} aria-label="Resultados"><table><thead><tr>{headers.map(header => <th key={header} scope="col">{header}</th>)}</tr></thead>
    <tbody>{rows.map(row => <tr key={row.id}>{row.cells.map((cell, index) => <td key={index}>{cell}</td>)}</tr>)}</tbody></table></div>;
}
export function Cell({ main, sub }: { main: ReactNode; sub?: ReactNode }) {
  return <><span className="cell-main">{main}</span>{sub && <span className="cell-sub">{sub}</span>}</>;
}
export function Badge({ children, type = '' }: { children: ReactNode; type?: string }) {
  return <span className={'badge ' + type}>{children}</span>;
}
export function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: [string, string][] }) {
  return <label className="form-label">{label}<select value={value} onChange={event => onChange(event.target.value)}>{options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>;
}
export function Input({ label, value, onChange, type = 'text' }: { label: string; value: string; onChange: (value: string) => void; type?: string }) {
  return <label className="form-label">{label}<input type={type} value={value} onChange={event => onChange(event.target.value)} placeholder={type === 'search' ? label : undefined} /></label>;
}
export function Media({ path, alt, className, fallback }: { path?: string | null; alt: string; className?: string; fallback?: string }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    setSrc(undefined);
    if (!path || !supabase) return;
    let alive = true;
    void supabase.storage.from('gymvibe-media').createSignedUrl(path, 600).then(({ data }) => { if (alive) setSrc(data?.signedUrl); });
    return () => { alive = false; };
  }, [path]);
  const url = src || fallback;
  return url ? <img className={className} src={url} alt={alt} loading="lazy" /> : null;
}
export function Exports({ getData }: { getData: () => ExportTable }) {
  const [status, setStatus] = useState('');
  const run = async (format: 'csv' | 'xlsx' | 'pdf') => {
    setStatus('Generando archivo…');
    try { await exportTable(getData(), format); setStatus(''); } catch { setStatus('No se pudo exportar el archivo.'); }
  };
  return <div className="filters"><Button icon={Download} onClick={() => void run('csv')}>Exportar CSV</Button>
    <Button onClick={() => void run('xlsx')}>Excel</Button><Button onClick={() => void run('pdf')}>PDF</Button>
    {status && <span role="status" className="hint">{status}</span>}</div>;
}
