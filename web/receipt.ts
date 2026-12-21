import { nightReceipt } from './night.js';
import type { Run } from '../src/dashboard-data.js';
import './receipt.css';

const icon = (name: 'close' | 'copy' | 'print'): SVGSVGElement => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const paths: Record<typeof name, string[]> = {
    close: ['M18 6 6 18', 'm6 6 12 12'],
    copy: ['M8 8h11v12H8z', 'M16 8V4H4v12h4'],
    print: ['M6 9V3h12v6', 'M6 18H4V9h16v9h-2', 'M6 14h12v7H6z'],
  };
  for (const d of paths[name]) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
};

const money = (cents: number | undefined): string => cents === undefined
  ? '—'
  : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(cents / 100);

const text = (parent: Element, tag: string, className: string, value: string): HTMLElement => {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = value;
  parent.append(element);
  return element;
};

const safeDate = (value: string): Date | null => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};
const istTime = (value: string): string => {
  const date = safeDate(value);
  return date ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true }).format(date) + ' IST' : value;
};
const duration = (start: string, end: string): string => {
  const a = safeDate(start)?.getTime();
  const b = safeDate(end)?.getTime();
  if (a === undefined || b === undefined || b < a) return 'duration unavailable';
  const seconds = Math.floor((b-a)/1000);
  if (seconds < 3600) return Math.floor(seconds/60)+'m '+seconds%60+'s';
  const mins = Math.floor(seconds/60);
  return mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)}h ${mins % 60}m`;
};

export function openReceipt(run: Run, pending = false): void {
  const dialog = document.createElement('dialog');
  dialog.className = 'sr-dialog';
  dialog.setAttribute('aria-label', 'Morning Receipt');
  const shell = document.createElement('div');
  shell.className = 'sr-shell';
  const toolbar = document.createElement('div');
  toolbar.className = 'sr-toolbar';
  const action = (label: string, glyph: 'close' | 'copy' | 'print', handler: () => void, primary = false): HTMLButtonElement => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `sr-action${primary ? ' sr-action-primary' : ''}`;
    button.append(icon(glyph));
    const caption = document.createElement('span');
    caption.textContent = label;
    button.append(caption);
    button.addEventListener('click', handler);
    toolbar.append(button);
    return button;
  };
  action('Close', 'close', () => dialog.close());
  const paper = document.createElement('article');
  paper.className = 'sr-paper';
  const kind = run.kind === 'overnight' ? 'Overnight campaign' : run.kind === 'rehearse' ? 'Rehearsal' : 'Recorded short shift';
  const duplicate = run.expected !== undefined && run.actual !== undefined && run.actual > run.expected;
  const campaignLike = run.kind !== 'shift';
  const held = run.decision !== 'approve' || run.gate !== 'OK' || (run.pr && run.prGate !== 'OK') || !run.checks?.length || run.checks.includes(false);
  const headline = !run.complete ? 'Incomplete run'
    : campaignLike ? kind + (run.failures ? ' · needs review' : ' · complete')
    : held ? 'Repair on hold' : 'Ready for human review';
  const next = !run.complete ? 'Check the last activity before drawing conclusions.'
    : campaignLike ? run.failures ? 'Inspect failed controls and agent steps in Activity.'
    : run.kind === 'rehearse' ? 'Rehearsal only. Check the case totals before the overnight run.'
    : run.mismatches ? 'Review the largest ledger discrepancy before promoting the repair.' : 'Review the coverage before closing this shift.'
    : held ? 'Resolve the missing or failed checks before approving this repair.'
    : 'Verify that the same refund ID still works for two different merchants.';
  const date = safeDate(run.start)?.toLocaleDateString('en-GB',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',year:'numeric'}) ?? 'Date unavailable';
  const windowLabel = istTime(run.start).replace(' IST','') + ' – ' + istTime(run.end);
  const gates = [run.gate && 'Main '+run.gate,run.prGate && 'Draft PR '+run.prGate].filter(Boolean).join(' · ');
  const prUrl = 'https://github.com/ijatinydv/second-receipt/pull/'+run.pr;
  const summary = [kind+' · '+run.id, date+' · '+windowLabel, headline, campaignLike
    ? [run.cases??'—','cases,',run.requests??'—','requests,',run.mismatches??'—','discrepancies,',run.failures??'—','failures'].join(' ')
    : 'Synthetic ledger · expected '+money(run.expected)+' · observed '+money(run.actual)+' · after repair '+money(run.corrected), gates,next,run.pr && prUrl].filter(Boolean).join('\n');

  text(paper, 'div', 'sr-brand', pending ? 'SECOND RECEIPT  /  OVERNIGHT RESULTS PENDING' : 'SECOND RECEIPT  /  OPERATIONS');
  const mast = document.createElement('header');
  mast.className = 'sr-masthead';
  text(mast, 'p', 'sr-kicker', kind+' · '+date+' · SYNTHETIC LEDGER · NO LIVE PAYMENTS');
  text(mast, 'h1', 'sr-title', 'Morning Receipt');
  text(mast, 'p', 'sr-headline', headline);
  paper.append(mast);
  if (duplicate) text(paper, 'p', 'sr-explanation', 'Two refunds. Three entries. Replaying A → B → A added an extra '+money(run.actual! - run.expected!)+' to the ledger.');

  const meta = document.createElement('section');
  meta.className = 'sr-meta';
  const metaItem = (label: string, value: string): void => {
    const item = document.createElement('div');
    item.className = 'sr-meta-item';
    text(item, 'span', 'sr-label', label);
    text(item, 'strong', 'sr-value', value);
    meta.append(item);
  };
  metaItem('RUN', run.id);

  metaItem('WINDOW', windowLabel);
  metaItem('DURATION', duration(run.start, run.end));
  paper.append(meta);

  if (run.seed !== undefined) metaItem('SEED', String(run.seed));

  if (!campaignLike) {
  const ledger = document.createElement('section');
  ledger.className = 'sr-section';
  text(ledger, 'h2', 'sr-section-title', 'Refund ledger');
  const table = document.createElement('div');
  table.className = 'sr-ledger';
  const row = (label: string, expected: string, observed: string, repair: string, emphasis = false): void => {
    const line = document.createElement('div');
    line.className = `sr-ledger-row${emphasis ? ' sr-ledger-total' : ''}`;
    const cells: [string, string][] = [['sr-ledger-name', label], ['sr-ledger-number', expected], ['sr-ledger-number', observed], ['sr-ledger-number', repair]];
    for (const [className, value] of cells) text(line, 'span', className, value);
    table.append(line);
  };
  row('ITEM', 'EXPECTED', 'OBSERVED', 'REPAIR');
  row('Refund total', money(run.expected), money(run.actual), money(run.corrected), true);
  if (run.expected !== undefined && run.actual !== undefined) {
    const delta = run.actual - run.expected;
    row('Observed delta', '—', `${delta > 0 ? '+' : ''}${money(delta)}`, run.corrected === undefined ? '—' : money(run.corrected - run.expected));
  }
  ledger.append(table);
  paper.append(ledger);
  }

  if (run.checks?.length) {
    text(paper,'p','sr-detail', [run.repeats && run.repeats+' reproductions',run.checks.filter(Boolean).length+' / '+run.checks.length+' repair checks passed',gates].filter(Boolean).join(' · '));
  }

  if (campaignLike) {
    const stats = document.createElement('section');
    stats.className = 'sr-section';
    text(stats, 'h2', 'sr-section-title', 'Campaign tally');
    const values: [string, number | undefined][] = [['Cases', run.cases], ['Requests', run.requests], ['Discrepancies', run.mismatches], ['Run failures', run.failures], ['Reproductions', run.repeats]];
    const grid = document.createElement('div');
    grid.className = 'sr-stats';
    for (const [label, value] of values) if (value !== undefined) {
      const stat = document.createElement('div');
      stat.className = 'sr-stat';
      text(stat, 'strong', 'sr-stat-value', String(value));
      text(stat, 'span', 'sr-stat-label', label);
      grid.append(stat);
    }
    stats.append(grid);
    text(stats,'p','sr-detail','Discrepancies count extra or missing rows in the faulty ledger. Run failures count control and agent errors.');
    if (run.djangoSamples) text(stats,'p','sr-detail',`django-payments · ${run.djangoSamples} verified samples using DummyProvider. Each sample applied four $25 refunds across two merchants after Second Receipt filtered 12 repeats. All three balances reached $0.`);
    paper.append(stats);
  }

  const decision = document.createElement('section');
  decision.className = 'sr-section sr-decision';
  text(decision, 'h2', 'sr-section-title', 'Your next step');
  text(decision, 'p', 'sr-detail', next);
  if (run.pr) {
    const link = document.createElement('a');
    link.className = 'sr-link';
    link.textContent = 'Review draft PR #'+run.pr+(run.sha ? ' · '+run.sha.slice(0,7) : '');
    link.href = prUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    decision.append(link);
  }
  paper.append(decision);
  const copied = run.id === 'night-20261220' && run.handoff && run.complete ? nightReceipt(paper,run) : summary;
  const footer = document.createElement('footer');
  footer.className = 'sr-footer';
  text(footer, 'p', 'sr-footer-note', 'Keep this receipt. Skip the duplicate.');
  const barcode = document.createElement('div');
  barcode.className = 'sr-barcode';
  barcode.setAttribute('aria-label', `Receipt ${run.id}`);
  barcode.setAttribute('role', 'img');
  footer.append(barcode);
  text(footer, 'p', 'sr-receipt-id', `SR · ${run.id}`);
  paper.append(footer);
  action('Copy summary', 'copy', () => {
    void navigator.clipboard?.writeText(copied).then(() => {
      const label = toolbar.querySelector('.sr-action:nth-child(2) span');
      if (label) label.textContent = 'Copied';
    });
  });
  action('Print / PDF', 'print', () => window.print(), true);
  shell.append(toolbar, paper);
  dialog.append(shell);
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
}
