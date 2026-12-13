# Backend de skins do Zick (Supabase + Discord)

Este é o setup único do dono do projeto. Os jogadores **não** fazem nada disso:
eles só clicam em "Entrar com Discord" uma vez, na primeira vez que publicam
uma skin. Depois a publicação é automática.

## O que você vai criar

- Um projeto no **Supabase** (banco + storage + login).
- Um aplicativo no **Discord** (só para o botão "Entrar com Discord").
- Nenhum servidor próprio, nenhuma cobrança obrigatória.

## Passo 1 - Discord

1. Abra https://discord.com/developers/applications
2. Clique em **New Application**, dê o nome `Zick Launcher` e aceite.
3. No menu **OAuth2**, copie:
   - **Client ID**
   - **Client Secret** (use "Reset Secret" se precisar)
4. Ainda em **OAuth2 > Redirects**, adicione:
   ```
   https://SEU-PROJETO.supabase.co/auth/v1/callback
   ```
   Troque `SEU-PROJETO` pelo identificador que o Supabase vai te dar no passo 2.
5. Não precisa criar bot nem instalar nada.

## Passo 2 - Supabase

1. Abra https://supabase.com/dashboard e crie um projeto.
   - Nome sugerido: `zick-skins`
   - Região: a mais próxima do Brasil (ex.: São Paulo, se disponível)
   - Guarde a senha do banco que ele pedir.
2. Espere o projeto terminar de provisionar.
3. Em **Authentication > Providers**, abra **Discord**, ative e cole o
   **Client ID** e o **Client Secret** do passo 1. Salve.
4. Em **Authentication > URL Configuration**:
   - **Site URL**: `https://zicklabs.github.io/zick-launcher-site/`
   - **Redirect URLs**: adicione as duas:
     ```
     http://127.0.0.1:53682/callback
     https://zicklabs.github.io/zick-launcher-site/
     ```
5. Em **SQL Editor > New query**, cole todo o conteúdo de `supabase/schema.sql`
   e clique em **Run**. Isso cria a tabela, as regras, a função de publicação
   e o bucket `skins`.
6. Confira em **Storage** se o bucket `skins` existe e está marcado como
   **Public**. Se o SQL não tiver criado, crie manualmente com esse nome.
7. Em **Project Settings > API Keys**, copie:
   - **Project URL** (ex.: `https://abcd1234.supabase.co`)
   - **Publishable key** (a chave pública que começa com `sb_publishable_...`)

## Passo 3 - Voltar ao Discord

Com o `Project URL` em mãos, confirme que o redirect do Discord está exatamente:

```
https://SEU-PROJETO.supabase.co/auth/v1/callback
```

## O que enviar para o Zick

Envie somente:

- **Project URL**
- **Publishable key** (`sb_publishable_...`)

Nunca envie:

- **service_role key** (dá acesso total ao banco)
- **Client Secret** do Discord
- senha do banco

Esses três ficam só com você.

## O que acontece depois

Com esses dois valores, o launcher passa a:

1. abrir o Discord uma única vez para login;
2. guardar a sessão e renovar sozinho;
3. enviar a textura para o bucket `skins`;
4. chamar a função `publish_skin` para registrar o username;
5. baixar o catálogo automaticamente nos outros clientes;
6. remover os botões manuais de "Preparar textura" e "Publicar".

A página `/skins` do site usa o mesmo login e o mesmo backend depois.
