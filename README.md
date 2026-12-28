# Mirai Launcher

Launcher de Minecraft Java para Windows, feito para o servidor **Survival Plus**. Ele instala o jogo e o modpack, mantém os dois atualizados, ajusta os gráficos ao PC de cada jogador e dá a todos nick, skin e capa que os outros veem no jogo.

O launcher e o modpack são projetos separados. O modpack mora em [II-mirai-II/survival-plus](https://github.com/II-mirai-II/survival-plus): lá ficam os mods, as configs, as teclas e os níveis de gráficos. O launcher lê o manifesto que esse repositório publica e aplica tudo no PC do jogador. O instalador publicado aqui vem configurado para o Survival Plus. Sem essa configuração (`PRESET = null`), ele funciona com qualquer modpack NeoForge publicado no GitHub.

> **Aviso legal:** este **não é um produto oficial do Minecraft**. Não é aprovado, afiliado nem associado à Mojang Studios ou à Microsoft. "Minecraft" é marca registrada da Mojang Synergies AB. O launcher não distribui arquivos do jogo: tudo é baixado dos servidores oficiais (Mojang, NeoForge, Adoptium). Para jogar é preciso ter o Minecraft: Java Edition. O login é por nickname, validado pelo servidor de sessão do próprio launcher, que também distribui as skins e as capas.

## Baixar

Instalador, sempre a última versão: **[Mirai-Launcher-Setup.exe](https://github.com/II-mirai-II/mirai-launcher/releases/latest/download/Mirai-Launcher-Setup.exe)** (link fixo; cada Release leva essa cópia ao lado do `Mirai-Launcher-Setup-x.y.z.exe`). Precisa de Windows 10 ou 11 de 64 bits. Depois de instalado, ele se atualiza sozinho.

Se o Windows mostrar "O Windows protegeu o computador", clique em **Mais informações** e depois em **Executar assim mesmo**.

Para entrar no servidor do grupo, siga o [TUTORIAL-AMIGOS.md](TUTORIAL-AMIGOS.md): ele cobre o convite do Tailscale, o launcher, a skin e as teclas.

## O que ele faz

| Recurso | Como funciona |
|---|---|
| **Instala tudo** | Java (Eclipse Temurin, na pasta do launcher; o Java do sistema não é alterado), Minecraft, NeoForge e o modpack, conferindo o SHA-1 de cada arquivo. |
| **Atualiza ao abrir** | Antes do menu, confere ao mesmo tempo se há launcher novo e modpack novo e instala os dois à vista, reabrindo sozinho. O **Jogar** confere o modpack de novo antes de abrir o jogo. Detalhes em [Atualização automática](#atualização-automática). |
| **Nick, skin e capa** | Galeria do [SkinMC](https://skinmc.net) dentro do launcher, já na tela de boas-vindas e depois em Personalizar, por temas (`src/shared/gallery.ts`) ou busca, arquivo próprio (arrastar o PNG) e as 12 últimas usadas, com prévia 3D. O servidor de sessão do launcher leva skin e capa a todos os jogadores. |
| **Gráficos por PC** | Analisa a placa de vídeo, o processador, a RAM e o monitor (resolução e Hz) e escolhe um de 6 níveis. O que o jogador muda no jogo continua dele, inclusive outro shader. Veja [Gráficos](#gráficos). |
| **Shaders** | Oito shaders para escolher, com fotos do mesmo lugar do mundo para comparar lado a lado, e o nível recomendado de cada um para o PC. Veja [Shaders](#shaders). |
| **Horizontes** | O terreno a quilômetros de distância, com o mod Distant Horizons. É opcional: o launcher baixa o mod só para quem liga e sugere a configuração para o PC. Veja [Horizontes](#horizontes). |
| **Medidor de FPS** | Uma linha pequena no canto da tela do jogo, com FPS, uso e temperatura do processador e da placa de vídeo. Cada item e o lugar dele são escolhidos no launcher. Veja [Medidor de FPS](#medidor-de-fps). |
| **Teclas do pack** | Aplica o mapa de teclas do modpack sem apagar as teclas que o jogador mudou. Veja [Teclas](#teclas). |
| **Memória automática** | RAM do jogo pela memória do PC: até 6 GB → 3 GB, 8 GB → 4 GB, 12 GB → 5 GB, 16 GB ou mais → 6 GB. Dá para escolher à mão em *Configurações*, dentro do que o PC aguenta. Se o jogo fechar por falta de memória, a janela de erro diz. As medições estão em `src/shared/memory.ts`. |
| **Limpeza de memória sem engasgos** | Em PC com 16 GB ou mais e 8 threads ou mais, o jogo usa o ZGC do Java 21, que limpa a memória com o jogo rodando e devolve ao Windows o que não usa. Nos outros, segue o G1, que gasta menos memória. A regra e as medições estão em `src/shared/jvm.ts`. |
| **Contorno de uma falha do Java** | O Java 21 tem um erro ([JDK-8374307](https://github.com/openjdk/jdk/pull/28966)) que, com muitos mods, deixa partes do jogo no modo lento nos primeiros minutos. O launcher passa `PerMethodRecompilationCutoff` e `PerBytecodeRecompilationCutoff` maiores, em todo PC, e o erro não aparece. |
| **Jogo fechou com erro** | Uma janela diz o que houve e manda os registros para o dono do modpack, com um clique e um Enter. Veja [Quando o jogo fecha com erro](#quando-o-jogo-fecha-com-erro). |
| **Jogar** | Abre o jogo já entrando no servidor do grupo (dá para desligar na tela *Jogar*). Enquanto o jogo está aberto, o launcher fica na bandeja do Windows (opcional). |
| **Idioma** | Português ou inglês (botão 🌐 no menu). O jogo abre no mesmo idioma; quem escolher outro dentro do jogo continua com ele. |

### Telas

| Tela | Para quê |
|---|---|
| **Jogar** | Abrir o jogo e ver o console (saída do Minecraft e do launcher). |
| **Personalizar** | Nick, skin e capa. |
| **Shaders** | O nível de qualidade, os shaders com fotos para comparar e a análise deste PC. |
| **Horizontes** | Ligar o horizonte distante, com a sugestão para este PC, e escolher até onde ver, a distância de renderização e a qualidade. |
| **Sessão** | De onde vêm as skins: só neste PC, hospedando na LAN, ou entrando na sessão de outro launcher ou de um servidor dedicado. Também tem o assistente de servidor dedicado. |
| **Modpack** | Instalar e atualizar um modpack do GitHub, ou publicar o seu. |
| **Versões** | Instalar Java e criar instâncias avulsas de Minecraft + NeoForge. |
| **Configurações** | Uma tela para cada assunto: memória, medidor de FPS, durante o jogo (bandeja e Discord), sons e idioma, e avançado (Java, betas e pasta de dados). |

## Gráficos

Ao clicar em **Jogar**, o launcher escolhe um nível para o PC e o shader do jogador, e aplica o shader, as opções de vídeo (`options.txt`) e as do Sodium (`sodium-options.json`) que o modpack definiu para esse nível em `client.presets`.

O nível manda na distância, nas entidades e nas outras opções do jogo, e no perfil do shader. No Complementary, o padrão do pack:

| Nível | Perfil do Complementary Reimagined |
|---|---|
| Ultra | HIGH |
| Alto | MEDIUM |
| Médio | LOW |
| Baixo | VERYLOW |
| Muito baixo | POTATO |
| Mínimo | desligado |

**A meta de toda sugestão** (`nearGoal`, em `src/shared/shaders.ts`): entregar os quadros que o monitor mostra, no visual mais bonito que consegue isso, e vale para o nível, para cada shader e para o horizonte.

- Das opções, da mais bonita à mais leve, fica a primeira que entrega os Hz do monitor. Se nenhuma entrega, fica a primeira que chega a até 10% do máximo que o PC dá: perder beleza por 3 ou 4 quadros não compensa.
- Abaixo de 120 Hz, a meta tem 25% de folga (60 Hz → 75 FPS), porque sem G-Sync nem FreeSync um quadro atrasado aparece como engasgo.
- Nada abaixo do piso é sugerido: 60 FPS em lugar cheio, ou 85 em monitor de 120 Hz ou mais.

O que entra na conta:

- **Placa de vídeo:** cada modelo tem uma nota numa tabela (GTX 1060 6 GB = 100), com as variantes de notebook. Placa fora da tabela (e fora de PC híbrido) é medida uma vez, ao abrir o launcher, por um teste WebGL de cerca de 5 s; o resultado fica guardado junto com o nome da placa, e a página *Shaders* tem o botão para medir de novo.
- **Monitor:** o custo do shader cresce com a resolução, então mais pixels pedem mais placa. Os Hz são a meta de FPS.
- **Limite de FPS:** depende dos Hz do monitor e do G-Sync ou FreeSync. A regra fica em `src/shared/display.ts`, o que foi aplicado fica em `instância/.mirai-display.json`, e a linha do monitor na página *Shaders* mostra se ele está ligado.
  - **Abaixo de 120 Hz:** o dobro dos Hz (60 Hz → 120 FPS). Passar disso só gasta placa, e limitar nos próprios Hz aumentaria o atraso. Vale uma vez por cima do que o jogador tinha; depois, o que ele mudar fica.
  - **120 Hz ou mais, com G-Sync ou FreeSync ligado:** um pouco abaixo dos Hz (144 Hz → 140 FPS), fila de 1 quadro no Sodium e tela cheia quando a tecnologia só funciona assim. O launcher ajusta na hora, com o menu aberto, e mostra um aviso que só fecha no X.
  - **120 Hz ou mais, com ele desligado:** um aviso ensina a ligar e indica falar com o mirai para ter ajuda. O launcher não liga sozinho, por decisão do grupo. Ele percebe quando o jogador volta para a janela e faz o ajuste.
  - **120 Hz ou mais, sem a tecnologia ou sem resposta do driver:** limite no dobro dos Hz, que em 144 Hz já é "sem limite". Não troca um limite que o jogador escolheu, e não aparece aviso.
  - A leitura é feita no driver da NVIDIA (NVAPI) ou da AMD (ADL), por `src/main/vrr-probe.ts`, e não muda nada nele. Vídeo Intel não é lido. Só a parte da NVIDIA foi testada num PC de verdade.
- **Limites:** a VRAM e a RAM limitam o nível. O processador limita a distância de renderização e as entidades, e o shader fica no máximo um nível acima do nível do processador. Notebook também ganha um pouco de folga, porque esquenta e baixa o clock em sessões longas.
- **Mudanças do jogador:** o launcher grava o que aplicou em `instância/.mirai-graphics.json`. Uma opção que o jogador mudou no jogo fica com ele; as outras seguem o nível. Fixar outro nível reaplica o shader do pack e as opções de vídeo, mas não troca, liga nem desliga um shader que o jogador escolheu. *Restaurar recomendado* volta tudo ao nível.

## Shaders

A página **Shaders** do menu tem duas escolhas:

1. **Nível de qualidade:** automático ou um dos seis.
2. **Shader:** cada um tem fotos do mesmo lugar do mundo, de dia, no fim da tarde e à noite, em cada nível. A foto grande tem uma divisória que o jogador arrasta para comparar com outro shader ou com o jogo sem shader.

**Duas recomendações:** a geral, no alto da página, é a combinação padrão do pack (Complementary no nível deste PC), com um botão que volta a ela. A de cada shader é o nível mais bonito que cumpre a meta acima neste PC (`fitShader`, em `src/shared/shaders.ts`). As duas partem do tempo por quadro medido numa GTX 1660 (`gpuMs`, no catálogo do pack), corrigido pela nota da placa, pela do processador e pela resolução, e respeitam os limites de VRAM e de processador da análise. Shader que não roda bem nem no nível mais leve aparece como pesado.

**O catálogo** vem do modpack (`client.shaders`, gerado do `shaders.json` de lá), então um shader novo ou um ajuste de nível chega sem versão nova do launcher. Só as fotos moram aqui, em `src/renderer/assets/shaders/<id>_<nível>_<cena>.avif`; shader sem foto aparece com um aviso no lugar dela.

**De onde vem cada arquivo:**

| Tipo | Como chega | Hoje |
|---|---|---|
| `pack` | Com o modpack, pelo link do Modrinth | Complementary, Photon, Bliss, Solas e Hysteria |
| `download` | Do endereço oficial do autor, só para quem escolhe, com SHA-1 conferido | Eclipse e Derivative |
| `page` | O autor só libera o download no site dele, e não autoriza ninguém a republicar o arquivo. O launcher abre a página numa janela própria (`src/main/shader-page.ts`), mostra onde clicar, recebe o download, confere e instala. Quem clica, e passa pela verificação do site, é o jogador. Se o site mudar, sobram o *Já baixei* (procura na pasta Downloads) e o *Escolher .zip* | iterationT |

O launcher não hospeda nenhum shader. O que ele baixou fica anotado em `instância/.mirai-shaders.json`. Trocar de shader vale na próxima vez que o jogo abrir; cada shader guarda os ajustes que o jogador fez nele. Se o arquivo de um shader escolhido sumir, o jogo abre com o recomendado.

## Horizontes

A página **Horizontes** liga e configura o [Distant Horizons](https://modrinth.com/mod/distanthorizons), que desenha o terreno a quilômetros com um modelo simplificado. Vem desligado, e quem não liga não baixa nada.

**O par.** O horizonte e a distância de renderização do jogo usam a mesma placa e o mesmo processador, então o launcher escolhe os dois juntos. O que as medições mostraram, na GTX 1660 com o Complementary (28/12/2026, já com as correções do mod do grupo):

- **a qualidade do horizonte é o que pesa:** 1 ms por quadro na Mínima, 2,4 na Baixa, 2,9 na Média e 4,9 na Alta, que também cobra mais do processador;
- **a distância quase não pesa:** de 2 para 4 km, uns 4% dos quadros;
- **a distância de renderização em 8 ou 10 dá o mesmo FPS;** em 12, o jogo engasga mais em movimento. Por isso ela fica em até 10. A exceção é o par mais bonito, que só cabe em PC forte.

**A sugestão** (`fitHorizon`, em `src/shared/horizon.ts`) segue a mesma meta dos gráficos, contando a placa e o processador. Ela testa os pares do pack (`steps`), do mais bonito ao mais leve:

1. baixa a qualidade do horizonte, de Alta a Baixa;
2. encurta para 2 km;
3. se nenhum par ficar acima do piso, baixa um nível dos gráficos, só se o nível estiver no automático;
4. se nem assim couber, sugere deixar desligado e diz o que falta (placa, processador, memória de vídeo ou memória do PC).

**A neblina.** Cada shader esconde o que está longe com uma neblina feita para poucos chunks. Com o horizonte ligado, o launcher troca só essas opções do shader pelas do pack (`fog`), para o terreno distante aparecer sem o clima sumir. Ao desligar, elas voltam.

O que o jogador escolhe à mão vale do jeito dele, com o FPS esperado em cada opção. A página Shaders mostra os números já com o horizonte ligado.

**De onde vêm os dados.** Do modpack (`client.horizon`, gerado do `horizontes.json` de lá): o endereço do mod, as chaves da configuração, os pares e os custos medidos. Versão nova do mod não pede launcher novo. Aqui só moram as fotos, em `src/renderer/assets/horizons/`.

**No jogo** (`src/main/horizon.ts`, ao clicar em Jogar):

- o jar entra em `mods/` com o SHA-1 conferido e sai quando o jogador desliga; o que o launcher pôs fica anotado em `instância/.mirai-horizon.json`. Outra versão posta à mão é trocada pela do pack, porque precisa ser a do servidor;
- a configuração vai para `config/DistantHorizons.toml`, mexendo só nas chaves do launcher. O que o jogador mudar dentro do jogo continua dele, como nos gráficos;
- se o par pedir uma distância de renderização menor, ela baixa enquanto o horizonte está ligado e volta ao valor de antes quando ele é desligado;
- se o download falhar, o jogo abre sem o horizonte.

O terreno que o servidor envia fica guardado no PC, e a página tem um botão para apagar.

## Fluidez: upscaler e resposta rápida

Os dois são do mod do grupo (parte Fluidez do Survival Plus) e servem em NVIDIA, AMD e Intel. O launcher decide e grava `config/survivalplus-fluidez.json`; o mod relê o arquivo sozinho, então a mudança vale com o jogo aberto.

- **Upscaler:** o mundo é desenhado a 77% ou 67% do tamanho da tela e ampliado com o FSR 1 da AMD, antes do inventário e do chat, que continuam nítidos.
- **Resposta rápida:** o jogo lê o mouse o mais tarde que dá, em vez de deixar quadros prontos na fila da placa. Vem ligada em todo PC, porque só age quando a placa é o limite.

**O tamanho da imagem faz parte da sugestão** (`src/shared/fluidity.ts`), junto com o nível do shader, a distância de renderização e o horizonte. Cada tamanho menor custa uma parte de nível em beleza (`loss`, no `fluidez.json` do pack): com 0,5, um nível com a imagem a 77% ainda vence o nível de baixo com ela inteira. Em telas acima de 1080p o desconto é menor, porque sobra mais pixel. Os pares do horizonte têm o mesmo desconto (`loss`, no `horizontes.json`), e assim tudo concorre na mesma régua. A conta do FPS diminui só a parte do tempo que depende dos pixels, medida em cada shader. Por isso, num PC em que o processador é o limite, a imagem fica inteira.

A página Shaders mostra a sugestão, o FPS de cada tamanho e a chave da resposta rápida. Um shader escolhido dentro do jogo não passou pela conta: a imagem dele fica inteira, a não ser que o jogador peça outra. Pack sem o bloco `client.fluidity` segue com a imagem inteira.

**A janela de carregamento do NeoForge fica desligada para todo mundo** (`earlyWindowControl`, no `config/fml.toml`; `withoutLoadingWindow`, em `src/shared/fluidity.ts`). Com ela, só a primeira imagem grande do jogo sai rápida na placa: ligou o upscaler, apertou F11 ou mudou a janela, e o mundo fica uns 20% mais lento (medido na GTX 1660). O mod do grupo abre a janela do jogo do mesmo jeito que ela abria. Como nada aparece enquanto o jogo carrega, o launcher continua na tela com "Abrindo o jogo..." e só vai para a bandeja quando a janela do jogo existe (`opening`, no `game:state`, lido do log). Em AMD e Intel não há medição: ela sai em todas porque é o mais seguro.

## Quando o jogo fecha com erro

O launcher volta à tela com o motivo (memória, driver de vídeo, a linha do erro que o jogo anotou) e o botão **Mandar para o mirai**. Ele junta tudo num `.zip`, mostra o que vai e espera o Enter, com um campo opcional para dizer o que se estava fazendo.

**Quando conta como erro** (`isCrash`, em `src/shared/crash.ts`): código de saída diferente de zero, ou saída normal com um relatório novo em `crash-reports` (a tela de erro do NeoForge). Fechar pelo launcher, sair pelo menu do jogo ou desligar o Windows não conta.

**O que vai** (`src/main/crash.ts`): o relatório do jogo ou do Java, o `latest.log` e o `debug.log` da partida, a saída do jogo, as configurações de gráficos, a lista de mods comparada com a do pack e um resumo do PC. Arquivo grande vai só com o começo e o fim. A chave da sessão, as senhas, o id do launcher e o nome do usuário do Windows saem do texto antes de o arquivo existir (`redact`). O chat da partida vai junto, e a janela avisa.

**Como chega:** o Discord não deixa um programa anexar um arquivo numa conversa em nome do jogador. Por isso o launcher manda ao servidor de sessão (`POST /mirai/report`, com o token do jogador, até 9 MB e 5 por hora), que guarda em `relatos/`, e o bot do servidor entrega na mensagem direta do dono, com o `.zip` anexado. Se o servidor não responde, o arquivo fica copiado e a janela leva à conversa no Discord: Ctrl+V e Enter. Os últimos 5 ficam em `%APPDATA%\MiraiLauncher\relatos`.

Quem recebe é `reportsTo`, no preset. Em outro modpack, a janela só mostra o arquivo.

## Medidor de FPS

*Configurações › Medidor de FPS* liga o medidor, escolhe o lugar (cinco posições, numa prévia) e o que aparece: FPS, uso do processador, temperatura do processador, uso da placa de vídeo e temperatura dela, cada um à parte. Quem desenha é o mod do grupo, dentro do jogo; o launcher só grava `config/survivalplus-medidor.json` na instância (`src/shared/hud.ts`), e o jogo aplica a mudança em até 3 segundos, sem reabrir.

A temperatura do processador só aparece com o MSI Afterburner, o HWiNFO ou o Core Temp aberto: o Windows não a informa a um programa comum.

## Teclas

O modpack publica um mapa de teclas (`client.keybinds`: `revision`, `keys`, `guiOnly`). O launcher só mexe nas linhas `key_*` do `options.txt`, e só quando o `revision` muda. O registro do que ele aplicou fica em `instância/.mirai-keys.json`. Para cada ação:

- se o jogador não mudou a tecla, ela recebe a do mapa novo;
- se o jogador mudou e o pack também mudou essa ação, vale o mapa novo;
- se o jogador mudou e o pack não, a tecla do jogador fica, a menos que colida com outra ação no mesmo contexto (no mundo ou com tela aberta).

O log do launcher lista o que trocou e o que manteve.

## Launcher pré-configurado para um grupo (preset)

O arquivo `src/shared/preset.ts` define o que vem embutido no instalador: o repositório do modpack, o endereço do servidor de sessão e o servidor Minecraft do grupo. Hoje ele aponta para o Survival Plus (`II-mirai-II/survival-plus`, branch `main`) e para a máquina do grupo no Tailscale. `retiredModpacks` lista modpacks antigos do grupo: quem ainda estiver num deles passa para o atual. Com o preset preenchido, quem instala o launcher:

1. vê uma tela de boas-vindas que pede só o **nick** (e a **senha da sessão**, se o servidor exigir). A senha e o nick são conferidos ali mesmo;
2. clica em **Começar**: o modpack e o Java são instalados sozinhos;
3. clica em **Jogar**: o jogo abre **entrando no servidor**.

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
- `url` (https) é opcional, para arquivos fora do repositório (ex.: um mod no CDN do Modrinth ou um asset de Release; o GitHub limita arquivos a 100 MB).
- `client` é opcional: resource packs ligados por padrão, níveis de gráficos (`presets`, `videoBaseline`), shaders para escolher (`shaders`) e o mapa de teclas (`keybinds`). O Survival Plus gera tudo isso com `node tools/build.mjs` (veja o README de lá).

**Dono do modpack:** use a seção *Publicar o seu modpack* da aba Modpack. Escolha a pasta do repositório, preencha nome/versão/Minecraft/NeoForge e o launcher gera o `mirai-pack.json` com todos os hashes. Depois: `git add . && git commit && git push`. **Aumente a versão a cada publicação.** O Survival Plus não usa esse botão, porque tem o próprio script de build (o botão só enxerga arquivos locais e apagaria os links do Modrinth).

Regras de segurança da sincronização:

- Só são removidos arquivos que o próprio launcher instalou e que saíram do manifesto, e apenas se continuarem idênticos ao instalado (edição do usuário é preservada).
- Mods que você colocou à mão em `mods/` **nunca** são tocados.
- Caminhos absolutos ou com `..` no manifesto são recusados.
- Repositório privado: salve um token de leitura (Contents: read). Ele fica criptografado pelo Windows e só é enviado ao GitHub.
- O GitHub pode manter o `raw.githubusercontent.com` em cache por alguns minutos depois de um push.

Guia completo: [MODPACK-GITHUB.md](MODPACK-GITHUB.md).

## Skins para todos (LAN e servidor dedicado)

Todos os jogos precisam usar o **mesmo servidor de sessão** (compatível com Yggdrasil, via [authlib-injector](https://github.com/yushijinhun/authlib-injector)). O launcher embute esse servidor.

| Modo | O que faz |
|---|---|
| **Solo** | Servidor de skins só na sua máquina. |
| **Hospedar na LAN** | Sobe o servidor na rede e anuncia por broadcast UDP (porta 25586). No jogo, abra o mundo para LAN. |
| **Entrar numa sessão** | Lista os hosts encontrados na LAN, ou aceita o endereço `host:porta` de outro launcher ou de um servidor dedicado. É o modo do Survival Plus. |

Para jogar junto na LAN: o host ativa *Hospedar na LAN*, clica em *Jogar* e usa "Abrir para LAN"; os outros escolhem *Entrar numa sessão*, clicam no host e clicam em *Jogar*. Na primeira vez, o firewall do Windows pede permissão (permita para redes privadas).

### Servidor dedicado

Na aba **Sessão → Servidor dedicado**, o assistente instala o servidor NeoForge, copia o authlib-injector, aponta o `-javaagent` em `user_jvm_args.txt` e ajusta `server.properties` (`online-mode=true`, `enforce-secure-profile=false`). O aceite do EULA da Mojang é seu.

O servidor de sessão roda ao lado, como processo Node 20+ (arquivo único):

```
node mirai-session-server.cjs --public-host meu.dominio --port 25585 [--password segredo]
```

`--public-host` é obrigatório: é o endereço que vai dentro das URLs de skin que os outros clientes baixam. Libere no firewall a porta da sessão (25585) e a do jogo (25565).

Operadora com CGNAT: se ela entrega IPv6 e todos os jogadores têm IPv6, dá para conectar direto pelo IPv6, com um nome de DDNS e o servidor de sessão com `--host ::`; se ela liberar duas portas externas, também dá para conectar direto; sem nenhum dos dois, use uma rede privada do Tailscale. Os três roteiros estão no [SERVIDOR-DEDICADO.md](SERVIDOR-DEDICADO.md). A montagem real do Survival Plus (Tailscale, horários, Discord, atualização automática) está em `servidor-linux/` no repositório do modpack.

**Whitelist:** com `--minecraft <pasta do servidor>`, o servidor de sessão diz ao launcher se o nick está liberado (`POST /mirai/access`, com o token do jogador). O Jogar pergunta depois de conferir o resto (modpack, Java, sessão e nick) e antes de abrir o jogo:

- **Não liberado:** a janela *Falta só o mirai te liberar* (`AccessDialog.tsx`) fica perguntando a cada 8 s e libera o Jogar na hora. O nick vai para `pedidos-liberacao.txt`, na pasta de dados, e o `discord-liberar.py` do repositório do modpack avisa o dono no Discord.
- **Liberado com outras maiúsculas:** a janela oferece trocar para o nick certo.
- **Sem resposta, ou sessão antiga ou sem `--minecraft`:** o jogo abre como sempre.

As capas viajam pelo mesmo caminho das skins. Um servidor dedicado já instalado precisa receber o `mirai-session-server.cjs` novo; com o antigo nada quebra, mas as capas não aparecem.

Modelo de confiança: cada nickname pertence à primeira instalação do launcher que o registrou, para sempre (sem diferença entre maiúsculas e minúsculas); o dono do servidor libera um nick escrevendo-o em `liberar-nicks.txt`, na pasta de dados da sessão. Quem tem conta original e joga por outro launcher entra pela lista `contas-mojang.txt`, e quem confirma é a Mojang (veja o [SERVIDOR-DEDICADO.md](SERVIDOR-DEDICADO.md)). Quem alcança o servidor de sessão ainda pode registrar nicks livres. Em servidores expostos à internet, use `--password`. Com Tailscale, limite as portas na política de acesso: o ufw não filtra o que chega pela `tailscale0` (veja o [SERVIDOR-DEDICADO.md](SERVIDOR-DEDICADO.md)).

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

**Idiomas:** as traduções ficam em `src/shared/locales/` (`pt.ts` é a referência; o TypeScript recusa compilar um idioma com chave faltando). Ao clicar em *Jogar*, o launcher grava `lang:pt_br` ou `lang:en_us` no `options.txt` da instância, a menos que o jogador tenha escolhido outro idioma no jogo.

### Atualização automática

O launcher se atualiza sozinho pelos Releases deste repositório (`electron-updater`, código em `src/main/updater.ts`, origem em `publish` do `electron-builder.yml`).

- **Ao abrir**, antes do menu, a tela *Procurando atualizações* confere ao mesmo tempo o `latest.yml` do último Release e o modpack, com uma linha de status para cada um. A tela espera no máximo 20 s e oferece *Continuar sem esperar* depois de 5 s. O download é diferencial (pelo `.blockmap`): só baixa o que mudou.
- **Havendo launcher novo**, a tela *Atualizando o launcher* mostra o download. Depois mostra *Instalando o launcher X*: o launcher chama o instalador ele mesmo, sem o modo silencioso, e fecha. O instalador mostra só a janela de progresso, sem perguntas, e no fim abre o launcher já atualizado, que avisa *Launcher atualizado para a versão X* com o link *O que mudou*. O modpack é conferido de novo nessa reabertura.
- **Instalação "para todos os usuários"**: a permissão do Windows (UAC) é pedida com o launcher ainda aberto, que avisa para clicar em *Sim*. Se a pessoa disser *Não*, o launcher continua aberto e oferece *Tentar de novo* ou *Agora não*. O modo vem do registro do instalador (`HKLM`/`HKCU\Software\{GUID}`), não da permissão de escrita na pasta.
- **Com o launcher aberto**, a checagem se repete a cada 4 h, 15 min depois de um erro, e ao voltar para a janela se a última tiver mais de 2 h. Uma versão achada assim não interrompe nada: um aviso no canto mostra o download e depois *Atualizar agora*. Se ninguém clicar, ela entra na próxima abertura, de forma visível. Fechar o launcher nunca instala nada escondido.
- **Marcador** `update-pending.json` (pasta de dados): gravado antes de chamar o instalador, diz na abertura seguinte se a versão entrou, se o instalador ainda está rodando (quem abre o atalho no meio só fecha, e o instalador reabre) ou se não terminou. Depois de 2 tentativas sem sucesso para a mesma versão, a abertura para de tentar sozinha e fica o botão *Tentar de novo*.
- **Modpack**: sem launcher novo, e com o pack já instalado mas desatualizado (ou com arquivo faltando), mostra *Atualizando o Survival Plus* antes do menu. A primeira instalação continua nas boas-vindas; com o jogo aberto, nada é tocado. O pack é conferido de novo a cada 30 min no menu e **sempre ao clicar em Jogar**: se o servidor mudou de versão, atualiza antes de abrir. Sem resposta do GitHub, o menu avisa e o *Jogar* abre com a versão instalada.
- **Logs** na pasta de dados: `updater.log` (esta abertura; a anterior fica em `updater.old.log`), com o tempo de cada fase do launcher e do modpack, e `update-install.log`, escrito pelo próprio instalador (incluindo a reabertura).

**Publicar uma versão:**

1. Suba a `version` do `package.json` (semver: `2.4.0` → `2.4.1`). Ela precisa ser maior que a anterior, ou ninguém recebe.
2. Faça o commit e o `git push`, e rode `npm run release` (com o `gh` logado: `gh auth login`). Ele gera o instalador e cria o Release `v<versão>` com o instalador, o `.blockmap` e o `latest.yml`, depois confere pela URL pública que o `latest.yml` bate com o instalador (`scripts/release.mjs`).
3. Pronto: cada launcher instalado se atualiza ao abrir.

Para testar sem publicar: `MIRAI_UPDATE_URL=<pasta HTTP com latest.yml>` troca a origem, `MIRAI_UPDATE_DRY=1` faz tudo menos instalar e `MIRAI_UPDATE_RECHECK_MS=<ms>` encurta a checagem periódica. Versões de teste saem do mesmo código com `npx electron-builder --win --x64 --publish never -c.extraMetadata.version=2.4.90 -c.directories.output=<pasta>`.

> No VS Code, se a variável `ELECTRON_RUN_AS_NODE=1` estiver definida no terminal, remova-a antes de rodar o Electron (`Remove-Item Env:\ELECTRON_RUN_AS_NODE`), ou o app abre como Node puro.

Estrutura: `src/main` (processo principal), `src/preload`, `src/renderer` (React), `src/shared` (tipos, contrato IPC e a lógica pura de gráficos, teclas e memória, coberta pelos testes em `tests/`), `src/session-server` (servidor de sessão; não depende do Electron).

**Smoke tests reais** (rodam sob o Electron, com dados isolados em `SMOKE_DIR`; compile com `BUILD_SMOKE=1 npx electron-vite build` e abra por `node ../mirai-pack/tools/janela.mjs -- node_modules/electron/dist/electron.exe out/main/<teste>.js`, que não mostra a janela na tela):

| Script | O que cobre |
|---|---|
| `scripts/smoke.ts` | Instala Java 25 e Minecraft + NeoForge de verdade e abre o jogo com o authlib-injector (`SMOKE_STEPS=java25,install,launch`). |
| `scripts/modpack-smoke.ts` | Gerar manifesto → instalar → atualizar → remover, contra um servidor HTTP local (`MIRAI_RAW_BASE_URL`, hook só para testes). |
| `scripts/ui-smoke.ts` | Abre a janela real, percorre todas as telas e salva screenshots. Com `SMOKE_UPDATE=1`, também cada estado da atualização do launcher (baixando, pronta, pedindo permissão, negada, atualizado). Com `SMOKE_ACCESS=1`, as janelas de liberação na whitelist, contra um servidor de sessão local. Com `SMOKE_CRASH=1`, a janela de erro do jogo, até o relato chegar a um servidor de sessão local. Com `SMOKE_VRR=1`, os avisos de G-Sync e FreeSync (precisa de um monitor de 120 Hz ou mais). |
| `scripts/startup-smoke.ts` | Abre a janela real com uma cópia da pasta de dados (`SMOKE_DIR/MiraiLauncher`) e confere a abertura: *Procurando atualizações* (com as linhas de status) → *Atualizando o Survival Plus* (se o pack estiver atrás) → menu, com o tempo de cada tela. |

Use um `SMOKE_DIR` curto: caminhos acima de 260 caracteres quebram o carregamento das DLLs do LWJGL no Windows. Lembre de remover `ELECTRON_RUN_AS_NODE` do ambiente (veja acima).

Notas técnicas:

- `@xmcl/installer` ≥ 6.3.1 importa `@xmcl/core/utils`, que o `@xmcl/core` não exporta (bug upstream). O `electron.vite.config.ts` embute os dois pacotes e redireciona esse import para `src/main/shims/xmcl-core-utils.ts`. Além disso, `@xmcl/unzip@2.2.0` foi publicado com uma dependência `workspace:` quebrada, contornada com `overrides` no `package.json`.
- O classpath do NeoForge pode passar do limite de linha de comando do Windows; nesse caso os argumentos vão por `@argfile`, codificado em cp1252 (é assim que o `java.exe` lê o arquivo no Windows). Veja `src/main/java-args.ts`.
- O authlib-injector (AGPL-3.0) é baixado em execução, não embutido.
