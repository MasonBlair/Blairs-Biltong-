/**
 * Starter cards for Lara's know-how library. Copied into the database once
 * (crew_info); after that Mason edits them from Boss mode in Lara's HQ, so
 * changing this file won't change cards that already exist.
 *
 * [topic, emoji, title, body]. Body: plain text, "• " bullets, **bold**.
 * Prices, pouch stock and supplier details are NOT written here — the app
 * shows those live from the dashboard so they never go out of date.
 */
export const CREW_TOPICS = {
  basics:    'The business',
  packaging: 'Pouches & labels',
  timing:    'How long things take',
  money:     'Money',
  words:     'Words you’ll hear'
};

export const CREW_INFO = [
  ['basics', '🥩', 'What Blair’s Biltong is',
`Small-batch biltong (South African-style air-dried beef), made by Mason in Queenstown.
• **100% NZ grass-fed beef**: topside and silverside, from Silver Fern Farms.
• Made in the RFK kitchen (Real Food Kitchen, 793 Malaghans Road) outside RFK’s hours. RFK is Chris’s business; we’re separate businesses sharing the kitchen.
• Mason runs it as a sole trader.`],

  ['basics', '🧂', 'What’s in it',
`Beef, malt vinegar, Lea & Perrins Worcestershire sauce, iodised salt, coriander seed and black pepper. No nitrites.
• **Allergens:** gluten (malt vinegar) and fish (anchovies in the Worcestershire).
• The exact recipe amounts are Mason’s secret, so keep them off the internet 🤫`],

  ['basics', '🌶️', 'Flavours',
`• **Original**: the one we sell now.
• **Dry Heat**: chilli. Still being perfected, so it shows as sold out on the website.`],

  ['basics', '🎯', 'What matters most right now',
`Mason’s top priority is getting the business **verified with MPI**, which is the official sign-off to sell food to the public. That’s his job, so you don’t need to do anything for it.
The best help is keeping supplies stocked and the money side tidy, so he can focus on making biltong and getting verified.`],

  ['packaging', '🪟', 'The pouch we use',
`**Pack Fresh SU1C/BNP**: a stand-up pouch with a **clear front**, a brown paper (kraft) back and a zip. 110 × 170 mm. Sold in packs of 250.
• The clear window really matters to Mason. Always order the clear-front ones.
• There are boxes of all-kraft pouches (no window) in storage. They’re the wrong size and style, so don’t use or reorder them.`],

  ['packaging', '🏷️', 'Labels & stickers',
`Back labels are printed on Mason’s thermal label printer.
• **50 g bags:** 50 × 80 mm labels
• **100 g and 200 g bags:** 76 × 100 mm labels
Logo and sticker files are in the brand folder Mason shares with you. Check with him before ordering a new sticker design.`],

  ['timing', '⏱️', 'How a batch works',
`1. Beef arrives and gets trimmed and sliced (17 mm thick, anything between 14 and 20 mm is fine).
2. It marinates in vinegar, Worcestershire and salt.
3. It’s spiced, hung and dried in the KK25 dryer, which holds 25 kg of raw beef.
4. Once dry, it’s cut, weighed, bagged and labelled.
Times for each stage are in the “How long things take” card, which updates from Mason’s dashboard.`],

  ['timing', '⚖️', 'How much a batch makes',
`Biltong loses a lot of water. Roughly:
• 7 kg raw beef → about 6 kg after trimming → about **2.4 kg of biltong**.
• So 1 kg of raw beef makes about 350 g of biltong. That’s why it’s pricey!`],

  ['money', '💸', 'Paying for things & getting paid back',
`We don’t have a shared card, so if you buy something for the business:
1. Tap **I bought something** and enter what it was and the total (with GST).
2. Mason gets an email and sees it in his app.
3. When he pays you back, it moves to “Paid back” in your Money tab.
Forward the receipt or invoice email to **orders@blairsbiltong.com** so the business has a copy.`],

  ['money', '🧾', 'Why costs matter',
`Mason wants to know the exact cost of every bag: beef, pouch, label, spices and postage. Without that, the business is just a hobby.
When you enter what something cost, the dashboard works out the cost per pouch, per label and so on, and his profit numbers update.`],

  ['money', '📧', 'The business email',
`**orders@blairsbiltong.com**. Use it for anything with suppliers so everything stays in one place. Ask Mason if you need to send from it.`],

  ['words', '📖', 'Biltong words',
`• **Batch:** one round of making biltong. Named B001, B002…
• **Topside / silverside:** the beef cuts we use (from the back leg).
• **Dryer (KK25):** the cabinet the biltong dries in.
• **Best before:** printed on each bag. The goal is 3 months.
• **Stocktake:** counting what’s actually on the shelf.`],

  ['words', '🏛️', 'Food-safety words',
`• **MPI:** Ministry for Primary Industries, the government food-safety people.
• **Food Control Plan (FCP):** the rulebook for making food safely.
• **Verifier:** the person who checks the plan is followed. Ours will be from QAS Ltd.
• **Water activity:** a lab test that proves the biltong is dry enough to be safe.
• **Eurofins:** the lab that does the testing.
You don’t need to manage any of this. It’s just so the words make sense when Mason mentions them.`],

  ['words', '📦', 'Ordering words',
`• **PO (purchase order):** a list of what we’re ordering from a supplier.
• **Reorder point:** when stock drops to this number, it’s time to order more. Your app tells you.
• **Ex GST / incl GST:** before or after the 15% tax. Pack Fresh lists prices ex GST.`]
];
