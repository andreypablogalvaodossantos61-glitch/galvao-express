# Guia Rápido — Como Colocar o MotoCaixa SP no Ar (Grátis)

Este guia mostra como publicar o **MotoCaixa SP** para funcionar ao mesmo tempo no **celular do seu pai** (instalado como aplicativo na tela inicial) e no **PC em casa**, com tudo sincronizado em tempo real e sem pagar nada.

---

## Parte 1 — Criar o Banco Gratuito (Sincronização PC + Celular)

1. Acesse [supabase.com](https://supabase.com) e crie uma conta gratuita.
2. Clique em **New Project**, escolha um nome (ex.: `motocaixa-sp`), defina uma senha para o banco e selecione a região **South America (São Paulo)** para ficar bem rápido.
3. Assim que o projeto terminar de criar, abra **SQL Editor** no menu lateral esquerdo.
4. Abra o arquivo `supabase/schema.sql` desta pasta, copie **todo** o conteúdo, cole no SQL Editor e clique em **Run**.
5. No menu esquerdo, vá em **Authentication → Providers → Email** e desative a opção **Confirm email** (assim você cria a conta do seu pai em segundos sem precisar abrir link de confirmação).
6. Ainda no menu esquerdo, vá em **Project Settings → API** e copie dois valores:
   - **Project URL** (ex.: `https://abcdefgh.supabase.co`)
   - **anon / public key** (chave longa que começa com `eyJ...`)
7. Abra o arquivo `js/config.js` desta pasta e cole os dois valores lá dentro:
   ```js
   window.MOTOCAIXA_CONFIG = {
     supabaseUrl: 'COLE_A_PROJECT_URL_AQUI',
     supabaseAnonKey: 'COLE_A_ANON_KEY_AQUI'
   };
   ```
   *(Se preferir, você também pode publicar primeiro e colar esses dois dados direto na aba **Nuvem & Backup** do site.)*

---

## Parte 2 — Colocar o Site no Ar de Graça

### Opção mais fácil: Netlify Drop (sem código nem terminal)
1. Acesse [app.netlify.com/drop](https://app.netlify.com/drop) e faça login gratuito.
2. Arraste a pasta inteira `motocaixa-sp` para dentro da página.
3. Em poucos segundos, o Netlify gera um link HTTPS pronto (ex.: `https://motocaixa-sp.netlify.app`). Você pode trocar o nome do link em **Site configuration → Change site name**.

### Outra opção gratuita: Vercel ou GitHub Pages
- Basta subir a pasta `motocaixa-sp` em um repositório no GitHub e conectar na **Vercel** (não precisa de comando de build — é HTML/CSS/JS puro).

---

## Parte 3 — Instalar no Celular do Seu Pai e Abrir no PC

1. Abra o link publicado no **PC**, vá na aba **Nuvem & Backup**, digite um e-mail e uma senha simples e clique em **Criar conta nova**.
2. Na aba **Nuvem & Backup**, clique em **Zerar e Começar do Zero** (para limpar os dados de exemplo).
3. Abra o mesmo link no **celular do seu pai** (no Chrome para Android ou Safari para iPhone) e faça login com o **mesmo e-mail e senha** (só precisa fazer isso 1 vez — fica conectado!).
4. Instale na tela inicial do celular como aplicativo:
   - **Android (Chrome)**: toque no botão **📲 Instalar** no topo do site (ou menu `⋮` → **Adicionar à tela inicial**).
   - **iPhone (Safari)**: toque no botão **Compartilhar** (quadrado com seta) → **Adicionar à Tela de Início**.

Pronto! Tudo o que ele lançar na rua (mesmo se ficar sem sinal no túnel — envia sozinho quando voltar a internet) aparece automaticamente no PC em tempo real.
