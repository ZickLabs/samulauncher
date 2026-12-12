<p align="center">
  <img src="src/renderer/assets/logo.png" width="132" alt="Logo do SamuLauncher" />
</p>

<h1 align="center">SamuLauncher</h1>

<p align="center">
  Um launcher de Minecraft bonito, leve e sem complicação.<br />
  Instale versões, mod loaders e mods em poucos cliques — o resto o launcher resolve.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/status-nova%20vers%C3%A3o%20em%20desenvolvimento-f5ba52?style=for-the-badge" alt="Nova versão em desenvolvimento" />
  <img src="https://img.shields.io/badge/licen%C3%A7a-MIT-93a8a0?style=for-the-badge" alt="Licença MIT" />
</p>

---

## 🚧 Nova versão em desenvolvimento

Estamos trabalhando na próxima versão do SamuLauncher. Os instaladores e as releases antigas foram removidos temporariamente do GitHub, e o download também saiu do site oficial.

- A nova versão trará melhorias nas **skins do multiplayer**, mais estabilidade e ajustes de desempenho.
- Ainda não há data de lançamento. Acompanhe este repositório e as [issues](https://github.com/ZickLabs/samulauncher/issues) para saber quando o download voltar.
- Quem já tem o launcher instalado pode continuar jogando normalmente. As atualizações automáticas ficam pausadas até o novo lançamento.

O código-fonte continua disponível em [`src/`](src/) para transparência e contribuições.

> Requisitos: Windows 10 ou 11, 64 bits. O launcher baixa sozinho o Minecraft, as bibliotecas e o **Java** necessário quando estiver em uso.

## O que o SamuLauncher faz

- **Instâncias separadas** — cada mundo/modpack tem sua própria pasta de saves, mods e configurações.
- **Fabric, Forge, NeoForge e Quilt** — instale o mod loader direto pela interface.
- **Mods, modpacks, resource packs e shaders** — busca no **Modrinth** e no **CurseForge** sem sair do launcher.
- **Dependências automáticas** — ao instalar um mod, as dependências obrigatórias são baixadas junto, na versão compatível com a sua instância.
- **Skins com preview 3D** — envie seu PNG e veja o resultado antes de entrar no jogo.
- **Skin no multiplayer** — em servidores offline com o plugin **SkinsRestorer**, o launcher publica sua skin e gera o comando `/skin url` pronto para colar no chat.
- **Discord Rich Presence** — mostre no seu perfil que está usando o SamuLauncher, com a atividade atual e, durante o jogo, a versão e a instância.
- **Contas offline** — perfis locais com nick e UUID próprios.
- **Visual animado** — tela inicial com atalhos rápidos, fundo atmosférico, temas de cor e modo de desempenho para PCs mais fracos.
- **Atualização automática** — ao abrir, o launcher verifica se há uma versão nova e se atualiza sozinho.
- **Instalador leve** — o Setup tem cerca de 1 MB e baixa o pacote do app direto do GitHub.
- **Console integrado** — acompanhe downloads, logs do jogo e mensagens de erro em tempo real.

## Capturas

<p align="center">
  <img src="docs/home.png" width="49%" alt="Tela inicial do SamuLauncher" />
  <img src="docs/instances.png" width="49%" alt="Tela de instâncias do SamuLauncher" />
</p>
<p align="center">
  <img src="docs/mods.png" width="49%" alt="Busca de mods no Modrinth e CurseForge" />
  <img src="docs/icons.png" width="49%" alt="Ícones de instância e criação de instância" />
</p>

## Como instalar mods

1. Vá em **Mods** e escolha a instância de destino.
2. Busque o mod pelo nome (Modrinth ou CurseForge).
3. Clique em **Instalar** e escolha a versão compatível.
4. Se o mod precisar de outros mods, o launcher baixa as dependências automaticamente e mostra o progresso de cada arquivo.

## Skins no multiplayer

Em servidores offline, o servidor não conhece a textura da sua conta e os outros jogadores veem Steve ou Alex. Para a skin aparecer para todo mundo, o servidor precisa do plugin **[SkinsRestorer](https://skinsrestorer.net/)**.

1. Aplique a skin na aba **Skins**.
2. No painel **Multiplayer**, clique em **Preparar skin**. O launcher publica o PNG no MineSkin e gera um comando.
3. Entre no servidor e cole o comando no chat, por exemplo:
   `/skin url "https://textures.minecraft.net/texture/..." classic`
4. Use `slim` no final se a skin for do modelo Alex.

O comando exige o plugin no servidor e a permissão `skinsrestorer.command.set.url`. A textura publicada fica acessível publicamente em `textures.minecraft.net`; o SamuLauncher guarda a URL e a assinatura na conta ativa para reutilizar no servidor local de skins.

A próxima versão está sendo preparada para tornar as skins no multiplayer mais automáticas para quem usa o SamuLauncher.

## Atualizações

Durante o desenvolvimento da nova versão, o download e as releases antigas foram removidos temporariamente. Quem já tem o SamuLauncher instalado pode continuar usando normalmente; a verificação automática de atualizações fica pausada até o próximo lançamento.

Quando a nova versão estiver pronta, ela será anunciada neste repositório e no [site oficial](https://zicklabs.github.io/samulauncher-site/), com o instalador e as notas de versão.

Suas instâncias, contas, skins e configurações ficam em `%APPDATA%\.samulauncher` e são preservadas.

## Discord

Na primeira abertura, o SamuLauncher pergunta se você quer conectar o Discord. Com a integração ativa, seu perfil mostra **Jogando SamuLauncher** com o ícone do launcher, a aba atual e, durante o jogo, a versão e a instância. O botão exibido no perfil leva ao site oficial.

- Requer o **Discord Desktop** aberto e conectado à sua conta.
- Para desligar, vá em **Configurações → Discord** e escolha **Desativado** (ou clique em **Desconectar** na hora).
- A integração não pede login, token nem permissões: usa apenas a conexão local do Discord.

## Código-fonte

Este repositório inclui o código completo do aplicativo, em [`src/`](src/), para transparência e para quem quiser contribuir.

```powershell
npm install
npm start        # abre em modo desenvolvimento
npm run dist     # gera o instalador leve (nsis-web) em dist/nsis-web/
npm run dist-full # gera o instalador completo offline (NSIS) em dist/
```

Principais pastas:

| Pasta | Conteúdo |
| --- | --- |
| `src/core/` | downloads, versões, Java, loaders, contas, skins, mods e atualizações |
| `src/renderer/` | interface (HTML, CSS e JavaScript) |
| `assets/` | ícone do aplicativo usado no build |

## Aviso

SamuLauncher é um projeto independente e não é afiliado à Mojang Studios nem à Microsoft. Minecraft é uma marca da Mojang Studios. Mods, modpacks, resource packs e shaders pertencem aos seus respectivos autores.

## Licença

Distribuído sob a licença **MIT**. Veja [LICENSE](LICENSE).
