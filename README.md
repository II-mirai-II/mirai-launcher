# Mirai Launcher

Launcher independente para **testar mods NeoForge** em equipe. Instala o Java, o Minecraft e o NeoForge na combinação que você escolher, sincroniza um modpack a partir do GitHub e faz todos verem as skins uns dos outros em sessões de teste (LAN ou servidor dedicado).

> **Aviso legal:** este **não é um produto oficial do Minecraft**. Não é aprovado, afiliado nem associado à Mojang Studios ou à Microsoft. "Minecraft" é marca registrada da Mojang Synergies AB. O launcher não distribui arquivos do jogo: tudo é baixado dos servidores oficiais (Mojang, NeoForge, Adoptium). Para jogar é preciso ter o Minecraft: Java Edition. O modo de login é um modo local de teste por nickname, voltado a desenvolvimento de mods.

## Para quem usa

1. **Versões → Instalar Java 25 (LTS).** Baixa o Eclipse Temurin do Adoptium para a pasta do launcher; o Java do sistema não é alterado.
2. **Versões → Nova instância.** Escolha Minecraft + NeoForge (a versão mais recente do NeoForge já vem selecionada) e clique em *Criar e instalar*.
3. **Personalizar.** Defina seu nickname e escolha sua skin (PNG 64×64 ou 64×32) e, se quiser, uma capa (PNG 64×32). Há pré-visualização 3D.
   - **Galeria de skins / Galeria de capas:** mostra as skins e capas da comunidade do [SkinMC](https://skinmc.net) dentro do launcher (em alta, melhores, novas…), com busca pelo nome. Clicar mostra a prévia no boneco; nada muda até você clicar em **Usar**. A prévia tem o link para a página do autor.
   - **Arquivo próprio:** *Escolher arquivo...* ou arraste o PNG para o card *Skin* ou *Capa*. Também passa pela prévia.
   - **Usadas recentemente:** as últimas 12 skins e 12 capas ficam guardadas (em `skins/historico`) para voltar a elas com um clique.
4. **Jogar.** O console mostra a saída do jogo e dos seus mods.

**Memória do jogo.** Por padrão a RAM é ajustada automaticamente conforme a memória do computador (PC de 4 GB → 3 GB para o jogo, 6 GB → 4 GB, 8 GB → 5 GB, 12 GB ou mais → 6 GB). Em *Configurações* dá para desligar o modo automático e escolher o valor no controle deslizante.

**Idioma.** O botão 🌐 no canto do menu troca o launcher entre português (padrão) e inglês. O jogo abre no mesmo idioma: ao clicar em *Jogar*, o launcher grava `lang:pt_br` ou `lang:en_us` no `options.txt` da instância. Quem escolher outro idioma dentro do jogo (espanhol, por exemplo) continua com ele. As traduções ficam em `src/shared/locales/` (`pt.ts` é a referência; o TypeScript recusa compilar um idioma com chave faltando).

Versões antigas do Minecraft pedem outro Java (17, 21). O launcher instala o Java exigido automaticamente na primeira vez, ou você pode instalá-lo manualmente em *Versões*.

## Launcher pré-configurado para um grupo (preset)

O arquivo `src/shared/preset.ts` define o que vem embutido no instalador: o repositório do modpack, o endereço do servidor de sessão e o servidor Minecraft do grupo. Com ele preenchido, quem instala o launcher:

1. vê uma tela de boas-vindas que pede só o **nick** e, se o servidor exigir, a **senha da sessão**. A senha e o nick são conferidos ali mesmo;
2. clica em **Começar**: o modpack e o Java são instalados sozinhos;
3. clica em **Jogar**: o launcher atualiza o modpack se houver versão nova e o jogo já abre **entrando no servidor** (dá para desligar isso na tela *Jogar*).

A senha **nunca** vai no preset nem no instalador. Para um launcher genérico, sem nada embutido, use `PRESET = null`. Depois de mudar o preset, gere o instalador de novo (`npm run dist`). Uma instalação já existente só recebe os campos que estavam vazios e vê as boas-vindas uma vez; o botão *Configurar manualmente* pula a tela.

## Modpack pelo GitHub

Na aba **Modpack**, informe `dono/repositorio` (e branch/tag) e clique em *Instalar modpack*. Para atualizar, basta clicar de novo; a tela *Jogar* avisa quando há versão nova.

O repositório do modpack precisa de um `mirai-pack.json` na raiz:

```json
{
  "formatVersion": 1,
  "name": "Pack da Equipe",
  "version": "1.4.0",
  "minecraft": "1.21.1",
  "neoforge": "21.1.80",
  "files": [
    { "path": "mods/meumod-1.0.jar", "sha1": "…", "size": 12345 },
    { "path": "config/meumod.toml", "sha1": "…", "size": 321, "overwrite": false },
    { "path": "mods/grande.jar", "sha1": "…", "size": 999, "url": "https://…" }
  ]
}
```

- `path` é relativo à pasta da instância, sempre com `/`.
- `overwrite: false` só baixa se o arquivo não existir (não pisa em configs locais).
- `url` (https) é opcional, para arquivos fora do repositório (ex.: asset de um Release; o GitHub limita arquivos a 100 MB).

**Dono do modpack:** use a seção *Publicar o seu modpack* da aba Modpack. Escolha a pasta do repositório, preencha nome/versão/Minecraft/NeoForge e o launcher gera o `mirai-pack.json` com todos os hashes. Depois: `git add . && git commit && git push`. **Aumente a versão a cada publicação.**

Regras de segurança da sincronização:

- Só são removidos arquivos que o próprio launcher instalou e que saíram do manifesto, e apenas se continuarem idênticos ao instalado (edição do usuário é preservada).
- Mods que você colocou à mão em `mods/` (por exemplo, o mod que está desenvolvendo) **nunca** são tocados.
- Caminhos absolutos ou com `..` no manifesto são recusados.
- Repositório privado: salve um token de leitura (Contents: read). Ele fica criptografado pelo Windows e só é enviado ao GitHub.
- O GitHub pode manter o `raw.githubusercontent.com` em cache por alguns minutos depois de um push.

## Skins para todos (LAN e servidor dedicado)

Todos os jogos precisam usar o **mesmo servidor de sessão** (compatível com Yggdrasil, via [authlib-injector](https://github.com/yushijinhun/authlib-injector)). O launcher embute esse servidor.

| Modo | O que faz |
|---|---|
| **Solo** | Servidor de skins só na sua máquina. |
| **Hospedar na LAN** | Sobe o servidor na rede e anuncia por broadcast UDP (porta 25586). No jogo, abra o mundo para LAN. |
| **Entrar numa sessão** | Lista os hosts encontrados na LAN, ou aceita o endereço `host:porta` de outro launcher ou de um servidor dedicado. |

Para jogar junto na LAN: o host ativa *Hospedar na LAN*, clica em *Jogar* e usa "Abrir para LAN"; os outros escolhem *Entrar numa sessão*, clicam no host e clicam em *Jogar*. Na primeira vez, o firewall do Windows pede permissão (permita para redes privadas).

### Servidor dedicado

Na aba **Sessão → Servidor dedicado**, o assistente instala o servidor NeoForge, copia o authlib-injector, aponta o `-javaagent` em `user_jvm_args.txt` e ajusta `server.properties` (`online-mode=true`, `enforce-secure-profile=false`). O aceite do EULA da Mojang é seu.

O servidor de sessão roda ao lado, como processo Node 20+ (arquivo único):

```
node mirai-session-server.cjs --public-host meu.dominio --port 25585 [--password segredo]
```

`--public-host` é obrigatório: é o endereço que vai dentro das URLs de skin que os outros clientes baixam. Libere no firewall a porta da sessão (25585) e a do jogo (25565).

Operadora com CGNAT: se ela entrega IPv6 e todos os jogadores têm IPv6, dá para conectar direto pelo IPv6, com um nome de DDNS e o servidor de sessão com `--host ::`; se ela liberar duas portas externas, também dá para conectar direto; sem nenhum dos dois, use uma rede privada do Tailscale. Os três roteiros estão no [SERVIDOR-DEDICADO.md](SERVIDOR-DEDICADO.md).

As capas viajam pelo mesmo caminho das skins. Um servidor dedicado já instalado precisa receber o `mirai-session-server.cjs` novo; com o antigo nada quebra, mas as capas não aparecem.

Modelo de confiança: cada nickname pertence à primeira instalação do launcher que o registrou, para sempre (sem diferença entre maiúsculas e minúsculas); o dono do servidor libera um nick escrevendo-o em `liberar-nicks.txt`, na pasta de dados da sessão. Quem alcança o servidor de sessão ainda pode registrar nicks livres. Em servidores expostos à internet, use `--password`. Com Tailscale, limite as portas na política de acesso: o ufw não filtra o que chega pela `tailscale0` (veja o [SERVIDOR-DEDICADO.md](SERVIDOR-DEDICADO.md)).

## Desenvolvimento

Requisitos: Node.js 20+ e Windows x64.

```
npm install
npm run dev          # launcher em modo desenvolvimento
npm run typecheck
npm test
npm run dist         # instalador NSIS em release/ (sem publicar)
npm run release      # instalador + Release no GitHub: os launchers instalados se atualizam sozinhos
```

### Atualização automática

O launcher se atualiza sozinho pelos Releases deste repositório (`electron-updater`, código em `src/main/updater.ts`, origem em `publish` do `electron-builder.yml`).

- **Ao abrir**, antes do menu, a tela *Procurando atualizações* confere ao mesmo tempo o `latest.yml` do último Release (espera no máximo 10 s) e o modpack. Havendo launcher novo, mostra *Atualizando o launcher* com o progresso, instala em silêncio e reabre já atualizado; o modpack é conferido de novo nessa reabertura. O download é diferencial (pelo `.blockmap`): só baixa o que mudou.
- Sem launcher novo, e com o modpack já instalado mas desatualizado (ou com arquivo faltando), mostra *Atualizando o Survival Plus* e sincroniza antes do menu. A primeira instalação continua nas boas-vindas; com o jogo aberto, nada é tocado; sem internet, o menu abre normal e o botão **Jogar** tenta de novo.
- **Com o launcher aberto**, confere de novo a cada 4 h. Uma versão achada assim não interrompe nada: aparece *Launcher X pronto* com o botão *Reiniciar agora*, e ela entra quando o launcher fechar.
- Sem internet, ou com o GitHub fora do ar, o launcher abre normal na versão atual (o motivo fica em `updater.log` na pasta de dados).
- Quem instalou "para todos os usuários" vê o aviso de administrador do Windows a cada atualização. "Só para mim" atualiza sem aviso.

**Publicar uma versão:**

1. Suba a `version` do `package.json` (semver: `2.1.0` → `2.1.1`). Ela precisa ser maior que a anterior, ou ninguém recebe.
2. Faça o commit e o `git push`, e rode `npm run release` (com o `gh` logado: `gh auth login`). Ele gera o instalador e cria o Release `v<versão>` com o instalador, o `.blockmap` e o `latest.yml`, depois confere pela URL pública que o `latest.yml` bate com o instalador (`scripts/release.mjs`).
3. Pronto: cada launcher instalado se atualiza ao abrir.

Para testar sem publicar: `MIRAI_UPDATE_URL=<pasta HTTP com latest.yml>` troca a origem e `MIRAI_UPDATE_DRY=1` faz tudo menos instalar.

> No VS Code, se a variável `ELECTRON_RUN_AS_NODE=1` estiver definida no terminal, remova-a antes de rodar o Electron (`Remove-Item Env:\ELECTRON_RUN_AS_NODE`), ou o app abre como Node puro.

Estrutura: `src/main` (processo principal), `src/preload`, `src/renderer` (React), `src/shared` (tipos e contrato IPC), `src/session-server` (servidor de sessão; não depende do Electron).

**Smoke tests reais** (rodam sob o Electron, com dados isolados em `SMOKE_DIR`; compile com `BUILD_SMOKE=1 npx electron-vite build`):

| Script | O que cobre |
|---|---|
| `scripts/smoke.ts` | Instala Java 25 e Minecraft + NeoForge de verdade e abre o jogo com o authlib-injector (`SMOKE_STEPS=java25,install,launch`). |
| `scripts/modpack-smoke.ts` | Gerar manifesto → instalar → atualizar → remover, contra um servidor HTTP local (`MIRAI_RAW_BASE_URL`, hook só para testes). |
| `scripts/ui-smoke.ts` | Abre a janela real, percorre todas as telas e salva screenshots. |
| `scripts/startup-smoke.ts` | Abre a janela real com uma cópia da pasta de dados (`SMOKE_DIR/MiraiLauncher`) e confere a abertura: *Procurando atualizações* → *Atualizando o Survival Plus* (se o pack estiver atrás) → menu, com o tempo de cada tela. |

Use um `SMOKE_DIR` curto: caminhos acima de 260 caracteres quebram o carregamento das DLLs do LWJGL no Windows. Lembre de remover `ELECTRON_RUN_AS_NODE` do ambiente (veja acima).

Notas técnicas:

- `@xmcl/installer` ≥ 6.3.1 importa `@xmcl/core/utils`, que o `@xmcl/core` não exporta (bug upstream). O `electron.vite.config.ts` embute os dois pacotes e redireciona esse import para `src/main/shims/xmcl-core-utils.ts`. Além disso, `@xmcl/unzip@2.2.0` foi publicado com uma dependência `workspace:` quebrada, contornada com `overrides` no `package.json`.
- O classpath do NeoForge pode passar do limite de linha de comando do Windows; nesse caso os argumentos vão por `@argfile`, codificado em cp1252 (é assim que o `java.exe` lê o arquivo no Windows). Veja `src/main/java-args.ts`.
- O authlib-injector (AGPL-3.0) é baixado em execução, não embutido.
