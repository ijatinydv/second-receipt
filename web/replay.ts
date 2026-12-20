import type { Run } from '../src/dashboard-data.js';
import { createElement } from 'lucide';
import { ChevronDown, ChevronUp, Play, Repeat2 } from 'lucide';
import './replay.css';

function icon(definition: typeof Play, className: string) {
  const element = createElement(definition);
  element.classList.add(...className.split(' '));
  element.setAttribute('aria-hidden', 'true');
  return element;
}

function money(cents: number | undefined): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format((cents ?? 0) / 100);
}

export function replayPanel(run: Run): HTMLElement {
  const panel = document.createElement('section');
  panel.className = 'panel replay';
  panel.setAttribute('aria-label', 'Refund replay');

  const header = document.createElement('header');
  header.className = 'replay__header';
  const title = document.createElement('h2');
  title.textContent = 'Refund replay';
  const play = document.createElement('button');
  play.className = 'replay__play';
  play.type = 'button';
  play.append(icon(Play, 'replay__play-icon'), document.createTextNode('Play replay'));
  header.append(title, play);

  const events = document.createElement('div');
  events.className = 'replay__events';
  const labels = (run.minimal ?? []).map(id=>id.replace('refund-', 'Refund '));
  const amounts = labels.map(()=>Number(run.expected)/2);
  const cards: HTMLElement[] = [];
  labels.forEach((label, index) => {
    const card = document.createElement('div');
    card.className = 'replay__event';
    if (index === 2) card.classList.add('replay__event--duplicate');
    const name = document.createElement('span');
    name.className = 'replay__event-name';
    name.textContent = label;
    const amount = document.createElement('strong');
    amount.className = 'replay__event-amount';
    amount.textContent = money(amounts[index]);
    card.append(name, amount);
    if (index === 2) {
      const repeat = document.createElement('span');
      repeat.className = 'replay__duplicate';
      repeat.append(icon(Repeat2, 'replay__repeat-icon'), document.createTextNode('Duplicate'));
      card.append(repeat);
    }
    cards.push(card);
    events.append(card);
    if (index < 2) {
      const connector = document.createElement('div');
      connector.className = 'replay__connector';
      connector.setAttribute('aria-hidden', 'true');
      events.append(connector);
    }
  });

  const divider = document.createElement('div');
  divider.className = 'replay__divider';
  const metrics = document.createElement('div');
  metrics.className = 'replay__metrics';
  const recorded = document.createElement('strong');
  recorded.textContent = money(run.actual);
  const after = document.createElement('strong');
  after.textContent = money(run.corrected);
  const metricData: [string, HTMLElement, string][] = [
    ['Expected', Object.assign(document.createElement('strong'), { textContent: money(run.expected) }), ''],
    ['Recorded', recorded, 'replay__metric-value--red'],
    ['After repair', after, 'replay__metric-value--green']
  ];
  metricData.forEach(([label, value, tone]) => {
    const item = document.createElement('div');
    item.className = 'replay__metric';
    const caption = document.createElement('span');
    caption.textContent = label;
    value.className = `replay__metric-value ${tone}`.trim();
    item.append(caption, value);
    metrics.append(item);
  });

  const evidence = document.createElement('details');
  evidence.className = 'replay__evidence';
  const summary = document.createElement('summary');
  const summaryText = document.createElement('span');
  summaryText.textContent = 'View evidence';
  summary.append(summaryText, icon(ChevronDown, 'replay__chevron replay__chevron--down'), icon(ChevronUp, 'replay__chevron replay__chevron--up'));
  const trace = document.createElement('pre');
  trace.className = 'replay__trace';
  trace.textContent = [
    `Run ${run.id} · ${run.kind}`,
    `Deliveries: ${(run.deliveries ?? []).join(', ') || '—'}`,
    `Minimal: ${(run.minimal ?? []).join(', ') || '—'}`,
    `Expected ${money(run.expected)} · recorded ${money(run.actual)} · repaired ${money(run.corrected)}`,
    `Repeats: ${run.repeats ?? 0} · seed: ${run.seed ?? '—'}`
  ].join('\n');
  evidence.append(summary, trace);
  if (run.sql) {
    const sqlLabel = document.createElement('h3');
    sqlLabel.className = 'replay__sql-label';
    sqlLabel.textContent = 'SQL';
    const sql = document.createElement('pre');
    sql.className = 'replay__sql';
    sql.textContent = run.sql;
    evidence.append(sqlLabel, sql);
  }

  let timer: ReturnType<typeof setInterval> | undefined;
  let step = -1;
  const stop = () => {
    recorded.textContent = money(run.actual);
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
    play.replaceChildren(icon(Play, 'replay__play-icon'), document.createTextNode('Play replay'));
    cards.forEach(card => card.classList.remove('replay__event--active'));
  };
  play.addEventListener('click', () => {
    if (timer !== undefined) {
      stop();
      return;
    }
    step = -1;
    play.replaceChildren(document.createTextNode('Stop replay'));
    recorded.textContent = money(0);
    timer = setInterval(() => {
      step += 1;
      if (step >= cards.length) {
        stop();
        return;
      }
      cards.forEach((card, index) => card.classList.toggle('replay__event--active', index === step));
      recorded.textContent = money(amounts[0]! * (step + 1));
      if (step === cards.length - 1) {
        play.replaceChildren(icon(Play, 'replay__play-icon'), document.createTextNode('Replay'));
        if (timer !== undefined) clearInterval(timer);
        timer = undefined;
      }
    }, 700);
  });
  panel.append(header, events, divider, metrics, evidence);
  return panel;
}
