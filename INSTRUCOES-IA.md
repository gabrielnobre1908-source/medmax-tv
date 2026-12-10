# Painel de TV da MEDMAX — instruções para IA

Este repositório (`gabrielnobre1908-source/medmax-tv`) controla o painel de TV da recepção da clínica MEDMAX.
Leia tudo antes de alterar qualquer arquivo.

## O que o painel faz

- Na TV fica aberto o **painel de chamadas do Amigo** (`https://external.amigoapp.com.br/#91967476`).
- Por cima dele, um script do Tampermonkey mostra uma **live do YouTube em tela cheia**.
- Quando um paciente é chamado, o vídeo some, aparece a tela da chamada por **8 segundos** e o vídeo volta.
- As chamadas vêm de **dois sistemas**:
  - **Amigo**: o próprio painel por baixo do vídeo.
  - **MedClinic**: o chamador `https://appmedclinic.com.br/chamador/3749b8d7-e4fc-44c2-b7d8-77fb28f3368c` fica embutido, invisível, num iframe dentro do painel do Amigo. Ele só aparece na hora da chamada.
- O **totem** do MedClinic (`/totem/...`, tela de "Retirar Senha") é ignorado de propósito. Vídeo por cima atrapalharia o paciente.

## Arquivos deste repositório

| Arquivo | Para que serve | Quem altera |
|---|---|---|
| `live.txt` | Qual vídeo/live passa na TV | A IA, quando pedirem para trocar o vídeo |
| `painel.js` | Todo o código do painel | A IA, quando pedirem mudança no funcionamento |
| `INSTRUCOES-IA.md` | Este arquivo | Atualize se mudar algo importante |

Fora do repositório, no computador da TV, fica o **carregador** (um script fixo no Tampermonkey). Ele baixa o `painel.js` daqui e roda. **Não peça para a usuária reinstalar nada:** alterar o `painel.js` aqui já basta.

## Como trocar o vídeo (live.txt)

Edite o `live.txt` com **uma linha só**, num destes formatos:

- `padrao` → volta para o canal da CNN Brasil (padrão)
- link de vídeo ou live: `https://www.youtube.com/watch?v=XXXXXXXXXXX` ou `https://youtu.be/XXXXXXXXXXX` ou `https://www.youtube.com/live/XXXXXXXXXXX`
- só o ID do vídeo (11 caracteres): `XXXXXXXXXXX`
- ID de outro canal (começa com `UC` e tem 24 caracteres) → passa as lives desse canal

A TV troca em **até ~10–15 segundos**. O vídeo precisa permitir ser exibido em outros sites. Se não permitir (erro 150), o painel cai sozinho para o canal da CNN.

## Como alterar o painel (painel.js)

1. Altere o `painel.js` aqui no repositório, no ramo `main`.
2. As TVs conferem a cada **2 minutos** se o arquivo mudou. Quando muda, elas recarregam sozinhas, mas só quando o vídeo está na tela, para não cortar uma chamada.
3. Se a versão nova tiver erro de sintaxe, o carregador volta para a última versão que funcionou. Mesmo assim, **teste antes**: o arquivo precisa compilar como corpo de função, por exemplo
   `node -e "new Function('GM_xmlhttpRequest','GM_getValue','GM_setValue','GM_addValueChangeListener','MEDMAX_CONFIG', require('fs').readFileSync('painel.js','utf8'))"`.
4. Atualize o número da versão no topo do arquivo e nas mensagens de log (`v6.5.0` → `v6.5.1` etc.).
5. Responda à usuária **em português**, explicando em linguagem simples o que mudou.

### Regras importantes

- **NUNCA coloque token, senha ou chave no `painel.js` nem em nenhum arquivo daqui.** O repositório é público, e o GitHub cancela sozinho tokens publicados. O token fica só no carregador, no computador da TV, e chega ao código pela variável `MEDMAX_CONFIG.token`.
- O `painel.js` **não tem cabeçalho `==UserScript==`**. Ele roda dentro do carregador, que entrega `GM_xmlhttpRequest`, `GM_getValue`, `GM_setValue`, `GM_addValueChangeListener` e `MEDMAX_CONFIG` como parâmetros.
- Se uma alteração precisar de uma **permissão nova** do Tampermonkey (`@grant`) ou de um **site novo** (`@connect`), o carregador precisa ser alterado à mão no Tampermonkey. Avise a usuária e mande o trecho exato.
- Não remova as proteções abaixo sem a usuária pedir.

## Como o código está organizado (painel.js)

O script descobre sozinho onde está rodando (variável `MODO`):

- **`painel`**: página principal (o Amigo, ou o chamador do MedClinic aberto direto numa aba). Cria o vídeo, detecta chamadas, consulta o `live.txt`.
- **`detector`**: chamador do MedClinic dentro do iframe. **Não cria vídeo.** Só detecta a chamada e avisa o painel com `postMessage({tipo:'medmax-chamada'})`. Também clica sozinho no aviso "Toque para ativar o som" (`.audio-unlock-overlay`).
- **`totem`**: não faz nada.

Configurações principais, no começo do arquivo:

- `CANAL_ID`: canal padrão (CNN Brasil)
- `VIDEO_RESERVA_ID`: reserva quando a fonte falha (hoje é o próprio canal da CNN)
- `CHAMADOR_MEDCLINIC_URL`: link do chamador embutido
- `TEMPO_EXIBICAO_PAINEL` / `TEMPO_EXIBICAO_CHAMADOR`: tempo da tela de chamada (8000 ms nos dois)
- `VOLUME_PADRAO`: volume do vídeo (30)
- `CHECAR_FONTE_MS`: intervalo da consulta ao `live.txt` (10 s com token, 90 s sem)

Como a chamada é detectada:

- **Áudio**: qualquer `<audio>` que toca na página (o som da chamada).
- **Texto**: mudança no texto da tela (o nome do paciente), ignorando números e o relógio.

Proteções que já existem (resolveram problemas reais):

- **O vídeo nunca usa `display:none` durante a chamada.** Ele fica com `opacity:0`. Com `display:none`, o YouTube pausava e voltava com atraso.
- **Se o Chrome bloquear o som**, porque ninguém clicou na aba, o vídeo segue mudo e aparece um aviso "Clique na tela ou aperte OK no controle". O som volta depois de uma interação. A solução definitiva na TV é abrir o Chrome com `--autoplay-policy=no-user-gesture-required`.
- **Só uma aba consulta o GitHub de cada vez.** Várias abas combinam entre si pelo armazenamento do Tampermonkey (`medmax-consulta-fonte`). Isso evita estourar o limite da API.
- **Enquanto a caixa "Informe o código da clínica" do Amigo estiver aberta,** o vídeo não aparece.
- **O volume só é memorizado quando alguém mexe no player.** Fora isso, volta para 30.

Atalhos no painel (Ctrl+Shift+...):

- `V`: alterna vídeo/painel
- `C`: simula uma chamada do MedClinic (teste)
- `U`: troca a fonte do vídeo só neste computador
- `K`: troca o link do chamador embutido
- `L`: troca a logo da clínica

## Como verificar se está funcionando

No console do Chrome, na aba do painel (F12 → Console), devem aparecer:

- `[MEDMAX carregador] painel carregado (GitHub)`
- `[MEDMAX v6.5.x painel] PAINEL INICIADO`
- `DETECTOR DO MEDCLINIC RESPONDEU — OK` → o chamador embutido está vivo
- `FONTE REMOTA LIDA` com `via: api` → a leitura do `live.txt` está funcionando

As mensagens do detector (dentro do iframe do MedClinic) não aparecem no console do painel. Só aparece o aviso que ele manda para o painel.

## Exemplos de pedidos da usuária

- "Coloca essa live na TV: https://youtube.com/live/..." → editar o `live.txt`.
- "Volta pra CNN" → `live.txt` = `padrao`.
- "Deixa a chamada 10 segundos na tela" → `TEMPO_EXIBICAO_PAINEL` e `TEMPO_EXIBICAO_CHAMADOR` no `painel.js`.
- "O volume tá baixo" → `VOLUME_PADRAO` no `painel.js`.
- "Troca o link do chamador do MedClinic" → `CHAMADOR_MEDCLINIC_URL` no `painel.js`.
