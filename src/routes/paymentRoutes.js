/**
 * FANATICS IMPORTS — ROTAS DE PAGAMENTO (PIX, CARTÃO, WEBHOOK MERCADO PAGO)
 * Desenvolvido por Maycon Silva
 */

const express = require('express');
const { dbGet } = require('../config/db');
const {
  isMercadoPagoConfigured,
  applyPaymentStatusUpdate,
  processMercadoPagoWebhook
} = require('../services/paymentService');

const router = express.Router();

function normalizeOrderCode(code) {
  let clean = String(code || '').trim().toUpperCase();
  if (clean && !clean.startsWith('#')) {
    clean = `#${clean}`;
  }
  return clean;
}

// GET /api/payments/status/:orderCode — Polling de status do pagamento no checkout
router.get('/payments/status/:orderCode', async (req, res) => {
  try {
    const code = normalizeOrderCode(req.params.orderCode);
    const order = await dbGet(
      `SELECT id, code, payment_method, payment_status, order_status, total FROM orders WHERE UPPER(code) = ?`,
      [code]
    );
    if (!order) {
      return res.status(404).json({ error: 'Pedido não encontrado.' });
    }

    const payment = await dbGet(
      `SELECT provider, status, status_detail, external_id FROM payments WHERE order_id = ? ORDER BY id DESC LIMIT 1`,
      [order.id]
    );

    return res.json({
      orderCode: order.code,
      paymentMethod: order.payment_method,
      paymentStatus: order.payment_status,
      orderStatus: order.order_status,
      provider: payment?.provider || 'demo_sandbox',
      providerStatus: payment?.status || 'pending',
      isDemo: (payment?.provider || 'demo_sandbox') === 'demo_sandbox'
    });
  } catch (err) {
    console.error('[ERRO GET /api/payments/status]:', err);
    return res.status(500).json({ error: 'Erro ao consultar status do pagamento.' });
  }
});

// POST /api/payments/simulate-approve — Confirma pagamento exclusivamente em modo demonstração local
router.post('/payments/simulate-approve', async (req, res) => {
  try {
    if (isMercadoPagoConfigured()) {
      return res.status(403).json({
        error: 'Simulação desabilitada porque o Mercado Pago real está configurado.'
      });
    }

    const code = normalizeOrderCode(req.body.orderCode);
    if (!code) {
      return res.status(400).json({ error: 'Informe o código do pedido.' });
    }

    const payment = await dbGet(
      `SELECT * FROM payments WHERE UPPER(order_code) = ? ORDER BY id DESC LIMIT 1`,
      [code]
    );

    if (!payment || payment.provider !== 'demo_sandbox') {
      return res.status(400).json({ error: 'Este pedido não está em modo de demonstração.' });
    }

    const updated = await applyPaymentStatusUpdate(code, 'approved', 'demo_approved', payment.external_id);
    if (!updated) {
      return res.status(404).json({ error: 'Pedido não encontrado.' });
    }

    return res.json({
      message: 'Pagamento de demonstração aprovado com sucesso!',
      orderCode: updated.code,
      paymentStatus: updated.payment_status,
      orderStatus: updated.order_status
    });
  } catch (err) {
    console.error('[ERRO POST /api/payments/simulate-approve]:', err);
    return res.status(500).json({ error: 'Erro ao simular aprovação do pagamento.' });
  }
});

// POST /api/payments/webhook — Notificação automática do Mercado Pago
router.post('/payments/webhook', async (req, res) => {
  try {
    const topic = req.body?.type || req.body?.topic || req.query?.type || req.query?.topic;
    const mpPaymentId = req.body?.data?.id || req.query?.['data.id'] || req.query?.id;

    if (topic === 'payment' && mpPaymentId) {
      await processMercadoPagoWebhook(mpPaymentId);
    }

    return res.status(200).json({ received: true });
  } catch (err) {
    console.error('[ERRO WEBHOOK MERCADO PAGO]:', err.message);
    return res.status(200).json({ received: true, warning: err.message });
  }
});

module.exports = router;
