# Modpack pelo GitHub

Guia para publicar um modpack num repositório do GitHub e fazer toda a equipe instalar e atualizar com um clique no Mirai Launcher. Complementa o [README](README.md) e o guia de [servidor dedicado](SERVIDOR-DEDICADO.md).

> **Status:** o fluxo completo (gerar o manifesto, instalar, atualizar, remover, preservar mods e configs locais) foi testado de ponta a ponta contra um servidor HTTP local que imita o GitHub. **Não foi testado contra um repositório real do GitHub**, nem com repositório privado. Se algo divergir, ajuste e documente aqui.

## Como funciona

O repositório contém seus mods e configs **mais um arquivo `mirai-pack.json`** na raiz. Esse manifesto lista cada arquivo com seu hash (SHA-1) e tamanho, além da versão do Minecraft, do NeoForge e do próprio pack.

O launcher de cada dev:

1. baixa o `mirai-pack.json` do repositório;
2. cria (ou atualiza) uma **instância própria do modpack** com o Minecraft + NeoForge indicados no manifesto;
3. baixa só o que faltou ou mudou, verificando o hash de cada arquivo;
4. remove arquivos que saíram do manifesto.

Quem publica só precisa gerar o manifesto e dar `git push`. Quem usa só precisa informar `dono/repositorio`.

## Parte 1: Dono do modpack (publicar)

### 1. Estrutura do repositório

A raiz do repositório é a **pasta da instância**. Os caminhos do manifesto são relativos a ela:

```
meu-pack/
├── mirai-pack.json        ← gerado pelo launcher
├── mods/
│   ├── mod-a-1.0.jar
│   └── mod-b-2.3.jar
└── config/
    └── mod-a.toml
```

Pastas aceitas no gerador: `mods`, `config`, `defaultconfigs`, `kubejs`, `resourcepacks`, `scripts`.

### 2. Gerar o manifesto

No launcher, aba **Modpack → Publicar o seu modpack**:

1. **Escolher...** a pasta do repositório (a raiz acima).
2. Preencher **Nome do modpack** e **Versão do modpack** (ex.: `1.0.0`).
3. Escolher **Minecraft** e **NeoForge**: são as versões com que a equipe vai jogar.
4. Marcar as **pastas incluídas** (padrão: `mods/` e `config/`).
5. Marcar os **arquivos de configurações do jogo** que quer distribuir (padrão: `options.txt`). Veja a próxima seção.
6. **Gerar mirai-pack.json.**

O launcher calcula SHA-1 e tamanho de cada arquivo e grava o manifesto na raiz. Arquivos ocultos (nome começando com `.`) são ignorados.

Se a pasta já tem um `mirai-pack.json`, os campos são preenchidos com os dados dele.

### 2.1. Distribuir as configurações do jogo (`options.txt`)

O `options.txt` guarda teclas, vídeo, som e demais opções do Minecraft. Assim só você configura e todos recebem pronto:

1. Abra o jogo pela instância, ajuste teclas, gráficos e som e feche o jogo.
2. Aba **Jogar → Pasta da instância** e copie o `options.txt` para a raiz da pasta do modpack (ao lado de `mods/`).
3. Gere o manifesto com `options.txt` marcado.

Também está disponível o `servers.dat` (lista de servidores do Multijogador).

Esses arquivos entram com `overwrite: false`: valem na **primeira instalação** do modpack e **não sobrescrevem** o que cada jogador mudar depois. Quem já tinha uma instância do modpack antes não recebe o `options.txt` novo; para isso, apague o `options.txt` local e atualize.

### 3. Publicar

```bash
git add .
git commit -m "Pack 1.0.0"
git push
```

### 4. Atualizar o pack (toda mudança)

1. Adicione, troque ou remova mods/configs na pasta.
2. **Aumente a versão** e gere o manifesto de novo (passo 2).
3. `git add . && git commit && git push`.

> **Sempre gere o manifesto de novo depois de mexer nos arquivos.** Se um arquivo mudar sem o manifesto ser regenerado, o hash não confere e o download daquele arquivo falha nos launchers dos devs.

A versão é a que aparece como aviso de atualização para a equipe. O launcher também detecta mudança de conteúdo sem mudança de versão, mas **versionar a cada publicação** deixa tudo mais claro.

## Parte 2: Cada dev (instalar e atualizar)

### 1. Pré-requisito

Instale o launcher e o Java 25 (aba **Versões**). O Java que a versão do Minecraft exigir é instalado automaticamente quando necessário.

### 2. Instalar

Aba **Modpack**:

1. **Repositório:** `dono/repositorio` (ex.: `minha-equipe/pack-de-teste`).
2. **Branch ou tag:** `main` (ou outra).
3. Clique em **Instalar modpack**.

O launcher instala o Minecraft + NeoForge do manifesto (a primeira vez demora alguns minutos), baixa os arquivos e **seleciona a instância do modpack**. Depois é só ir em **Jogar**.

### 3. Atualizar

- A tela **Jogar** mostra um aviso quando há versão nova.
- Na aba **Modpack**, **Verificar atualização** mostra a versão remota e a instalada, e **Atualizar modpack** sincroniza.
- Feche o jogo antes de atualizar.

Se o manifesto mudar a versão do Minecraft ou do NeoForge, o launcher instala a nova combinação automaticamente.

## O que o launcher mexe e o que ele preserva

| Situação | O que acontece |
|---|---|
| Arquivo novo no manifesto | Baixado. |
| Arquivo com hash diferente | Substituído. |
| Arquivo que **saiu** do manifesto | Removido, **só se** o launcher o instalou **e** ele continua idêntico ao instalado. |
| Mod que **você mesmo** colocou em `mods/` (por exemplo, o mod que está desenvolvendo) | **Nunca** é tocado. |
| Arquivo do pack que o jogador editou, depois removido do manifesto | Mantido (a edição é preservada). |
| Arquivos em `config/` e `defaultconfigs/` | Gerados com `overwrite: false`: baixados só se não existirem, e **não sobrescrevem** configs que o jogador alterou. |
| Caminho absoluto ou com `..` no manifesto | Recusado. |

Para testar o **seu** mod junto do pack, coloque o `.jar` na pasta `mods/` da instância (aba **Jogar → Pasta da instância**). Ele convive com os mods do pack.

## Repositório privado

1. No GitHub, crie um **token de acesso fino** (*fine-grained personal access token*) com permissão **somente leitura** de **Contents** no repositório do pack.
2. No launcher, aba **Modpack**, cole o token e clique em **Salvar token**.

O token é guardado criptografado pelo Windows e **só é enviado ao GitHub** (`raw.githubusercontent.com` e `api.github.com`), nunca a outros endereços. **Remover** apaga o token.

## Arquivos grandes (mais de 100 MB)

O GitHub recusa arquivos acima de 100 MB num `git push`. O gerador avisa quando encontra um. Alternativa:

1. Hospede o arquivo em outro lugar que dê um link **https** direto (por exemplo, um *Release* do próprio repositório).
2. No `mirai-pack.json`, acrescente a URL ao arquivo:

```json
{ "path": "mods/grande.jar", "sha1": "…", "size": 123456789, "url": "https://exemplo.com/grande.jar" }
```

Limitações:
- A URL precisa ser **https** e responder com o arquivo **sem** exigir login. O token do GitHub não é enviado a esses endereços, então **assets de Release de repositório privado não funcionam**.
- O `sha1` e o `size` continuam obrigatórios e são conferidos.
- Se regenerar o manifesto pelo launcher, o campo `url` é perdido; reaplique-o depois.
- **Git LFS não é suportado:** o download do arquivo traria o ponteiro do LFS, não o conteúdo.

## Formato do `mirai-pack.json`

Normalmente você não escreve isso à mão: o launcher gera.

```json
{
  "formatVersion": 1,
  "name": "Pack da Equipe",
  "version": "1.4.0",
  "minecraft": "1.21.1",
  "neoforge": "21.1.252",
  "files": [
    { "path": "mods/meumod-1.0.jar", "sha1": "…40 caracteres hex…", "size": 12345 },
    { "path": "config/meumod.toml", "sha1": "…", "size": 321, "overwrite": false },
    { "path": "mods/grande.jar", "sha1": "…", "size": 999, "url": "https://…" }
  ]
}
```

| Campo | Significado |
|---|---|
| `formatVersion` | Sempre `1`. |
| `name`, `version` | Nome do pack e versão (usada no aviso de atualização). |
| `minecraft`, `neoforge` | Versões instaladas na instância do modpack. |
| `files[].path` | Caminho relativo à instância, sempre com `/`. |
| `files[].sha1`, `size` | Hash SHA-1 (hex) e tamanho em bytes. Conferidos no download. |
| `files[].overwrite` | `false` = só baixa se o arquivo não existir. |
| `files[].url` | Origem alternativa (https). Sem ela, o arquivo é baixado do repositório. |

## Servidor dedicado

O launcher **não** sincroniza mods no servidor. Para manter servidor e clientes iguais, clone o repositório na máquina do servidor e copie a pasta `mods/` (veja o passo 4 do guia de [servidor dedicado](SERVIDOR-DEDICADO.md)).

O servidor do grupo faz isso sozinho: ele mantém um clone do repositório do pack ([II-mirai-II/survival-plus](https://github.com/II-mirai-II/survival-plus)), confere o GitHub a cada 10 minutos e, com versão nova, baixa os mods, avisa no chat e reinicia. Os scripts estão na pasta `servidor-linux/` desse repositório.

## Problemas comuns

| Sintoma | Causa provável |
|---|---|
| "Não foi possível ler mirai-pack.json…" | Repositório/branch errado, falta o manifesto na raiz, ou repositório privado sem token. |
| "Repositório inválido" | Use `dono/repositorio`, sem URL completa nem `.git`. |
| Falha de checksum ao baixar um arquivo | O arquivo mudou sem o manifesto ser regenerado. Gere de novo e dê push. |
| Acabei de dar push e o dev não vê a versão nova | O GitHub mantém o `raw.githubusercontent.com` em cache por alguns minutos. Aguarde e verifique de novo. |
| "Caminho inseguro no manifesto" | O manifesto tem caminho absoluto ou com `..`. Regenere pelo launcher. |
| O mod que estou desenvolvendo sumiu | Não deveria: arquivos fora do manifesto nunca são removidos. Confira se ele não tem o mesmo caminho de um arquivo do pack (esse seria substituído). |
| Config do pack não atualizou | É esperado: configs usam `overwrite: false`. Apague o arquivo local para receber a nova versão. |
| Jogo não abre por versão diferente | Todos precisam estar na instância do modpack (aba **Jogar**), não numa instância manual com outra versão. |

## Aviso legal

Este **não é um produto oficial do Minecraft** e não é aprovado nem afiliado à Mojang ou à Microsoft. Ao distribuir mods de terceiros no seu repositório, respeite as licenças de cada um.
