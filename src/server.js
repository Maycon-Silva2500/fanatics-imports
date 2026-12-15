/**
 * PROJETO PROFISSIONAL — FANATICS IMPORTS
 * Loja Virtual + Sistema de Pedidos + Painel Administrativo
 * Crédito: Desenvolvido por Maycon Silva
 */

const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');
dotenv.config();
if (fs.existsSync(path.resolve(__dirname, '../.env.local'))) {
  dotenv.config({ path: path.resolve(__dirname, '../.env.local'), override: true });
}
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');

const { initDatabase, isPostgres } = require('./config/db');
const { ensureDailyAutoBackup } = require('./services/backupService');
const { getMediaFromDatabase } = require('./services/mediaService');
const authRoutes = require('./routes/authRoutes');
const productRoutes = require('./routes/productRoutes');
const orderRoutes = require('./routes/orderRoutes');
const paymentRoutes = require('./routes/paymentRoutes');
const databaseRoutes = require('./routes/databaseRoutes');
const adminRoutes = require('./routes/adminRoutes');

const app = express();
const PORT = process.env.PORT || 3000;

// Garante a existência das pastas essenciais do sistema automaticamente
const requiredDirs = [
  path.join(__dirname, '../database'),
  path.join(__dirname, '../database/backups'),
  path.join(__dirname, '../public'),
  path.join(__dirname, '../public/uploads'),
  path.join(__dirname, '../admin')
];

requiredDirs.forEach((dir) => {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
});

// 1. Middlewares de Segurança
app.use(
  helmet({
    contentSecurityPolicy: false
  })
);
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 600,
  message: { error: 'Muitas requisições deste IP. Tente novamente em alguns minutos.' }
});
app.use('/api/', apiLimiter);

// 2. Arquivos Estáticos (Frontend da Loja e Painel Administrativo)
app.get('/admin', (req, res) => {
  res.redirect('/admin/dashboard.html');
});
app.get('/admin/produtos.html', (req, res) => {
  res.redirect('/admin/dashboard.html');
});
app.use(express.static(path.join(__dirname, '../public')));
app.use('/admin', express.static(path.join(__dirname, '../admin')));

// Fallback persistente de fotos (/uploads/:filename) direto do banco caso o disco reinicie
app.get('/uploads/:filename', async (req, res) => {
  try {
    const media = await getMediaFromDatabase(req.params.filename);
    if (!media) {
      return res.status(404).end();
    }
    res.setHeader('Content-Type', media.mimeType);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return res.send(media.buffer);
  } catch {
    return res.status(404).end();
  }
});

// 3. Rotas da API REST
app.use('/api/auth', authRoutes);
app.use('/api', productRoutes);
app.use('/api', orderRoutes);
app.use('/api', paymentRoutes);
app.use('/api', databaseRoutes);
app.use('/api', adminRoutes);

// Rota de Diagnóstico do Sistema
app.get('/api/status', (req, res) => {
  res.json({
    status: 'online',
    loja: process.env.STORE_NAME || 'Fanatics Imports',
    instagram: process.env.STORE_INSTAGRAM || '@Fanatics.imports_ofc',
    ambiente: process.env.NODE_ENV || 'development',
    banco_de_dados: isPostgres ? 'postgresql (supabase)' : 'sqlite',
    whatsapp_configurado: Boolean(process.env.WHATSAPP_API_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID),
    mercadopago_configurado: Boolean(process.env.MP_ACCESS_TOKEN),
    creditos: 'Desenvolvido por Maycon Silva',
    timestamp: new Date().toISOString()
  });
});

// Tratamento 404 para API e Páginas
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Endpoint da API não encontrado.' });
});

app.use((req, res) => {
  res.status(404).sendFile(path.join(__dirname, '../public/index.html'));
});

// Tratamento global de erros
app.use((err, req, res, next) => {
  if (err) {
    return res.status(400).json({ error: err.message || 'Erro ao processar requisição.' });
  }
  next();
});

// Inicializa o Banco de Dados, garante Backup Diário e sobe o Servidor
initDatabase()
  .then(() => ensureDailyAutoBackup())
  .then(() => {
    app.listen(PORT, () => {
      console.log('==========================================================');
      console.log('  FANATICS IMPORTS - SERVIDOR E PAINEL ADMIN ATIVOS');
      console.log('  Instagram: @Fanatics.imports_ofc');
      console.log(`  Loja Virtual:         http://localhost:${PORT}`);
      console.log(`  Painel Administrativo: http://localhost:${PORT}/admin/login.html`);
      console.log('  Credito: Desenvolvido por Maycon Silva');
      console.log('==========================================================');
    });
  })
  .catch((err) => {
    console.error('[FATAL] Falha ao inicializar o banco de dados:', err);
    process.exit(1);
  });