/**
 * On-site checkout. Swaps the cart drawer for Stripe's payment form so nobody
 * leaves the shop. Stripe draws the card, address and Apple/Google Pay parts in
 * its own secure frames, so card numbers never touch this site.
 *
 * Uses from index.html: cart, localCode, PRODUCTS, CONFIG, $, money, escapeHtml.
 * Server side: api/checkout-onsite.js.
 */
const OnsiteCheckout = (() => {
  const STRIPE_JS = 'https://js.stripe.com/endive/stripe.js';   // same release train as the API version on the server
  const root = () => $('#checkoutView');
  let stripeJs = null;     // the script, loaded once
  let run = 0;             // goes up each time checkout opens or closes, so late replies are ignored
  let isOpen = false;
  let paying = false;

  function preload(){
    if (!stripeJs) {
      stripeJs = new Promise((ok, fail) => {
        const s = document.createElement('script');
        s.src = STRIPE_JS;
        s.onload = () => window.Stripe ? ok() : fail(new Error('Stripe.js missing'));
        s.onerror = () => { s.remove(); fail(new Error('Stripe.js blocked')); };
        document.head.appendChild(s);
      });
      stripeJs.catch(() => { stripeJs = null; });   // let the next tap try again
    }
    return stripeJs;
  }

  const appearance = {
    theme: 'stripe',
    variables: {
      colorPrimary: '#b9873c', colorBackground: '#ffffff', colorText: '#241b13', colorDanger: '#8a3020',
      fontFamily: 'Barlow, system-ui, sans-serif', fontSizeBase: '16px', borderRadius: '3px'
    },
    rules: {
      '.Input': { border: '1px solid rgba(36,27,19,.25)', boxShadow: 'none' },
      '.Input:focus': { borderColor: '#b9873c', boxShadow: '0 0 0 1px #b9873c' }
    }
  };
  const fonts = [{ cssSrc: 'https://fonts.googleapis.com/css2?family=Barlow:wght@400;500&display=swap' }];

  function html(pickup, test){
    return `
      ${test ? `<div class="co-test"><strong>Test checkout.</strong> No real money moves and nothing gets sent.
        For the card form use 4242 4242 4242 4242, any future date and any three digits.</div>` : ''}
      <div class="co-lines" id="coLines"></div>
      <div id="coExpressWrap" hidden>
        <div id="coExpress"></div>
        <div class="co-or"><span>or pay by card</span></div>
      </div>
      <form id="coForm" novalidate>
        <h4>Contact</h4>
        <label for="coEmail">Email</label>
        <input id="coEmail" type="email" autocomplete="email" inputmode="email">
        ${pickup ? `
        <label for="coName">Name</label>
        <input id="coName" autocomplete="name">
        <label for="coPhone">Mobile</label>
        <input id="coPhone" type="tel" autocomplete="tel" inputmode="tel">
        <p class="co-note">Local pickup, so there’s no address to fill in. We’ll be in touch to arrange it.</p>` : `
        <h4>Delivery</h4>
        <div id="coAddress"></div>`}
        <h4>Payment</h4>
        <div id="coPayment"></div>
        <details class="co-promo">
          <summary>Got a promo code?</summary>
          <div class="code-row">
            <input id="coPromo" aria-label="Promo code" autocomplete="off">
            <button type="button" id="coPromoBtn">Apply</button>
          </div>
          <div class="code-msg" id="coPromoMsg" role="status"></div>
        </details>
        <div class="co-totals" id="coTotals"></div>
        <div class="co-error" id="coError" role="alert"></div>
        <button class="btn btn-gold" id="coPay" type="submit" disabled>Pay</button>
        <p class="pay-note">Card details go straight to Stripe. We never see them.</p>
      </form>`;
  }

  const showError = m => {
    const el = $('#coError');
    if (!el) return;
    el.textContent = m || '';
    if (m) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  /** Totals come from Stripe's copy of the order, so what's shown is what's charged. */
  function renderTotals(s){
    if (!$('#coTotals')) return;
    const t = s.total;
    const row = (label, value, cls = '') => `<div class="tot-row ${cls}"><span>${label}</span><span>${escapeHtml(value)}</span></div>`;
    const cents = a => a ? a.minorUnitsAmount : 0;
    const code = s.discountAmounts?.[0]?.promotionCode;
    $('#coTotals').innerHTML =
      row('Subtotal', t.subtotal.amount) +
      (cents(t.discount) ? row(`Discount${code ? ` (${escapeHtml(code)})` : ''}`, '−' + t.discount.amount.replace(/^[-−]/, '')) : '') +
      row('Shipping', localCode ? 'PICKUP' : (cents(t.shippingRate) ? t.shippingRate.amount : 'FREE')) +
      row('Total', t.total.amount, 'grand');
    if (!paying) $('#coPay').textContent = `Pay ${t.total.amount}`;
  }

  function setPaying(on, session){
    paying = on;
    const b = $('#coPay');
    if (!b) return;
    b.disabled = on;
    if (on) b.textContent = 'Processing…';
    else if (session) renderTotals(session);
  }

  function setView(on){
    isOpen = on;
    $('#drawer').classList.toggle('checkout', on);
    root().hidden = !on;
    $('#drawerTitle').textContent = on ? 'Checkout' : 'Your Cart';
    $('#coBack').hidden = !on;
  }

  /** Back to the cart. Throws the form away; the next checkout starts fresh with the current cart. */
  function hide(){
    if (!isOpen) return;
    run++;
    setPaying(false);
    setView(false);
    root().innerHTML = '';
  }
  /** From a button: also undo the history step, so the phone's back button stays in sync. */
  function close(){
    if (!isOpen || paying) return;
    if (history.state?.bbCheckout) history.back(); else hide();
  }
  window.addEventListener('popstate', () => { if (!history.state?.bbCheckout) hide(); });

  /**
   * Returns true if the on-site checkout opened, false if the shop should use
   * the Stripe-hosted page instead. Throws with a customer-friendly message
   * when the cart itself is the problem (sold out and so on).
   */
  async function open(){
    const mine = ++run;
    const pickup = Boolean(localCode);
    const scriptReady = preload().then(() => true, () => false);
    const res = await fetch(CONFIG.onsiteEndpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: cart, code: localCode })
    });
    if (!(res.headers.get('content-type') || '').includes('application/json')) return false;
    const data = await res.json();
    if (data.fallback) return false;
    if (!res.ok || !data.clientSecret) throw new Error(data.error || `Checkout failed (${res.status})`);
    if (!await scriptReady) {
      if (data.test) throw new Error('Stripe’s payment form was blocked from loading. Try without an ad blocker.');
      return false;
    }

    const stripe = window.Stripe(data.publishableKey);
    const checkout = stripe.initCheckoutElementsSdk({
      clientSecret: data.clientSecret, elementsOptions: { appearance, fonts }
    });
    const loaded = await checkout.loadActions();
    if (mine !== run) return true;                       // they've moved on
    if (loaded.type !== 'success') {
      console.error('Checkout load failed:', loaded.error?.message);
      if (data.test) throw new Error(loaded.error?.message || 'The checkout didn’t load.');
      return false;
    }
    const actions = loaded.actions;

    root().innerHTML = html(pickup, data.test);
    $('#coLines').innerHTML = cart.map(l => {
      const p = PRODUCTS.find(x => x.id === l.id);
      return `<div><span>${l.qty} × ${escapeHtml(p.name)} ${escapeHtml(p.weight)}</span><span>${money(p.price * l.qty)}</span></div>`;
    }).join('');
    if (!history.state?.bbCheckout) history.pushState({ bbCheckout: true }, '');
    setView(true);
    root().scrollTop = 0;
    renderTotals(actions.getSession());
    checkout.on('change', s => { if (mine === run) renderTotals(s); });

    /* Apple Pay / Google Pay. Stays hidden if the phone has neither. */
    const express = checkout.createExpressCheckoutElement({
      buttonHeight: 50,
      buttonType: { applePay: 'buy', googlePay: 'buy' },
      layout: { maxColumns: 1 },
      paymentMethods: { applePay: 'auto', googlePay: 'auto', link: 'never', paypal: 'never', amazonPay: 'never', klarna: 'never' }
    });
    // The frame has to be laid out for Stripe to check the wallet, so it starts
    // at zero height rather than display:none.
    const wrap = $('#coExpressWrap');
    wrap.hidden = false; wrap.classList.add('waiting');
    const available = m => {
      if (mine !== run) return;
      const any = Boolean(m && Object.values(m).some(v => v === true || v?.available));
      wrap.classList.toggle('waiting', !any);
    };
    express.on('ready', e => { if (e.availablePaymentMethods) available(e.availablePaymentMethods); });
    express.on('availablepaymentmethodschange', e => available(e.paymentMethods));
    express.on('loaderror', () => available(null));
    express.on('confirm', event => pay({ expressCheckoutConfirmEvent: event }));
    express.mount('#coExpress');

    if (!pickup) checkout.createShippingAddressElement({ fields: { phone: 'always' } }).mount('#coAddress');
    const payment = checkout.createPaymentElement({
      layout: 'tabs', wallets: { applePay: 'never', googlePay: 'never' }   // they have their own button above
    });
    payment.on('ready', () => { if (mine === run && !paying) $('#coPay').disabled = false; });
    payment.on('loaderror', () => { if (mine === run) showError('The card form didn’t load. Go back to your cart and try again.'); });
    payment.mount('#coPayment');

    async function pay(options){
      if (paying || mine !== run) return;
      showError('');
      setPaying(true);
      try {
        // On success Stripe sends the customer to success.html itself.
        const result = await actions.confirm(options);
        if (mine !== run) return;
        if (result.type === 'error') {
          setPaying(false, actions.getSession());
          showError(result.error.message || 'That payment didn’t go through. Please try again.');
        }
      } catch (err) {
        console.error('Payment failed:', err);
        if (mine !== run) return;
        setPaying(false, actions.getSession());
        showError('Something went wrong before we got an answer from the bank. Check your email for a receipt before trying again.');
      }
    }

    $('#coForm').addEventListener('submit', async e => {
      e.preventDefault();
      if (paying) return;
      showError('');
      const email = $('#coEmail').value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { $('#coEmail').focus(); return showError('Enter your email so we can send your receipt.'); }
      const options = { email };
      if (pickup) {
        const name = $('#coName').value.trim(), phone = $('#coPhone').value.trim();
        if (!name) { $('#coName').focus(); return showError('Enter your name so we know who’s collecting.'); }
        if (phone.replace(/\D/g, '').length < 7) { $('#coPhone').focus(); return showError('Enter a mobile number so we can arrange pickup.'); }
        options.phoneNumber = phone;
        options.billingAddress = { name, address: { country: 'NZ' } };
      }
      pay(options);
    });

    const applyPromo = async () => {
      const input = $('#coPromo'), msg = $('#coPromoMsg'), btn = $('#coPromoBtn');
      const value = input.value.trim();
      if (!value || paying) return;
      btn.disabled = true;
      const r = await actions.applyPromotionCode(value).catch(() => ({ type: 'error', error: {} }));
      if (mine !== run) return;
      btn.disabled = false;
      const ok = r.type === 'success';
      msg.className = 'code-msg ' + (ok ? 'ok' : 'bad');
      msg.textContent = ok ? 'Code applied.' : (r.error.message || 'That code didn’t work.');
      if (ok) input.value = '';
    };
    $('#coPromoBtn').addEventListener('click', applyPromo);
    $('#coPromo').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); applyPromo(); } });
    return true;
  }

  return { open, close, preload, get isOpen(){ return isOpen; }, get paying(){ return paying; } };
})();
