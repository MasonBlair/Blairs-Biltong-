# Boss dashboard: stock, batches, supplies, numbers

Two home-screen apps, same password, one shared codebase (`app/boss.js` + `app/boss.css`):

- **Dispatch** (`/dispatch.html`): Today, Orders, Stock, Numbers. Today shows a Batch & Safety card (batches on the go, checks due, open corrective actions) that opens the other app.
- **Batch & Safety** (`/safety.html`, home-screen name "Batch Log"): Kitchen, Batches, Safety. Kitchen is the production home screen: checks due, batches on the go, quick log buttons, last few records. Settings (top right) opens Safety settings.

The shield / chart button in each header jumps to the other app. A link to a tab that lives in the other app (e.g. a "Needs attention" row about a batch) opens that app on that tab. To add Batch & Safety to the phone: open `blairsbiltong.co.nz/safety.html` in Safari, Share, Add to Home Screen.

Tabs:

- **Today**: orders to ship, last 7 days, bags on hand, when to start the next batch, anything needing attention.
- **Orders**:
  - **Overview** (opens first): every order from every channel in one flow (To pack → Packed → Waiting on money → Done this week), colour-coded Website / Direct / Wholesale / RFK. This week's takings split by channel, and bags promised to open orders against bags on the shelf, per size, with what's coming from batches on the go. Tap an order to move it along.
  - **Website**: the dispatch page as before, plus which batch each order's bags came from.
  - **Direct**: texts, mates, gyms, markets. RFK orders live on their own tab instead.
  - **RFK**: Real Food Kitchen as a partner account. RFK orders take bags out of stock under their own "Real Food Kitchen" reason, so Numbers shows RFK as its own channel. Delivered orders build up as "to invoice"; Make invoice puts them all on one numbered invoice (INV-0001…) that opens as a page to print or save as a PDF. Mark it sent, then paid (which marks its orders paid). Voiding puts the orders back to "to invoice". A 10-week chart shows bags and dollars, coloured paid / invoiced / to invoice. Alerts flag anything delivered and not invoiced after 6 days, and overdue invoices.
  - **What to charge RFK** (RFK tab → Work it out): price by % off shop price, cost plus a markup, or a profit split, against your real cost per bag. Shows what you keep, what RFK keeps selling at shop price, and the same bag on the website. A weekly view uses the sizes RFK has actually been taking, with an optional value for the kitchen, power and salt RFK provides. "Use these as my RFK prices" saves them.
  - **Suppliers**: shopping list, purchase orders, receiving at real cost.
- **Stock**: bags per flavour and size (tap one for batch breakdown, history and settings), Record in / out, Stocktake. **Supplies**: pouches, labels and ingredients, with reorder levels.
- **Batches**: start a batch, move it through marinate → dry → ready → pack. Packing puts bags into stock with a best-before. Each batch shows yield, weight loss, cost, and who got its bags (for recalls).
- **Recipe** (Today, Batches, and inside a marinating batch): type the trimmed weight and it lists the marinade (salt, malt vinegar in grams, Lea & Perrins) and the spice mix, with tick boxes. Recipe amounts per kg are editable under Edit the recipe; Dry Heat chilli is blank until you set it.
- **Numbers**: sales, weekly chart, what's selling and where, pace per size, next-batch forecast, cost per bag and margin, batch history.
- **Safety**: food safety records in place of the paper pack. Fridge temps, cleaning, calibration and corrective actions, plus the full 11-section batch record for each batch (receiving → CCP 1 → CCP 2 → release). Checks against your limits are done on the server. Reminders for routine checks show in the app until done or marked not done. Printable records for your verifier, and a full backup.
- **Settings** (top right): live stock on/off, "only N left", shelf life, alerts, back-in-stock list.

## How stock moves

| What happens | Stock |
|---|---|
| Pack a batch | + bags, tagged with the batch |
| Paid online order (Stripe webhook, plus a catch-up each time the app opens) | − bags, oldest batch first, customer recorded |
| Record in / out (honesty box, wholesale, samples, wastage, eaten, returns) | ± bags |
| Stocktake | sets each size to what you counted, logs the difference |

Starting a batch takes the recipe ingredients off supplies (per kg raw). Packing takes pouches and labels.

## One-time setup

1. **Add the database before pushing.** Vercel → this project → **Storage** → **Create Database** → **Neon** (free plan, Sydney region) → connect it to this project for all environments. That adds `DATABASE_URL`. Tables create themselves on first use.
2. **Push** in GitHub Desktop. Vercel deploys with the database connected.
3. Optional: **weekly summary email** every Sunday ~5:30 pm. Add env var `CRON_SECRET` (any long random text), then redeploy or push.
4. Check **Stripe → Developers → Webhooks** has an endpoint for `https://blairsbiltong.co.nz/api/stripe-webhook` with the event `checkout.session.completed`, and that `STRIPE_WEBHOOK_SECRET` is set in Vercel. If it isn't, orders are still picked up each time you open the app.
5. In the app: Stock → **Stocktake** (count your bags), Supplies → **Count** each one, then Settings → **Live stock on the shop**.

Until step 5, the shop keeps using the `soldOut` flags in `api/_lib/catalogue.js` and `index.html`, exactly as before.

## Files

- `api/boss.js`: dashboard data and every change (password protected)
- `api/stock.js`: public: what's in stock for the shop, and "tell me when it's back" signups
- `api/digest.js`: weekly email (Vercel cron, see `vercel.json`)
- `api/_lib/db.js`: database connection and tables
- `api/_lib/stock.js`: the stock engine (FIFO by batch, orders, supplies, alerts)
- `api/_lib/catalogue.js`: flavours, sizes and prices (shared by checkout and stock)
- `api/_lib/seed.js`: starting supplies and settings for a fresh database

## Food safety records

- Every record is time-stamped and signed with your initials. Corrections save a new version with a reason; the old one is kept. Removing a record marks it "not valid" with a reason. Nothing is ever silently overwritten.
- Limits (Safety → Safety settings) come from the food control plan: chiller ≤ 5 °C, salt ≥ 30 g/kg, marinating ≥ 10 h, thickest slice ≤ 17 mm, aw below 0.85. Set the **release threshold** (% weight loss) once lab validation gives you the number.
- A failed check opens a corrective action, filled in with what failed. A batch can't be released while one of its checks failed or a corrective action is open.
- **Records for your verifier** opens a printable page in Safari (Share → Print, or save as PDF). **Back up everything** downloads every record as a file. Do this every month or so and keep the file.
- Run paper alongside for a batch or two, and show your verifier before dropping paper.

Files: `api/_lib/safety.js` (forms, limits, checks, reminders), `api/_lib/safety-db.js` (saving, history, printout).

## Money

- Each online order's real figures come from Stripe (paid, discount, shipping, Stripe fee, refunds): saved when the webhook fires, and caught up every time the app opens, including the last 90 days of orders from before the database existed. Read-only: nothing is charged or refunded.
- Enter what you paid NZ Post in the **Postage you paid** box when you dispatch (or later, on the shipped order).
- Numbers → Money: what customers paid, Stripe fees, what you received, postage, cost to make the biltong (from your batches' cost per 100 g), and profit.

File: `api/_lib/finance.js`.

## Labels (Batches → Labels, or Make labels on a batch)

- Back-of-pack labels with the batch number and best-before filled in, drawn at the printer's resolution (203 or 300 dpi) in pure black and white for thermal printers.
- Label size per bag size: 50×80, 70×100, 70×50, 50×70, 40×60 or custom. Tall labels stack everything; wide labels put the nutrition panel on the right. Text shrinks to fit.
- Save as one PDF (a page per label, plus spares) or one image per size, then share straight to the printer app.
- Wording lives in `api/_lib/labels.js` (back_label v3.0) and can be edited under Label wording. Dry Heat is flagged until its wording is approved.

## Order tracker (Orders → Direct / Suppliers)

- **Direct:** orders that don't come through the website. New → Packed (bags come out of stock, tagged to batches) → Delivered. Paid tracked separately; Today shows orders due and money owed. Open orders hold their bags, so the shop won't sell them twice. Pre-orders wait for the next batch.
- **Suppliers:** suppliers and exact item specs, a shopping list from low supplies and the next batch's needs, purchase orders with a copyable order message, and "Arrived" to receive into supplies at the real cost per unit (freight share and GST included).

## Drying target and morning email

- Each drying batch counts down to when it should come off (Settings → Drying time, or per batch in Details).
- About 6:30 am each day, an email lists what the batches need today, checks due and orders due (second cron in `vercel.json`, needs `CRON_SECRET`). Switch off in Settings → Morning email.

Files: `api/_lib/labels.js`, `api/_lib/trade.js`.

## Batch costs and margins (Numbers → Cost and margin, and Money on each batch)

- **My costs:** hourly rate, usual hours per batch, power (blank until you pay it), running costs (weekly/monthly/yearly), and quick pricing for supplies and meat that are still blank. Pricing a supply also costs earlier batches that used it.
- **Each batch:** cost to make, split into meat, marinade & spice, pouches & labels, power, extras and your time. Cost per 100 g, cost and keep per bag size, how much has been paid back, profit so far, and profit if the rest sells. Per batch you can set your hours and any extra costs.
- **Numbers:** what you keep per bag on the website (after Stripe and postage) or direct, with or without your time; batches compared; profit per bag by channel; running costs and how many bags a month cover them; a price planner for trying wholesale prices.

File: `api/_lib/costing.js`. Migration 6 adds `labour_h`, `extra_cents`, `extra_note` to batches.
