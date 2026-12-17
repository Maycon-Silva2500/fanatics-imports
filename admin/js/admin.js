/**
 * FANATICS IMPORTS — CONTROLADOR DO PAINEL ADMINISTRATIVO (DESKTOP & MOBILE)
 * Desenvolvido por Maycon Silva
 */

const TOKEN_KEY = 'fanatics_admin_token';
let cachedOrders = [];
let cachedProducts = [];
let lastReportData = null;
let lastDashboardData = null;

function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

function authHeaders(extra = {}) {
  return {
    Authorization: `Bearer ${getToken()}`,
    ...extra
  };
}

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatBRL(val) {
  return Number(val || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatDateTime(iso) {
  if (!iso) return '-';
  const normalized = iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z';
  const d = new Date(normalized);
  return isNaN(d.getTime()) ? iso : d.toLocaleString('pt-BR');
}

function showAdminToast(msg) {
  const toast = document.getElementById('adminToast');
  if (!toast) return;
  toast.textContent = msg;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 3200);
}

function closeMobileSidebar() {
  document.getElementById('adminSidebar')?.classList.remove('open');
  document.getElementById('sidebarBackdrop')?.classList.remove('open');
}

function openMobileSidebar() {
  document.getElementById('adminSidebar')?.classList.add('open');
  document.getElementById('sidebarBackdrop')?.classList.add('open');
}

async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: authHeaders(options.headers || {})
  });
  if (res.status === 401 || res.status === 403) {
    localStorage.removeItem(TOKEN_KEY);
    window.location.href = '/admin/login.html';
    throw new Error('Sessão expirada');
  }
  return res;
}

// ============================================================================
// GRÁFICOS NATIVOS EM CANVAS (ADAPTADOS PARA DESKTOP E CELULAR)
// ============================================================================
function drawBarChart(canvasId, labels, values, isCurrency = true) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  const ctx = canvas.getContext('2d');

  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.parentElement.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  ctx.scale(dpr, dpr);

  const width = rect.width;
  const height = rect.height;
  const isCompact = width < 420;

  ctx.clearRect(0, 0, width, height);

  const padLeft = isCompact ? 46 : 58;
  const padRight = isCompact ? 10 : 20;
  const padTop = 20;
  const padBottom = 36;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const maxVal = Math.max(...values, 10);

  ctx.strokeStyle = '#262626';
  ctx.lineWidth = 1;
  ctx.fillStyle = '#888888';
  ctx.font = isCompact ? '10px Inter, sans-serif' : '11px Inter, sans-serif';
  ctx.textAlign = 'right';

  for (let i = 0; i <= 4; i++) {
    const y = padTop + (chartH / 4) * i;
    const val = maxVal - (maxVal / 4) * i;
    ctx.beginPath();
    ctx.moveTo(padLeft, y);
    ctx.lineTo(width - padRight, y);
    ctx.stroke();

    const labelStr = isCurrency ? `R$${Math.round(val)}` : `${Math.round(val)}`;
    ctx.fillText(labelStr, padLeft - 6, y + 4);
  }

  if (labels.length === 0) return;

  const slotW = chartW / labels.length;
  const barW = Math.min(isCompact ? 24 : 38, slotW * 0.55);

  labels.forEach((lbl, idx) => {
    const val = values[idx] || 0;
    const barH = (val / maxVal) * chartH;
    const x = padLeft + slotW * idx + (slotW - barW) / 2;
    const y = padTop + chartH - barH;

    ctx.fillStyle = '#00E676';
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x, y, barW, barH, [4, 4, 0, 0]) : ctx.rect(x, y, barW, barH);
    ctx.fill();

    ctx.fillStyle = '#B0B0B0';
    ctx.textAlign = 'center';
    const maxChars = isCompact ? 7 : 12;
    const shortLbl = lbl.length > maxChars ? lbl.slice(0, maxChars - 1) + '…' : lbl;
    ctx.fillText(shortLbl, x + barW / 2, height - 12);
  });
}

function renderDashboardCharts() {
  if (!lastDashboardData) return;
  const days = lastDashboardData.charts.last7Days || [];
  drawBarChart(
    'dailySalesChart',
    days.map((d) => d.label),
    days.map((d) => d.revenue),
    true
  );

  const cats = lastDashboardData.charts.categorySales || [];
  drawBarChart(
    'categorySalesChart',
    cats.map((c) => c.category),
    cats.map((c) => c.revenue),
    true
  );
}

// ============================================================================
// 1. DASHBOARD
// ============================================================================
async function loadDashboard() {
  const res = await apiFetch('/api/admin/dashboard');
  if (!res.ok) return;
  const data = await res.json();
  lastDashboardData = data;
  const m = data.metrics;

  document.getElementById('kpiTotalOrders').textContent = m.totalOrders;
  document.getElementById('kpiNewOrders').textContent = m.newOrders;
  document.getElementById('kpiAwaitingPayment').textContent = m.awaitingPayment;
  document.getElementById('kpiApprovedPayments').textContent = m.approvedPayments;
  document.getElementById('kpiInPreparation').textContent = m.inPreparation;
  document.getElementById('kpiShippedOrders').textContent = m.shippedOrders;
  document.getElementById('kpiApprovedRevenue').textContent = formatBRL(m.approvedRevenue);
  document.getElementById('kpiPendingRevenue').textContent = formatBRL(m.pendingRevenue);

  renderDashboardCharts();
}

// ============================================================================
// 2. PEDIDOS
// ============================================================================
function getStatusBadgeClass(status) {
  if (status === 'Pagamento aprovado' || status === 'Entregue') return 'badge-green';
  if (status === 'Aguardando pagamento' || status === 'Em preparação') return 'badge-warning';
  if (status === 'Cancelado' || status === 'Recusado') return 'badge-danger';
  return 'badge-info';
}

async function loadOrders() {
  const params = new URLSearchParams();
  const search = document.getElementById('orderSearchInput').value.trim();
  const status = document.getElementById('orderStatusFilter').value;
  const dateFrom = document.getElementById('orderDateFrom').value;
  const dateTo = document.getElementById('orderDateTo').value;

  if (search) params.set('search', search);
  if (status && status !== 'Todos') params.set('status', status);
  if (dateFrom) params.set('dateFrom', dateFrom);
  if (dateTo) params.set('dateTo', dateTo);

  const res = await apiFetch(`/api/admin/orders?${params.toString()}`);
  if (!res.ok) return;
  cachedOrders = await res.json();

  const tbody = document.getElementById('ordersTableBody');
  if (cachedOrders.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:24px; color:var(--text-sub);">Nenhum pedido encontrado para os filtros aplicados.</td></tr>`;
    return;
  }

  tbody.innerHTML = cachedOrders
    .map((o) => {
      const itemsSummary = o.items
        .map((i) => {
          const customParts = [];
          if (i.customName) customParts.push(escHtml(i.customName));
          if (i.customNumber) customParts.push(`#${escHtml(i.customNumber)}`);
          const customStr = customParts.length > 0 ? `<span style="color:var(--green);">[${customParts.join(' ')}]</span>` : '';
          return `<div><strong>${Number(i.quantity)}x</strong> ${escHtml(i.name)} (Tam: ${escHtml(i.size)}) ${customStr}</div>`;
        })
        .join('');

      return `
        <tr>
          <td style="white-space:nowrap;"><strong style="color:var(--green);">${escHtml(o.code)}</strong></td>
          <td>
            <strong>${escHtml(o.customer.name)}</strong><br/>
            <span style="font-size:0.78rem; color:var(--text-sub);">${escHtml(o.customer.phone)}</span>
          </td>
          <td style="font-size:0.8rem;">${itemsSummary}</td>
          <td style="white-space:nowrap;"><strong>${formatBRL(o.total)}</strong></td>
          <td>
            <div>${escHtml(o.paymentMethod)}</div>
            <span class="badge ${getStatusBadgeClass(o.paymentStatus)}">${escHtml(o.paymentStatus)}</span>
          </td>
          <td>
            <select class="form-control" style="padding:6px 8px; font-size:0.82rem; min-height:38px;" onchange="updateOrderStatus(${Number(o.id)}, this.value)">
              ${[
                'Pedido recebido',
                'Aguardando pagamento',
                'Pagamento aprovado',
                'Em preparação',
                'Enviado',
                'Entregue',
                'Cancelado'
              ]
                .map((st) => `<option value="${st}" ${o.orderStatus === st ? 'selected' : ''}>${st}</option>`)
                .join('')}
            </select>
          </td>
          <td style="font-size:0.78rem; color:var(--text-sub); white-space:nowrap;">${escHtml(formatDateTime(o.createdAt))}</td>
          <td>
            <button type="button" class="btn-secondary" style="padding:6px 10px; min-height:38px; font-size:0.78rem;" onclick="openOrderDetail(${Number(o.id)})">
              Detalhes
            </button>
          </td>
        </tr>
      `;
    })
    .join('');
}

async function updateOrderStatus(orderId, newStatus) {
  const res = await apiFetch(`/api/admin/orders/${orderId}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderStatus: newStatus })
  });
  const data = await res.json();
  if (res.ok) {
    showAdminToast(data.message);
    await loadOrders();
    await loadDashboard();
  } else {
    showAdminToast(data.error || 'Erro ao atualizar pedido.');
  }
}

function openOrderDetail(orderId) {
  const o = cachedOrders.find((item) => item.id === orderId);
  if (!o) return;

  const itemsHtml = o.items
    .map(
      (i) => `
      <div style="padding: 8px 0; border-bottom: 1px solid var(--border-color); display: flex; justify-content: space-between; gap: 10px;">
        <div>
          <strong>${Number(i.quantity)}x ${escHtml(i.name)}</strong> — Tamanho: <strong>${escHtml(i.size)}</strong>
          ${i.customized ? `<div style="color:var(--green); font-size:0.82rem;">Personalização: ${escHtml(i.customName)} #${escHtml(i.customNumber)}</div>` : ''}
        </div>
        <strong>${formatBRL(i.totalPrice)}</strong>
      </div>
    `
    )
    .join('');

  document.getElementById('orderDetailContent').innerHTML = `
    <h2 style="color:var(--green); margin-bottom:4px;">PEDIDO ${escHtml(o.code)}</h2>
    <p style="font-size:0.82rem; color:var(--text-sub); margin-bottom:16px;">Registrado em: ${escHtml(formatDateTime(o.createdAt))}</p>

    <div style="background:var(--bg-dark); padding:14px; border-radius:8px; border:1px solid var(--border-color); margin-bottom:14px; font-size:0.88rem;">
      <p><strong>Cliente:</strong> ${escHtml(o.customer.name)}</p>
      <p><strong>Telefone / WhatsApp:</strong> ${escHtml(o.customer.phone)}</p>
      <p><strong>CPF:</strong> ${escHtml(o.customer.cpf || '-')} | <strong>E-mail:</strong> ${escHtml(o.customer.email || '-')}</p>
      <p style="margin-top:8px;"><strong>Endereço de Entrega:</strong><br/>
        ${escHtml(o.address.street)}, ${escHtml(o.address.number)} ${o.address.complement ? `(${escHtml(o.address.complement)})` : ''}<br/>
        ${escHtml(o.address.neighborhood)} — ${escHtml(o.address.city)}/${escHtml(o.address.state)} — CEP: ${escHtml(o.address.zip)}
      </p>
      <p style="margin-top:6px;"><strong>Envio:</strong> ${escHtml(o.shippingMethod || 'PAC')} (${Number(o.shippingCost || 0) === 0 ? 'Grátis' : formatBRL(o.shippingCost)})</p>
      ${o.couponCode ? `<p><strong>Cupom:</strong> ${escHtml(o.couponCode)} (-${formatBRL(o.discountAmount)})</p>` : ''}
    </div>

    <div style="margin-bottom:14px;">
      <strong style="font-size:0.85rem; color:var(--green);">ITENS DO PEDIDO:</strong>
      ${itemsHtml}
      <div style="display:flex; justify-content:space-between; font-size:1.15rem; margin-top:10px;">
        <strong>Valor Total:</strong>
        <strong style="color:var(--green);">${formatBRL(o.total)}</strong>
      </div>
    </div>

    <div style="display:flex; flex-direction:column; gap:12px; background:var(--bg-dark); padding:12px; border-radius:8px;">
      <div>
        <label style="font-size:0.76rem; color:var(--text-sub); display:block; margin-bottom:4px;">Situação do Pagamento (${escHtml(o.paymentMethod)}):</label>
        <select id="modalPaymentStatusSelect" class="form-control" style="width:100%;">
          ${['Aguardando pagamento', 'Pagamento aprovado', 'Recusado', 'Estornado']
            .map((ps) => `<option value="${ps}" ${o.paymentStatus === ps ? 'selected' : ''}>${ps}</option>`)
            .join('')}
        </select>
      </div>
      <div>
        <label style="font-size:0.76rem; color:var(--text-sub); display:block; margin-bottom:4px;">Código de Rastreio (Correios / Transportadora):</label>
        <input type="text" id="modalTrackingCodeInput" class="form-control" style="width:100%; text-transform:uppercase;" placeholder="Ex: BR123456789BR" value="${escHtml(o.trackingCode || '')}" />
      </div>
      <button type="button" class="btn-primary" style="width: 100%;" onclick="saveModalPaymentStatus(${Number(o.id)})">
        Salvar Pagamento e Rastreio
      </button>
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
        <button type="button" class="btn-secondary" style="width: 100%; font-size: 0.8rem;" onclick="printOrderShippingLabel(${Number(o.id)})">
          🖨️ Imprimir Etiqueta
        </button>
        <button type="button" class="btn-secondary" style="width: 100%; font-size: 0.8rem; border-color: #25d366; color: #25d366;" onclick="sendOrderTrackingWhatsApp(${Number(o.id)})">
          📲 WhatsApp Rastreio
        </button>
      </div>
    </div>
  `;

  document.getElementById('orderDetailModal').classList.add('open');
}

function sendOrderTrackingWhatsApp(orderId) {
  const o = cachedOrders.find((item) => item.id === orderId);
  if (!o) return;
  let phone = String(o.customer.phone || '').replace(/\D/g, '');
  if (phone.length === 10 || phone.length === 11) phone = `55${phone}`;
  const tracking = (document.getElementById('modalTrackingCodeInput')?.value || o.trackingCode || '').trim().toUpperCase();
  const trackLine = tracking ? `\n📦 Código de Rastreio: *${tracking}*` : '';
  const msg = encodeURIComponent(
    `Olá, ${o.customer.name}! 👋\nAqui é da *Fanatics Imports*.\n\nSeu pedido *${o.code}* está com status: *${o.orderStatus}*.${trackLine}\n\nAcompanhe em tempo real no nosso site:\n${window.location.origin}/rastreio.html`
  );
  window.open(`https://wa.me/${phone}?text=${msg}`, '_blank', 'noopener,noreferrer');
}

function printOrderShippingLabel(orderId) {
  const o = cachedOrders.find((item) => item.id === orderId);
  if (!o) return;
  const itemsText = o.items
    .map((i) => `${i.quantity}x ${i.name} (Tam: ${i.size}${i.customized ? ` | ${i.customName} ${i.customNumber}` : ''})`)
    .join('<br/>');
  const win = window.open('', '_blank', 'width=620,height=780');
  if (!win) return;
  win.document.write(`
    <!DOCTYPE html>
    <html lang="pt-BR">
    <head>
      <meta charset="UTF-8" />
      <title>Etiqueta ${escHtml(o.code)} — Fanatics Imports</title>
      <style>
        body { font-family: Arial, sans-serif; padding: 20px; color: #000; }
        .label-box { border: 2px solid #000; border-radius: 8px; padding: 18px; max-width: 480px; margin: 0 auto; }
        .top { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #000; padding-bottom: 10px; margin-bottom: 14px; }
        .brand { font-size: 18px; font-weight: 900; }
        .code { font-size: 16px; font-weight: 800; background: #000; color: #fff; padding: 4px 10px; border-radius: 4px; }
        .sec-title { font-size: 11px; font-weight: 800; letter-spacing: 1px; text-transform: uppercase; color: #444; margin-bottom: 4px; }
        .dest { font-size: 15px; line-height: 1.45; margin-bottom: 14px; }
        .cep { font-size: 20px; font-weight: 900; letter-spacing: 1px; margin-top: 6px; }
        .items { border-top: 1px dashed #666; padding-top: 10px; font-size: 12px; line-height: 1.5; margin-bottom: 14px; }
        .rem { border-top: 2px solid #000; padding-top: 10px; font-size: 12px; }
        @media print { .no-print { display: none; } }
      </style>
    </head>
    <body>
      <div class="label-box">
        <div class="top">
          <div class="brand">FANATICS IMPORTS</div>
          <div class="code">${escHtml(o.code)}</div>
        </div>
        <div class="sec-title">DESTINATÁRIO</div>
        <div class="dest">
          <strong>${escHtml(o.customer.name)}</strong><br/>
          ${escHtml(o.address.street)}, ${escHtml(o.address.number)} ${o.address.complement ? `- ${escHtml(o.address.complement)}` : ''}<br/>
          ${escHtml(o.address.neighborhood)} — ${escHtml(o.address.city)}/${escHtml(o.address.state)}<br/>
          Tel: ${escHtml(o.customer.phone)}
          <div class="cep">CEP: ${escHtml(o.address.zip)}</div>
        </div>
        <div class="items">
          <div class="sec-title">CONTEÚDO (${escHtml(o.shippingMethod || 'PAC')})</div>
          ${itemsText}
        </div>
        <div class="rem">
          <strong>REMETENTE:</strong> Fanatics Imports (@Fanatics.imports_ofc)<br/>
          Pedido gerado pelo painel oficial.
        </div>
      </div>
      <div class="no-print" style="text-align:center; margin-top:16px;">
        <button onclick="window.print()" style="padding:10px 22px; font-size:14px; font-weight:700; cursor:pointer;">🖨️ Imprimir Agora</button>
      </div>
    </body>
    </html>
  `);
  win.document.close();
}

async function saveModalPaymentStatus(orderId) {
  const paymentStatus = document.getElementById('modalPaymentStatusSelect').value;
  const trackingCode = document.getElementById('modalTrackingCodeInput')?.value.trim() || '';
  const res = await apiFetch(`/api/admin/orders/${orderId}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paymentStatus, trackingCode })
  });
  const data = await res.json();
  if (res.ok) {
    showAdminToast(data.message);
    document.getElementById('orderDetailModal').classList.remove('open');
    await loadOrders();
    await loadDashboard();
  } else {
    showAdminToast(data.error || 'Erro ao atualizar pagamento.');
  }
}

// ============================================================================
// 3. PRODUTOS & 6. ESTOQUE
// ============================================================================
let cachedCategories = [];
let bulkQueue = [];

async function loadProductsAndStock() {
  const [catRes, prodRes] = await Promise.all([fetch('/api/categories'), fetch('/api/products')]);
  if (catRes.ok) {
    cachedCategories = await catRes.json();
    const optionsHtml = cachedCategories
      .map((c) => `<option value="${escHtml(c.name)}">${escHtml(c.name)}</option>`)
      .join('');
    document.getElementById('pCategory').innerHTML = optionsHtml;
    const bulkCatSelect = document.getElementById('bulkDefaultCategory');
    if (bulkCatSelect) bulkCatSelect.innerHTML = optionsHtml;
    const yupooCatSelect = document.getElementById('yupooCategory');
    if (yupooCatSelect) {
      yupooCatSelect.innerHTML = `<option value="auto">Automática (separa Shorts, Feminino...)</option>${optionsHtml}`;
    }
    const bulkMoveSelect = document.getElementById('bulkMoveCategorySelect');
    if (bulkMoveSelect) bulkMoveSelect.innerHTML = optionsHtml;
    const filterCatSelect = document.getElementById('adminProdCategoryFilter');
    if (filterCatSelect) {
      const prev = filterCatSelect.value || 'Todas';
      filterCatSelect.innerHTML = `<option value="Todas">Todas as Categorias</option>${optionsHtml}`;
      filterCatSelect.value = prev;
    }
  }

  if (!prodRes.ok) return;
  cachedProducts = await prodRes.json();

  renderAdminProductsTable();

  const stockBody = document.getElementById('stockTableBody');
  stockBody.innerHTML = cachedProducts
    .map((p) => {
      let badgeHtml = `<span class="badge badge-green">Normal</span>`;
      if (p.stock <= 0) badgeHtml = `<span class="badge badge-danger">Esgotado</span>`;
      else if (p.stock <= 5) badgeHtml = `<span class="badge badge-warning">Estoque Baixo</span>`;

      return `
        <tr>
          <td><strong>${p.name}</strong></td>
          <td>${p.category}</td>
          <td>${badgeHtml}</td>
          <td>
            <input type="number" min="0" id="stockInput_${p.id}" value="${p.stock}" class="form-control" style="width:90px; min-height:38px; padding:6px 10px;" />
          </td>
          <td>
            <button type="button" class="btn-primary" style="padding:6px 12px; min-height:38px; font-size:0.78rem;" onclick="saveQuickStock(${p.id})">
              Atualizar
            </button>
          </td>
        </tr>
      `;
    })
    .join('');
}

function editProduct(id) {
  const p = cachedProducts.find((item) => item.id === id);
  if (!p) return;

  document.getElementById('editProdId').value = p.id;
  document.getElementById('prodFormHeading').textContent = `EDITANDO PRODUTO #${p.id}`;
  document.getElementById('pName').value = p.name;
  document.getElementById('pCategory').value = p.category;
  document.getElementById('pDescription').value = p.description;
  document.getElementById('pPrice').value = p.price;
  document.getElementById('pPromoPrice').value = p.promoPrice || '';
  document.getElementById('pStock').value = p.stock;
  document.getElementById('pAvailable').checked = p.available;
  document.getElementById('pCustomizable').checked = p.customizable;
  document.getElementById('saveProdSubmitBtn').textContent = 'Atualizar Produto';
  document.getElementById('cancelProdEditBtn').style.display = 'inline-flex';

  const checkboxValues = new Set();
  document.querySelectorAll('#pSizesGroup input[type="checkbox"]').forEach((cb) => {
    checkboxValues.add(cb.value);
    cb.checked = p.sizes.includes(cb.value);
  });
  const extraInput = document.getElementById('pExtraSizes');
  if (extraInput) {
    const extras = (p.sizes || []).filter((s) => !checkboxValues.has(s));
    extraInput.value = extras.join(', ');
  }

  renderEditProductGallery(p);
  document.getElementById('adminProductForm')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function renderEditProductGallery(product) {
  const box = document.getElementById('editProductGallery');
  if (!box) return;
  const rawImgs = Array.isArray(product.images) && product.images.length > 0 ? product.images : [product.image];
  const imgs = rawImgs.filter((u) => !String(u).startsWith('/img/medidas/'));
  if (imgs.length <= 1) {
    box.style.display = 'none';
    box.innerHTML = '';
    return;
  }

  box.style.display = 'block';
  box.innerHTML = `
    <small style="display:block; color:var(--text-sub); margin-bottom:6px; font-size:0.76rem;">
      Galeria atual (clique em "Usar Capa" para definir a foto da frente):
    </small>
    <div style="display:flex; gap:8px; flex-wrap:wrap;">
      ${imgs
        .map(
          (url, idx) => `
          <div style="display:flex; flex-direction:column; align-items:center; gap:4px; background:var(--bg-dark); padding:6px; border-radius:6px; border:1px solid ${
            idx === 0 ? 'var(--green)' : 'var(--border-color)'
          };">
            <img src="${escHtml(url)}" alt="Foto ${idx + 1}" style="width:54px; height:54px; object-fit:cover; border-radius:4px;" />
            ${
              idx === 0
                ? `<span style="font-size:0.68rem; color:var(--green); font-weight:800;">CAPA (FRENTE)</span>`
                : `<button type="button" class="btn-secondary" style="padding:2px 6px; min-height:24px; font-size:0.68rem;" onclick="setProductCoverPhoto(${Number(product.id)}, ${idx})">Usar Capa</button>`
            }
          </div>
        `
        )
        .join('')}
    </div>
  `;
}

async function setProductCoverPhoto(productId, index) {
  const res = await apiFetch(`/api/products/${productId}/cover`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ index })
  });
  const data = await res.json();
  if (res.ok) {
    showAdminToast(data.message || 'Capa atualizada!');
    await loadProductsAndStock();
    const updated = cachedProducts.find((item) => item.id === productId);
    if (updated) renderEditProductGallery(updated);
  } else {
    showAdminToast(data.error || 'Erro ao trocar capa.');
  }
}

function resetProductForm() {
  document.getElementById('editProdId').value = '';
  document.getElementById('prodFormHeading').textContent = 'CADASTRAR PRODUTO';
  document.getElementById('adminProductForm').reset();
  document.getElementById('pStock').value = 10;
  document.getElementById('pAvailable').checked = true;
  document.getElementById('pCustomizable').checked = true;
  document.getElementById('saveProdSubmitBtn').textContent = 'Salvar Produto';
  document.getElementById('cancelProdEditBtn').style.display = 'none';
  const box = document.getElementById('editProductGallery');
  if (box) {
    box.style.display = 'none';
    box.innerHTML = '';
  }
}

async function removeProduct(id, name) {
  if (!confirm(`Excluir permanentemente "${name}"?`)) return;
  const res = await apiFetch(`/api/products/${id}`, { method: 'DELETE' });
  const data = await res.json();
  if (res.ok) {
    showAdminToast(data.message);
    await loadProductsAndStock();
  } else {
    showAdminToast(data.error || 'Erro ao excluir.');
  }
}

async function saveQuickStock(productId) {
  const input = document.getElementById(`stockInput_${productId}`);
  const stock = parseInt(input.value, 10) || 0;
  const res = await apiFetch(`/api/admin/products/${productId}/stock`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ stock, available: stock > 0 })
  });
  const data = await res.json();
  if (res.ok) {
    showAdminToast(data.message);
    await loadProductsAndStock();
  } else {
    showAdminToast(data.error || 'Erro ao atualizar estoque.');
  }
}

// ============================================================================
// 4. CATEGORIAS
// ============================================================================
async function loadAdminCategories() {
  const res = await apiFetch('/api/admin/categories');
  if (!res.ok) return;
  const cats = await res.json();

  document.getElementById('categoriesTableBody').innerHTML = cats
    .map(
      (c) => `
      <tr>
        <td>#${Number(c.id)}</td>
        <td><strong>${escHtml(c.name)}</strong></td>
        <td>${Number(c.productsCount)} produto(s)</td>
        <td>
          <span class="badge ${c.active ? 'badge-green' : 'badge-danger'}">${c.active ? 'Ativa' : 'Inativa'}</span>
        </td>
        <td>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn-secondary" style="padding:5px 10px; min-height:36px; font-size:0.78rem;" onclick="toggleCategory(${Number(c.id)}, ${c.active ? 0 : 1})">
              ${c.active ? 'Desativar' : 'Ativar'}
            </button>
            <button type="button" class="btn-danger-sm" onclick="deleteCategory(${Number(c.id)})">Excluir</button>
          </div>
        </td>
      </tr>
    `
    )
    .join('');
}

async function toggleCategory(id, active) {
  const res = await apiFetch(`/api/admin/categories/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ active })
  });
  if (res.ok) {
    showAdminToast('Categoria atualizada!');
    await loadAdminCategories();
    await loadProductsAndStock();
  }
}

async function deleteCategory(id) {
  if (!confirm('Deseja excluir esta categoria?')) return;
  const res = await apiFetch(`/api/admin/categories/${id}`, { method: 'DELETE' });
  const data = await res.json();
  if (res.ok) {
    showAdminToast(data.message);
    await loadAdminCategories();
  } else {
    showAdminToast(data.error || 'Erro ao excluir categoria.');
  }
}

// ============================================================================
// 5. CLIENTES
// ============================================================================
async function loadCustomers(search = '') {
  const res = await apiFetch(`/api/admin/customers?search=${encodeURIComponent(search)}`);
  if (!res.ok) return;
  const customers = await res.json();

  const tbody = document.getElementById('customersTableBody');
  if (customers.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:24px; color:var(--text-sub);">Nenhum cliente encontrado.</td></tr>`;
    return;
  }

  tbody.innerHTML = customers
    .map(
      (c) => `
      <tr>
        <td><strong>${escHtml(c.name)}</strong></td>
        <td>${escHtml(c.phone)}</td>
        <td>${escHtml(c.cpf || '-')}</td>
        <td>${escHtml(c.email || '-')}</td>
        <td><strong>${Number(c.ordersCount)}</strong> pedido(s)</td>
        <td style="color:var(--green); font-weight:700;">${formatBRL(c.totalSpent)}</td>
      </tr>
    `
    )
    .join('');
}

// ============================================================================
// 7. PAGAMENTOS
// ============================================================================
function formatPaymentStatusLabel(rawStatus) {
  const s = String(rawStatus || '').toLowerCase();
  if (s === 'approved' || s === 'pagamento aprovado') return { label: 'Pagamento aprovado', cls: 'badge-green' };
  if (s === 'pending' || s === 'aguardando pagamento') return { label: 'Aguardando pagamento', cls: 'badge-warning' };
  if (s === 'rejected' || s === 'recusado' || s === 'cancelled') return { label: 'Recusado', cls: 'badge-danger' };
  if (s === 'refunded' || s === 'estornado') return { label: 'Estornado', cls: 'badge-danger' };
  return { label: rawStatus || '-', cls: 'badge-info' };
}

async function loadPayments() {
  const res = await apiFetch('/api/admin/payments');
  if (!res.ok) return;
  const data = await res.json();

  const badge = document.getElementById('mpStatusBadge');
  if (data.mercadoPagoConfigured) {
    badge.className = 'badge badge-green';
    badge.textContent = 'Mercado Pago Ativo (Produção)';
  } else {
    badge.className = 'badge badge-warning';
    badge.textContent = 'Mercado Pago: Modo Demonstração';
  }

  const rows = data.transactions.length > 0 ? data.transactions : data.ordersPayments;
  const tbody = document.getElementById('paymentsTableBody');

  if (rows.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:24px; color:var(--text-sub);">Nenhuma movimentação financeira registrada.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows
    .map((p) => {
      const st = formatPaymentStatusLabel(p.status);
      return `
      <tr>
        <td style="white-space:nowrap;"><strong style="color:var(--green);">${escHtml(p.orderCode)}</strong></td>
        <td>${escHtml(p.customerName || '-')}</td>
        <td>${escHtml(p.paymentMethod)}</td>
        <td style="white-space:nowrap;"><strong>${formatBRL(p.amount)}</strong></td>
        <td style="font-family:monospace; font-size:0.78rem;">${escHtml(p.externalId || 'Local')}</td>
        <td><span class="badge ${st.cls}">${escHtml(st.label)}</span></td>
        <td style="font-size:0.78rem; color:var(--text-sub); white-space:nowrap;">${escHtml(formatDateTime(p.createdAt))}</td>
      </tr>
    `;
    })
    .join('');
}

// ============================================================================
// 8. RELATÓRIOS & EXPORTAÇÃO CSV
// ============================================================================
async function loadReports() {
  const params = new URLSearchParams();
  const dateFrom = document.getElementById('reportDateFrom').value;
  const dateTo = document.getElementById('reportDateTo').value;
  if (dateFrom) params.set('dateFrom', dateFrom);
  if (dateTo) params.set('dateTo', dateTo);

  const res = await apiFetch(`/api/admin/reports?${params.toString()}`);
  if (!res.ok) return;
  const data = await res.json();
  lastReportData = data;

  document.getElementById('repTotalOrders').textContent = data.totals.totalOrders;
  document.getElementById('repGrossRevenue').textContent = formatBRL(data.totals.grossRevenue);
  document.getElementById('repPaidRevenue').textContent = formatBRL(data.totals.paidRevenue);

  document.getElementById('repPaymentMethodsBody').innerHTML =
    data.byPaymentMethod.length === 0
      ? `<tr><td colspan="3" style="color:var(--text-sub);">Sem dados no período.</td></tr>`
      : data.byPaymentMethod
          .map(
            (m) => `
            <tr>
              <td><strong>${m.method}</strong></td>
              <td>${m.count}</td>
              <td style="color:var(--green); font-weight:700;">${formatBRL(m.total)}</td>
            </tr>
          `
          )
          .join('');

  document.getElementById('repTopProductsBody').innerHTML =
    data.topProducts.length === 0
      ? `<tr><td colspan="3" style="color:var(--text-sub);">Sem vendas no período.</td></tr>`
      : data.topProducts
          .map(
            (tp) => `
            <tr>
              <td><strong>${tp.productName}</strong></td>
              <td>${tp.totalUnits} un.</td>
              <td style="color:var(--green); font-weight:700;">${formatBRL(tp.totalRevenue)}</td>
            </tr>
          `
          )
          .join('');
}

function exportReportToCSV() {
  if (!lastReportData) return;
  const lines = [
    'RELATORIO GERENCIAL - FANATICS IMPORTS',
    `Total de Pedidos;${lastReportData.totals.totalOrders}`,
    `Faturamento Bruto;${lastReportData.totals.grossRevenue.toFixed(2)}`,
    `Receita Confirmada;${lastReportData.totals.paidRevenue.toFixed(2)}`,
    '',
    'PRODUTOS MAIS VENDIDOS',
    'Produto;Categoria;Unidades;Faturamento'
  ];

  lastReportData.topProducts.forEach((p) => {
    lines.push(`"${p.productName}";"${p.category}";${p.totalUnits};${Number(p.totalRevenue).toFixed(2)}`);
  });

  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `relatorio-fanatics-imports-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// ============================================================================
// 9. CONFIGURAÇÕES, FRETE, CUPONS, WHATSAPP LOGS & BACKUPS
// ============================================================================
async function loadSettingsAndBackups() {
  const [cfgRes, dbRes, cpRes, waRes, revRes] = await Promise.all([
    apiFetch('/api/admin/settings'),
    apiFetch('/api/admin/database/stats'),
    apiFetch('/api/admin/coupons'),
    apiFetch('/api/admin/whatsapp/logs'),
    apiFetch('/api/admin/reviews')
  ]);

  if (cfgRes.ok) {
    const cfg = await cfgRes.json();
    document.getElementById('cfgStoreName').value = cfg.store_name;
    document.getElementById('cfgStoreInstagram').value = cfg.store_instagram;
    const topEl = document.getElementById('cfgTopAnnouncement');
    if (topEl) topEl.value = cfg.top_announcement || '';
    const bannerTextEl = document.getElementById('cfgFeaturedBannerText');
    if (bannerTextEl) bannerTextEl.value = cfg.featured_banner_text || '';
    const bannerCouponEl = document.getElementById('cfgFeaturedCouponCode');
    if (bannerCouponEl) bannerCouponEl.value = cfg.featured_coupon_code || '';
    document.getElementById('cfgFreeShipping').value = cfg.free_shipping_threshold ?? 299.9;
    document.getElementById('cfgPacCost').value = cfg.shipping_pac_cost ?? 19.9;
    document.getElementById('cfgSedexCost').value = cfg.shipping_sedex_cost ?? 34.9;
    const customNameEl = document.getElementById('cfgCustomNamePrice');
    if (customNameEl) customNameEl.value = cfg.custom_name_number_price ?? 0;
    const customPatchEl = document.getElementById('cfgCustomPatchPrice');
    if (customPatchEl) customPatchEl.value = cfg.custom_patch_price ?? 15;
    const combo2El = document.getElementById('cfgCombo2Pct');
    if (combo2El) combo2El.value = cfg.combo_2_discount_pct ?? 5;
    const combo3El = document.getElementById('cfgCombo3Pct');
    if (combo3El) combo3El.value = cfg.combo_3_discount_pct ?? 10;
    document.getElementById('cfgWhatsappEnabled').checked = cfg.whatsapp_enabled;
    document.getElementById('cfgWhatsappPhoneId').value = cfg.whatsapp_phone_number_id;
    document.getElementById('cfgWhatsappDest').value = cfg.whatsapp_destination_number;
    document.getElementById('cfgTokenStatus').textContent = cfg.whatsapp_api_token_configured
      ? 'Status: Token WhatsApp Cloud API configurado no servidor.'
      : 'Status: Modo Log Local ativo (todas as notificações são registradas na tabela abaixo).';
  }

  if (revRes && revRes.ok) {
    const reviews = await revRes.json();
    const revBody = document.getElementById('adminReviewsTableBody');
    if (revBody) {
      revBody.innerHTML =
        reviews.length === 0
          ? `<tr><td colspan="4" style="text-align:center; color:var(--text-sub); padding:16px;">Nenhuma avaliação recebida ainda.</td></tr>`
          : reviews
              .map(
                (r) => `
              <tr>
                <td>
                  <strong>${escHtml(r.productName || `#${r.productId}`)}</strong><br/>
                  <span style="font-size:0.74rem; color:var(--text-sub);">${escHtml(r.customerName)}${r.customerCity ? ` (${escHtml(r.customerCity)})` : ''}</span>
                </td>
                <td style="color:#facc15; white-space:nowrap;">${'★'.repeat(Number(r.rating || 5))}</td>
                <td style="font-size:0.78rem; max-width:220px;">${escHtml(r.comment)}</td>
                <td style="display:flex; gap:5px; flex-wrap:wrap;">
                  <button type="button" class="${r.approved ? 'btn-secondary' : 'btn-primary'}" style="padding:4px 8px; min-height:30px; font-size:0.72rem;" onclick="toggleReviewApproval(${Number(r.id)}, ${r.approved ? 'false' : 'true'})">
                    ${r.approved ? 'Ocultar' : '✓ Aprovar'}
                  </button>
                  <button type="button" class="btn-danger-sm" style="padding:4px 8px; min-height:30px; font-size:0.72rem;" onclick="deleteReview(${Number(r.id)})">
                    Excluir
                  </button>
                </td>
              </tr>
            `
              )
              .join('');
    }
  }

  if (dbRes.ok) {
    const dbStats = await dbRes.json();
    document.getElementById('dbStatsInfo').textContent = `Banco ativo: ${dbStats.databaseFile} (${dbStats.sizeKB} KB) • Pronto para migração PostgreSQL.`;

    document.getElementById('backupsTableBody').innerHTML = dbStats.backups
      .map(
        (b) => `
        <tr>
          <td style="font-size:0.8rem;">${escHtml(b.filename)}</td>
          <td>${escHtml(b.sizeKB)} KB</td>
          <td>
            <button type="button" class="btn-secondary" style="padding:4px 10px; min-height:34px; font-size:0.76rem;" onclick="downloadBackup('${escHtml(b.filename)}')">
              Baixar
            </button>
          </td>
        </tr>
      `
      )
      .join('');
  }

  if (cpRes.ok) {
    const coupons = await cpRes.json();
    const tbody = document.getElementById('couponsTableBody');
    if (tbody) {
      tbody.innerHTML =
        coupons.length === 0
          ? `<tr><td colspan="5" style="color:var(--text-sub); text-align:center;">Nenhum cupom cadastrado.</td></tr>`
          : coupons
              .map(
                (c) => `
              <tr>
                <td><strong style="color:var(--green);">${escHtml(c.code)}</strong></td>
                <td>${c.discount_type === 'percent' ? `${Number(c.discount_value)}%` : formatBRL(c.discount_value)}</td>
                <td>${Number(c.used_count || 0)}</td>
                <td><span class="badge ${c.active ? 'badge-green' : 'badge-danger'}">${c.active ? 'Ativo' : 'Inativo'}</span></td>
                <td style="display:flex; gap:6px;">
                  <button type="button" class="btn-secondary" style="padding:4px 8px; font-size:0.74rem;" onclick="toggleCoupon(${Number(c.id)}, ${c.active ? 'false' : 'true'})">
                    ${c.active ? 'Pausar' : 'Ativar'}
                  </button>
                  <button type="button" class="btn-danger" style="padding:4px 8px; font-size:0.74rem;" onclick="deleteCoupon(${Number(c.id)})">
                    Excluir
                  </button>
                </td>
              </tr>
            `
              )
              .join('');
    }
  }

  if (waRes.ok) {
    const logs = await waRes.json();
    const tbody = document.getElementById('whatsappLogsBody');
    if (tbody) {
      tbody.innerHTML =
        logs.length === 0
          ? `<tr><td colspan="4" style="color:var(--text-sub); text-align:center;">Nenhuma notificação registrada ainda.</td></tr>`
          : logs
              .map(
                (l) => `
              <tr>
                <td><strong>${escHtml(l.orderCode || '-')}</strong></td>
                <td style="font-size:0.8rem;">${escHtml(l.destinationPhone)}</td>
                <td>
                  <span class="badge ${l.status === 'sent' || l.status === 'logged' ? 'badge-green' : 'badge-danger'}">
                    ${l.mode === 'cloud_api' ? 'Cloud API' : 'Log Local'} (${escHtml(l.status)})
                  </span>
                </td>
                <td style="font-size:0.78rem; color:var(--text-sub);">${escHtml(formatDateTime(l.createdAt))}</td>
              </tr>
            `
              )
              .join('');
    }
  }
}

async function toggleCoupon(id, nextActive) {
  const res = await apiFetch(`/api/admin/coupons/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ active: nextActive })
  });
  if (res.ok) {
    showAdminToast('Status do cupom atualizado!');
    await loadSettingsAndBackups();
  }
}

async function deleteCoupon(id) {
  if (!confirm('Deseja excluir este cupom?')) return;
  const res = await apiFetch(`/api/admin/coupons/${id}`, { method: 'DELETE' });
  if (res.ok) {
    showAdminToast('Cupom excluído!');
    await loadSettingsAndBackups();
  }
}

async function downloadBackup(filename) {
  const res = await apiFetch(`/api/admin/database/backup/${encodeURIComponent(filename)}`);
  if (!res.ok) {
    showAdminToast('Erro ao baixar backup.');
    return;
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// ============================================================================
// NAVEGAÇÃO E EVENTOS INICIAIS
// ============================================================================
const TAB_TITLES = {
  dashboard: 'DASHBOARD',
  pedidos: 'PEDIDOS',
  produtos: 'PRODUTOS',
  categorias: 'CATEGORIAS',
  clientes: 'CLIENTES',
  estoque: 'ESTOQUE',
  pagamentos: 'PAGAMENTOS',
  relatorios: 'RELATÓRIOS',
  configuracoes: 'CONFIGURAÇÕES',
  ajuda: 'AJUDA'
};

function openHelpZoom(imgSrc, title) {
  const modal = document.getElementById('helpZoomModal');
  const img = document.getElementById('helpZoomImg');
  const titleEl = document.getElementById('helpZoomTitle');
  if (!modal || !img) return;
  img.src = imgSrc;
  if (titleEl) titleEl.textContent = title || 'Manual Visual';
  modal.classList.add('open');
}

function switchTab(tabName) {
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-section').forEach((sec) => {
    sec.classList.toggle('active', sec.id === `tab-${tabName}`);
  });
  document.getElementById('currentPageTitle').textContent = TAB_TITLES[tabName] || 'PAINEL';
  closeMobileSidebar();

  if (tabName === 'dashboard') loadDashboard();
  if (tabName === 'pedidos') loadOrders();
  if (tabName === 'produtos' || tabName === 'estoque') loadProductsAndStock();
  if (tabName === 'categorias') loadAdminCategories();
  if (tabName === 'clientes') loadCustomers();
  if (tabName === 'pagamentos') loadPayments();
  if (tabName === 'relatorios') loadReports();
  if (tabName === 'configuracoes') loadSettingsAndBackups();
}

document.addEventListener('DOMContentLoaded', async () => {
  if (!getToken()) {
    window.location.href = '/admin/login.html';
    return;
  }

  await apiFetch('/api/auth/verify');
  await loadDashboard();

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Menu mobile e toque no fundo escuro para fechar
  document.getElementById('toggleSidebarBtn').addEventListener('click', () => {
    const sidebar = document.getElementById('adminSidebar');
    if (sidebar.classList.contains('open')) {
      closeMobileSidebar();
    } else {
      openMobileSidebar();
    }
  });
  document.getElementById('sidebarBackdrop')?.addEventListener('click', closeMobileSidebar);

  // Redesenha gráficos ao girar o celular ou redimensionar janela
  window.addEventListener('resize', () => {
    if (document.getElementById('tab-dashboard')?.classList.contains('active')) {
      renderDashboardCharts();
    }
  });

  document.getElementById('logoutBtn').addEventListener('click', () => {
    localStorage.removeItem(TOKEN_KEY);
    window.location.href = '/admin/login.html';
  });

  document.getElementById('applyOrderFiltersBtn').addEventListener('click', loadOrders);
  document.getElementById('refreshOrdersBtn').addEventListener('click', loadOrders);
  document.getElementById('closeOrderModalBtn').addEventListener('click', () => {
    document.getElementById('orderDetailModal').classList.remove('open');
  });
  document.getElementById('closeHelpZoomBtn')?.addEventListener('click', () => {
    document.getElementById('helpZoomModal')?.classList.remove('open');
  });
  document.getElementById('helpZoomModal')?.addEventListener('click', (e) => {
    if (e.target.id === 'helpZoomModal') {
      e.target.classList.remove('open');
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.getElementById('helpZoomModal')?.classList.remove('open');
      document.getElementById('orderDetailModal')?.classList.remove('open');
    }
  });

  document.getElementById('cancelProdEditBtn').addEventListener('click', resetProductForm);
  document.getElementById('adminProductForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const checkedSizes = Array.from(document.querySelectorAll('#pSizesGroup input:checked')).map((cb) => cb.value);
    const extraRaw = (document.getElementById('pExtraSizes')?.value || '')
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    const selectedSizes = [...new Set([...checkedSizes, ...extraRaw])];
    if (selectedSizes.length === 0) {
      showAdminToast('Selecione pelo menos um tamanho.');
      return;
    }

    const editId = document.getElementById('editProdId').value;
    const formData = new FormData();
    formData.append('name', document.getElementById('pName').value.trim());
    formData.append('category', document.getElementById('pCategory').value);
    formData.append('description', document.getElementById('pDescription').value.trim());
    formData.append('price', document.getElementById('pPrice').value);
    formData.append('promoPrice', document.getElementById('pPromoPrice').value);
    formData.append('stock', document.getElementById('pStock').value);
    formData.append('sizes', JSON.stringify(selectedSizes));
    formData.append('available', document.getElementById('pAvailable').checked);
    formData.append('customizable', document.getElementById('pCustomizable').checked);

    const files = document.getElementById('pPhotos').files;
    for (let i = 0; i < files.length; i++) {
      formData.append('photos', files[i]);
    }

    const url = editId ? `/api/products/${editId}` : '/api/products';
    const method = editId ? 'PUT' : 'POST';

    const res = await apiFetch(url, { method, body: formData });
    const data = await res.json();
    if (res.ok) {
      showAdminToast(data.message);
      resetProductForm();
      await loadProductsAndStock();
    } else {
      showAdminToast(data.error || 'Erro ao salvar produto.');
    }
  });

  document.getElementById('newCategoryForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('newCategoryName').value.trim();
    const res = await apiFetch('/api/admin/categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name })
    });
    const data = await res.json();
    if (res.ok) {
      showAdminToast(data.message);
      document.getElementById('newCategoryName').value = '';
      await loadAdminCategories();
    } else {
      showAdminToast(data.error || 'Erro ao criar categoria.');
    }
  });

  document.getElementById('customerSearchInput').addEventListener('input', (e) => {
    loadCustomers(e.target.value);
  });

  document.getElementById('generateReportBtn').addEventListener('click', loadReports);
  document.getElementById('exportReportCsvBtn').addEventListener('click', exportReportToCSV);

  document.getElementById('settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      store_name: document.getElementById('cfgStoreName').value,
      store_instagram: document.getElementById('cfgStoreInstagram').value,
      top_announcement: document.getElementById('cfgTopAnnouncement')?.value || '',
      featured_banner_text: document.getElementById('cfgFeaturedBannerText')?.value || '',
      featured_coupon_code: (document.getElementById('cfgFeaturedCouponCode')?.value || '').trim().toUpperCase(),
      free_shipping_threshold: document.getElementById('cfgFreeShipping').value,
      shipping_pac_cost: document.getElementById('cfgPacCost').value,
      shipping_sedex_cost: document.getElementById('cfgSedexCost').value,
      custom_name_number_price: document.getElementById('cfgCustomNamePrice')?.value || 0,
      custom_patch_price: document.getElementById('cfgCustomPatchPrice')?.value || 15,
      combo_2_discount_pct: document.getElementById('cfgCombo2Pct')?.value || 5,
      combo_3_discount_pct: document.getElementById('cfgCombo3Pct')?.value || 10,
      whatsapp_enabled: document.getElementById('cfgWhatsappEnabled').checked,
      whatsapp_api_token: document.getElementById('cfgWhatsappToken').value,
      whatsapp_phone_number_id: document.getElementById('cfgWhatsappPhoneId').value,
      whatsapp_destination_number: document.getElementById('cfgWhatsappDest').value
    };
    const res = await apiFetch('/api/admin/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (res.ok) {
      showAdminToast(data.message);
      document.getElementById('cfgWhatsappToken').value = '';
      await loadSettingsAndBackups();
    } else {
      showAdminToast(data.error || 'Erro ao salvar configurações.');
    }
  });

  document.getElementById('testWhatsappBtn')?.addEventListener('click', async () => {
    const res = await apiFetch('/api/admin/whatsapp/test', { method: 'POST' });
    const data = await res.json();
    if (res.ok) {
      showAdminToast(data.message);
      await loadSettingsAndBackups();
    } else {
      showAdminToast(data.error || 'Erro ao testar WhatsApp.');
    }
  });

  document.getElementById('newCouponForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      code: document.getElementById('cpCode').value.trim().toUpperCase(),
      discountType: document.getElementById('cpType').value,
      discountValue: document.getElementById('cpValue').value,
      minOrderValue: document.getElementById('cpMinOrder').value
    };
    const res = await apiFetch('/api/admin/coupons', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (res.ok) {
      showAdminToast(data.message);
      document.getElementById('newCouponForm').reset();
      await loadSettingsAndBackups();
    } else {
      showAdminToast(data.error || 'Erro ao criar cupom.');
    }
  });

  document.getElementById('changePasswordForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const currentPassword = document.getElementById('currentAdminPass').value;
    const newPassword = document.getElementById('newAdminPass').value;
    const res = await apiFetch('/api/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword, newPassword })
    });
    const data = await res.json();
    if (res.ok) {
      showAdminToast(data.message);
      document.getElementById('changePasswordForm').reset();
    } else {
      showAdminToast(data.error || 'Erro ao alterar senha.');
    }
  });

  document.getElementById('createBackupNowBtn').addEventListener('click', async () => {
    const res = await apiFetch('/api/admin/database/backup', { method: 'POST' });
    const data = await res.json();
    if (res.ok) {
      showAdminToast(data.message);
      await loadSettingsAndBackups();
    } else {
      showAdminToast(data.error || 'Erro ao gerar backup.');
    }
  });

  // Eventos de Cadastro Rápido em Massa (Fotos e CSV)
  document.getElementById('bulkPhotosInput')?.addEventListener('change', (e) => {
    addBulkPhotosToQueue(e.target.files);
    e.target.value = '';
  });
  document.getElementById('clearBulkBtn')?.addEventListener('click', clearBulkQueue);
  document.getElementById('publishBulkBtn')?.addEventListener('click', publishBulkQueue);
  document.getElementById('downloadCsvTemplateBtn')?.addEventListener('click', downloadCsvTemplate);
  document.getElementById('bulkCsvInput')?.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) {
      importCsvToBulkQueue(e.target.files[0]);
    }
    e.target.value = '';
  });

  // Importador Automático do Yupoo
  document.getElementById('yupooImportForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const urls = document.getElementById('yupooUrlsInput').value.trim();
    if (!urls) {
      showAdminToast('Cole pelo menos um link do Yupoo.');
      return;
    }

    const btn = document.getElementById('yupooImportBtn');
    const statusEl = document.getElementById('yupooImportStatus');
    btn.disabled = true;
    btn.textContent = 'Baixando fotos do Yupoo...';
    if (statusEl) {
      statusEl.style.color = 'var(--warning)';
      statusEl.textContent = 'Conectando ao Yupoo e baixando imagens para o servidor. Aguarde alguns segundos...';
    }

    try {
      const payload = {
        urls,
        category: document.getElementById('yupooCategory').value,
        price: document.getElementById('yupooPrice').value,
        promoPrice: document.getElementById('yupooPromo').value,
        stock: document.getElementById('yupooStock').value,
        sizes: document.getElementById('yupooSizes').value,
        maxAlbums: document.getElementById('yupooMaxAlbums').value,
        maxPhotosPerAlbum: document.getElementById('yupooMaxPhotos').value,
        defaultModel: document.getElementById('yupooDefaultModel')?.value || 'auto',
        customizable: true
      };

      const res = await apiFetch('/api/products/import-yupoo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (res.ok) {
        showAdminToast(data.message || 'Produtos importados do Yupoo!');
        if (statusEl) {
          statusEl.style.color = 'var(--green)';
          statusEl.textContent = `✓ ${data.message}${data.failedCount ? ` (${data.failedCount} álbum(ns) ignorado(s))` : ''}`;
        }
        document.getElementById('yupooUrlsInput').value = '';
        await loadProductsAndStock();
      } else {
        showAdminToast(data.error || 'Erro ao importar do Yupoo.');
        if (statusEl) {
          statusEl.style.color = 'var(--danger)';
          statusEl.textContent = data.error || 'Não foi possível importar os links informados.';
        }
      }
    } catch {
      showAdminToast('Erro de conexão durante a importação do Yupoo.');
      if (statusEl) {
        statusEl.style.color = 'var(--danger)';
        statusEl.textContent = 'Erro de conexão com o servidor.';
      }
    } finally {
      btn.disabled = false;
      btn.textContent = '🤖 Baixar Fotos e Importar do Yupoo';
    }
  });
});

// ============================================================================
// DUPLICAR PRODUTO E CADASTRO RÁPIDO EM MASSA (FOTOS & CSV)
// ============================================================================
function duplicateProduct(id) {
  const p = cachedProducts.find((item) => item.id === id);
  if (!p) return;

  document.getElementById('editProdId').value = '';
  document.getElementById('prodFormHeading').textContent = 'DUPLICAR PRODUTO (NOVO)';
  document.getElementById('pName').value = `${p.name} (Cópia)`;
  document.getElementById('pCategory').value = p.category;
  document.getElementById('pDescription').value = p.description || '';
  document.getElementById('pPrice').value = p.price;
  document.getElementById('pPromoPrice').value = p.promoPrice || '';
  document.getElementById('pStock').value = p.stock;
  document.getElementById('pAvailable').checked = true;
  document.getElementById('pCustomizable').checked = Boolean(p.customizable);

  document.querySelectorAll('#pSizesGroup input[type="checkbox"]').forEach((cb) => {
    cb.checked = Array.isArray(p.sizes) && p.sizes.includes(cb.value);
  });

  document.getElementById('saveProdSubmitBtn').textContent = 'Salvar Novo Produto';
  document.getElementById('cancelProdEditBtn').style.display = 'inline-flex';
  showAdminToast('Dados copiados! Troque o nome/foto e clique em Salvar.');
  document.getElementById('adminProductForm')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function formatNameFromFilename(filename) {
  const withoutExt = String(filename || '').replace(/\.[^/.]+$/, '');
  const cleaned = withoutExt.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Novo Produto';
  return cleaned
    .split(' ')
    .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : ''))
    .join(' ');
}

function addBulkPhotosToQueue(fileList) {
  if (!fileList || fileList.length === 0) return;

  const defaultCat = document.getElementById('bulkDefaultCategory')?.value || 'Camisas de futebol';
  const defaultPrice = parseFloat(document.getElementById('bulkDefaultPrice')?.value || '189.90') || 189.9;
  const defaultPromoVal = document.getElementById('bulkDefaultPromo')?.value;
  const defaultPromo = defaultPromoVal !== '' ? parseFloat(defaultPromoVal) : '';
  const defaultStock = Math.max(0, parseInt(document.getElementById('bulkDefaultStock')?.value || '10', 10) || 10);
  const defaultSizes = document.getElementById('bulkDefaultSizes')?.value || 'P, M, G, GG';

  const files = Array.from(fileList).slice(0, 50 - bulkQueue.length);
  files.forEach((file) => {
    bulkQueue.push({
      file,
      previewUrl: URL.createObjectURL(file),
      name: formatNameFromFilename(file.name),
      category: defaultCat,
      price: defaultPrice,
      promoPrice: defaultPromo,
      stock: defaultStock,
      sizes: defaultSizes,
      description: 'Tecido respirável de alta performance com acabamento oficial.',
      imageUrl: ''
    });
  });

  renderBulkQueue();
  showAdminToast(`${files.length} ${files.length === 1 ? 'foto adicionada' : 'fotos adicionadas'} à fila!`);
}

function renderBulkQueue() {
  const container = document.getElementById('bulkPreviewContainer');
  const tbody = document.getElementById('bulkPreviewBody');
  const countEl = document.getElementById('bulkPreviewCount');
  if (!container || !tbody) return;

  if (bulkQueue.length === 0) {
    container.style.display = 'none';
    tbody.innerHTML = '';
    return;
  }

  container.style.display = 'block';
  if (countEl) {
    countEl.textContent = `${bulkQueue.length} ${bulkQueue.length === 1 ? 'produto pronto' : 'produtos prontos'} para publicar`;
  }

  const catOptions = (selected) =>
    cachedCategories
      .map((c) => `<option value="${escHtml(c.name)}" ${c.name === selected ? 'selected' : ''}>${escHtml(c.name)}</option>`)
      .join('');

  tbody.innerHTML = bulkQueue
    .map(
      (item, idx) => `
      <tr>
        <td>
          ${
            item.previewUrl || item.imageUrl
              ? `<img src="${escHtml(item.previewUrl || item.imageUrl)}" class="prod-thumb" alt="Foto" />`
              : `<span style="font-size:0.74rem; color:var(--text-sub);">SVG Padrão</span>`
          }
        </td>
        <td>
          <input type="text" class="form-control" style="min-width:190px; padding:6px 8px;" value="${escHtml(item.name)}"
            onchange="bulkQueue[${idx}].name = this.value" />
        </td>
        <td>
          <select class="form-control" style="min-width:140px; padding:6px 8px;" onchange="bulkQueue[${idx}].category = this.value">
            ${catOptions(item.category)}
          </select>
        </td>
        <td>
          <input type="number" step="0.01" class="form-control" style="width:95px; padding:6px 8px;" value="${Number(item.price)}"
            onchange="bulkQueue[${idx}].price = parseFloat(this.value) || 0" />
        </td>
        <td>
          <input type="number" step="0.01" class="form-control" style="width:95px; padding:6px 8px;" value="${item.promoPrice !== '' && item.promoPrice !== null ? Number(item.promoPrice) : ''}"
            placeholder="-" onchange="bulkQueue[${idx}].promoPrice = this.value === '' ? '' : parseFloat(this.value)" />
        </td>
        <td>
          <input type="number" min="0" class="form-control" style="width:70px; padding:6px 8px;" value="${Number(item.stock)}"
            onchange="bulkQueue[${idx}].stock = parseInt(this.value, 10) || 0" />
        </td>
        <td>
          <button type="button" class="btn-danger-sm" onclick="removeBulkItem(${idx})">×</button>
        </td>
      </tr>
    `
    )
    .join('');
}

function removeBulkItem(index) {
  const removed = bulkQueue.splice(index, 1)[0];
  if (removed && removed.previewUrl && removed.previewUrl.startsWith('blob:')) {
    URL.revokeObjectURL(removed.previewUrl);
  }
  renderBulkQueue();
}

function clearBulkQueue() {
  bulkQueue.forEach((item) => {
    if (item.previewUrl && item.previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(item.previewUrl);
    }
  });
  bulkQueue = [];
  renderBulkQueue();
}

async function publishBulkQueue() {
  if (bulkQueue.length === 0) return;

  const btn = document.getElementById('publishBulkBtn');
  btn.disabled = true;
  btn.textContent = `Publicando ${bulkQueue.length} produtos...`;

  try {
    const formData = new FormData();
    let fileCounter = 0;
    const payloadItems = bulkQueue.map((item) => {
      let fileIndex = null;
      if (item.file) {
        formData.append('photos', item.file);
        fileIndex = fileCounter++;
      }
      return {
        name: item.name,
        category: item.category,
        price: item.price,
        promoPrice: item.promoPrice,
        stock: item.stock,
        sizes: item.sizes,
        description: item.description,
        available: true,
        customizable: true,
        fileIndex,
        imageUrl: item.imageUrl || ''
      };
    });

    formData.append('items', JSON.stringify(payloadItems));

    const res = await apiFetch('/api/products/bulk', {
      method: 'POST',
      body: formData
    });
    const data = await res.json();

    if (res.ok) {
      showAdminToast(data.message || 'Produtos publicados com sucesso!');
      clearBulkQueue();
      await loadProductsAndStock();
    } else {
      showAdminToast(data.error || 'Erro ao publicar lote de produtos.');
    }
  } catch {
    showAdminToast('Erro de comunicação ao publicar produtos em massa.');
  } finally {
    btn.disabled = false;
    btn.textContent = '🚀 Publicar Todos os Produtos';
  }
}

function downloadCsvTemplate() {
  const rows = [
    'nome;categoria;preco;preco_promocional;estoque;tamanhos;descricao;imagem_url',
    'Camisa Flamengo Home 2026;Camisas de futebol;189.90;149.90;15;P,M,G,GG;Tecido dry-fit oficial;',
    'Camisa Vasco Retrô 1998;Camisas retrô;219.90;169.90;10;P,M,G,GG;Edição histórica comemorativa;',
    'Regata NBA Celtics 2026;NBA;229.90;179.90;8;P,M,G,GG;Regata Swingman oficial;'
  ];
  const blob = new Blob(['\uFEFF' + rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'modelo-produtos-fanatics.csv';
  a.click();
  URL.revokeObjectURL(url);
}

function importCsvToBulkQueue(file) {
  const reader = new FileReader();
  reader.onload = (e) => {
    const text = String(e.target.result || '').replace(/^\uFEFF/, '');
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) {
      showAdminToast('A planilha CSV precisa ter cabeçalho e pelo menos 1 produto.');
      return;
    }

    const sep = lines[0].includes(';') ? ';' : ',';
    const defaultCat = document.getElementById('bulkDefaultCategory')?.value || 'Camisas de futebol';
    let added = 0;

    for (let i = 1; i < lines.length && bulkQueue.length < 100; i++) {
      const cols = lines[i].split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
      const name = cols[0];
      const price = parseFloat((cols[2] || '').replace(',', '.'));
      if (!name || isNaN(price) || price <= 0) continue;

      bulkQueue.push({
        file: null,
        previewUrl: '',
        name,
        category: cols[1] || defaultCat,
        price,
        promoPrice: cols[3] ? parseFloat(cols[3].replace(',', '.')) : '',
        stock: parseInt(cols[4], 10) || 10,
        sizes: cols[5] || 'P, M, G, GG',
        description: cols[6] || '',
        imageUrl: cols[7] || ''
      });
      added++;
    }

    renderBulkQueue();
    showAdminToast(`${added} ${added === 1 ? 'produto carregado' : 'produtos carregados'} da planilha! Revise e clique em Publicar.`);
  };
  reader.readAsText(file, 'UTF-8');
}


// ============================================================================
// EXCLUSÃO EM MASSA DE PRODUTOS SELECIONADOS
// ============================================================================
function getSelectedProductIds() {
  return Array.from(document.querySelectorAll('.product-select-cb:checked'))
    .map((cb) => parseInt(cb.value, 10))
    .filter((n) => !isNaN(n) && n > 0);
}

function updateBulkDeleteBar() {
  const selectedIds = getSelectedProductIds();
  const btn = document.getElementById('bulkDeleteProductsBtn');
  const moveWrap = document.getElementById('bulkMoveCategoryWrap');
  const priceBtn = document.getElementById('bulkPriceProductsBtn');
  const sizesBtn = document.getElementById('bulkSizesProductsBtn');
  const cleanBtn = document.getElementById('bulkCleanNamesBtn');
  const allCbs = document.querySelectorAll('.product-select-cb');
  const selectAllCb = document.getElementById('selectAllProductsCheckbox');

  if (btn) {
    if (selectedIds.length > 0) {
      btn.style.display = 'inline-flex';
      btn.textContent = `🗑️ Apagar Selecionados (${selectedIds.length})`;
    } else {
      btn.style.display = 'none';
    }
  }

  if (moveWrap) {
    moveWrap.style.display = selectedIds.length > 0 ? 'inline-flex' : 'none';
  }

  if (priceBtn) {
    priceBtn.style.display = selectedIds.length > 0 ? 'inline-flex' : 'none';
  }

  if (sizesBtn) {
    sizesBtn.style.display = selectedIds.length > 0 ? 'inline-flex' : 'none';
  }

  if (cleanBtn) {
    cleanBtn.style.display = selectedIds.length > 0 ? 'inline-flex' : 'none';
  }

  if (selectAllCb && allCbs.length > 0) {
    selectAllCb.checked = selectedIds.length === allCbs.length;
  }
}

function toggleAllProductSelection(checked) {
  document.querySelectorAll('.product-select-cb').forEach((cb) => {
    cb.checked = Boolean(checked);
  });
  updateBulkDeleteBar();
}

async function deleteSelectedProducts() {
  const ids = getSelectedProductIds();
  if (ids.length === 0) return;

  if (!confirm(`Tem certeza que deseja apagar permanentemente ${ids.length} ${ids.length === 1 ? 'produto selecionado' : 'produtos selecionados'}?`)) {
    return;
  }

  const btn = document.getElementById('bulkDeleteProductsBtn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Apagando...';
  }

  try {
    const res = await apiFetch('/api/products/bulk-delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids })
    });
    const data = await res.json();
    if (res.ok) {
      showAdminToast(data.message || 'Produtos apagados com sucesso!');
      await loadProductsAndStock();
    } else {
      showAdminToast(data.error || 'Erro ao apagar produtos selecionados.');
    }
  } catch {
    showAdminToast('Erro de conexão ao apagar produtos.');
  } finally {
    if (btn) btn.disabled = false;
    updateBulkDeleteBar();
  }
}

function renderAdminProductsTable() {
  const prodBody = document.getElementById('adminProductsBody');
  if (!prodBody) return;

  const term = (document.getElementById('adminProdSearchInput')?.value || '').trim().toLowerCase();
  const catFilter = document.getElementById('adminProdCategoryFilter')?.value || 'Todas';

  const filtered = cachedProducts.filter((p) => {
    const matchCat = catFilter === 'Todas' || p.category === catFilter;
    const matchSearch =
      !term ||
      p.name.toLowerCase().includes(term) ||
      p.category.toLowerCase().includes(term) ||
      (p.description && p.description.toLowerCase().includes(term));
    return matchCat && matchSearch;
  });

  if (filtered.length === 0) {
    prodBody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:24px; color:var(--text-sub);">Nenhum produto encontrado para o filtro atual.</td></tr>`;
  } else {
    prodBody.innerHTML = filtered
      .map((p) => {
        const hasPromo = p.promoPrice && p.promoPrice < p.price;
        return `
          <tr>
            <td style="text-align:center;">
              <input type="checkbox" class="product-select-cb" value="${Number(p.id)}"
                style="accent-color:var(--green); width:16px; height:16px; cursor:pointer;"
                onchange="updateBulkDeleteBar()" />
            </td>
            <td><img src="${escHtml(p.image)}" alt="${escHtml(p.name)}" class="prod-thumb" /></td>
            <td>
              <strong>${escHtml(p.name)}</strong><br/>
              <span style="font-size:0.75rem; color:var(--green);">${escHtml(p.category)}</span>
            </td>
            <td>
              ${hasPromo ? `<span style="text-decoration:line-through; color:var(--text-muted); font-size:0.76rem;">${formatBRL(p.price)}</span><br/>` : ''}
              <strong>${formatBRL(hasPromo ? p.promoPrice : p.price)}</strong>
            </td>
            <td>${Number(p.stock)} un.</td>
            <td>
              <span class="badge ${p.available && p.stock > 0 ? 'badge-green' : 'badge-danger'}">
                ${p.available && p.stock > 0 ? 'Ativo' : 'Esgotado'}
              </span>
            </td>
            <td>
              <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <button type="button" class="btn-secondary" style="padding:5px 10px; min-height:36px; font-size:0.78rem;" onclick="editProduct(${Number(p.id)})">Editar</button>
                <button type="button" class="btn-secondary" style="padding:5px 10px; min-height:36px; font-size:0.78rem;" onclick="duplicateProduct(${Number(p.id)})">Duplicar</button>
                <button type="button" class="btn-danger-sm" onclick="removeProduct(${Number(p.id)}, '${escHtml(p.name).replace(/'/g, "\\'")}')">Excluir</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  const selectAllCb = document.getElementById('selectAllProductsCheckbox');
  if (selectAllCb) selectAllCb.checked = false;
  updateBulkDeleteBar();
}

async function moveSelectedProductsCategory() {
  const ids = getSelectedProductIds();
  const category = document.getElementById('bulkMoveCategorySelect')?.value;
  if (ids.length === 0 || !category) return;

  const res = await apiFetch('/api/products/bulk-category', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids, category })
  });
  const data = await res.json();
  if (res.ok) {
    showAdminToast(data.message || 'Produtos movidos!');
    await loadProductsAndStock();
  } else {
    showAdminToast(data.error || 'Erro ao mover produtos.');
  }
}

async function updateSelectedProductsPrice() {
  const ids = getSelectedProductIds();
  if (ids.length === 0) return;

  const rawPrice = prompt(`Novo PREÇO normal (R$) para os ${ids.length} produtos selecionados (ex: 189.90):`);
  if (rawPrice === null) return;
  const parsedPrice = parseFloat(rawPrice.replace(',', '.'));
  if (isNaN(parsedPrice) || parsedPrice <= 0) {
    showAdminToast('Informe um preço válido maior que zero.');
    return;
  }

  const rawPromo = prompt('Novo PREÇO PROMOCIONAL (R$) (opcional — deixe em branco para remover promoção):', '');
  if (rawPromo === null) return;
  const trimmedPromo = rawPromo.trim();
  let parsedPromo = null;
  if (trimmedPromo !== '') {
    parsedPromo = parseFloat(trimmedPromo.replace(',', '.'));
    if (isNaN(parsedPromo) || parsedPromo < 0) {
      showAdminToast('Preço promocional inválido.');
      return;
    }
  }

  const res = await apiFetch('/api/products/bulk-price', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids, price: parsedPrice, promoPrice: parsedPromo })
  });
  const data = await res.json();
  if (res.ok) {
    showAdminToast(data.message || 'Preços atualizados com sucesso!');
    await loadProductsAndStock();
  } else {
    showAdminToast(data.error || 'Erro ao atualizar preços.');
  }
}

async function cleanSelectedProductsNames() {
  const ids = getSelectedProductIds();
  if (ids.length === 0) return;

  if (
    !confirm(
      `Limpar automaticamente o nome e a aba de ${ids.length} ${ids.length === 1 ? 'produto selecionado' : 'produtos selecionados'} (removendo textos de fornecedor/Yupoo)?`
    )
  ) {
    return;
  }

  const res = await apiFetch('/api/products/bulk-clean-names', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids })
  });
  const data = await res.json();
  if (res.ok) {
    showAdminToast(data.message || 'Nomes limpos com sucesso!');
    await loadProductsAndStock();
  } else {
    showAdminToast(data.error || 'Erro ao limpar nomes.');
  }
}

function applySizePreset(preset) {
  const kids = ['16', '18', '20', '22', '24', '26', '28'];
  const adult = ['P', 'M', 'G', 'GG'];
  const plus = ['P', 'M', 'G', 'GG', 'XG', '2XL', '3XL', '4XL'];
  const target = preset === 'kids' ? kids : preset === 'plus' ? plus : adult;
  document.querySelectorAll('#pSizesGroup input[type="checkbox"]').forEach((cb) => {
    cb.checked = target.includes(cb.value);
  });
}

function appendYupooSpecialSizes() {
  const input = document.getElementById('yupooSizes');
  if (!input) return;
  const current = input.value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const merged = [...new Set([...current, 'XG', '2XL', '3XL', '4XL'])];
  input.value = merged.join(', ');
}

async function updateSelectedProductsSizes() {
  const ids = getSelectedProductIds();
  if (ids.length === 0) return;

  const raw = prompt(
    `Informe os tamanhos para aplicar nos ${ids.length} produtos selecionados (separados por vírgula):`,
    'P, M, G, GG, XG, 2XL, 3XL, 4XL'
  );
  if (raw === null) return;
  const trimmed = raw.trim();
  if (!trimmed) {
    showAdminToast('Informe pelo menos um tamanho.');
    return;
  }

  const res = await apiFetch('/api/products/bulk-sizes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids, sizes: trimmed })
  });
  const data = await res.json();
  if (res.ok) {
    showAdminToast(data.message || 'Tamanhos atualizados com sucesso!');
    await loadProductsAndStock();
  } else {
    showAdminToast(data.error || 'Erro ao atualizar tamanhos.');
  }
}

async function toggleReviewApproval(id, approved) {
  const res = await apiFetch(`/api/admin/reviews/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ approved })
  });
  const data = await res.json();
  if (res.ok) {
    showAdminToast(data.message || 'Avaliação atualizada!');
    await loadSettingsAndBackups();
  } else {
    showAdminToast(data.error || 'Erro ao atualizar avaliação.');
  }
}

async function deleteReview(id) {
  if (!confirm('Deseja excluir esta avaliação permanentemente?')) return;
  const res = await apiFetch(`/api/admin/reviews/${id}`, { method: 'DELETE' });
  const data = await res.json();
  if (res.ok) {
    showAdminToast(data.message || 'Avaliação excluída!');
    await loadSettingsAndBackups();
  } else {
    showAdminToast(data.error || 'Erro ao excluir avaliação.');
  }
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('adminProdSearchInput')?.addEventListener('input', renderAdminProductsTable);
  document.getElementById('adminProdCategoryFilter')?.addEventListener('change', renderAdminProductsTable);
  document.getElementById('pCategory')?.addEventListener('change', (e) => {
    if (document.getElementById('editProdId')?.value) return;
    if (String(e.target.value || '').toLowerCase().includes('infantil')) {
      applySizePreset('kids');
    } else {
      applySizePreset('adult');
    }
  });
});