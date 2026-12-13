<p align="center">
  <img src="assets/brand/icon.png" width="128" alt="Ícone do Zick Launcher" />
</p>

<h1 align="center">ZICK<span> </span>LAUNCHER</h1>

<p align="center">
  Um launcher de Minecraft roxo, rápido e sem complicação.<br />
  Instale versões, mod loaders e mods em poucos cliques — o resto o launcher resolve.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/vers%C3%A3o-2.0.0--beta.2-a855f7?style=for-the-badge" alt="Versão 2.0.0-beta.2" />
  <img src="https://img.shields.io/badge/status-beta-f5ba52?style=for-the-badge" alt="Beta" />
  <img src="https://img.shields.io/badge/licen%C3%A7a-MIT-93a8a0?style=for-the-badge" alt="Licença MIT" />
</p>

---

## ✨ O que é o Zick Launcher

O **Zick Launcher** é a nova identidade do antigo SamuLauncher: uma reconstrução completa da interface, com visual escuro em roxo neon, inspirado nos melhores launchers do mercado, mantendo o motor que já baixava e iniciava o Minecraft com estabilidade.

Esta é a **primeira pré-release (beta)**. O instalador está disponível apenas na página de [Releases](https://github.com/ZickLabs/zick-launcher/releases) deste repositório; o site oficial ainda não oferece download.

## 🚀 O que ele faz

- **Instâncias separadas** — cada mundo/modpack tem sua própria pasta de saves, mods e configurações.
- **Fabric, Forge, NeoForge e Quilt** — instale o mod loader direto pela interface, com versões filtradas pela versão do jogo.
- **Mods, modpacks, resource packs e shaders** — busca no **Modrinth** e no **CurseForge** sem sair do launcher.
- **Dependências automáticas** — ao instalar um mod, as dependências obrigatórias são baixadas junto, na versão compatível com a sua instância.
- **Skins com preview 3D** — envie seu PNG, veja o modelo girando em 3D e aplique na conta ativa.
- **Skin no multiplayer** — conecte o Discord uma vez e aplicar a skin publica automaticamente no catálogo do Zick; os outros jogadores do launcher veem a textura em servidores offline, sem plugin e sem comando.
- **Mundos e capturas** — veja os saves e as screenshots de cada instância dentro do launcher.
- **Contas offline** — perfis locais com nick e UUID próprios.
- **Java automático** — o launcher baixa o Java correto para cada versão e ainda permite escolher um Java personalizado.
- **Discord Rich Presence** — mostre no seu perfil que está jogando, com a instância e o tempo de jogo.
- **Console integrado** — acompanhe downloads, logs do jogo e mensagens de erro em tempo real.
- **Temas e desempenho** — sete temas de cor e modo de desempenho para PCs mais modestos.
- **Atualização automática** — canais estável e beta, com verificação ao abrir o launcher.

## 📸 Capturas

<p align="center">
  <img src="docs/home.png" width="49%" alt="Tela inicial do Zick Launcher" />
  <img src="docs/instances.png" width="49%" alt="Tela de instâncias do Zick Launcher" />
</p>
<p align="center">
  <img src="docs/mods.png" width="49%" alt="Busca de mods no Modrinth e CurseForge" />
  <img src="docs/skins.png" width="49%" alt="Skins com preview 3D" />
</p>

## 📦 Instalação

1. Baixe o instalador mais recente na página de [Releases](https://github.com/ZickLabs/zick-launcher/releases).
2. Execute o `Zick Launcher Setup 2.0.0-beta.2.exe`.
3. Abra o launcher, crie sua conta offline e sua primeira instância.
4. Clique em **Jogar** — o launcher baixa o Minecraft, as bibliotecas e o Java necessário.

> Requisitos: Windows 10 ou 11, 64 bits. O instalador é leve e baixa o pacote do app direto do GitHub.

### Migração do SamuLauncher

Quem já usava o SamuLauncher **não perde nada**: na primeira abertura, o Zick Launcher reaproveita a pasta `%APPDATA%\.samulauncher` com versões, bibliotecas, assets, contas, skins e instâncias. Novas configurações ficam em `%APPDATA%\.zicklauncher`.

## 🧩 Como instalar mods

1. Vá em **Conteúdo** e escolha a instância de destino.
2. Busque o mod pelo nome (Modrinth ou CurseForge).
3. Clique em **Instalar** e escolha a versão compatível.
4. Se o mod precisar de outros mods, o launcher baixa as dependências automaticamente e mostra o progresso de cada arquivo.

## 🎨 Skins no multiplayer

Em servidores offline, o servidor não conhece a textura da sua conta e os outros jogadores veem Steve ou Alex. O Zick resolve isso com um catálogo próprio, integrado ao launcher:

1. Na primeira vez, abra **Skins** e clique em **Conectar Discord**. É só uma vez por instalação.
2. Aplique a skin na conta offline. O launcher envia o PNG e registra o nome automaticamente.
3. Quem usa o Zick Launcher vê a skin nos servidores offline, sem plugin e sem comando.

O nome de jogador pertence à primeira conta Discord que publicar; outra pessoa não consegue sobrescrever. A textura fica em um bucket público do Supabase e o servidor local de skins assina a URL via authlib-injector. Quem já tinha publicado pelo método antigo (issues do GitHub) continua sendo lido durante a transição.

## 🔄 Atualizações

O launcher verifica atualizações ao abrir. Nas **Configurações**, escolha o canal:

- **Estável** — apenas versões finais.
- **Beta** — pré-releases como esta, para testar novidades mais cedo.

Durante o beta, o site oficial continua sem download: novos instaladores são publicados somente nas Releases do GitHub.

## 💬 Discord

Nas Configurações, você pode conectar o **Discord Rich Presence** para mostrar no perfil que está usando o Zick Launcher, com a aba atual e, durante o jogo, a instância e o tempo de jogo. O botão exibido leva ao site oficial.

- Requer o **Discord Desktop** aberto e conectado à sua conta.
- Para desligar, escolha **Nunca** em Configurações ou clique em **Desconectar**.
- A integração não pede login nem token: usa apenas a conexão local do Discord.

## 🛠️ Código-fonte

Este repositório inclui o código completo do aplicativo, em [`src/`](src/), para transparência e para quem quiser contribuir.

```powershell
npm install
npm start         # abre em modo desenvolvimento
npm run dist      # gera o instalador leve (nsis-web) em dist/nsis-web/
npm run dist-full # gera o instalador completo offline (NSIS) em dist/
```

Principais pastas:

| Pasta | Conteúdo |
| --- | --- |
| `src/core/` | downloads, versões, Java, loaders, contas, skins, mods e atualizações |
| `src/renderer/` | interface (HTML, CSS, JavaScript e fontes) |
| `assets/` | ícone do aplicativo usado no build |

## ⚠️ Aviso

Zick Launcher é um projeto independente e não é afiliado à Mojang Studios nem à Microsoft. Minecraft é uma marca da Mojang Studios. Mods, modpacks, resource packs e shaders pertencem aos seus respectivos autores.

## 📄 Licença

Distribuído sob a licença **MIT**. Veja [LICENSE](LICENSE).
