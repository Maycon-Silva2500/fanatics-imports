/**
 * FANATICS IMPORTS — SERVIÇO DE NOTIFICAÇÕES WHATSAPP BUSINESS CLOUD API + LOG LOCAL
 * Desenvolvido por Maycon Silva
 */

const { dbAll, dbRun } = require('../config/db');

function formatBRL(val) {
  return Number(val || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function normalizePhoneBR(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (!digits.startsWith('55') && (digits.length === 10 || digits.length === 11)) {
    digits = `55${digits}`;
  }
  return digits;
}

async function getWhatsAppConfig() {
  const rows = await dbAll(`SELECT key, value FROM settings`);
  const map = {};
  rows.forEach((r) => {
    map[r.key] = r.value;
  });

  return {
    storeName: map.store_name || process.env.STORE_NAME || 'Fanatics Imports',
    enabled: map.whatsapp_enabled === 'true' || process.env.WHATSAPP_ENABLED === 'true',
    token: map.whatsapp_api_token || process.env.WHATSAPP_API_TOKEN || '',
    phoneNumberId: map.whatsapp_phone_number_id || process.env.WHATSAPP_PHONE_NUMBER_ID || '',
    destinationNumber: normalizePhoneBR(
      map.whatsapp_destination_number || process.env.WHATSAPP_DESTINATION_NUMBER || ''
    )
  };
}

async function sendWhatsAppMessage({ to, message, orderId = null, orderCode = null }) {
  const cfg = await getWhatsAppConfig();
  const targetPhone = normalizePhoneBR(to || cfg.destinationNumber);

  if (!targetPhone) {
    return { ok: false, mode: 'skipped', reason: 'Número de destino não configurado.' };
  }

  let mode = 'local_log';
  let status = 'logged';
  let providerMessageId = null;
  let errorDetails = null;

  if (cfg.enabled && cfg.token && cfg.phoneNumberId) {
    mode = 'cloud_api';
    try {
      const endpoint = `https://graph.facebook.com/v20.0/${encodeURIComponent(cfg.phoneNumberId)}/messages`;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: targetPhone,
          type: 'text',
          text: {
            preview_url: false,
            body: message
          }
        })
      });

      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        status = 'sent';
        providerMessageId = data?.messages?.[0]?.id || null;
      } else {
        status = 'error';
        errorDetails = data?.error?.message || `HTTP ${response.status}`;
      }
    } catch (err) {
      status = 'error';
      errorDetails = err.message || 'Falha de rede ao enviar mensagem.';
    }
  }

  try {
    await dbRun(
      `INSERT INTO whatsapp_logs (order_id, order_code, destination_phone, message_body, mode, status, provider_message_id, error_details)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [orderId, orderCode, targetPhone, message, mode, status, providerMessageId, errorDetails]
    );
  } catch (dbErr) {
    console.error('[WHATSAPP LOG ERRO]:', dbErr.message);
  }

  if (mode === 'local_log') {
    console.log(`[WHATSAPP LOCAL LOG] Para ${targetPhone} (${orderCode || 'SISTEMA'}):\n${message}\n`);
  }

  return {
    ok: status === 'sent' || status === 'logged',
    mode,
    status,
    providerMessageId,
    errorDetails
  };
}

async function notifyNewOrder(order) {
  const cfg = await getWhatsAppConfig();
  const itemsText = (order.items || [])
    .map(
      (i) =>
        `• ${i.quantity}x ${i.name} (Tam: ${i.size})${
          i.customized ? ` [Pers: ${i.customName || '-'} #${i.customNumber || '-'}]` : ''
        } - ${formatBRL(i.totalPrice)}`
    )
    .join('\n');

  const storeMsg = [
    `🛒 *NOVO PEDIDO — ${cfg.storeName.toUpperCase()}*`,
    `📦 Código: *${order.code}*`,
    `👤 Cliente: ${order.customer.name}`,
    `📱 WhatsApp: ${order.customer.phone}`,
    `📍 Entrega: ${order.address.street}, ${order.address.number} - ${order.address.neighborhood}, ${order.address.city}/${order.address.state}`,
    `🚚 Envio: ${order.shippingMethod || 'PAC'} (${Number(order.shippingCost || 0) === 0 ? 'Grátis' : formatBRL(order.shippingCost)})`,
    `💳 Pagamento: ${order.paymentMethod}`,
    order.couponCode ? `🎟️ Cupom: ${order.couponCode} (-${formatBRL(order.discountAmount)})` : null,
    ``,
    `*Itens do pedido:*`,
    itemsText,
    ``,
    `💰 *Total: ${formatBRL(order.total)}*`
  ]
    .filter((line) => line !== null)
    .join('\n');

  await sendWhatsAppMessage({
    to: cfg.destinationNumber,
    message: storeMsg,
    orderId: order.id,
    orderCode: order.code
  });
}

async function notifyPaymentApproved(order) {
  const cfg = await getWhatsAppConfig();
  const msg = [
    `✅ *PAGAMENTO APROVADO — ${cfg.storeName.toUpperCase()}*`,
    `📦 Pedido: *${order.code}*`,
    `👤 Cliente: ${order.customer_name || order.customer?.name || ''}`,
    `💰 Valor: *${formatBRL(order.total)}*`,
    `Status atualizado para *Pagamento aprovado*. Já pode iniciar a preparação!`
  ].join('\n');

  await sendWhatsAppMessage({
    to: cfg.destinationNumber,
    message: msg,
    orderId: order.id,
    orderCode: order.code
  });

  if (order.customer_phone || order.customer?.phone) {
    const clientMsg = [
      `⚽ *${cfg.storeName}* — Pagamento Confirmado!`,
      `Olá ${order.customer_name || order.customer?.name || ''}, recebemos o pagamento do seu pedido *${order.code}* (${formatBRL(order.total)}).`,
      `Em breve iniciaremos a preparação do seu manto!`
    ].join('\n');

    await sendWhatsAppMessage({
      to: order.customer_phone || order.customer?.phone,
      message: clientMsg,
      orderId: order.id,
      orderCode: order.code
    });
  }
}

async function notifyOrderStatusChanged(order) {
  const cfg = await getWhatsAppConfig();
  const customerPhone = order.customer_phone || order.customer?.phone;
  if (!customerPhone) return;

  const lines = [
    `⚽ *${cfg.storeName} — Atualização do Pedido ${order.code}*`,
    `Olá ${order.customer_name || ''}!`,
    `O status do seu pedido foi atualizado para: *${order.order_status}*.`
  ];

  if (order.tracking_code) {
    lines.push(`📦 Código de Rastreio: *${order.tracking_code}*`);
  }

  lines.push(`Acompanhe a qualquer momento na aba "Rastrear Pedido" do nosso site.`);

  await sendWhatsAppMessage({
    to: customerPhone,
    message: lines.join('\n'),
    orderId: order.id,
    orderCode: order.code
  });
}

module.exports = {
  getWhatsAppConfig,
  sendWhatsAppMessage,
  notifyNewOrder,
  notifyPaymentApproved,
  notifyOrderStatusChanged
};
