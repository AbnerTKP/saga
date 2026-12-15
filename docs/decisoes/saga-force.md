# O SAGA FORCE

O app novo, em Rust, separado deste. Nada dele existe ainda: este arquivo guarda o que o dono
decidiu em 14/12/2026 para que a conversa de começo não parta do zero, e para que um pedido
"para o FORCE" não acabe dentro da Saga de hoje.

## Os dois nomes

- **Saga (ou Saga Legacy)** é o app deste repositório: Electron + React, e o servidor Node.
  É o que os amigos usam. **Não é renomeado**: a interface continua dizendo "a Saga".
- **SAGA FORCE** é o app novo. Antes de "FORCE" o dono chegou a dizer "SAGA PRIME", e corrigiu.
  É **masculino** ("o SAGA FORCE"), resposta do dono à pergunta do gênero.

Pedido que não diz em qual dos dois entra é pergunta, não palpite. Foi o que aconteceu em
14/12/2026: o pedido "traga novas coisas, uma animação ao abrir de novidade, mude o tema para
vermelho e reformule totalmente em rust" foi feito na Saga, com a interface renomeada para
"o SAGA FORCE", e no fim do dia o dono decidiu que **tudo aquilo é do FORCE, depois**. O
trabalho saiu da Saga sem ser commitado.

## O que entra em Rust

Nas palavras do dono: **"menos os jogos, de resto é tudo."**

A leitura, a confirmar no começo do trabalho: o servidor, a casca do Electron e a interface
React viram Rust; Xadrez, Dama, Catan e a Garagem (as duas metades, app e servidor) ficam como
estão. O tamanho do que muda, medido no repositório em 14/12/2026:

| parte | linhas de código | linhas de teste |
|---|---|---|
| servidor (`server/`) | 10,2 mil | 9,3 mil |
| Electron: main e preload | 3,2 mil | — |
| interface: TypeScript | 28,5 mil | — |
| interface: CSS | 4,0 mil | — |

Os jogos estão dentro desses números e saem da conta. A estimativa dada ao dono antes da
decisão foi de **6 a 12 meses, com risco muito alto**: é reescrever, ao mesmo tempo, o que roda
no servidor de todos e o que cada amigo instala, enquanto a Saga de hoje continua no ar.

### O que precisa de resposta antes da primeira linha

- **Como os jogos convivem com o resto.** Se ficam em TypeScript, o FORCE precisa de uma
  webview para a parte do app, e o servidor Node continua de pé para as rotas deles (atrás do
  Caddy, que já divide `/rtc` e o resto). Ou eles saem do FORCE de vez.
- **Os dois apps no mesmo servidor.** Enquanto houver amigo na Saga, o servidor fala as duas
  línguas. Os nomes que viajam entre app e servidor ficam como estão — o `turbo` entre eles
  (ver "Três nomes ficaram turbo" no `CLAUDE.md`) — e as migrações seguem só acrescentando no fim.
- **A ordem.** Servidor primeiro (a Saga continua funcionando contra ele) ou app primeiro.
- **O que o Electron dá pronto e o Rust não**: WebRTC e LiveKit no app, captura de tela e som
  do sistema, o overlay, atualização automática, a assinatura do Mac e a permissão de tela que o
  macOS guarda pelo identificador do pacote (ver `app/src/main/CLAUDE.md`).
- **A sessão de quem já usa.** As chaves `cantinho.*` moram no armazenamento do Electron; um app
  novo não as herda, e todo mundo entraria de novo.

## O que o FORCE herda do desenho de 14/12/2026

O desenho está no canvas "SAGA FORCE: novidades, tema vermelho e Rust" (artefato
`6cef733d-3d24-4da6-a4a9-9009aa5bb24b`), com as fotos de cada tema tiradas no app de verdade.

- **O tema "Brasa"**, escolhido entre Carmesim (só o acento), Brasa e Sangue (fundo vinho).
  Acento vermelho vivo puxado para o laranja, para não ser o vermelho do erro: `#ff8a7a` texto
  e ícone, `#ff4b3e` anel e risco, `#d1302a` botão cheio (branco 5,04:1), `#b32520` o hover
  (6,56:1). As superfícies são as da Saga, degrau por degrau, na família **quente**: de
  `#110d0d` a `#fbf6f5` (o cinza frio brigava com o vermelho). O texto 3 dá 5,28:1 sobre a
  superfície 2.
  Com o acento vermelho, três regras deixam de ser detalhe:
  - **o foco de um campo é neutro**, porque borda vermelha num campo lê "inválido";
  - **o erro se distingue pela forma**: o cartão inteiro tingido, o X, o "registro", e ele fica
    até alguém fechar;
  - **o Berserk continua roxo.**

  As cores dos jogos (Catan, Garagem) ficam como estão.
- **A logo vermelha**: o mesmo balão, com o azul girado para o matiz da Brasa (~4°), mantendo
  o claro e o escuro de cada pixel e a saturação ×1,35. Fica claro no alto, vivo no meio,
  escuro na ponta, e o "S" acompanha. O dono pediu, olhando o canvas, "do mesmo jeito".
- **A caixa de novidades** (a opção B): ao abrir uma versão nova, uma caixa sobre o app.
  - Sequência de entrada: véu; a caixa de 500 px; o "SAGA FORCE 0.x.y" subindo de dentro do
    cabeçalho; um risco vermelho que cresce até 96 px; a lista por versão, entrando em escada
    de 95 ms.
  - Na base, "Ver todas na #notas-da-versão" e "Entendi". Esc fecha.
  - **A fonte é a das notas de versão, não uma segunda**: as linhas `Nota:` dos commits viram o
    corpo do Release, entre as marcas `<!-- mudancas -->`, que o `server/notas.mjs` já lê.
  - Na primeira vez num computador, só se anota a versão, sem caixa. A versão vista se anota
    ao MOSTRAR; sem rede, não se anota, e a caixa tenta de novo na próxima abertura.
  - Quem pede menos movimento recebe a caixa pronta, e nenhuma animação é infinita.
