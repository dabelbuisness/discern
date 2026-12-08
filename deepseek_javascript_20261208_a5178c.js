const API_URL = window.location.origin.includes('localhost')
  ? 'http://localhost:3000'
  : 'https://discern.app';  // ← votre domaine

/* Remplacez openCheckoutForm par : */
function openCheckoutForm(){
  if(cart.length === 0){ showToast('Panier vide', 'error'); return; }

  openModal(`
    <h3>Finaliser la commande</h3>
    <div class="price">Total : ${eur(cartTotal())}</div>
    <form id="checkoutForm">
      <label>Nom complet *</label>
      <input type="text" name="nom" required placeholder="Votre nom">
      <label>Email *</label>
      <input type="email" name="email" required placeholder="vous@exemple.com">
      <label>Téléphone</label>
      <input type="tel" name="tel" placeholder="Optionnel">
      <label>Détails de votre situation *</label>
      <textarea name="details" required placeholder="Décrivez votre situation..."></textarea>
      <div class="modal-actions">
        <button type="button" class="btn-secondary" onclick="renderCart()">Retour</button>
        <button type="submit" class="btn-primary" id="submitBtn">
          Payer ${eur(cartTotal())} via PayPal
        </button>
      </div>
      <p class="note">Paiement sécurisé PayPal. Commande enregistrée côté serveur.</p>
    </form>
  `);

  document.getElementById('checkoutForm').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = document.getElementById('submitBtn');
    btn.disabled = true;
    btn.textContent = 'Enregistrement…';

    const data = new FormData(e.target);
    const payload = {
      customer: {
        nom: data.get('nom'),
        email: data.get('email'),
        tel: data.get('tel') || '',
        details: data.get('details')
      },
      items: cart.map(i => ({ id:i.id, title:i.title, priceNum:i.priceNum, qty:i.qty }))
    };

    try {
      const res = await fetch(`${API_URL}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if(!res.ok) throw new Error((await res.json()).error || 'Erreur serveur');
      const result = await res.json();
      launchPayPal(result.ref, result.total, payload.items);
    } catch(err){
      showToast('Erreur : ' + err.message, 'error');
      btn.disabled = false;
      btn.textContent = `Payer ${eur(cartTotal())} via PayPal`;
    }
  });
}

/* Remplacez launchPayPal par : */
function launchPayPal(ref, total, items){
  const PAYPAL_EMAIL = 'dabelbuisness@gmail.com';
  const params = new URLSearchParams();
  params.set('cmd', '_cart');
  params.set('upload', '1');
  params.set('business', PAYPAL_EMAIL);
  params.set('currency_code', 'EUR');
  params.set('invoice', ref);
  params.set('custom', 'Ref:' + ref);
  params.set('no_note', '1');

  items.forEach((item, idx) => {
    const n = idx + 1;
    params.set(`item_name_${n}`, `Discern — ${item.title}`);
    params.set(`amount_${n}`, item.priceNum.toFixed(2));
    params.set(`quantity_${n}`, item.qty);
  });

  const paypalUrl = `https://www.paypal.com/cgi-bin/webscr?${params.toString()}`;

  openModal(`
    <div class="confirm-box">
      <div class="check">✓</div>
      <h3>Commande enregistrée</h3>
      <p style="color:var(--muted); font-size:.9rem; margin-top:6px;">
        Référence : <strong style="font-family:monospace; color:var(--accent);">${ref}</strong>
      </p>
      <p style="color:var(--muted); font-size:.92rem; margin-top:14px;">
        Total : <strong style="color:var(--accent);">${eur(total)}</strong>
      </p>
      <div class="modal-actions" style="justify-content:center;">
        <a href="${paypalUrl}" class="btn-primary" target="_blank" rel="noopener"
           style="text-decoration:none; text-align:center;">
          Continuer vers PayPal →
        </a>
      </div>
      <p class="note">Votre commande est enregistrée sur le serveur. L'admin la verra immédiatement.</p>
    </div>
  `);

  window.open(paypalUrl, '_blank');
  showToast('Redirection vers PayPal…', 'success');
  cart = [];
  saveCart();
}

/* Le bouton "Commandes" dans la nav peut être retiré
   (ou rediriger vers /admin pour vous) */