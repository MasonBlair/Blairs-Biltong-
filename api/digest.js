/**
 * Weekly summary + morning jobs email — Vercel Cron
 * ----------------------------------------------------------------------------
 * /api/digest            Sunday ~5:30 pm: last week's sales, stock, next batch.
 * /api/digest?type=daily Every morning ~6:30 am: what the batches need today
 *                        (marinade out, off the dryer, pack), checks due today,
 *                        direct orders due, supplies to reorder. Only sent when
 *                        there's something on. Switch off in Settings.
 *
 * (original header below)
 * Weekly summary email — Vercel Cron
 * ----------------------------------------------------------------------------
 * Runs every Sunday at about 5:30 pm NZ time (see "crons" in vercel.json), in
 * time for Sunday planning. Emails ORDER_EMAIL_TO: last week's sales, what's
 * low, what to make next.
 *
 * Vercel sends CRON_SECRET with the request, so nobody else can trigger it.
 * Set CRON_SECRET in Vercel (any long random text) to switch it on.
 */
import { hasDb } from './_lib/db.js';
import { overview } from './boss.js';
import { fsSettings } from './_lib/safety-db.js';
import { todaysReminders } from './_lib/safety.js';
import { sendMail, wrapEmail, esc, mailReady } from './_lib/mail.js';

const money = c => '$' + (c / 100).toFixed(2);
const nice = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return new Response('Unauthorised', { status: 401 });
  if (!hasDb() || !mailReady()) return new Response('Not set up', { status: 200 });

  const o = await overview();
  if (new URL(request.url).searchParams.get('type') === 'daily') return daily(o);
  const n = o.numbers;
  const row = (a, b) => `<tr><td style="padding:6px 0;color:#6b5b49">${esc(a)}</td><td style="padding:6px 0;text-align:right;font-weight:bold">${esc(b)}</td></tr>`;
  const stockRows = o.products.filter(p => !p.hidden).map(p => row(p.label, `${p.onHand} bag${p.onHand === 1 ? '' : 's'}`)).join('');
  const blocks = [
    `<table role="presentation" width="100%" style="border-collapse:collapse;margin:0 0 18px">
      ${row('Sales this past week', money(n.d7.cents))}
      ${row('Bags sold', String(n.d7.units))}
      ${row('Last 30 days', money(n.d30.cents))}
     </table>`,
    `<h2 style="font-size:15px;margin:0 0 6px">In stock</h2><table role="presentation" width="100%" style="border-collapse:collapse;margin:0 0 18px">${stockRows}</table>`
  ];
  if (n.forecast) blocks.push(`<p style="margin:0 0 18px;line-height:1.5"><strong>Next batch:</strong> start by ${esc(nice(n.forecast.startBy))}${n.forecast.overdue ? ' (that’s now)' : ''}. At this pace stock runs out around ${esc(nice(n.forecast.runOut))}.${n.forecast.rawKgFor14Days ? ` About ${n.forecast.rawKgFor14Days} kg raw covers two weeks.` : ''}</p>`);
  const todo = o.alerts.filter(a => a.level !== 'info');
  if (todo.length) blocks.push(`<h2 style="font-size:15px;margin:0 0 6px">Needs attention</h2><ul style="margin:0 0 12px;padding-left:18px">${todo.map(a => `<li style="margin:4px 0">${esc(a.text)}</li>`).join('')}</ul>`);

  await sendMail({ subject: `Your week: ${money(n.d7.cents)} from ${n.d7.units} bags`, html: wrapEmail('Weekly summary', blocks),
    text: `Sales this week ${money(n.d7.cents)} (${n.d7.units} bags).` });
  return new Response('sent', { status: 200 });
}

/* ---------------------------------------------------------------- morning email */
const clock = d => new Date(d).toLocaleString('en-NZ', { timeZone: 'Pacific/Auckland', weekday: 'short', hour: 'numeric', minute: '2-digit' });

async function daily(o) {
  if (o.settings.dailyEmail === false) return new Response('off', { status: 200 });
  const today = o.today, end = new Date(Date.now() + 26 * 3.6e6);   // today and early tomorrow
  const jobs = [];
  const fs = await fsSettings();
  const minH = fs.limits?.marinateMinH ?? 10;
  for (const b of o.batches) {
    const t = o.safety?.batches?.[b.id]?.times || {};
    if (b.status === 'marinating') {
      const start = t.marinate_start || b.marinate_at;
      if (start) { const ready = new Date(new Date(start).getTime() + minH * 3.6e6); if (ready <= end) jobs.push(`${b.code}: out of the marinade from ${clock(ready)}`); }
    }
    if (b.status === 'drying') {
      const start = t.drying_start || b.drying_at, target = Number(b.drying_target_h) || o.settings.dryTargetHours || 96;
      if (start) {
        const due = new Date(new Date(start).getTime() + target * 3.6e6);
        if (due <= end) jobs.push(`${b.code}: off the dryer ${due <= new Date() ? 'now (was due ' + clock(due) + ')' : 'around ' + clock(due)}`);
      }
    }
    if (b.status === 'ready') jobs.push(`${b.code}: ready to pack`);
  }
  const checks = fs.remindersOn ? todaysReminders(fs.reminders) : [];
  const trade = o.trade || {};
  const due = (trade.dueToday || []).map(d => `${d.name}: ${d.items}${d.paid ? '' : ' (not paid yet)'}`);
  const reorder = o.alerts.filter(a => a.kind === 'reorder').map(a => a.text.replace(/^Reorder /, ''));
  if (!jobs.length && !checks.length && !due.length && !reorder.length) return new Response('nothing today', { status: 200 });

  const list = (title, items) => items.length ? `<h2 style="font-size:15px;margin:16px 0 6px">${esc(title)}</h2><ul style="margin:0;padding-left:18px">${items.map(i => `<li style="margin:4px 0">${esc(i)}</li>`).join('')}</ul>` : '';
  const html = wrapEmail(`Today: ${new Date(today + 'T12:00:00Z').toLocaleDateString('en-NZ', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}`, [
    list('Batches', jobs),
    list('Checks due', checks.map(c => `${c.title} · ${c.time}`)),
    list('Orders due today', due),
    list('Running low', reorder),
    '<p style="margin:18px 0 0;color:#6b5b49">Open the Dispatch app to log it as you go.</p>'
  ]);
  await sendMail({ subject: jobs.length ? `Today: ${jobs[0]}` : 'Today’s checks', html, text: [...jobs, ...checks.map(c => c.title), ...due].join('\n') });
  return new Response('sent', { status: 200 });
}
