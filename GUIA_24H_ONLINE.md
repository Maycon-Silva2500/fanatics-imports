# 🚀 Guia: Deixar o Fanatics Imports 24 Horas Online (Grátis)

Este guia coloca sua loja **online 24 horas por dia, 7 dias por semana**, com **banco de dados permanente na nuvem** (seus produtos, clientes e pedidos nunca somem!).

---

## Passo 1 — Criar o Banco Permanente no Supabase (2 minutos)
1. Acesse [supabase.com](https://supabase.com) e entre na sua conta.
2. Clique em **New Project**:
   - **Name:** `fanatics-imports`
   - **Database Password:** escolha uma senha forte e anote!
   - **Region:** `South America (São Paulo)` (mais rápido para o Brasil).
3. Aguarde ~1 minuto o projeto ficar verde (**Active**).
4. Clique no botão **Connect** no topo do projeto → aba **Connection String** → escolha **Session Pooler** (ou **Transaction Pooler**) → copie a URL que começa com `postgresql://...` (substitua `[YOUR-PASSWORD]` pela senha que você criou).

---

## Passo 2 — Publicar no Render conectado ao GitHub (1 minuto)
1. Clique neste link direto:
   👉 https://render.com/deploy?repo=https://github.com/Maycon-Silva2500/fanatics-imports
2. Entre com sua conta do **GitHub**.
3. No campo **`DATABASE_URL`**, cole a URL `postgresql://...` que você copiou do Supabase.
4. Clique em **Apply / Deploy**!
5. O servidor vai criar **todas as 10 tabelas automaticamente no Supabase** (com segurança RLS ativada) e liberar seu link público `https://fanatics-imports.onrender.com`.

> **Importante:** Assim que abrir `https://seu-link.onrender.com/admin/login.html` (`admin` / `Fanatics@2026`), vá em **Configurações → Alterar Senha do Administrador** e troque a senha!

---

## Passo 3 — Deixar Acordado 24 Horas com o UptimeRobot (1 minuto)
No plano gratuito do Render, o servidor entra em repouso após 15 minutos sem visitas. O **UptimeRobot** (100% gratuito) visita seu site a cada 5 minutos para ele **nunca dormir**:

1. Crie uma conta grátis em [uptimerobot.com](https://uptimerobot.com).
2. Clique em **+ Add New Monitor**:
   - **Monitor Type:** `HTTP(s)`
   - **Friendly Name:** `Fanatics Imports`
   - **URL:** `https://seu-link.onrender.com/api/status`
   - **Monitoring Interval:** `5 minutes`
3. Clique em **Create Monitor**.

Pronto! Seu site estará **online 24 horas por dia**, rápido, seguro e com banco de dados permanente no Supabase!
