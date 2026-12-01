# Processo principal do Electron

Janela, arranque, captura de tela, assinatura no Mac, overlay. O geral está no `CLAUDE.md` da raiz.

## Decisões que não são óbvias no código

- **Trocar o nome do app muda a pasta de dados do Electron**, que leva o nome dele. Sem
  fazer nada, a versão nova nasceria sem sessão, sem ajustes e sem marcador de lidas — e
  pareceria que ela apagou as contas. Por isso `herdarDoNomeAntigo` copia
  `Local Storage`, `Session Storage`, `Preferences` e `registro` da pasta antiga na
  primeira abertura, e só nela. O cache fica para trás de propósito: são 68 MB que se
  refazem sozinhos.
- **A janela nasce escondida** e só aparece quando a consulta de atualização resolve — ou
  já com a barra de progresso. Quem clica no ícone espera um app já atualizado.
- **A atualização instala calada, com a NOSSA tela (28/11/2026).** O dono: "o Discord faz tão
  bonitinho usando a própria interface". `quitAndInstall()` sem argumentos roda o NSIS COM a
  janela de "Instalando a Saga"; `quitAndInstall(true, true)` passa `/S --force-run` (conferido
  no `NsisUpdater` do electron-updater 6.8.9): instala sem janela e abre a Saga de volta. O
  "Reiniciar e atualizar" do aviso volta para a tela de partida ("Reiniciando…"), que chama a
  instalação; se ela não começar em 20 s, aparece "Entrar sem atualizar". **E a consulta é de 15
  em 15 min, e ao acordar a máquina** (eram 6 h): com a Saga aberta o dia inteiro, versão nova
  só aparecia na abertura seguinte. Baixando ou já baixada, não se pergunta de novo, senão o
  aviso piscaria de "pronta" para "baixando 0%". **Exercido pelo dono na 0.81.0 → 0.81.1**: sem
  a janela do instalador, e a Saga voltou sozinha (`--updated`) — mas com 10 a 20 s de NADA na
  tela no meio, e ele cobrou: "eu queria a do próprio Saga". Daí `telaDeInstalacao.ts`: uma
  janela WPF aberta por um PowerShell escondido, desenhada como a `TelaDeAtualizacao`, que fica
  na tela enquanto o instalador troca o programa e se fecha quando aparece a janela de uma Saga
  aberta depois dela (ou em 2 min). A Saga só fecha quando ela já apareceu (até 10 s; medido de
  2,4 a 7,9 s). **Não `detached`**: medido, o PowerShell sem console fecha em meio segundo sem
  janela. **Não exercida numa atualização de verdade**: a janela, o fechar sozinha e o
  antivírus dos amigos com um PowerShell aberto pela Saga só se veem na próxima versão.
- **Abrir junto com o Windows nasce ligado, e é uma chave que a pessoa desliga.** O app
  existe para você estar lá, então o padrão é abrir; quem não quiser desliga em "Sua
  conta". Mas ligar sozinho acontece UMA vez, na primeira abertura do app instalado no
  Windows, e fica anotado em `inicio-automatico.txt` na pasta de dados — sem essa
  anotação, quem desligasse veria a Saga voltar sozinha na abertura seguinte, e ajuste que
  não obedece é pior que ajuste nenhum. **Só se liga o que se consegue anotar**: a
  anotação vem antes de mexer no arranque. No Mac a chave existe e começa DESLIGADA: não
  foi o que se pediu, e o caminho de lá (SMAppService, com o app auto-assinado) não foi
  exercido. A regra mora em `inicio.ts`, sem `electron` dentro, e é testada; quem fala com
  o registro do Windows é o `index.ts`.
- **A chave "abrir junto com o sistema" mostra o que o SISTEMA respondeu**, não o que foi
  clicado: escreve, lê de volta, e é a leitura que vai para a tela — recusando, a chave
  volta sozinha em vez de mentir. A leitura no Windows COMPARA: `openAtLogin` só volta
  verdadeiro se os `args` da pergunta forem os mesmos que foram gravados, por isso a
  pergunta carrega o `--ao-iniciar` junto. E quem responde de verdade é
  `executableWillLaunchAtLogin`, que conta também a entrada desligada à mão no Gerenciador
  de Tarefas: é a diferença entre "está escrito" e "vai abrir".
- **A entrada continua no registro depois de desinstalar, e mexer nisso é pior.** O
  desinstalador do `nsis` não sabe dela, e apagá-la de lá parece trivial — só que com
  `oneClick` cada ATUALIZAÇÃO passa pelo desinstalador: um macro sem cuidado tiraria a
  abertura automática de todo mundo na primeira versão nova, calado.
- **Aberta pelo arranque, a janela vem encolhida.** Quem ligou o computador ia fazer outra
  coisa — a Saga só precisa estar online. Encolhida, e não invisível: sem ícone ao lado do
  relógio, app escondido é app que não se acha de volta. Quem separa "o sistema me abriu"
  de "alguém me abriu" é o `--ao-iniciar` que a entrada de arranque carrega; no Mac não há
  argumento nenhum e quem responde é `wasOpenedAtLogin`. Medido no processo principal de
  verdade, com `show`, `showInactive` e `minimize` interceptados para nada aparecer na
  tela: sem o argumento, `show()`; com ele, `showInactive()` + `minimize()`.
- **Uma Saga por computador.** Abrindo junto com o sistema, "o app já está aberto quando eu
  clico no ícone" vira o caso NORMAL — e sem trava o clique abria uma SEGUNDA Saga: duas
  conexões, dois sinais de presença, dois avisos de quem chegou e a pessoa duas vezes na
  lista. Hoje quem não pega a trava sai na hora, e quem a tem traz a janela para a frente.
  Medido com o Electron do projeto: a segunda instância recebe `false` e sai; a primeira
  recebe o `second-instance` com os argumentos dela e chama `show()` + `focus()`.
- **Salvar o anexo acontece no processo PRINCIPAL, com o diálogo do sistema.** Dentro da
  tela não há para onde escrever, e a alternativa seria abrir no navegador — que é
  exatamente o que não se quer com arquivo que veio de fora. Nada é aberto nem executado:
  a pessoa escolhe onde põe.
- **O seletor de tela é sempre o nosso, inclusive no Mac.** O do sistema não chama o nosso
  handler, e é só dentro dele que se concede `audio: 'loopback'`: por ele vêm 0 faixas de
  áudio, pelo nosso vem 1, rotulada "System audio". Transmissão muda não serve.
- **Não se pergunta ao macOS se a permissão de tela existe.** `getMediaAccessStatus('screen')`
  respondeu "negado" com as duas chaves ligadas nos Ajustes — a permissão guardada é a da
  versão anterior, porque cada build nossa é assinada em ad-hoc e tem assinatura própria.
  Chegamos a escolher o seletor por essa resposta, e o app ficou preso no caminho sem som
  sem jeito de sair. A prova que não mente é o sistema entregar, ou não, as telas.
- **Sem permissão, `getSources` LANÇA — não devolve lista vazia.** Estava escrito aqui o
  contrário, e custou caro: o registro do dono tem dez `Failed to get sources` e zero
  passagens pelo ramo da lista vazia. Como o ipc rejeitava e o `ScreenPicker` não tinha
  `catch`, a janela "Compartilhar tela" ficava presa em "Carregando…" para sempre — a
  instrução de como conceder a permissão ficava inalcançável justo para quem precisava
  dela. Hoje a falha vira lista vazia no processo principal, e as duas formas caem na
  mesma explicação. Medir vale mais que deduzir: este parágrafo já esteve errado.
- **O áudio da tela é som, não voz.** Pedindo `audio: true` cru, o Chromium entrega a
  captura com o processamento de microfone ligado — ganho automático, cancelamento de eco e
  supressão de ruído — e em mono. Medido: `{autoGainControl: true, echoCancellation: true,
  noiseSuppression: true, channelCount: 1}`. Num filme, o ganho automático é o que "estoura":
  empurra as partes altas e bombeia. Desligamos os três, pedimos estéreo, e publicamos a
  128 kbps em vez dos 48 kbps mono do preset de voz, sem DTX nem RED — os dois foram feitos
  para fala e atrapalham música.
- **Áudio de tela recusado não lança erro** — vira faixa muda, e a própria Electron
  documenta isso. Depois de publicar, conferimos se a faixa existe; sem essa conferência
  o Mac transmitiu mudo por versões seguidas sem nada aparecer no registro.
- **`loopback` devolve a nossa própria voz, e fone não resolve.** Ele captura a mistura da
  saída padrão inteira, o que inclui as vozes que o próprio app está tocando: quem
  transmite manda todo mundo de volta para a call. Não é eco de microfone — é cópia
  digital do mix, antes de virar som no ar, então fone de ouvido não muda nada, e o
  `echoCancellation` do microfone não alcança. `loopbackWithMute` também não resolve: ele
  silencia o *endereço de saída da máquina*, não o app — quem transmite perde o filme e as
  vozes, e a captura continua a mesma.
- **`loopbackWithoutChrome` escolhe POR ONDE capturar; quem exclui a nossa voz é a
  constraint `restrictOwnAudio`.** Este parágrafo já disse que o id bastava, e o dono pagou
  a conta: transmitindo uma série do Mac, todo mundo na call se ouvia de volta. O registro
  dele mostrava `modo "loopbackWithoutChrome"` em TODAS as transmissões — o modo tido como
  certo estava sendo usado o tempo todo, e não excluía nada. Medido com o Electron do
  projeto, lendo o `getSettings()` da faixa que volta:

  | pedido | `restrictOwnAudio` efetivo |
  |---|---|
  | `loopbackWithoutChrome`, sozinho | **false** |
  | `loopback`, sozinho | **false** |
  | `loopbackWithoutChrome` + `restrictOwnAudio: true` | **true** |
  | `loopback` + `restrictOwnAudio: true` | **true** |

  Por isso a constraint entrou no `SOM_DE_VERDADE`, como pedido e não como `exact`: onde o
  Chromium não puder atender, a faixa vem do mesmo jeito em vez de a transmissão falhar. E
  o registro passou a escrever o que a faixa RESPONDEU (`sem a nossa voz: sim/NÃO`), não o
  modo pedido — foi o registro dizendo "modo certo" que escondeu isto por versões. **A
  lição é a de sempre, na forma mais cara:** "dispositivo distinto" foi medido e estava
  certo; "logo, exclusão feita" foi deduzido, e era isso que ninguém tinha medido.
  O id continua na fila, e continua valendo: a tipagem da Electron só conhece dois valores,
  mas ela repassa a string crua e o Chromium a reconhece — `loopback` →
  `deviceId: "loopback"`, `loopbackWithoutChrome` → `deviceId: "loopbackWithoutChrome"`, e
  uma string inventada → `NotReadableError`. Por dentro é captura por processo, então pede
  Windows 11 ou macOS 14.2: onde não houver, ou lança (e a fila cai para `loopback`) ou vem
  muda — e é só por isso que faixa muda **neste modo** cai para o próximo, em vez de só
  avisar como nos outros. Cair de `loopback` para `loopbackWithMute` seria pior que o
  problema. De quebra, ele destravou a máquina do headset Logitech — ver "A limitação que
  caiu sem ser atacada".
- **Ad-hoc não é identidade estável — é o contrário disso.** O `afterPack` assina, e
  assinar é obrigatório: sem assinatura nenhuma o macOS não tem a que associar permissão de
  microfone, câmera e tela. Mas ad-hoc não resolve, e por anos estava escrito aqui e no
  código que resolvia. O que o macOS guarda junto da permissão é o *requisito designado*, e
  no ad-hoc ele é o hash do build:

  | | ad-hoc | certificado próprio |
  |---|---|---|
  | requisito | `cdhash H"a644c9ee…"` | `identifier "br.com.vorcaro.cantinho" and certificate leaf = H"…"` |
  | build seguinte satisfaz o anterior | não | sim |

  Medido com o `afterPack` de verdade: três builds de conteúdo diferente assinados com o
  mesmo certificado deram CDHash diferente e requisito idêntico (`explicit requirement
  satisfied`). Por isso cada versão nova vira "outro app" e a chave ligada nos Ajustes
  deixa de valer. Daí `MAC_SIGN_IDENTITY`: com a variável, assina com o certificado
  guardado em secret; sem ela, cai no ad-hoc, e o build local de quem não tem o
  certificado continua saindo.
- **O certificado é auto-assinado e não muda o Gatekeeper.** `spctl` rejeita ad-hoc e
  auto-assinado exatamente igual — a dança de "Abrir Mesmo Assim" continua. Ele serve para
  uma coisa só: a permissão parar de cair a cada versão.
- **O som do sistema no Mac é uma permissão separada da tela.** Desde o macOS 14.4 a
  captura é por *audio tap* do CoreAudio, com TCC próprio. A chave
  `NSAudioCaptureUsageDescription` já vem do Electron — chegamos a "consertar" a ausência
  dela antes de conferir, e ela estava lá o tempo todo, inclusive no app instalado. O que
  mudamos foi só a frase, para o macOS pedir em português. **O Mac transmitir mudo continua
  sem explicação medida:** num teste aqui, a faixa capturada veio existente e silenciosa
  tanto em `loopback` quanto em `loopbackWithoutChrome`.
- **`fullscreen` é uma permissão do Electron.** O `setPermissionRequestHandler` liberava só
  `media`, `display-capture` e `notifications`, então todo `requestFullscreen()` era negado
  no processo principal. Negado, ele não vira erro: a promessa fica pendurada para sempre —
  nem resolve, nem rejeita —, então `catch` nenhum vê nada e o registro fica limpo. Medido
  com o Electron do projeto: sem `'fullscreen'` na lista, `NADA — promessa nunca respondeu`;
  com ela, `promessa resolveu`. A tela cheia da v0.18.0 nunca funcionou em versão nenhuma.
- **Copiar é pela ponte do processo principal (`log:copiar`), nunca pelo `navigator.clipboard`.**
  O `writeText` da janela pede `clipboard-sanitized-write`, o porteiro nega, e a promessa cai com
  "Write permission denied" — medido em 12/10/2026 com o Electron do projeto e o mesmo porteiro.
  Os dois "Copiar" do convite iam por ali sem esperar a resposta: diziam "Copiado" e não copiavam
  nada, desde que nasceram. Hoje toda tela usa `copiarTexto` (`renderer/src/copiar.ts`), e o
  `copiar.test.ts` falha se alguém voltar ao `navigator.clipboard`. A permissão não foi liberada
  de propósito: a ponte já existia, não depende de foco, e é um caminho só para conferir. O
  Ctrl+C de texto selecionado é outro mecanismo (o comando nativo do Chromium) e sempre funcionou.
- **No Windows a barra da janela é do app; no Mac, continua a do sistema.** A do Windows
  era a branca do sistema, a única coisa na tela que não era da Saga. O dono escolheu entre
  três desenhos renderizados: a faixa de 34 px (logo e "Saga") com os três botões da altura
  inteira, colados na borda, e o fechar em vermelho cheio — maximizada, o canto da tela É o
  fechar. O Mac ficou de fora de propósito: lá o uso já é o dos botões do sistema, e igualar
  os dois não era o pedido. `titleBarStyle: 'hidden'` sem `titleBarOverlay` tira a barra e
  mantém borda de esticar, sombra e encaixe; os botões falam com o processo principal, e o
  do meio escuta `maximize`/`unmaximize`, porque dois cliques na faixa também maximizam.
  **A barra mora em `main.tsx`, acima de TODA tela** — atualização, entrada, tela inicial
  —, e não dentro do `App`: numa tela sem ela a janela ficaria sem fechar. Pelo mesmo motivo
  ela fica acima da escada de camadas (45), e o que cobre a tela inteira começa abaixo dela
  por `--topo-da-janela` (o fundo dos painéis, a altura máxima do painel, o X do ver
  imagem): com um painel aberto, a barra do sistema continuava ali para fechar. O menu de
  layouts do Windows 11 ao parar o mouse no maximizar se perde; Win+Z continua.
- **O CSP precisa de `http:`/`https:` em `img-src` e `media-src`**: a página vem de
  `file://`, então `'self'` não cobre o servidor.
- **A live sai da Saga por uma JANELA, e a imagem vai por quadros.** Jogo em tela cheia
  tapa o app inteiro: o quadro flutuante resolve "estou no chat", não "estou jogando". A
  janela do overlay fica acima de tudo (`alwaysOnTop` no nível `screen-saver`, e
  `visibleOnAllWorkspaces` com `visibleOnFullScreen`, que no Mac é o que a faz existir no
  espaço do jogo). O caminho para a imagem chegar lá foi medido, não deduzido, com o
  Electron deste projeto:

  | caminho | resultado |
  |---|---|
  | `documentPictureInPicture` | não existe — é API de navegador, não do Electron |
  | transferir a `MediaStreamTrack` | `DataCloneError: does not have a transferable type` |
  | `MediaStreamTrackProcessor` + `ReadableStream` transferível | **26 quadros/s a 1280x720** |

  E ler os quadros não tira a imagem de quem já a exibe: com a mesma faixa num `<video>` e
  num processador ao mesmo tempo, o vídeo recebeu 61 quadros nos mesmos 2 s em que o
  processador leu 61 — é o que faz a live continuar no palco enquanto está por cima do
  jogo. Vale o terceiro: o stream de `VideoFrame` é transferível, então os quadros atravessam
  sem codificar nada — o mesmo quadro que já estava na memória. E é por isso que quem abre
  a janela é a TELA (`window.open`), não o processo principal: só quem tem a outra janela
  na mão consegue transferir o stream para dentro dela. Entrar de novo no LiveKit não era
  opção — mesma identidade derruba a conexão anterior, e identidade nova põe um fantasma
  na lista de todo mundo. **O som não vai junto**: ele continua saindo pela Saga, que é
  onde mora o volume da live; duas saídas tocariam a mesma coisa.
- **O overlay nasce TRAVADO, e travado quer dizer que o clique atravessa.**
  `setIgnoreMouseEvents(true, { forward: true })`: clique, mira e teclado vão todos para o
  jogo, e o `forward` mantém o movimento do mouse chegando à página — sem ele, a janela
  não saberia nem que o ponteiro passou. Quem destrava é um atalho GLOBAL (Ctrl+Shift+O
  de fábrica, trocável em "Sua conta"), porque uma tecla da janela não chega a quem está
  com o jogo na frente. O campo do atalho ESCUTA a combinação em vez de aceitar texto, e
  o que fica escrito é o que o sistema aceitou: `globalShortcut.register` devolve falso
  quando outro programa já tem a tecla, e afirmar o que não aconteceu é pior que dizer
  "não deu". `atalhoAceito` recusa o que faria o `register` LANÇAR, no meio de abrir a
  janela — o erro apareceria a três camadas de distância.
- **Do overlay só se vê a imagem e um selo com o nome.** Foi a escolha do dono entre três
  desenhos renderizados antes do código: sem nada por cima, com uma barrinha fixa no alto,
  e este — selo pequeno no canto, que não gasta altura nenhuma. Travado, o selo é a única
  coisa que diz de quem é a tela; destravado, entram a moldura de acento, as quinas de
  esticar e os botões de som e fechar. Medido no app de verdade, em janela escondida, com
  o processo principal do build: travado, 0 quinas e 0 botões; destravado, 4 e 2; os
  quadros chegando a 1280x720; esticar e reabrir voltando no mesmo canto e tamanho.
  **Numa call de verdade, por cima de um jogo de verdade, não foi exercido.**
- **Segredos são removidos antes de gravar no registro de erros** — é um arquivo feito
  para circular no grupo.
- **A Microsoft Store é um SEGUNDO canal no Windows, não o substituto do .exe.** Existe
  para tirar o "Windows protegeu o seu PC" de quem instala pela primeira vez: certificado
  auto-assinado não muda o SmartScreen, e desde 2024 nem certificado pago tira o aviso na
  hora — ele espera reputação, que um grupo de cinco não junta. Na Store quem assina o
  pacote é a Microsoft, depois da revisão. O nome na Store é **"Saga Chat"** ("Saga" já
  era de outro app), da conta `TKPNerelle`, Store ID `9NTFHT718FJT`; a identidade do
  pacote está em `electron-builder.yml › appx` e tem de bater letra por letra com o
  Partner Center. O que muda dentro do pacote, por `process.windowsStore`:
  - **A atualização é da Store.** O `update.ts` não consulta o GitHub: o instalador de lá,
    por cima de um pacote da Store, seria uma segunda Saga ao lado, não uma versão nova.
  - **"Abrir junto com o Windows" fica indisponível.** O caminho de hoje grava no registro,
    e num pacote a escrita no registro do usuário fica isolada dentro dele: o Windows não a
    veria e a leitura de volta poderia dizer "ligado". O jeito da Store é a tarefa de
    arranque declarada no pacote (`addAutoLaunchExtension`), que abre SEM o `--ao-iniciar`
    — a janela viria na cara —, e não foi exercida num Windows.
  - **O bot de música não toca.** Ele baixa e executa o `yt-dlp`, um programa que não veio no
    pacote, e isso é motivo de recusa (`LIGADO`, em `musica.ts`). Com `musica.disponivel` falso, o
    `/tocar` sai do menu e o app não se anuncia para herdar a vez; ouvir, pular e parar valem.
  - Quem monta é o `loja.yml` (só Windows tem `makeappx`), e o envio é à mão no Partner
    Center. **No Mac, `electron-builder --win appx` tenta LIGAR O PARALLELS** desta
    máquina para montar lá dentro — e liga os serviços dele mesmo com a licença vencida.
    Não rode aqui; se escapar, `"Parallels Service" stop` desliga o que o `pkill` não alcança.
  **Nada disso foi exercido num Windows ainda**: microfone, câmera, captura de tela com som
  e o overlay dentro do pacote dependem de alguém instalar pela Store e conferir.

- **A atividade ("Jogando Valheim") pergunta ao Steam primeiro, e à lista de programas o mínimo
  possível** (`atividade.ts`, com a decisão pura e testada em `jogoAberto.ts`). O dono pediu "sem
  comprometer o desempenho", e isto roda JUSTAMENTE enquanto a pessoa joga. Medido no Windows dele
  em 20/10/2026, de dentro do Node:

  | o quê | quanto | quando roda |
  |---|---|---|
  | `reg query HKCU\Software\Valve\Steam\Apps /s` | ~36 ms (quase tudo é abrir o `reg.exe`) | a cada 15 s |
  | as janelas abertas (`desktopCapturer`, só os ids) | ~80 ms, ~70 ms de processador | a cada 15 s, sem jogo do Steam aberto |
  | `tasklist /fo csv /nh` | ~280 ms de relógio, ~0,3–0,4 s de processador | quando abre ou fecha uma janela, e a cada 5 min |
  | `tasklist /v` sem filtro | 5,3 s | nunca |
  | `tasklist /v /fi "IMAGENAME eq javaw.exe"` | ~135 ms | só com o Java aberto (o Minecraft se reconhece pelo título) |
  | PowerShell com as janelas abertas | ~280 ms | só no "Escolher" das configurações |

  O Steam diz sozinho o que roda: `Running` = 1 na chave de cada jogo (no Mac, o mesmo no
  `registry.vdf`). O nome vem dali ou do `appmanifest`, e o ícone é o `.jpg` de nome hexadecimal em
  `appcache/librarycache/<id>/` — **o mesmo nome serve no CDN do Steam**, conferido byte a byte, e é
  por isso que nenhuma imagem sobe para o nosso servidor. Ferramentas do Steam que ficam abertas
  (Wallpaper Engine, Soundpad, Lossless Scaling…) são puladas, senão "Jogando Wallpaper Engine" ficaria
  o dia inteiro. Fora do Steam vale o nome do programa do JOGO, nunca o do lançador: o cliente da
  Riot aberto o dia todo não é partida. Tudo com `windowsHide`, senão cada leitura piscaria uma janela
  de console na tela de quem joga. Exercido de verdade neste Windows com um Electron falso: o GTA SA
  DE aberto apareceu em 63 ms pelo Steam e em 353 ms pelo nome do programa. **Não exercido**: a Saga
  instalada, o Mac e o pacote da Microsoft Store — ver `docs/confirmar-com-o-dono.md`.
- **A lista de programas é lida quando ABRE ou FECHA uma janela, e não de minuto em minuto** (v0.74.1).
  Na v0.74.0 ela rodava a cada 60 s, e o dono reportou que a atividade "só aparece se desmarcar e
  marcar de novo". Medido na Saga compilada contra um servidor local: o jogo aberto ANTES da Saga
  aparecia em 1–2 s; o aberto DEPOIS, 43 s depois. Desmarcar e marcar força uma leitura na hora, e
  era isso que parecia consertar. Hoje, sem jogo do Steam, cada volta de 15 s lista as janelas pelo id
  (o título do navegador muda a cada aba; o id, não) e lê os programas quando o conjunto mudou — jogo
  que abre abre janela. A volta longa ficou em 5 min, só de garantia. Medido com o `tasklist` de
  verdade e a lista de janelas simulada: aparece em 12 s e some 7,5 s depois de fechar. No Mac listar
  janelas pede a permissão de gravar a tela (sem ela, lança), e lá o `ps` é barato: roda a cada 15 s.
- **O Roblox só conta com a janela na tela: o programa do jogo também é o que fica ao lado do relógio.**
  O dono reportou em 05/11/2026 "Jogando Roblox" com o Roblox fechado. Medido no Windows dele: o Roblox
  se põe no arranque (`HKCU\…\Run`) com `RobloxPlayerBeta.exe --launch-to-tray`, 172 MB e nenhuma janela
  visível. A regra "o programa do jogo, nunca o do lançador" supunha dois programas, e aqui é um só.
  **"Tem título no `tasklist /v`" não prova janela na tela**, e foi o primeiro conserto que escrevi: dos
  processos desta máquina, 16 respondem o título de uma janela ESCONDIDA (`OleMainThreadWndName` da
  própria Saga, `VanguardTrayContextMenuHost`). Hoje o Roblox da bandeja responde `N/A`, mas nada garante
  o mesmo depois de abrir e fechar uma partida. A prova é o `desktopCapturer`, lido a cada volta de
  qualquer jeito, e portanto sem custo a mais: medido, zero títulos escondidos na lista. Daí `naTela`:
  o programa aberto E uma janela visível chamada exatamente "Roblox" (o Studio e a pasta não contam).
  **Limites**: ele não lista janela minimizada (medido: Spotify, Riot Client e Battle.net minimizados
  ficaram de fora), então Roblox minimizado some da atividade e o tempo recomeça ao voltar; e o aplicativo
  na tela inicial, sem partida, tem a mesma janela e conta como jogando. No Mac não se listam janelas, e
  lá nada mudou. **O título "Roblox" não foi medido**: a janela não foi aberta nesta máquina; se estiver
  errado, o Roblox deixa de aparecer em vez de aparecer a mais.
- **O ícone do jogo de fora do Steam sai da JANELA dele, e não do arquivo do programa.** Medido com o
  LoL aberto: o caminho do `League of Legends.exe` vem VAZIO pelo `Get-Process` e pelo
  `Win32_Process` (o anticheat da Riot protege o processo), e o `appIcon` da janela "League of
  Legends (TM) Client" vem inteiro, 32×32, em ~90 ms. A janela é a de título que começa com o nome do
  jogo (`janelaDoJogo`, testada), nunca a do navegador; ou a que a pessoa escolheu no "Escolher". O
  PNG vai à tela, que o sobe UMA vez ao servidor (`POST /eu/atividade/icone`); quem olha baixa de lá
  pelo hash. Exercido de ponta a ponta com o LoL do dono aberto: 2,5 KB, e a outra conta recebeu o
  arquivo certo.

## Linux (30/11/2026)

Pedido do dono: "preciso do Saga para Linux também". **Nada disto foi exercido num Linux**: este
PC é Windows, e o build de Linux só roda no CI, na próxima tag. O que se decidiu, e por quê:

- **Dois formatos** (`electron-builder.yml › linux`), e o **AppImage é o principal**: abre em
  qualquer distribuição, inclusive nas imutáveis (o dono usa **Bazzite**, onde .deb nenhum entra), e
  é o único que o electron-updater troca sozinho (`latest-linux.yml`). O **.deb** fica para quem
  prefere pacote no Ubuntu, Mint e Debian. A primeira versão fez o contrário — o .deb no botão da
  página e o AppImage escondido num passo — e o dono, no Bazzite, não achou o que baixar.
- **O AppImage vai com o runtime estático** (`toolsets.appimage: "1.0.3"`). O padrão do
  electron-builder 26 é o runtime antigo, que precisa da `libfuse.so.2` em quem abre; o FUSE 2 está
  saindo das distribuições (proposta aberta no Fedora Atomic, base do Bazzite). O AppRun confere o
  user namespace (`unshare -Ur true`) e abre com `--no-sandbox` só quando o sistema o barra — é o
  caso do Ubuntu 24.04, onde o AppImage de Electron antes nem abria.
- **No menu, só pelo Gear Lever** (no Bazaar do Bazzite): o AppImage não se integra sozinho. O
  que importa para o atalho sobreviver à atualização é o NOME do arquivo (`AppImageUpdater.doInstall`,
  conferido no electron-updater 6.8.9): sem versão no nome, o novo sobrescreve o velho no lugar;
  com versão (o de fábrica, `Saga-0.83.0.AppImage`), o novo ganha o nome novo e o velho some — e
  um atalho que apontasse para o velho quebraria. **Não conferido**: que nome o Gear Lever dá ao
  arquivo que ele guarda, e portanto se o atalho dele sobrevive à primeira atualização.
- **Atualização**: AppImage pelo mesmo caminho do Windows (`process.env.APPIMAGE`); .deb pelo do
  Mac — avisa e abre o download do .deb, porque trocar pacote do sistema pede senha de administrador.
- **A janela tem a moldura do sistema**, não a `BarraDaJanela`: cada ambiente gráfico trata janela
  sem moldura de um jeito (no Wayland, sem borda de esticar), e não há como conferir todos.
- **"Abrir junto com o sistema" some** (`podeAbrirComOSistema`): o `setLoginItemSettings` não faz
  nada no Linux, e a chave voltaria sozinha a desligada.
- **O som da transmissão vai pelo "Monitor of …" do PulseAudio/PipeWire.** O loopback do Chromium
  não existe no Linux, então lá se pula direto para a tela sem som e o plano B de sempre
  (`tentarMixagemDoSistema`), que agora reconhece o monitor (`erros.ts`, testado em inglês e em
  português). No Wayland a escolha da tela passa pelo seletor do próprio sistema (PipeWire).
- **"Jogando…" não existe no Linux**: a atividade devolve "nenhum programa" e não quebra. O Steam
  de Linux tem o mesmo `registry.vdf` do Mac, e é por ali que daria para fazer depois.
- O bot de música já tinha o binário de Linux do yt-dlp. O overlay da live abre, mas o clique que
  atravessa (`forward`) é só Windows e Mac.

## A limitação que caiu sem ser atacada

Numa das cinco máquinas (Windows 11 25H2, headset USB Logitech como único dispositivo de
áudio), o áudio do sistema no compartilhamento falhava com `Could not start audio source`.
Foi investigado a fundo, não se achou saída, e o dono encerrou o caso. **Voltou a funcionar
na v0.20.0**, confirmado por ele: parou exatamente nessa versão, naquela máquina.

Ninguém foi atrás disso. O que mudou foi a entrada do `loopbackWithoutChrome`, feita para
cortar o retorno de voz — e ela pegou o caso de carona. O motivo é a diferença de caminho
por dentro do Chromium: `loopback` e `loopbackWithMute` abrem o **dispositivo de saída
padrão**, e era ali que a placa recusava; a captura por processo do `loopbackWithoutChrome`
**não abre o endpoint**, então nem passa pelo trecho que falhava. Foi por isso que os dois
modos antigos falhavam igual, e por isso Chrome, Meet e Teams funcionavam na mesma máquina.

A lição, que é o que interessa guardar: a investigação estava certa em tudo que descartou —
escolha de tela ou janela, modo exclusivo, elevação de privilégio, ausência de dispositivo,
nossas opções de captura e as do LiveKit — e mesmo assim não achou a saída, porque a saída
não estava em nenhuma opção nossa: estava num modo de captura que a gente não sabia existir.
Antes de encerrar um caso por esgotamento, vale perguntar que caminho o próprio motor tem e
a gente não conhece.

- **Relógio não é o único jeito de o app saber que precisa buscar de novo.** Toda busca
  do app é `setInterval` — salas de 4 em 4 s, mensagens de 2 em 2 s, servidor de 10 em 10 s
  —, e relógio é a primeira coisa que o sistema desliga: o Chromium estrangula os
  intervalos de janela que está atrás de outra (e quase os congela depois de alguns
  minutos), e a máquina dormindo simplesmente para todos. Medido: com os relógios da
  página zerados, uma mensagem publicada nesse meio-tempo **nunca aparecia** — que foi o
  que o dono viu ao voltar sem conexão. Hoje há quatro momentos que disparam a busca na
  hora, e nenhum é relógio: a internet voltou (`online`), a janela voltou a ser vista, ela
  ganhou o foco, e a máquina acordou (`powerMonitor`, que só o processo principal enxerga).
  A regra mora em `despertar.ts`, e a janela ainda ganhou `backgroundThrottling: false` —
  aqui isso não é economia de bateria, é o sinal de vida: a pessoa apareceria offline para
  os amigos só por estar com o app atrás do navegador.
