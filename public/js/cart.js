/**
 * FANATICS IMPORTS — CARRINHO, FRETE, CUPOM, VALIDAÇÃO CPF E PAGAMENTO PIX/CARTÃO
 * Desenvolvido por Maycon Silva
 */

const CART_STORAGE_KEY = 'fanatics_imports_cart_v1';

let storeShippingCfg = {
  freeShippingThreshold: 299.9,
  pacCost: 19.9,
  sedexCost: 34.9,
  customNameNumberPrice: 0,
  customPatchPrice: 15,
  combo2DiscountPct: 5,
  combo3DiscountPct: 10
};
let appliedCoupon = null;
let paymentPollingTimer = null;

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatCurrency(value) {
  return Number(value || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL'
  });
}

function showToast(message, isError = false) {
  const toast = document.getElementById('toastNotification');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.toggle('error', Boolean(isError));
  toast.classList.add('show');
  setTimeout(() => {
    toast.classList.remove('show');
  }, 3500);
}

function formatCustomLabel(name, number, patch) {
  const parts = [];
  if (name) parts.push(escHtml(name));
  if (number) parts.push(`#${escHtml(number)}`);
  if (patch && patch !== 'Nenhum') parts.push(`Patch: ${escHtml(patch)}`);
  return parts.join(' • ');
}

function formatShippingLine(method, cost) {
  const m = String(method || 'Envio Nacional');
  const c = Number(cost || 0);
  if (c === 0) {
    return /gr[áa]tis/i.test(m) ? escHtml(m) : `${escHtml(m)} (Grátis)`;
  }
  return `${escHtml(m)} (${formatCurrency(c)})`;
}

function isValidCPFClient(cpf) {
  const digits = String(cpf || '').replace(/\D/g, '');
  if (digits.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(digits)) return false;

  let sum = 0;
  for (let i = 0; i < 9; i++) sum += parseInt(digits.charAt(i), 10) * (10 - i);
  let rem = (sum * 10) % 11;
  if (rem === 10 || rem === 11) rem = 0;
  if (rem !== parseInt(digits.charAt(9), 10)) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) sum += parseInt(digits.charAt(i), 10) * (11 - i);
  rem = (sum * 10) % 11;
  if (rem === 10 || rem === 11) rem = 0;
  return rem === parseInt(digits.charAt(10), 10);
}

function getCart() {
  try {
    return JSON.parse(localStorage.getItem(CART_STORAGE_KEY)) || [];
  } catch {
    return [];
  }
}

function saveCart(cart) {
  localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
  updateCartUI();
}

function addToCart(item) {
  const cart = getCart();
  const patchVal = item.customPatch && item.customPatch !== 'Nenhum' ? item.customPatch : '';
  const itemKey = `${item.id}_${item.size}_${item.customName || ''}_${item.customNumber || ''}_${patchVal}`;
  const existingIndex = cart.findIndex((c) => c.key === itemKey);

  if (existingIndex > -1) {
    cart[existingIndex].quantity += 1;
  } else {
    cart.push({
      key: itemKey,
      id: item.id,
      name: item.name,
      category: item.category,
      price: Number(item.price),
      image: item.image,
      size: item.size,
      customized: Boolean(item.customName || item.customNumber || patchVal),
      customName: item.customName || '',
      customNumber: item.customNumber || '',
      customPatch: patchVal,
      quantity: 1
    });
  }

  saveCart(cart);
  openCartDrawer();
  showToast('Produto adicionado ao carrinho!');
}

function updateItemQuantity(key, delta) {
  const cart = getCart();
  const index = cart.findIndex((c) => c.key === key);
  if (index === -1) return;

  cart[index].quantity += delta;
  if (cart[index].quantity <= 0) {
    cart.splice(index, 1);
  }
  saveCart(cart);
}

function removeFromCart(key) {
  const cart = getCart().filter((c) => c.key !== key);
  saveCart(cart);
  showToast('Item removido do carrinho.');
}

function getCartTotal(cart = getCart()) {
  return cart.reduce((acc, item) => acc + item.price * item.quantity, 0);
}

function getSelectedShippingMethod() {
  return document.querySelector('input[name="shippingMethod"]:checked')?.value || 'PAC';
}

function computeCheckoutNumbers() {
  const cart = getCart();
  const subtotal = getCartTotal(cart);
  const totalUnits = cart.reduce((sum, it) => sum + Number(it.quantity || 1), 0);

  let comboPct = 0;
  if (totalUnits >= 3 && Number(storeShippingCfg.combo3DiscountPct || 0) > 0) {
    comboPct = Number(storeShippingCfg.combo3DiscountPct);
  } else if (totalUnits >= 2 && Number(storeShippingCfg.combo2DiscountPct || 0) > 0) {
    comboPct = Number(storeShippingCfg.combo2DiscountPct);
  }
  const comboDiscount = comboPct > 0 ? Number(((subtotal * comboPct) / 100).toFixed(2)) : 0;

  let couponDiscount = 0;
  const baseForCoupon = Math.max(0, subtotal - comboDiscount);
  if (appliedCoupon && baseForCoupon > 0) {
    if (appliedCoupon.discountType === 'percent') {
      couponDiscount = Number(((baseForCoupon * appliedCoupon.discountValue) / 100).toFixed(2));
    } else {
      couponDiscount = Number(Math.min(baseForCoupon, appliedCoupon.discountValue).toFixed(2));
    }
  }

  const discount = Number((comboDiscount + couponDiscount).toFixed(2));
  const afterDiscount = Math.max(0, subtotal - discount);
  const method = getSelectedShippingMethod();
  let shipping = 0;
  if (subtotal > 0) {
    if (method === 'RETIRADA') {
      shipping = 0;
    } else if (method === 'SEDEX') {
      shipping = storeShippingCfg.sedexCost;
    } else {
      shipping = afterDiscount >= storeShippingCfg.freeShippingThreshold ? 0 : storeShippingCfg.pacCost;
    }
  }
  const total = subtotal > 0 ? Number(Math.max(1, afterDiscount + shipping).toFixed(2)) : 0;
  return { subtotal, comboPct, comboDiscount, couponDiscount, discount, shipping, total, afterDiscount, totalUnits };
}

function openCartDrawer() {
  const drawer = document.getElementById('cartDrawer');
  const backdrop = document.getElementById('cartBackdrop');
  if (drawer && backdrop) {
    drawer.classList.add('open');
    backdrop.classList.add('open');
  }
}

function closeCartDrawer() {
  const drawer = document.getElementById('cartDrawer');
  const backdrop = document.getElementById('cartBackdrop');
  if (drawer && backdrop) {
    drawer.classList.remove('open');
    backdrop.classList.remove('open');
  }
}

function updateCartUI() {
  const cart = getCart();
  const totalItems = cart.reduce((sum, item) => sum + item.quantity, 0);
  const nums = computeCheckoutNumbers();
  const totalPrice = nums.afterDiscount;

  const badge = document.getElementById('cartCountBadge');
  if (badge) badge.textContent = totalItems;
  const mobileBadge = document.getElementById('mobileNavCartBadge');
  if (mobileBadge) {
    mobileBadge.textContent = totalItems;
    mobileBadge.style.display = totalItems > 0 ? 'inline-flex' : 'none';
  }

  const container = document.getElementById('cartItemsContainer');
  const totalEl = document.getElementById('cartTotalValue');
  if (container && totalEl) {
    totalEl.textContent = formatCurrency(totalPrice);

    const shipBox = document.getElementById('cartFreeShipBox');
    const shipText = document.getElementById('cartFreeShipText');
    const shipFill = document.getElementById('cartFreeShipFill');
    if (shipBox && shipText && shipFill) {
      const limit = Number(storeShippingCfg.freeShippingThreshold || 299.9);
      const combo2 = Number(storeShippingCfg.combo2DiscountPct || 0);
      const combo3 = Number(storeShippingCfg.combo3DiscountPct || 0);
      if (cart.length === 0) {
        shipBox.style.display = 'none';
      } else {
        shipBox.style.display = 'block';
        const pct = limit > 0 ? Math.min(100, Math.round((totalPrice / limit) * 100)) : 100;
        shipFill.style.width = `${pct}%`;

        let comboNote = '';
        if (nums.comboPct > 0) {
          comboNote = `<div style="margin-bottom:4px; color:var(--green-primary); font-weight:700;">🔥 Desconto Combo Ativo: -${nums.comboPct}% (-${formatCurrency(nums.comboDiscount)})</div>`;
        } else if (totalItems === 1 && combo2 > 0) {
          comboNote = `<div style="margin-bottom:4px; color:#facc15; font-size:0.78rem;">💡 Leve +1 peça e ganhe <strong>${combo2}% OFF</strong> automático!</div>`;
        }
        if (totalItems === 2 && combo3 > combo2) {
          comboNote += `<div style="margin-bottom:4px; color:#facc15; font-size:0.76rem;">💡 Leve +1 peça (3 no total) e suba para <strong>${combo3}% OFF</strong>!</div>`;
        }

        const shipMsg =
          totalPrice >= limit
            ? `<strong style="color: var(--green-primary);">🎉 Parabéns! Você ganhou Frete Grátis!</strong>`
            : `Faltam <strong style="color: var(--green-primary);">${formatCurrency(limit - totalPrice)}</strong> para ganhar <strong>Frete Grátis</strong>!`;
        shipText.innerHTML = `${comboNote}${shipMsg}`;
      }
    }

    if (cart.length === 0) {
      container.innerHTML = `
        <div style="text-align: center; padding: 40px 10px; color: var(--text-secondary);">
          <p style="margin-bottom: 12px;">Seu carrinho está vazio.</p>
          <button type="button" class="btn-outline" onclick="closeCartDrawer()">Explorar Produtos</button>
        </div>
      `;
    } else {
      container.innerHTML = cart
        .map(
          (item) => `
          <div class="cart-item">
            <img src="${escHtml(item.image)}" alt="${escHtml(item.name)}" />
            <div class="cart-item-details">
              <div class="cart-item-title">${escHtml(item.name)}</div>
              <div class="cart-item-meta">Tamanho: <strong>${escHtml(item.size)}</strong></div>
              ${
                item.customized
                  ? `<div class="cart-item-meta" style="color: var(--green-primary);">Personalização: ${formatCustomLabel(item.customName, item.customNumber, item.customPatch)}</div>`
                  : ''
              }
              <div style="font-weight: 700; color: var(--green-primary); font-size: 0.92rem;">
                ${formatCurrency(item.price * item.quantity)}
              </div>
              <div class="cart-item-controls">
                <div class="qty-box">
                  <button type="button" onclick="updateItemQuantity('${escHtml(item.key)}', -1)">-</button>
                  <span>${Number(item.quantity)}</span>
                  <button type="button" onclick="updateItemQuantity('${escHtml(item.key)}', 1)">+</button>
                </div>
                <button type="button" class="btn-remove-item" onclick="removeFromCart('${escHtml(item.key)}')">Remover</button>
              </div>
            </div>
          </div>
        `
        )
        .join('');
    }
  }

  const summaryContainer = document.getElementById('checkoutSummaryItems');
  if (summaryContainer) {
    const nums = computeCheckoutNumbers();
    const subtotalEl = document.getElementById('checkoutSubtotal');
    const shippingEl = document.getElementById('checkoutShipping');
    const discountRow = document.getElementById('checkoutDiscountRow');
    const discountEl = document.getElementById('checkoutDiscount');
    const couponTag = document.getElementById('appliedCouponTag');
    const checkoutTotalEl = document.getElementById('checkoutTotal');

    if (subtotalEl) subtotalEl.textContent = formatCurrency(nums.subtotal);
    if (shippingEl) {
      shippingEl.textContent = nums.shipping === 0 && nums.subtotal > 0 ? 'Grátis' : formatCurrency(nums.shipping);
      shippingEl.style.color = nums.shipping === 0 && nums.subtotal > 0 ? 'var(--green-primary)' : 'var(--text-primary)';
    }
    if (discountRow && discountEl && couponTag) {
      if (nums.discount > 0) {
        discountRow.style.display = 'flex';
        const tags = [];
        if (nums.comboPct > 0) tags.push(`COMBO ${nums.comboPct}%`);
        if (appliedCoupon) tags.push(appliedCoupon.code);
        couponTag.textContent = tags.join(' + ');
        discountEl.textContent = `-${formatCurrency(nums.discount)}`;
      } else {
        discountRow.style.display = 'none';
      }
    }
    if (checkoutTotalEl) checkoutTotalEl.textContent = formatCurrency(nums.total);

    // Atualiza etiqueta PAC / Frete Grátis
    const pacTitle = document.getElementById('pacLabelTitle');
    const pacPrice = document.getElementById('pacPriceText');
    const sedexPrice = document.getElementById('sedexPriceText');
    const freeHint = document.getElementById('freeShippingHint');

    if (sedexPrice) sedexPrice.textContent = formatCurrency(storeShippingCfg.sedexCost);
    if (pacTitle && pacPrice) {
      if (nums.afterDiscount >= storeShippingCfg.freeShippingThreshold && nums.subtotal > 0) {
        pacTitle.textContent = 'Frete Grátis (PAC)';
        pacPrice.textContent = 'Grátis';
        if (freeHint) freeHint.textContent = '✓ Parabéns! Você ganhou Frete Grátis no envio nacional.';
      } else {
        pacTitle.textContent = 'PAC Econômico';
        pacPrice.textContent = formatCurrency(storeShippingCfg.pacCost);
        const remaining = Math.max(0, storeShippingCfg.freeShippingThreshold - nums.afterDiscount);
        if (freeHint && nums.subtotal > 0) {
          freeHint.textContent = `Faltam ${formatCurrency(remaining)} para ganhar Frete Grátis (compras acima de ${formatCurrency(
            storeShippingCfg.freeShippingThreshold
          )}).`;
        } else if (freeHint) {
          freeHint.textContent = `Frete Grátis em compras acima de ${formatCurrency(storeShippingCfg.freeShippingThreshold)}.`;
        }
      }
    }

    if (cart.length === 0) {
      summaryContainer.innerHTML = `<p style="color: var(--text-secondary); font-size: 0.9rem;">Nenhum produto no carrinho. <a href="/" style="color: var(--green-primary); text-decoration: underline;">Voltar à loja</a></p>`;
    } else {
      summaryContainer.innerHTML = cart
        .map(
          (item) => `
          <div style="border-bottom: 1px solid var(--border-color); padding-bottom: 10px; font-size: 0.88rem;">
            <div style="display: flex; justify-content: space-between; font-weight: 700;">
              <span>${Number(item.quantity)}x ${escHtml(item.name)}</span>
              <span style="color: var(--green-primary);">${formatCurrency(item.price * item.quantity)}</span>
            </div>
            <div style="color: var(--text-secondary); font-size: 0.8rem;">
              Tamanho: ${escHtml(item.size)} ${item.customized ? `| Personalização: ${formatCustomLabel(item.customName, item.customNumber, item.customPatch)}` : ''}
            </div>
          </div>
        `
        )
        .join('');
    }
  }
}

async function loadShippingConfig() {
  try {
    const res = await fetch('/api/store-info');
    if (res.ok) {
      const data = await res.json();
      storeShippingCfg = {
        freeShippingThreshold: Number(data.freeShippingThreshold ?? 299.9),
        pacCost: Number(data.pacCost ?? 19.9),
        sedexCost: Number(data.sedexCost ?? 34.9),
        customNameNumberPrice: Number(data.customNameNumberPrice ?? 0),
        customPatchPrice: Number(data.customPatchPrice ?? 15),
        combo2DiscountPct: Number(data.combo2DiscountPct ?? 5),
        combo3DiscountPct: Number(data.combo3DiscountPct ?? 10)
      };
      updateCartUI();
    }
  } catch {}
}

function copyPixCode(code) {
  if (navigator.clipboard) {
    navigator.clipboard.writeText(code).then(() => showToast('Código PIX copiado com sucesso!'));
  } else {
    showToast('Copie o código PIX manualmente.');
  }
}

async function simulateDemoPayment(orderCode) {
  const btn = document.getElementById('simulateApproveBtn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Confirmando pagamento...';
  }
  try {
    const res = await fetch('/api/payments/simulate-approve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderCode })
    });
    const data = await res.json();
    if (res.ok) {
      showToast(data.message || 'Pagamento aprovado!');
      renderApprovedPaymentBanner();
      if (paymentPollingTimer) clearInterval(paymentPollingTimer);
    } else {
      showToast(data.error || 'Não foi possível aprovar.');
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Simular Aprovação do Pagamento (Modo Teste)';
      }
    }
  } catch {
    showToast('Erro ao comunicar com o servidor.');
  }
}

function renderApprovedPaymentBanner() {
  const container = document.getElementById('paymentActionContainer');
  if (container) {
    container.innerHTML = `
      <div class="payment-approved-banner">
        ✅ PAGAMENTO APROVADO COM SUCESSO! Seu pedido já entrou na fila de preparação da Fanatics Imports.
      </div>
    `;
  }
  const payStatusSpan = document.getElementById('summaryPaymentStatus');
  const orderStatusSpan = document.getElementById('summaryOrderStatus');
  if (payStatusSpan) {
    payStatusSpan.textContent = 'Pagamento aprovado';
    payStatusSpan.style.color = 'var(--green-primary)';
  }
  if (orderStatusSpan) {
    orderStatusSpan.textContent = 'Pagamento aprovado';
  }
}

function startPaymentPolling(orderCode) {
  if (paymentPollingTimer) clearInterval(paymentPollingTimer);
  paymentPollingTimer = setInterval(async () => {
    try {
      const res = await fetch(`/api/payments/status/${encodeURIComponent(orderCode)}`);
      if (!res.ok) return;
      const data = await res.json();
      if (data.paymentStatus === 'Pagamento aprovado') {
        clearInterval(paymentPollingTimer);
        renderApprovedPaymentBanner();
        showToast('Pagamento confirmado em tempo real!');
      }
    } catch {}
  }, 5000);
}

function renderPaymentActionBox(orderData) {
  const container = document.getElementById('paymentActionContainer');
  if (!container || !orderData.payment) return;

  const p = orderData.payment;
  if (orderData.paymentMethod === 'PIX') {
    container.innerHTML = `
      <div class="pix-payment-box">
        <strong style="color: var(--green-primary); font-size: 1.05rem;">
          ⚡ PAGUE AGORA COM PIX (${formatCurrency(orderData.total)})
        </strong>
        <p style="font-size: 0.82rem; color: var(--text-secondary); margin-top: 4px;">
          Escaneie o QR Code no aplicativo do seu banco ou use o botão Copia e Cola abaixo.
          ${p.isDemo ? '<br/><span style="color: var(--warning);">Modo Demonstração Local ativo (configure MP_ACCESS_TOKEN no .env para PIX real).</span>' : ''}
        </p>
        ${p.pixQrCodeBase64 ? `<img src="${escHtml(p.pixQrCodeBase64)}" alt="QR Code PIX" class="pix-qr-img" />` : ''}
        ${
          p.pixQrCode
            ? `<div class="pix-code-box">${escHtml(p.pixQrCode)}</div>
               <div style="display: flex; gap: 10px; justify-content: center; flex-wrap: wrap;">
                 <button type="button" class="btn-primary" onclick="copyPixCode('${escHtml(p.pixQrCode)}')">
                   📋 Copiar Código PIX
                 </button>
                 ${
                   p.isDemo
                     ? `<button type="button" id="simulateApproveBtn" class="btn-outline" onclick="simulateDemoPayment('${escHtml(orderData.code)}')">
                          ✓ Simular Aprovação (Modo Teste)
                        </button>`
                     : ''
                 }
               </div>`
            : ''
        }
        <p style="font-size: 0.76rem; color: var(--text-muted); margin-top: 12px;">
          Verificando confirmação do pagamento automaticamente...
        </p>
      </div>
    `;
    startPaymentPolling(orderData.code);
  } else {
    container.innerHTML = `
      <div class="pix-payment-box">
        <strong style="color: var(--green-primary); font-size: 1.05rem;">
          💳 PAGAMENTO VIA ${escHtml(orderData.paymentMethod.toUpperCase())} (${formatCurrency(orderData.total)})
        </strong>
        <p style="font-size: 0.84rem; color: var(--text-secondary); margin: 8px 0 14px;">
          ${
            p.ticketUrl
              ? 'Clique no botão abaixo para concluir o pagamento no ambiente seguro do Mercado Pago.'
              : 'Modo Demonstração Local ativo (configure MP_ACCESS_TOKEN no .env para Checkout Pro real).'
          }
        </p>
        <div style="display: flex; gap: 10px; justify-content: center; flex-wrap: wrap;">
          ${
            p.ticketUrl
              ? `<a href="${escHtml(p.ticketUrl)}" target="_blank" rel="noopener noreferrer" class="btn-primary">
                   Pagar no Mercado Pago ↗
                 </a>`
              : ''
          }
          ${
            p.isDemo
              ? `<button type="button" id="simulateApproveBtn" class="btn-primary" onclick="simulateDemoPayment('${escHtml(orderData.code)}')">
                   ✓ Simular Aprovação do Cartão (Modo Teste)
                 </button>`
              : ''
          }
        </div>
      </div>
    `;
    startPaymentPolling(orderData.code);
  }
}

function setupCheckoutMasks() {
  const phoneInput = document.getElementById('customerPhone');
  if (phoneInput) {
    phoneInput.addEventListener('input', (e) => {
      let v = e.target.value.replace(/\D/g, '').slice(0, 11);
      if (v.length > 6) {
        v = `(${v.slice(0, 2)}) ${v.slice(2, 7)}-${v.slice(7)}`;
      } else if (v.length > 2) {
        v = `(${v.slice(0, 2)}) ${v.slice(2)}`;
      }
      e.target.value = v;
    });
  }

  const cpfInput = document.getElementById('customerCpf');
  if (cpfInput) {
    cpfInput.addEventListener('input', (e) => {
      let v = e.target.value.replace(/\D/g, '').slice(0, 11);
      if (v.length > 9) {
        v = `${v.slice(0, 3)}.${v.slice(3, 6)}.${v.slice(6, 9)}-${v.slice(9)}`;
      } else if (v.length > 6) {
        v = `${v.slice(0, 3)}.${v.slice(3, 6)}.${v.slice(6)}`;
      } else if (v.length > 3) {
        v = `${v.slice(0, 3)}.${v.slice(3)}`;
      }
      e.target.value = v;
    });
  }

  const zipInput = document.getElementById('addrZip');
  if (zipInput) {
    zipInput.addEventListener('input', async (e) => {
      let v = e.target.value.replace(/\D/g, '').slice(0, 8);
      if (v.length > 5) {
        e.target.value = `${v.slice(0, 5)}-${v.slice(5)}`;
      } else {
        e.target.value = v;
      }

      if (v.length === 8) {
        try {
          const resp = await fetch(`https://viacep.com.br/ws/${v}/json/`);
          if (resp.ok) {
            const addr = await resp.json();
            if (!addr.erro) {
              if (addr.logradouro) document.getElementById('addrStreet').value = addr.logradouro;
              if (addr.bairro) document.getElementById('addrNeighborhood').value = addr.bairro;
              if (addr.localidade) document.getElementById('addrCity').value = addr.localidade;
              if (addr.uf) document.getElementById('addrState').value = addr.uf;
              showToast('✓ Endereço preenchido automaticamente pelo CEP!');
              document.getElementById('addrNumber').focus();
            } else {
              showToast('CEP não encontrado. Preencha o endereço manualmente.', true);
            }
          }
        } catch {}
      }
    });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  updateCartUI();
  setupCheckoutMasks();
  loadShippingConfig();

  const openBtn = document.getElementById('openCartBtn');
  const closeBtn = document.getElementById('closeCartBtn');
  const backdrop = document.getElementById('cartBackdrop');
  const checkoutBtn = document.getElementById('goToCheckoutBtn');

  if (openBtn) openBtn.addEventListener('click', openCartDrawer);
  if (closeBtn) closeBtn.addEventListener('click', closeCartDrawer);
  if (backdrop) backdrop.addEventListener('click', closeCartDrawer);

  if (checkoutBtn) {
    checkoutBtn.addEventListener('click', () => {
      if (getCart().length === 0) {
        showToast('Adicione pelo menos um produto ao carrinho antes de finalizar.');
        return;
      }
      window.location.href = '/checkout.html';
    });
  }

  const shippingLabels = document.querySelectorAll('.shipping-option');
  shippingLabels.forEach((label) => {
    label.addEventListener('click', () => {
      shippingLabels.forEach((l) => l.classList.remove('selected'));
      label.classList.add('selected');
      const radio = label.querySelector('input[type="radio"]');
      if (radio) radio.checked = true;
      updateCartUI();
    });
  });

  const paymentLabels = document.querySelectorAll('.payment-option');
  paymentLabels.forEach((label) => {
    label.addEventListener('click', () => {
      paymentLabels.forEach((l) => l.classList.remove('selected'));
      label.classList.add('selected');
      const radio = label.querySelector('input[type="radio"]');
      if (radio) radio.checked = true;
    });
  });

  const applyCouponBtn = document.getElementById('applyCouponBtn');
  if (applyCouponBtn) {
    applyCouponBtn.addEventListener('click', async () => {
      const code = (document.getElementById('couponCodeInput')?.value || '').trim().toUpperCase();
      const feedback = document.getElementById('couponFeedback');
      const subtotal = getCartTotal();

      if (!code) {
        appliedCoupon = null;
        if (feedback) feedback.style.display = 'none';
        updateCartUI();
        return;
      }

      try {
        const res = await fetch('/api/coupons/validate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code, subtotal })
        });
        const data = await res.json();
        if (res.ok && data.valid) {
          appliedCoupon = data;
          if (feedback) {
            feedback.style.display = 'block';
            feedback.style.color = 'var(--green-primary)';
            feedback.textContent = `✓ Cupom ${data.code} aplicado (-${formatCurrency(data.discountAmount)})!`;
          }
          showToast(`Cupom ${data.code} aplicado!`);
        } else {
          appliedCoupon = null;
          if (feedback) {
            feedback.style.display = 'block';
            feedback.style.color = 'var(--danger)';
            feedback.textContent = data.error || 'Cupom inválido.';
          }
        }
        updateCartUI();
      } catch {
        showToast('Erro ao validar cupom.');
      }
    });
  }

  const checkoutForm = document.getElementById('checkoutForm');
  if (checkoutForm) {
    checkoutForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const cart = getCart();
      if (cart.length === 0) {
        showToast('Seu carrinho está vazio!');
        return;
      }

      const cpfValue = document.getElementById('customerCpf').value.trim();
      if (!isValidCPFClient(cpfValue)) {
        showToast('CPF inválido! Confira os dígitos digitados.');
        document.getElementById('customerCpf').focus();
        return;
      }

      const paymentMethod = document.querySelector('input[name="paymentMethod"]:checked')?.value || 'PIX';
      const shippingMethod = getSelectedShippingMethod();
      const orderPayload = {
        customer: {
          name: document.getElementById('customerName').value.trim(),
          phone: document.getElementById('customerPhone').value.trim(),
          email: document.getElementById('customerEmail').value.trim(),
          cpf: cpfValue
        },
        address: {
          zip: document.getElementById('addrZip').value.trim(),
          street: document.getElementById('addrStreet').value.trim(),
          number: document.getElementById('addrNumber').value.trim(),
          complement: document.getElementById('addrComplement').value.trim(),
          neighborhood: document.getElementById('addrNeighborhood').value.trim(),
          city: document.getElementById('addrCity').value.trim(),
          state: document.getElementById('addrState').value.trim().toUpperCase()
        },
        shippingMethod,
        couponCode: appliedCoupon ? appliedCoupon.code : '',
        paymentMethod,
        items: cart
      };

      const confirmBtn = document.getElementById('confirmOrderBtn');
      confirmBtn.disabled = true;
      confirmBtn.textContent = 'Gerando pedido e pagamento...';

      try {
        const res = await fetch('/api/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(orderPayload)
        });

        const data = await res.json();

        if (!res.ok) {
          showToast(data.error || 'Não foi possível concluir o pedido.');
          confirmBtn.disabled = false;
          confirmBtn.textContent = 'Confirmar Pedido e Gerar Pagamento';
          return;
        }

        localStorage.removeItem(CART_STORAGE_KEY);
        appliedCoupon = null;
        updateCartUI();

        const itemsListHtml = data.items
          .map(
            (i) =>
              `<div style="margin-top:4px; font-size:0.86rem;">• ${Number(i.quantity)}x <strong>${escHtml(i.name)}</strong> (Tam: ${escHtml(i.size)}) ${
                i.customized ? `— Personalização: ${formatCustomLabel(i.customName, i.customNumber)}` : ''
              }</div>`
          )
          .join('');

        checkoutForm.style.display = 'none';
        const successBox = document.getElementById('orderSuccessBox');
        document.getElementById('generatedOrderCode').textContent = data.code;

        renderPaymentActionBox(data);

        document.getElementById('orderSuccessSummary').innerHTML = `
          <p><strong>Cliente:</strong> ${escHtml(data.customer.name)}</p>
          <p><strong>Telefone:</strong> ${escHtml(data.customer.phone)}</p>
          <p><strong>Entrega:</strong> ${escHtml(data.address.street)}, ${escHtml(data.address.number)} - ${escHtml(data.address.neighborhood)}, ${escHtml(data.address.city)}/${escHtml(data.address.state)}</p>
          <p><strong>Envio:</strong> ${formatShippingLine(data.shippingMethod, data.shippingCost)}</p>
          ${data.couponCode ? `<p><strong>Cupom aplicado:</strong> ${escHtml(data.couponCode)} (-${formatCurrency(data.discountAmount)})</p>` : ''}
          <p><strong>Forma de Pagamento:</strong> ${escHtml(data.paymentMethod)}</p>
          <p><strong>Status do Pagamento:</strong> <span id="summaryPaymentStatus" style="color: var(--warning); font-weight: 700;">${escHtml(data.paymentStatus)}</span></p>
          <p><strong>Status do Pedido:</strong> <span id="summaryOrderStatus" style="color: var(--green-primary); font-weight: 700;">${escHtml(data.orderStatus)}</span></p>
          <div style="margin: 10px 0; padding-top: 10px; border-top: 1px solid var(--border-color);">
            <strong>Itens:</strong>
            ${itemsListHtml}
          </div>
          <p style="font-size: 1.1rem; margin-top: 8px;"><strong>Valor Total:</strong> <span style="color: var(--green-primary);">${formatCurrency(data.total)}</span></p>
        `;

        const trackLink = document.getElementById('trackDirectLink');
        if (trackLink) {
          trackLink.href = `/rastreio.html?code=${encodeURIComponent(data.code)}`;
        }

        successBox.style.display = 'block';
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch {
        showToast('Erro de conexão com o servidor. Verifique se o Node.js está rodando.');
        confirmBtn.disabled = false;
        confirmBtn.textContent = 'Confirmar Pedido e Gerar Pagamento';
      }
    });
  }
});