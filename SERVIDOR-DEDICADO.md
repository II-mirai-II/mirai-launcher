# Servidor dedicado com skins (Linux 24/7)

Guia para montar uma máquina Linux sempre ligada como servidor de testes do Mirai Launcher, para devs em cidades diferentes entrarem no mesmo mundo e verem as skins uns dos outros. Complementa o [README](README.md).

> **Montagem real do grupo:** o servidor do Survival Plus segue este roteiro com Tailscale, mais horários de energia, Wake-on-LAN, Discord e atualização automática do pack. A configuração completa (scripts, unidades systemd, `LEIA-ME.txt`) está em `servidor-linux/` no repositório [II-mirai-II/survival-plus](https://github.com/II-mirai-II/survival-plus).

> **Status:** os componentes foram testados separadamente (servidor de sessão, authlib-injector no cliente, instalação do NeoForge). Este roteiro completo em Linux, com vários jogadores remotos, **ainda não foi testado de ponta a ponta**. Se algo divergir, ajuste e documente aqui.

## Como funciona

São **dois serviços** na máquina Linux, mais o launcher em cada dev:

| Peça | Porta (TCP) | Função |
|---|---|---|
| Servidor Minecraft NeoForge | 25565 | O mundo. Fica ligado 24/7. |
| Servidor de sessão Mirai (`mirai-session-server.cjs`) | 25585 | Guarda nick + skin de cada jogador e assina o perfil que o servidor entrega aos outros. |
| Launcher de cada dev (Windows) | — | Registra nick/skin no servidor de sessão e abre o jogo apontando para ele. |

O servidor Minecraft usa `online-mode=true` **com o authlib-injector**, que redireciona a validação de jogadores para o nosso servidor de sessão, e não para a Mojang. Por isso funciona sem conta Microsoft, e as skins chegam a todos. `online-mode=false` desligaria as skins.

A URL de cada skin vai dentro do perfil assinado e é baixada pelos **outros clientes**. Por isso o servidor de sessão precisa de um endereço **público** (`--public-host`).

## Pré-requisitos

- Linux com acesso SSH, Java compatível com a versão escolhida (21 para Minecraft 1.21.x; 25 para 26.x) e **Node.js 20+** (só para o servidor de sessão).
- Roteador com **25565/TCP** e **25585/TCP** encaminhadas para a máquina e um **IP público fixo** ou, melhor, um **domínio/DDNS** (ex.: `testes.exemplo.com`). Use-o como `SEU_HOST` abaixo.
  - **Operadora com CGNAT, mas com IPv6** (e todos os jogadores com IPv6)? Siga antes a seção [CGNAT com IPv6 nativo](#cgnat-com-ipv6-nativo). É o melhor caso: conexão direta, nada a encaminhar e nada a instalar nos jogadores.
  - **Operadora com CGNAT que liberou portas específicas** (ex.: externas 1025 e 1026)? Siga antes a seção [CGNAT com portas liberadas pela operadora](#cgnat-com-portas-liberadas-pela-operadora). Também é conexão direta, sem nada a instalar nos jogadores.
  - **CGNAT sem IPv6 e sem nenhuma porta liberada?** Siga antes a seção [Sem IP público (CGNAT): Tailscale](#sem-ip-público-cgnat-tailscale).
- **Decida a versão** (Minecraft + NeoForge) e use **exatamente a mesma** nos launchers de todos. Se usam um modpack, é a do `mirai-pack.json`.

## CGNAT com IPv6 nativo

O CGNAT só existe no IPv4. Se a operadora também entrega **IPv6**, cada aparelho da casa tem endereço próprio na internet e o servidor recebe conexões direto: sem encaminhar portas, sem relay e sem instalar nada nos jogadores. O requisito é que **todos os jogadores tenham IPv6**; cada um confere em <https://test-ipv6.com>.

> **Status:** este roteiro ainda **não foi testado** de ponta a ponta.

### 1. Conferir o IPv6 do servidor

```bash
ip -6 addr show scope global
```

Deve aparecer um endereço `2xxx:…` sem a marca `temporary`. Se não houver nenhum, ative os anúncios do roteador no netplan (`accept-ra: true` na interface) e rode `sudo netplan apply`.

### 2. Um nome que acompanhe o IPv6 (DDNS)

O prefixo IPv6 da operadora pode mudar, e o launcher não aceita IPv6 digitado direto. Use como `SEU_HOST` um nome de DDNS **só com IPv6 (registro AAAA)**, por exemplo uma zona gratuita do [dynv6](https://dynv6.com):

- Não deixe registro IPv4 (A) nesse nome: ele apontaria para o IP do CGNAT, e o Java tentaria por ali.
- O DDNS do roteador não serve: ele publica o endereço do próprio roteador, não o do servidor.

Quem atualiza o nome é o próprio servidor. Exemplo com o dynv6 (`/opt/mirai/ddns/atualizar.sh`, token em `/opt/mirai/ddns/token` com `chmod 600`):

```bash
#!/bin/sh
ZONA=testes.dynv6.net
DIR=/opt/mirai/ddns
ATUAL=$(ip -6 -o addr show scope global -temporary -deprecated | awk '{print $4}' | cut -d/ -f1 | grep '^[23]' | head -n1)
[ -n "$ATUAL" ] || exit 0
[ "$ATUAL" = "$(cat "$DIR/ultimo" 2>/dev/null)" ] && exit 0
curl -fsS "https://dynv6.com/api/update?zone=$ZONA&token=$(cat "$DIR/token")&ipv6=$ATUAL&ipv4=-" && echo "$ATUAL" > "$DIR/ultimo"
```

O `ipv4=-` garante que o nome não tenha registro A. Rode o script ao ligar e a cada 5 minutos (cron do usuário `mirai`: `@reboot` e `*/5 * * * *`, ou um timer do systemd).

### 3. Firewall: o servidor fica na internet

Com IPv6 não há NAT protegendo a máquina: qualquer porta aberta fica alcançável de fora. Libere só o jogo e a sessão, e deixe o SSH apenas para a rede de casa (no lugar do passo 8):

```bash
sudo ufw default deny incoming
sudo ufw allow from 192.168.0.0/24 to any port 22 proto tcp   # sua rede local
sudo ufw allow 25565/tcp
sudo ufw allow 25585/tcp
sudo ufw enable
```

Se estiver conectado por SSH, crie a regra do SSH **antes** do `enable`.

### 4. Servidor de sessão em IPv6

O padrão `--host 0.0.0.0` só atende IPv4. Nos passos 7 e 9 acrescente `--host ::`, que atende IPv4 e IPv6, e use o nome do DDNS:

```
--public-host testes.dynv6.net --host :: --port 25585
```

O Minecraft já escuta nos dois com `server-ip=` vazio (o padrão). Não use `-Djava.net.preferIPv4Stack=true`.

### 5. Roteador

Não há porta para encaminhar. Mas o roteador da operadora pode ter um **firewall IPv6** que barra conexões vindas de fora. Se o teste abaixo falhar, procure "firewall IPv6"/"filtro IPv6" no roteador ou peça à operadora para liberar a entrada IPv6 até o servidor. Se não houver a opção e a operadora não liberar, use o [Tailscale](#sem-ip-público-cgnat-tailscale): ele funciona mesmo com esse bloqueio.

> Caso real: um ONT Huawei EG8145V5 com o usuário comum da operadora descartava toda conexão IPv6 de entrada, sem opção no painel. Um traceroute de fora parava no endereço WAN do próprio ONT, e nada chegava ao servidor. A operadora não liberou e o grupo passou para o Tailscale.

### 6. Testar de fora

Num celular em dados móveis, com o Wi-Fi desligado (as operadoras móveis costumam ter IPv6), abra o endereço abaixo. Um teste automático de fora também serve: o [Globalping](https://globalping.io) faz HTTP e traceroute por IPv6 a partir de várias cidades. O check-host.net não aceita IPv6.

```
http://SEU_HOST:25585/mirai/info
```

Deve responder com o nome do servidor. Os jogadores usam só `SEU_HOST`: no launcher (*Sessão → Entrar numa sessão*, porta padrão 25585) e no jogo (porta padrão 25565). De dentro de casa funciona igual: no IPv6 não existe o problema de *NAT loopback*.

## CGNAT com portas liberadas pela operadora

Algumas operadoras com CGNAT liberam, a pedido, um par de portas externas no IP público compartilhado. Duas portas bastam: uma para o Minecraft e uma para o servidor de sessão. A conexão é direta, sem relay, e os jogadores não instalam nada além do launcher.

> **Status:** este roteiro ainda **não foi testado** de ponta a ponta.

O exemplo abaixo usa as externas **1026** (Minecraft) e **1025** (sessão); troque pelas suas.

### 1. Portas internas iguais às externas

Peça à operadora (ou configure, se a escolha for sua) que cada porta externa aponte para a **mesma** porta interna, e use essas portas nos serviços:

| Serviço | Porta externa | Porta interna | Onde configurar |
|---|---|---|---|
| Minecraft | 1026 | 1026 | `server-port=1026` em `server.properties` (passo 5) |
| Servidor de sessão | 1025 | 1025 | `--port 1025` (passos 7 e 9) |

Com isso, o passo a passo abaixo muda só nas portas:

- **Passo 6:** `-javaagent:authlib-injector.jar=http://127.0.0.1:1025`
- **Passos 7 e 9:** `--public-host "$SEU_HOST" --port 1025`
- **Passo 8:** `sudo ufw allow 1026/tcp` e `sudo ufw allow 1025/tcp`
- **Jogadores:** `SEU_HOST:1025` no launcher (*Sessão → Entrar numa sessão*) e `SEU_HOST:1026` no jogo.

Se a operadora **não** deixar escolher a porta interna, mantenha as portas padrão nos serviços e informe a externa ao servidor de sessão com `--public-port 1025`: é ela que vai nas URLs de skin. Os jogadores usam as portas externas do mesmo jeito.

### 2. Encaminhar no seu roteador

A porta "interna" da operadora normalmente chega no **seu roteador**, não na máquina Linux. Encaminhe nele 1025/TCP e 1026/TCP para o IP local do servidor (e fixe esse IP local no roteador).

### 3. Endereço (`SEU_HOST`)

Em CGNAT o IP público é compartilhado e pode mudar. Pergunte à operadora se o IP das portas liberadas é fixo. Se não for, use um **DDNS** como `SEU_HOST`: o endereço dos jogadores e o `--public-host` deixam de depender do IP. Se o IP mudar e as portas pararem de responder, a liberação provavelmente estava presa ao IP antigo; fale com a operadora.

### 4. Jogar de dentro da própria rede

Quem está na mesma rede do servidor geralmente **não** consegue acessar o endereço público de dentro de casa. Nesse PC, aponte `SEU_HOST` para o IP local do servidor no arquivo `C:\Windows\System32\drivers\etc\hosts` (como administrador):

```
192.168.0.50    testes.exemplo.com
```

Isso exige um nome (DDNS/domínio) como `SEU_HOST` e portas internas iguais às externas (item 1); com as duas coisas, esse PC usa os mesmos endereços dos demais e baixa as skins normalmente.

### 5. Testar de fora

Com o servidor de sessão no ar, abra de **fora** da sua rede (um celular em dados móveis serve):

```
http://SEU_HOST:1025/mirai/info
```

Deve responder com o nome do servidor. Se não responder, confira nesta ordem: serviço rodando, `ufw`, encaminhamento no seu roteador, liberação da operadora.

O servidor fica exposto à internet: use `--password` na sessão e a whitelist do Minecraft (`white-list=true`). Veja "Segurança" mais abaixo.

## Sem IP público (CGNAT): Tailscale

Com CGNAT, ninguém de fora consegue abrir conexão até o servidor. A saída é colocar o servidor e o PC de cada jogador numa rede privada do [Tailscale](https://tailscale.com): ele tenta ligar os PCs **diretamente** (menor latência) e só usa um relay quando os NATs das duas pontas não deixam. O launcher não muda: ele só passa a usar o endereço do servidor nessa rede.

> **Status:** este roteiro ainda **não foi testado** de ponta a ponta. O plano gratuito do Tailscale limita usuários e dispositivos, não conexões simultâneas; confira os números atuais na página de preços.

### No servidor Linux

1. Instale e entre na rede (o segundo comando mostra um link de login):

   ```bash
   curl -fsSL https://tailscale.com/install.sh | sh
   sudo tailscale up
   ```

2. Anote o endereço do servidor na rede privada. **É ele o `SEU_HOST` em todo o resto deste guia:**

   ```bash
   tailscale ip -4      # algo como 100.x.y.z
   ```

   Use o IP, e não o nome da máquina: ele é fixo e é o mesmo para todos os jogadores.

3. No painel do Tailscale (<https://login.tailscale.com/admin/machines>), abra o menu da máquina do servidor e escolha **Disable key expiry**. Sem isso o servidor sai da rede quando a chave expirar.

4. Siga o passo a passo abaixo normalmente, com estas diferenças:
   - **Passo 8 (firewall):** libere as portas só pela interface da rede privada, e não encaminhe nada no roteador:

     ```bash
     sudo ufw allow in on tailscale0 to any port 25565 proto tcp
     sudo ufw allow in on tailscale0 to any port 25585 proto tcp
     sudo ufw allow 41641/udp     # ajuda o Tailscale a conectar direto, sem relay
     ```

   - **Passo 9 (systemd):** na unit `mirai-session.service`, use `After=network.target tailscaled.service`.

5. **Limite as portas na política do Tailscale (obrigatório se houver convidados que você não conhece bem).** No Linux, o Tailscale aceita tudo o que chega pela `tailscale0` numa regra própria (`ts-input`) que roda **antes** do ufw: as regras `on tailscale0` acima não filtram nada, e cada convidado alcança **todas** as portas do servidor (SSH incluído). O filtro de verdade é a política de acesso, em <https://login.tailscale.com/admin/acls>:

   ```json
   {
     "hosts": { "servidor": "100.x.y.z" },
     "grants": [
       { "src": ["autogroup:member"], "dst": ["*"], "ip": ["*"] },
       { "src": ["autogroup:shared"], "dst": ["servidor"], "ip": ["tcp:25565", "tcp:25585"] }
     ]
   }
   ```

   A primeira regra mantém o acesso total das máquinas da sua própria conta; a segunda deixa quem recebeu o compartilhamento só no jogo e na sessão. Se o modpack tiver o **Simple Voice Chat**, acrescente `"udp:24454"` à lista da segunda regra (a voz usa essa porta UDP) e libere a mesma porta no firewall do servidor. Mesmo assim, deixe o SSH só com chave fora da rede de casa (no `sshd_config`: `PasswordAuthentication no` e um bloco `Match Address 192.168.x.0/24` com `PasswordAuthentication yes`).

### Para cada jogador (Windows)

1. Instalar o Tailscale (<https://tailscale.com/download>) e criar a própria conta gratuita.
2. O dono do servidor compartilha **só a máquina do servidor**: no painel, menu da máquina → **Share** → enviar o convite. O jogador aceita. Assim cada um enxerga apenas o servidor, e não os PCs dos outros.
3. Seguir o "Passo a passo para cada dev" mais abaixo usando o IP `100.x.y.z` no lugar de `testes.exemplo.com`, tanto no launcher (`100.x.y.z:25585`) quanto no jogo (`100.x.y.z`). O Tailscale precisa estar ligado enquanto joga.

### Conferir a latência

No PC do jogador:

```
tailscale ping 100.x.y.z
```

A resposta termina em `via <ip>:<porta>` quando a conexão é **direta**, ou em `via DERP(...)` quando está passando por **relay**. As primeiras respostas costumam vir por relay até a conexão direta se estabelecer. Se ficar sempre em relay, é a combinação dos NATs das duas pontas; vale ativar o IPv6 no roteador de casa e testar de novo.

## Passo a passo no servidor Linux

Os comandos abaixo assumem `/opt/mirai`, usuário `mirai` e as variáveis:

```bash
NEOFORGE=21.1.252        # a versão escolhida
SEU_HOST=testes.exemplo.com
SENHA=troque-esta-senha  # senha da sessão
```

### 1. Usuário e pastas

```bash
sudo useradd -m -r -s /bin/bash mirai
sudo mkdir -p /opt/mirai/server /opt/mirai/session
sudo chown -R mirai:mirai /opt/mirai
sudo -iu mirai
cd /opt/mirai/server
```

### 2. Instalar o servidor NeoForge

```bash
curl -fLO "https://maven.neoforged.net/releases/net/neoforged/neoforge/$NEOFORGE/neoforge-$NEOFORGE-installer.jar"
java -jar neoforge-$NEOFORGE-installer.jar --installServer
```

Isso cria `run.sh`, `user_jvm_args.txt` e as bibliotecas.

### 3. EULA (decisão sua)

Leia o EULA da Mojang em <https://www.minecraft.net/eula>. Se concordar:

```bash
echo "eula=true" > eula.txt
```

### 4. Mods

Copie para `/opt/mirai/server/mods/` os **mesmos mods** do modpack (o launcher não sincroniza o servidor). Dica: clone o repositório do modpack e copie a pasta `mods/`:

```bash
git clone https://github.com/DONO/REPO.git /tmp/pack && cp /tmp/pack/mods/*.jar mods/
```

Para atualizar o pack no servidor, repita e reinicie o servidor.

### 5. `server.properties`

Rode o servidor uma vez (`./run.sh`, depois `stop`) para ele gerar o arquivo e então ajuste:

```properties
online-mode=true
enforce-secure-profile=false
```

`enforce-secure-profile=false` é obrigatório: os clientes não têm chaves de chat da Mojang.

### 6. authlib-injector no servidor

```bash
cd /opt/mirai/server
URL=$(curl -s https://authlib-injector.yushi.moe/artifact/latest.json | grep -o '"download_url": *"[^"]*"' | cut -d'"' -f4)
curl -fL "$URL" -o authlib-injector.jar
```

Edite `user_jvm_args.txt` e acrescente (e ajuste a memória, se quiser):

```
-Xmx4G
-javaagent:authlib-injector.jar=http://127.0.0.1:25585
```

> Aqui o endereço é **`127.0.0.1`** de propósito: o servidor Minecraft fala com o servidor de sessão na própria máquina, sem depender de o roteador fazer *NAT loopback*. O endereço **público** só importa no passo 7.

### 7. Servidor de sessão Mirai

Obtenha o arquivo `mirai-session-server.cjs`:

- do build do projeto: `npm run build:session` → `out/session-server/mirai-session-server.cjs`; ou
- da pasta `resources\session-server\` onde o launcher foi instalado no Windows;

e copie para `/opt/mirai/session/`. Teste manualmente:

```bash
cd /opt/mirai/session
node mirai-session-server.cjs --public-host "$SEU_HOST" --port 25585 --password "$SENHA" --data /opt/mirai/session/dados
```

Deve imprimir `Servidor de sessão em execução` e o `API root`. Opções:

| Opção | Significado |
|---|---|
| `--public-host` | **Obrigatória.** Endereço público (IP/domínio) que os jogadores alcançam. |
| `--port` | Porta (padrão 25585). |
| `--password` | Senha exigida para registrar jogadores. **Use em servidor exposto.** |
| `--data` | Pasta de dados (chaves RSA, perfis, skins). **Faça backup** e não apague: a chave identifica o servidor. |
| `--name` | Nome exibido. |
| `--minecraft` | Pasta do servidor Minecraft nesta máquina (ex.: `/opt/mirai/server`). Com ela, o launcher avisa quem ainda não está na whitelist antes de abrir o jogo. Veja "Whitelist" abaixo. |

**Whitelist:** com `--minecraft`, o launcher pergunta (`POST /mirai/access`) se o nick está liberado logo antes de abrir o jogo. Quem não está vê um aviso e continua depois que for liberado, sem reabrir nada. O nick vai para `pedidos-liberacao.txt`, na pasta `--data`, um por linha: um script seu pode ler, apagar o arquivo e avisar você. Sem a opção, ou com a whitelist desligada, o jogo abre direto.

**Relatos de erro:** também com `--minecraft`, quando o jogo de alguém fecha com erro o launcher pode mandar os registros (`POST /mirai/report`, com o token do jogador, até 9 MB e 5 por hora). Ficam em `relatos/`, na pasta `--data`: um `.zip` e um `.json` com o nick, o motivo e a mensagem do jogador. Os últimos 40 são mantidos, e um script seu pode avisar você quando aparecer um `.json` novo.

### 8. Firewall do Linux

```bash
sudo ufw allow 25565/tcp
sudo ufw allow 25585/tcp
```

Com Tailscale, use no lugar as regras da seção [Sem IP público (CGNAT)](#sem-ip-público-cgnat-tailscale). Com IPv6, as da seção [CGNAT com IPv6 nativo](#cgnat-com-ipv6-nativo).

### 9. Deixar rodando 24/7 (systemd)

`/etc/systemd/system/mirai-session.service`:

```ini
[Unit]
Description=Mirai Session Server
After=network.target

[Service]
User=mirai
WorkingDirectory=/opt/mirai/session
ExecStart=/usr/bin/node /opt/mirai/session/mirai-session-server.cjs --public-host testes.exemplo.com --port 25585 --password troque-esta-senha --data /opt/mirai/session/dados
Restart=always

[Install]
WantedBy=multi-user.target
```

`/etc/systemd/system/mirai-minecraft.service`:

```ini
[Unit]
Description=Servidor Minecraft NeoForge
After=network.target mirai-session.service
Requires=mirai-session.service

[Service]
User=mirai
WorkingDirectory=/opt/mirai/server
ExecStart=/opt/mirai/server/run.sh nogui
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

Ajuste `testes.exemplo.com` e a senha. Depois:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now mirai-session mirai-minecraft
journalctl -u mirai-minecraft -f      # acompanhar o log
```

O servidor de sessão **precisa subir antes** do Minecraft (o `Requires` acima garante a ordem).

## Passo a passo para cada dev (launcher no Windows)

1. Instalar o launcher e o **Java 25** (aba *Versões*). O Java exigido pela versão escolhida é instalado automaticamente na primeira vez.
2. Usar **a mesma versão** do servidor: crie a instância (aba *Versões*) ou instale o modpack (aba *Modpack*).
3. Aba **Personalizar**: definir nickname e skin e **salvar**.
4. Aba **Sessão → Entrar numa sessão**:
   - Endereço: `testes.exemplo.com:25585`
   - Senha: a combinada
   - **Testar conexão** (deve mostrar o nome do servidor) → **Aplicar**.
5. Clicar em **Jogar**.
6. No jogo: **Multijogador → Adicionar servidor** → `testes.exemplo.com` (porta 25565) → entrar.

Quem mudar de skin, capa ou nickname só precisa salvar e abrir o jogo de novo: o launcher registra tudo a cada **Jogar**.

> **Capas:** exigem o `mirai-session-server.cjs` desta versão. Num servidor já instalado, substitua o arquivo e reinicie o processo; com o antigo nada quebra, mas as capas não aparecem para ninguém.

## Atualizar o servidor

- **Mods/pack novo:** substitua os `.jar` em `mods/`, depois `sudo systemctl restart mirai-minecraft`. Os devs atualizam pelo botão da aba *Modpack*.
- **Nova versão do NeoForge/Minecraft:** repita os passos 2 e 4, mantenha o `user_jvm_args.txt` (confirme que a linha do `-javaagent` continua lá) e avise todos para trocarem a instância.
- **Servidor de sessão:** substitua o `.cjs` e reinicie `mirai-session`. Os dados em `--data` permanecem.

## Segurança: o que esperar

- O servidor de sessão usa **HTTP sem criptografia**. A senha da sessão trafega em texto puro. Para internet aberta, o ideal é colocar um proxy HTTPS na frente (o suporte a isso no launcher não está implementado).
- O nick pertence à primeira instalação do launcher que o registrou (o `clientId` dela funciona como senha do nick), para sempre e sem diferença entre maiúsculas e minúsculas. Não existe login só pelo nick (`/authserver/authenticate` não existe). Para passar um nick a outra instalação (PC novo, launcher reinstalado), escreva o nick numa linha de `liberar-nicks.txt` dentro da pasta `--data`; o próximo registro desse nick o assume, o token antigo deixa de valer e a linha sai do arquivo.
- **Exceção para contas originais:** quem tem Minecraft original (conta Microsoft) e joga por outro launcher, como o Prism, entra se o dono do servidor escrever o nick numa linha de `contas-mojang.txt`, na pasta `--data`. Quando esse nick entra sem ter passado pelo launcher, o servidor de sessão pergunta à Mojang (`hasJoined`) se a conta original com esse nome acabou de entrar. Detalhes:
  - o jogador recebe o UUID offline do nick, o mesmo da whitelist, e o launcher não registra esses nicks;
  - a skin original dele aparece para os outros;
  - para ver as skins dos jogadores do launcher, ele usa o mod CustomSkinLoader com uma fonte `CustomSkinAPI` de raiz `http://<host>:25585/csl/`.
- Banir pelo nick no Minecraft não segura ninguém: com outro nick a pessoa tem outro UUID. Com Tailscale, o banimento de verdade é remover o compartilhamento da máquina para a conta dela.
- Compartilhe a senha apenas com a equipe e restrinja as portas por firewall/IP se possível.

## Problemas comuns

| Sintoma | Causa provável |
|---|---|
| "Testar conexão" falha | Porta 25585 fechada (roteador/firewall), `--public-host` errado ou serviço fora do ar. |
| Funciona para quem está fora, mas não no PC da mesma rede do servidor | O roteador/operadora não devolve o endereço público para dentro da rede. Use o arquivo `hosts` conforme "Jogar de dentro da própria rede". |
| Com IPv6: "Testar conexão" falha só para alguns jogadores | O jogador não tem IPv6 (confira em <https://test-ipv6.com>), ou o nome do DDNS também tem um registro A (IPv4) apontando para o CGNAT: remova-o. |
| Com IPv6: funciona dentro de casa, mas ninguém de fora conecta | Firewall IPv6 do roteador da operadora barrando a entrada, ou `ufw` sem as regras de 25565/25585. |
| Com IPv6: parou de funcionar depois de dias | O prefixo IPv6 mudou e o DDNS não foi atualizado: rode o script de atualização à mão e veja a saída. |
| "Testar conexão" falha com endereço `100.x.y.z` | Tailscale desligado no PC do jogador, convite de compartilhamento não aceito, ou `ufw` sem a regra em `tailscale0`. |
| Skins aparecem, mas as capas não | O `mirai-session-server.cjs` do servidor é de uma versão antiga: atualize o arquivo e reinicie. |
| Entra no servidor, mas todos têm skin padrão | `online-mode=false`, `-javaagent` ausente em `user_jvm_args.txt`, ou `--public-host` inalcançável pelos clientes. |
| "Invalid session" / não consegue entrar | Cliente não está no modo *Entrar numa sessão* (apontando para o mesmo servidor), ou o servidor de sessão reiniciou sem a pasta `--data` original. |
| "O nickname já pertence a outro jogador" | Outra instalação do launcher registrou esse nick antes. Escolha outro nick; se o nick é seu (PC novo, launcher reinstalado), peça ao dono do servidor para liberá-lo em `liberar-nicks.txt`. |
| Senha da sessão incorreta | A senha no launcher difere da do `--password`. |
| Servidor Minecraft não sobe | Falta `eula.txt`, Java de versão errada ou mods incompatíveis (veja `journalctl -u mirai-minecraft`). |
| Erro de mods/versão ao conectar | Cliente e servidor com versões de Minecraft, NeoForge ou mods diferentes. |

## Aviso legal

Este **não é um produto oficial do Minecraft** e não é aprovado nem afiliado à Mojang ou à Microsoft. O uso do Minecraft está sujeito ao [EULA](https://www.minecraft.net/eula) da Mojang, e aceitá-lo é responsabilidade de quem opera o servidor.
