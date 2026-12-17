/**
 * FANATICS IMPORTS — API REST DE PEDIDOS, CUPONS, FRETE E RASTREAMENTO SEGURO
 * Desenvolvido por Maycon Silva
 */

const express = require('express');
const { dbRun, dbGet, dbAll, runInTransaction } = require('../config/db');
const { createPaymentForOrder } = require('../services/paymentService');
const { notifyNewOrder } = require('../services/whatsappService');

const router = express.Router();

const ALLOWED_PAYMENT_METHODS = ['PIX', 'Cartão de Crédito', 'Cartão de Débito'];

function normalizePhone(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (digits.startsWith('55') && digits.length > 11) {
    digits = digits.slice(2);
  }
  return digits;
}

function normalizeOrderCode(code) {
  let clean = String(code || '').trim().toUpperCase();
  if (clean && !clean.startsWith('#')) {
    clean = `#${clean}`;
  }
  return clean;
}

function isValidCPF(cpf) {
  const digits = String(cpf || '').replace(/\D/g, '');
  if (digits.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(digits)) return false;

  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += parseInt(digits.charAt(i), 10) * (10 - i);
  }
  let remainder = (sum * 10) % 11;
  if (remainder === 10 || remainder === 11) remainder = 0;
  if (remainder !== parseInt(digits.charAt(9), 10)) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += parseInt(digits.charAt(i), 10) * (11 - i);
  }
  remainder = (sum * 10) % 11;
  if (remainder === 10 || remainder === 11) remainder = 0;
  return remainder === parseInt(digits.charAt(10), 10);
}

function maskCustomerName(fullName) {
  const parts = String(fullName || '').trim().split(/\s+/);
  if (parts.length <= 1) return parts[0] || 'Cliente';
  const first = parts[0];
  const lastInitial = parts[parts.length - 1].charAt(0).toUpperCase();
  return `${first} ${lastInitial}.`;
}

async function getShippingConfig() {
  const rows = await dbAll(
    `SELECT key, value FROM settings WHERE key IN (
      'free_shipping_threshold', 'shipping_pac_cost', 'shipping_sedex_cost',
      'store_name', 'store_instagram', 'whatsapp_destination_number',
      'top_announcement', 'featured_coupon_code', 'featured_banner_text',
      'custom_name_number_price', 'custom_patch_price',
      'combo_2_discount_pct', 'combo_3_discount_pct'
    )`
  );
  const map = {};
  rows.forEach((r) => {
    map[r.key] = r.value;
  });
  return {
    storeName: map.store_name || process.env.STORE_NAME || 'Fanatics Imports',
    storeInstagram: map.store_instagram || process.env.STORE_INSTAGRAM || '@Fanatics.imports_ofc',
    whatsappNumber: String(map.whatsapp_destination_number || process.env.WHATSAPP_DESTINATION_NUMBER || '').replace(/\D/g, ''),
    freeShippingThreshold: Number(map.free_shipping_threshold || 299.9),
    pacCost: Number(map.shipping_pac_cost || 19.9),
    sedexCost: Number(map.shipping_sedex_cost || 34.9),
    topAnnouncement:
      map.top_announcement ||
      'ENVIO PARA TODO O BRASIL • PERSONALIZAÇÃO COM NOME E NÚMERO • INSTAGRAM: @FANATICS.IMPORTS_OFC',
    featuredCouponCode: map.featured_coupon_code || 'FANATICS10',
    featuredBannerText: map.featured_banner_text || 'GANHE 10% OFF NA SUA PRIMEIRA COMPRA COM O CUPOM',
    customNameNumberPrice: Math.max(0, Number(map.custom_name_number_price || 0)),
    customPatchPrice: Math.max(0, Number(map.custom_patch_price ?? 15)),
    combo2DiscountPct: Math.min(50, Math.max(0, Number(map.combo_2_discount_pct ?? 5))),
    combo3DiscountPct: Math.min(50, Math.max(0, Number(map.combo_3_discount_pct ?? 10)))
  };
}

function calculateShippingCost(shippingMethod, subtotal, cfg) {
  const method = String(shippingMethod || 'PAC').toUpperCase();
  if (method === 'RETIRADA') {
    return { method: 'Retirada / Combinar no WhatsApp', cost: 0 };
  }
  if (method === 'SEDEX') {
    return { method: 'SEDEX Expresso (2 a 4 dias úteis)', cost: cfg.sedexCost };
  }
  if (subtotal >= cfg.freeShippingThreshold) {
    return { method: 'Frete Grátis (Envio Nacional)', cost: 0 };
  }
  return { method: 'PAC Econômico (5 a 9 dias úteis)', cost: cfg.pacCost };
}

async function evaluateCoupon(rawCode, subtotal) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return null;

  const coupon = await dbGet(`SELECT * FROM coupons WHERE UPPER(code) = ?`, [code]);
  if (!coupon || !coupon.active) {
    throw new Error('Cupom inválido ou inativo.');
  }
  if (coupon.expires_at && new Date(coupon.expires_at) < new Date()) {
    throw new Error('Este cupom já expirou.');
  }
  if (coupon.max_uses > 0 && coupon.used_count >= coupon.max_uses) {
    throw new Error('Este cupom atingiu o limite máximo de usos.');
  }
  if (subtotal < Number(coupon.min_order_value || 0)) {
    throw new Error(
      `Este cupom exige pedido mínimo de R$ ${Number(coupon.min_order_value).toFixed(2).replace('.', ',')}.`
    );
  }

  let discount = 0;
  if (coupon.discount_type === 'percent') {
    discount = Number(((subtotal * Number(coupon.discount_value)) / 100).toFixed(2));
  } else {
    discount = Number(Math.min(subtotal, Number(coupon.discount_value)).toFixed(2));
  }

  return {
    id: coupon.id,
    code: coupon.code,
    discountType: coupon.discount_type,
    discountValue: Number(coupon.discount_value),
    discountAmount: discount
  };
}

// GET /api/store-info — Configurações públicas da loja (frete, nome, Instagram, WhatsApp)
router.get('/store-info', async (req, res) => {
  try {
    const cfg = await getShippingConfig();
    res.json(cfg);
  } catch (err) {
    res.status(500).json({ error: 'Erro ao carregar informações da loja.' });
  }
});

// POST /api/coupons/validate — Valida cupom de desconto no checkout
router.post('/coupons/validate', async (req, res) => {
  try {
    const { code, subtotal } = req.body;
    const numericSubtotal = Number(subtotal || 0);
    if (!code || numericSubtotal <= 0) {
      return res.status(400).json({ error: 'Informe um código de cupom válido.' });
    }
    const result = await evaluateCoupon(code, numericSubtotal);
    return res.json({
      valid: true,
      ...result
    });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Cupom inválido.' });
  }
});

// POST /api/orders — Cria pedido com validação real de CPF, preço, estoque, frete, cupom e pagamento
router.post('/orders', async (req, res) => {
  try {
    const { customer, address, paymentMethod, shippingMethod, couponCode, items } = req.body;

    if (!customer || !customer.name || customer.name.trim().length < 3) {
      return res.status(400).json({ error: 'Informe seu nome completo.' });
    }

    const phoneNormalized = normalizePhone(customer.phone);
    if (phoneNormalized.length < 10 || phoneNormalized.length > 11) {
      return res.status(400).json({ error: 'Informe um telefone/WhatsApp válido com DDD (10 ou 11 dígitos).' });
    }

    const cpfDigits = String(customer.cpf || '').replace(/\D/g, '');
    if (!isValidCPF(cpfDigits)) {
      return res.status(400).json({ error: 'Informe um CPF válido (os dígitos verificadores não conferem).' });
    }

    if (
      !address ||
      !address.zip ||
      !address.street ||
      !address.number ||
      !address.neighborhood ||
      !address.city ||
      !address.state
    ) {
      return res.status(400).json({ error: 'Preencha todos os campos obrigatórios do endereço de entrega.' });
    }

    if (!ALLOWED_PAYMENT_METHODS.includes(paymentMethod)) {
      return res.status(400).json({ error: 'Forma de pagamento inválida.' });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Seu carrinho está vazio.' });
    }

    const shippingCfg = await getShippingConfig();

    const createdOrder = await runInTransaction(async () => {
      let calculatedSubtotal = 0;
      const validatedItems = [];
      const requestedStockByProduct = new Map();

      for (const rawItem of items) {
        const productId = parseInt(rawItem.id, 10);
        const qty = parseInt(rawItem.quantity, 10);

        if (!productId || isNaN(qty) || qty <= 0) {
          throw new Error('Item inválido no carrinho.');
        }

        const product = await dbGet(`SELECT * FROM products WHERE id = ?`, [productId]);
        if (!product) {
          throw new Error(`O produto "${rawItem.name || productId}" não está mais disponível no catálogo.`);
        }

        if (!product.available || product.stock <= 0) {
          throw new Error(`O produto "${product.name}" está esgotado no momento.`);
        }

        const accumulatedQty = (requestedStockByProduct.get(productId) || 0) + qty;
        if (accumulatedQty > product.stock) {
          throw new Error(
            `Estoque insuficiente para "${product.name}". Disponível: ${product.stock} ${
              product.stock === 1 ? 'unidade' : 'unidades'
            }.`
          );
        }
        requestedStockByProduct.set(productId, accumulatedQty);

        const size = String(rawItem.size || '').trim();
        if (!size) {
          throw new Error(`Selecione um tamanho para "${product.name}".`);
        }

        const hasPromo =
          product.promo_price !== null &&
          Number(product.promo_price) > 0 &&
          Number(product.promo_price) < Number(product.price);
        const basePrice = hasPromo ? Number(product.promo_price) : Number(product.price);

        const allowCustom = Boolean(product.customizable);
        const customName = allowCustom ? String(rawItem.customName || '').trim().toUpperCase().slice(0, 20) : '';
        const customNumber = allowCustom ? String(rawItem.customNumber || '').trim().slice(0, 3) : '';
        const customPatch = allowCustom ? String(rawItem.customPatch || '').trim().slice(0, 30) : '';
        const hasNameOrNumber = allowCustom && (customName !== '' || customNumber !== '');
        const hasPatch = allowCustom && customPatch !== '' && customPatch !== 'Nenhum';
        const isCustomized = hasNameOrNumber || hasPatch ? 1 : 0;

        const extraCustom = hasNameOrNumber ? Number(shippingCfg.customNameNumberPrice || 0) : 0;
        const extraPatch = hasPatch ? Number(shippingCfg.customPatchPrice || 0) : 0;
        const unitPrice = Number((basePrice + extraCustom + extraPatch).toFixed(2));
        const itemTotal = Number((unitPrice * qty).toFixed(2));
        calculatedSubtotal = Number((calculatedSubtotal + itemTotal).toFixed(2));

        const combinedCustomName = [customName, hasPatch ? `[Patch: ${customPatch}]` : ''].filter(Boolean).join(' ');

        validatedItems.push({
          product_id: product.id,
          product_name: product.name,
          category: product.category,
          size,
          customized: isCustomized,
          custom_name: combinedCustomName,
          custom_number: customNumber,
          quantity: qty,
          unit_price: unitPrice,
          total_price: itemTotal
        });
      }

      // Desconto Progressivo de Combo (Leve 2+ ou 3+ peças)
      const totalUnitsCount = validatedItems.reduce((sum, it) => sum + it.quantity, 0);
      let comboDiscountPct = 0;
      if (totalUnitsCount >= 3 && shippingCfg.combo3DiscountPct > 0) {
        comboDiscountPct = shippingCfg.combo3DiscountPct;
      } else if (totalUnitsCount >= 2 && shippingCfg.combo2DiscountPct > 0) {
        comboDiscountPct = shippingCfg.combo2DiscountPct;
      }
      const comboDiscountAmount =
        comboDiscountPct > 0 ? Number(((calculatedSubtotal * comboDiscountPct) / 100).toFixed(2)) : 0;

      // Valida cupom (se informado)
      let appliedCoupon = null;
      if (couponCode && String(couponCode).trim() !== '') {
        appliedCoupon = await evaluateCoupon(couponCode, Math.max(0, calculatedSubtotal - comboDiscountAmount));
        await dbRun(`UPDATE coupons SET used_count = used_count + 1 WHERE id = ?`, [appliedCoupon.id]);
      }

      const couponDiscountAmount = appliedCoupon ? appliedCoupon.discountAmount : 0;
      const discountAmount = Number((comboDiscountAmount + couponDiscountAmount).toFixed(2));
      const shippingInfo = calculateShippingCost(shippingMethod, calculatedSubtotal - discountAmount, shippingCfg);
      const calculatedTotal = Number(Math.max(1, calculatedSubtotal - discountAmount + shippingInfo.cost).toFixed(2));

      // Cadastra ou atualiza cliente
      let customerId = null;
      const existingCustomer = await dbGet(`SELECT id FROM customers WHERE phone_normalized = ?`, [phoneNormalized]);
      if (existingCustomer) {
        customerId = existingCustomer.id;
        await dbRun(
          `UPDATE customers SET name = ?, phone = ?, email = ?, cpf = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [customer.name.trim(), customer.phone.trim(), (customer.email || '').trim(), cpfDigits, customerId]
        );
      } else {
        const custInsert = await dbRun(
          `INSERT INTO customers (name, phone, phone_normalized, email, cpf) VALUES (?, ?, ?, ?, ?)`,
          [customer.name.trim(), customer.phone.trim(), phoneNormalized, (customer.email || '').trim(), cpfDigits]
        );
        customerId = custInsert.id;
      }

      // Gera código único sequencial (#FI-0001, #FI-0002...)
      const lastOrder = await dbGet(`SELECT MAX(id) as maxId FROM orders`);
      const nextSeq = (lastOrder && lastOrder.maxId ? lastOrder.maxId : 0) + 1;
      const orderCode = `#FI-${String(nextSeq).padStart(4, '0')}`;

      const orderInsert = await dbRun(
        `INSERT INTO orders (
          code, customer_id, customer_name, customer_phone, phone_normalized, customer_email, customer_cpf,
          address_zip, address_street, address_number, address_complement, address_neighborhood, address_city, address_state,
          payment_method, payment_status, order_status, subtotal, shipping_method, shipping_cost, coupon_code, discount_amount, total
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Aguardando pagamento', 'Pedido recebido', ?, ?, ?, ?, ?, ?)`,
        [
          orderCode,
          customerId,
          customer.name.trim(),
          customer.phone.trim(),
          phoneNormalized,
          (customer.email || '').trim(),
          cpfDigits,
          address.zip.trim(),
          address.street.trim(),
          address.number.trim(),
          (address.complement || '').trim(),
          address.neighborhood.trim(),
          address.city.trim(),
          address.state.trim().toUpperCase(),
          paymentMethod,
          calculatedSubtotal,
          shippingInfo.method,
          shippingInfo.cost,
          appliedCoupon ? appliedCoupon.code : null,
          discountAmount,
          calculatedTotal
        ]
      );

      const orderId = orderInsert.id;

      for (const item of validatedItems) {
        await dbRun(
          `INSERT INTO order_items (
            order_id, product_id, product_name, category, size, customized, custom_name, custom_number, quantity, unit_price, total_price
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            orderId,
            item.product_id,
            item.product_name,
            item.category,
            item.size,
            item.customized,
            item.custom_name,
            item.custom_number,
            item.quantity,
            item.unit_price,
            item.total_price
          ]
        );
      }

      // Baixa automática no estoque
      for (const [prodId, soldQty] of requestedStockByProduct.entries()) {
        await dbRun(
          `UPDATE products
           SET stock = MAX(0, stock - ?),
               available = CASE WHEN (stock - ?) <= 0 THEN 0 ELSE available END,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          [soldQty, soldQty, prodId]
        );
      }

      return {
        id: orderId,
        code: orderCode,
        customer: {
          name: customer.name.trim(),
          phone: customer.phone.trim(),
          email: (customer.email || '').trim(),
          cpf: cpfDigits
        },
        address: {
          street: address.street.trim(),
          number: address.number.trim(),
          neighborhood: address.neighborhood.trim(),
          city: address.city.trim(),
          state: address.state.trim().toUpperCase(),
          zip: address.zip.trim()
        },
        paymentMethod,
        paymentStatus: 'Aguardando pagamento',
        orderStatus: 'Pedido recebido',
        subtotal: calculatedSubtotal,
        shippingMethod: shippingInfo.method,
        shippingCost: shippingInfo.cost,
        couponCode: appliedCoupon ? appliedCoupon.code : null,
        discountAmount,
        total: calculatedTotal,
        items: validatedItems.map((i) => ({
          name: i.product_name,
          size: i.size,
          customized: Boolean(i.customized),
          customName: i.custom_name,
          customNumber: i.custom_number,
          quantity: i.quantity,
          unitPrice: i.unit_price,
          totalPrice: i.total_price
        })),
        createdAt: new Date().toISOString()
      };
    });

    // Gera cobrança (PIX QR Code/Copia e Cola ou Checkout Pro / Modo Demo)
    let payment = null;
    try {
      payment = await createPaymentForOrder(createdOrder);
    } catch (payErr) {
      console.error('[ERRO AO GERAR COBRANÇA]:', payErr.message);
    }

    // Dispara notificação WhatsApp (Cloud API ou Log Local) sem travar a resposta
    notifyNewOrder(createdOrder).catch((err) => console.error('[WHATSAPP NEW ORDER ERRO]:', err.message));

    return res.status(201).json({
      ...createdOrder,
      customer: {
        name: createdOrder.customer.name,
        phone: createdOrder.customer.phone
      },
      payment
    });
  } catch (err) {
    console.error('[ERRO POST /api/orders]:', err.message);
    return res.status(400).json({ error: err.message || 'Não foi possível finalizar o pedido.' });
  }
});

// POST /api/orders/track — Consulta segura de pedido por Código + Telefone
router.post('/orders/track', async (req, res) => {
  try {
    const code = normalizeOrderCode(req.body.code);
    const phoneNormalized = normalizePhone(req.body.phone);

    if (!code || phoneNormalized.length < 8) {
      return res.status(400).json({ error: 'Informe o código do pedido e o telefone cadastrado na compra.' });
    }

    const order = await dbGet(
      `SELECT id, code, customer_name, phone_normalized, address_city, address_state,
              payment_method, payment_status, order_status, subtotal, shipping_method, shipping_cost,
              coupon_code, discount_amount, tracking_code, total, created_at
       FROM orders
       WHERE UPPER(code) = ? AND phone_normalized = ?`,
      [code, phoneNormalized]
    );

    if (!order) {
      return res.status(404).json({ error: 'Pedido não encontrado. Confira o código e o telefone informados.' });
    }

    const items = await dbAll(
      `SELECT product_name, size, customized, custom_name, custom_number, quantity, unit_price, total_price
       FROM order_items
       WHERE order_id = ?`,
      [order.id]
    );

    return res.json({
      code: order.code,
      customer: {
        name: maskCustomerName(order.customer_name)
      },
      destination: `${order.address_city} - ${order.address_state}`,
      paymentMethod: order.payment_method,
      paymentStatus: order.payment_status,
      orderStatus: order.order_status,
      subtotal: Number(order.subtotal || order.total),
      shippingMethod: order.shipping_method || 'Envio Nacional',
      shippingCost: Number(order.shipping_cost || 0),
      couponCode: order.coupon_code || null,
      discountAmount: Number(order.discount_amount || 0),
      trackingCode: order.tracking_code || null,
      total: Number(order.total),
      createdAt: order.created_at,
      items: items.map((item) => ({
        name: item.product_name,
        size: item.size,
        customized: Boolean(item.customized),
        customName: item.custom_name,
        customNumber: item.custom_number,
        quantity: item.quantity,
        unitPrice: Number(item.unit_price),
        totalPrice: Number(item.total_price)
      }))
    });
  } catch (err) {
    console.error('[ERRO POST /api/orders/track]:', err);
    return res.status(500).json({ error: 'Erro ao consultar pedido.' });
  }
});

module.exports = router;