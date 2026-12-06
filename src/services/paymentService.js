/**
 * FANATICS IMPORTS — SERVIÇO DE PAGAMENTOS (MERCADO PAGO PIX/CARTÃO + MODO SANDBOX)
 * Desenvolvido por Maycon Silva
 */

const crypto = require('crypto');
const { dbGet, dbRun } = require('../config/db');
const { notifyPaymentApproved } = require('./whatsappService');

function isMercadoPagoConfigured() {
  return Boolean(process.env.MP_ACCESS_TOKEN && process.env.MP_ACCESS_TOKEN.trim().length > 10);
}

function generateDemoPixPayload(orderCode, amount) {
  const cleanCode = String(orderCode || 'FI0001').replace(/[^A-Z0-9]/gi, '');
  const formattedAmt = Number(amount || 0).toFixed(2);
  const hash = crypto.createHash('sha1').update(`${cleanCode}-${formattedAmt}`).digest('hex').slice(0, 12).toUpperCase();
  return `00020126580014br.gov.bcb.pix0136fanatics-imports-demo-${cleanCode}52040000530398654${String(
    formattedAmt.length
  ).padStart(2, '0')}${formattedAmt}5802BR5916FANATICS IMPORTS6014RIO DE JANEIRO62160512${hash}6304A1B2`;
}

function generateDemoQrSvgDataUri(payload) {
  // Gera matriz determinística visual de QR Code para modo de demonstração local
  const hash = crypto.createHash('sha256').update(payload).digest();
  const size = 21;
  const cell = 10;
  const pad = 20;
  const totalSize = size * cell + pad * 2;
  let rects = '';

  const isFinder = (r, c) =>
    (r < 7 && c < 7) || (r < 7 && c >= size - 7) || (r >= size - 7 && c < 7);

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      let dark = false;
      if (isFinder(r, c)) {
        const lr = r >= size - 7 ? r - (size - 7) : r;
        const lc = c >= size - 7 ? c - (size - 7) : c;
        dark =
          lr === 0 ||
          lr === 6 ||
          lc === 0 ||
          lc === 6 ||
          (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4);
      } else {
        const byte = hash[(r * size + c) % hash.length];
        dark = ((byte >> ((r + c) % 8)) & 1) === 1;
      }
      if (dark) {
        rects += `<rect x="${pad + c * cell}" y="${pad + r * cell}" width="${cell}" height="${cell}" fill="#0A0A0A"/>`;
      }
    }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${totalSize}" height="${totalSize}" viewBox="0 0 ${totalSize} ${totalSize}"><rect width="100%" height="100%" rx="12" fill="#FFFFFF"/>${rects}</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

async function createPaymentForOrder(order) {
  const existing = await dbGet(`SELECT * FROM payments WHERE order_id = ? ORDER BY id DESC LIMIT 1`, [order.id]);
  if (existing && (existing.status === 'pending' || existing.status === 'approved')) {
    return {
      id: existing.id,
      provider: existing.provider,
      externalId: existing.external_id,
      paymentMethod: existing.payment_method,
      status: existing.status,
      amount: Number(existing.amount),
      pixQrCode: existing.pix_qr_code,
      pixQrCodeBase64: existing.pix_qr_code_base64,
      ticketUrl: existing.ticket_url,
      isDemo: existing.provider === 'demo_sandbox'
    };
  }

  const isPix = order.paymentMethod === 'PIX' || order.payment_method === 'PIX';
  const orderCode = order.code;
  const amount = Number(order.total);
  const customerName = order.customer?.name || order.customer_name || 'Cliente Fanatics';
  const customerEmail = order.customer?.email || order.customer_email || 'cliente@fanaticsimports.com.br';
  const customerCpf = String(order.customer?.cpf || order.customer_cpf || '').replace(/\D/g, '');
  const webhookBase = (process.env.WEBHOOK_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');

  // MODO REAL MERCADO PAGO
  if (isMercadoPagoConfigured()) {
    const accessToken = process.env.MP_ACCESS_TOKEN.trim();
    const idempotencyKey = `${orderCode}-${Date.now()}`;

    if (isPix) {
      const nameParts = customerName.trim().split(/\s+/);
      const firstName = nameParts[0] || 'Cliente';
      const lastName = nameParts.slice(1).join(' ') || 'Fanatics';

      const mpRes = await fetch('https://api.mercadopago.com/v1/payments', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          'X-Idempotency-Key': idempotencyKey
        },
        body: JSON.stringify({
          transaction_amount: Number(amount.toFixed(2)),
          description: `Pedido ${orderCode} - Fanatics Imports`,
          payment_method_id: 'pix',
          external_reference: orderCode,
          notification_url: `${webhookBase}/api/payments/webhook`,
          payer: {
            email: customerEmail,
            first_name: firstName,
            last_name: lastName,
            identification: customerCpf.length === 11 ? { type: 'CPF', number: customerCpf } : undefined
          }
        })
      });

      const mpData = await mpRes.json();
      if (!mpRes.ok) {
        throw new Error(mpData?.message || 'Erro ao gerar cobrança PIX no Mercado Pago.');
      }

      const txData = mpData.point_of_interaction?.transaction_data || {};
      const externalId = String(mpData.id);
      const qrCode = txData.qr_code || '';
      const qrCodeBase64 = txData.qr_code_base64 ? `data:image/png;base64,${txData.qr_code_base64}` : '';
      const ticketUrl = txData.ticket_url || '';

      const inserted = await dbRun(
        `INSERT INTO payments (order_id, order_code, provider, external_id, payment_method, status, status_detail, amount, pix_qr_code, pix_qr_code_base64, ticket_url, raw_payload)
         VALUES (?, ?, 'mercadopago', ?, 'PIX', ?, ?, ?, ?, ?, ?, ?)`,
        [
          order.id,
          orderCode,
          externalId,
          mpData.status || 'pending',
          mpData.status_detail || 'pending_waiting_transfer',
          amount,
          qrCode,
          qrCodeBase64,
          ticketUrl,
          JSON.stringify(mpData)
        ]
      );

      await dbRun(`UPDATE orders SET mp_payment_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [
        externalId,
        order.id
      ]);

      return {
        id: inserted.id,
        provider: 'mercadopago',
        externalId,
        paymentMethod: 'PIX',
        status: mpData.status || 'pending',
        amount,
        pixQrCode: qrCode,
        pixQrCodeBase64: qrCodeBase64,
        ticketUrl,
        isDemo: false
      };
    } else {
      // Cartão via Checkout Pro (Preference)
      const prefRes = await fetch('https://api.mercadopago.com/checkout/preferences', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          external_reference: orderCode,
          notification_url: `${webhookBase}/api/payments/webhook`,
          items: [
            {
              title: `Pedido ${orderCode} - Fanatics Imports`,
              quantity: 1,
              currency_id: 'BRL',
              unit_price: Number(amount.toFixed(2))
            }
          ],
          payer: {
            name: customerName,
            email: customerEmail
          },
          back_urls: {
            success: `${webhookBase}/rastreio.html?code=${encodeURIComponent(orderCode)}`,
            failure: `${webhookBase}/rastreio.html?code=${encodeURIComponent(orderCode)}`,
            pending: `${webhookBase}/rastreio.html?code=${encodeURIComponent(orderCode)}`
          },
          auto_return: 'approved'
        })
      });

      const prefData = await prefRes.json();
      if (!prefRes.ok) {
        throw new Error(prefData?.message || 'Erro ao criar link de pagamento com Cartão no Mercado Pago.');
      }

      const externalId = String(prefData.id);
      const ticketUrl = prefData.init_point || prefData.sandbox_init_point || '';

      const inserted = await dbRun(
        `INSERT INTO payments (order_id, order_code, provider, external_id, payment_method, status, status_detail, amount, ticket_url, raw_payload)
         VALUES (?, ?, 'mercadopago', ?, ?, 'pending', 'checkout_pro_created', ?, ?, ?)`,
        [order.id, orderCode, externalId, order.paymentMethod || order.payment_method, amount, ticketUrl, JSON.stringify(prefData)]
      );

      await dbRun(`UPDATE orders SET mp_payment_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [
        externalId,
        order.id
      ]);

      return {
        id: inserted.id,
        provider: 'mercadopago',
        externalId,
        paymentMethod: order.paymentMethod || order.payment_method,
        status: 'pending',
        amount,
        pixQrCode: null,
        pixQrCodeBase64: null,
        ticketUrl,
        isDemo: false
      };
    }
  }

  // MODO DEMONSTRAÇÃO / SANDBOX LOCAL (quando MP_ACCESS_TOKEN ainda não foi preenchido)
  const externalId = `DEMO-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`;
  const pixCode = isPix ? generateDemoPixPayload(orderCode, amount) : null;
  const pixQr = isPix ? generateDemoQrSvgDataUri(pixCode) : null;

  const inserted = await dbRun(
    `INSERT INTO payments (order_id, order_code, provider, external_id, payment_method, status, status_detail, amount, pix_qr_code, pix_qr_code_base64, ticket_url)
     VALUES (?, ?, 'demo_sandbox', ?, ?, 'pending', 'awaiting_demo_confirmation', ?, ?, ?, ?)`,
    [
      order.id,
      orderCode,
      externalId,
      order.paymentMethod || order.payment_method,
      amount,
      pixCode,
      pixQr,
      null
    ]
  );

  await dbRun(`UPDATE orders SET mp_payment_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [
    externalId,
    order.id
  ]);

  return {
    id: inserted.id,
    provider: 'demo_sandbox',
    externalId,
    paymentMethod: order.paymentMethod || order.payment_method,
    status: 'pending',
    amount,
    pixQrCode: pixCode,
    pixQrCodeBase64: pixQr,
    ticketUrl: null,
    isDemo: true
  };
}

async function applyPaymentStatusUpdate(orderCode, mpStatus, statusDetail = '', externalId = null) {
  const order = await dbGet(`SELECT * FROM orders WHERE UPPER(code) = ?`, [String(orderCode).toUpperCase()]);
  if (!order) return null;

  let paymentStatusPt = 'Aguardando pagamento';
  let nextOrderStatus = order.order_status;

  if (mpStatus === 'approved') {
    paymentStatusPt = 'Pagamento aprovado';
    if (order.order_status === 'Pedido recebido' || order.order_status === 'Aguardando pagamento') {
      nextOrderStatus = 'Pagamento aprovado';
    }
  } else if (mpStatus === 'rejected' || mpStatus === 'cancelled') {
    paymentStatusPt = 'Recusado';
  } else if (mpStatus === 'refunded' || mpStatus === 'charged_back') {
    paymentStatusPt = 'Estornado';
  }

  const wasAlreadyApproved = order.payment_status === 'Pagamento aprovado';

  await dbRun(
    `UPDATE payments SET status = ?, status_detail = ?, external_id = COALESCE(?, external_id), updated_at = CURRENT_TIMESTAMP WHERE order_id = ?`,
    [mpStatus, statusDetail, externalId, order.id]
  );

  await dbRun(
    `UPDATE orders SET payment_status = ?, order_status = ?, mp_payment_id = COALESCE(?, mp_payment_id), updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    [paymentStatusPt, nextOrderStatus, externalId, order.id]
  );

  const updatedOrder = await dbGet(`SELECT * FROM orders WHERE id = ?`, [order.id]);

  if (mpStatus === 'approved' && !wasAlreadyApproved) {
    notifyPaymentApproved(updatedOrder).catch((err) => console.error('[WHATSAPP APPROVE ERRO]:', err.message));
  }

  return updatedOrder;
}

async function processMercadoPagoWebhook(mpPaymentId) {
  if (!isMercadoPagoConfigured() || !mpPaymentId) {
    return { ignored: true };
  }

  const mpRes = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(mpPaymentId)}`, {
    headers: {
      Authorization: `Bearer ${process.env.MP_ACCESS_TOKEN.trim()}`
    }
  });

  if (!mpRes.ok) {
    throw new Error(`Falha ao consultar pagamento ${mpPaymentId} no Mercado Pago.`);
  }

  const mpData = await mpRes.json();
  const orderCode = mpData.external_reference;
  if (!orderCode) {
    return { ignored: true, reason: 'external_reference ausente' };
  }

  const updated = await applyPaymentStatusUpdate(
    orderCode,
    mpData.status,
    mpData.status_detail || '',
    String(mpData.id)
  );

  return { ok: true, orderCode, status: mpData.status, updated: Boolean(updated) };
}

module.exports = {
  isMercadoPagoConfigured,
  createPaymentForOrder,
  applyPaymentStatusUpdate,
  processMercadoPagoWebhook
};
