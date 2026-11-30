import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { anotar } from './registro';
import { explicarFalhaDeAudio, explicarFalhaDeAudioNoLinux, explicarTelaMuda, pareceMixagemDoSistema } from './erros';
import { VOLUME, textoDosVolumes, volumeGuardado, volumesGuardados } from './volume';
import { qualidadeValida, prioridadeDe, type Qualidade } from './qualidades';
import { criarAvisos } from './avisos';
import { mudo } from './audivel';
import type { TipoDeAviso } from './avisosDeTela';
import { ARQUIVOS } from './sons';
import { falando, nivelDe, LIMIAR } from './niveis';
import { porTransmissao, quemChegou, ASSISTINDO, SURDO, TOCA_MUSICA } from './espectadores';
import { deveVoltarParaACall } from './queda';
import { ESPERAS_PARA_REABRIR_MS, deveReabrirMicrofone } from './microfoneCaido';
import { useMicrofone } from './useMicrofone';
import { comLimite } from './limite';
import { CHAVE_DOS_APARELHOS, decidirMicrofone, escolhaParaVoltar, escolhasGuardadas, trocarAparelho } from './aparelhos';
import { tocarNoAltoFalante } from './altoFalante';
import { acordarContexto } from './acordarSom';
import { aoDespertar } from './despertar';

type ModoDeAudio = 'nao' | 'loopbackWithoutChrome' | 'loopback' | 'loopbackWithMute';

/** Captura sem o processamento de microfone, e em estéreo. Ver o comentário em startScreen. */
const SOM_DE_VERDADE: AudioCaptureOptions & { restrictOwnAudio?: boolean } = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
  channelCount: 2,
  // Quem tira a NOSSA voz da captura é esta constraint, e não o id do dispositivo.
  //
  // Estava escrito aqui que bastava pedir o 'loopbackWithoutChrome': ele abre um
  // dispositivo distinto, isso foi medido, e concluímos que dispositivo distinto era
  // exclusão feita. No Mac não é. Medido com o Electron deste projeto, lendo o
  // `getSettings()` da faixa que volta:
  //
  //   loopbackWithoutChrome, sozinho ............ restrictOwnAudio = false
  //   loopbackWithoutChrome + restrictOwnAudio ... restrictOwnAudio = true
  //   loopback, sozinho ......................... restrictOwnAudio = false
  //   loopback + restrictOwnAudio ............... restrictOwnAudio = true
  //
  // Ou seja: o id escolhe por onde capturar, a constraint escolhe o que EXCLUIR, e sem
  // ela a captura leva o mix inteiro — as vozes da call que a Saga está tocando voltam
  // para todo mundo. Era o retorno que o dono ouvia ao transmitir uma série do Mac, com
  // o registro dele mostrando `modo "loopbackWithoutChrome"` em todas as transmissões:
  // o modo certo estava sendo usado o tempo todo, e não excluía nada.
  //
  // Vai como valor simples, e não como `exact`: assim é um PEDIDO. Onde o Chromium não
  // puder atender, a faixa vem do mesmo jeito em vez de a transmissão falhar — e quem
  // diz o que de fato aconteceu é o registro, logo abaixo, e não esta linha.
  //
  // A chave não está no `AudioCaptureOptions` do livekit-client, mas ele repassa o objeto
  // de áudio CRU para o `getDisplayMedia` (`screenCaptureToDisplayMediaStreamOptions`),
  // então ela chega — daí o tipo estendido acima, como o cast do ModoDeAudio no main.
  restrictOwnAudio: true,
};
import {
  Room,
  RoomEvent,
  Track,
  Participant,
  VideoPresets,
  VideoPreset,
  type LocalParticipant,
  type LocalAudioTrack,
  AudioPresets,
  type AudioCaptureOptions,
  type RemoteTrackPublication,
  type RemoteAudioTrack,
  type LocalTrackPublication,
  type TrackPublication,
  type ScreenShareCaptureOptions,
  type TrackPublishOptions,
} from 'livekit-client';

export type Tile = { key: string; participant: Participant; track: Track; source: Track.Source; local: boolean };

/** Quem está transmitindo agora — esteja você recebendo ou não. É a lista do hub de lives. */
export type Live = { identity: string; nome: string; local: boolean; assistindo: boolean };

/** Vídeo e som da live são publicações separadas; cortar uma sem a outra deixa som órfão. */
const ehDaLive = (fonte: Track.Source) =>
  fonte === Track.Source.ScreenShare || fonte === Track.Source.ScreenShareAudio;

/**
 * A fonte com que o soundboard é publicado — ver `tocarSom`. É por ela que o som do
 * soundboard é reconhecido do outro lado, para ter volume próprio: ele não é voz, e a
 * faixa é própria justamente para não andar junto do microfone de ninguém.
 */
const FONTE_DO_SOUNDBOARD = Track.Source.Unknown;

export type Status = 'idle' | 'connecting' | 'connected' | 'reconnecting';

/**
 * Onde a sua voz está — a sala E o servidor dela.
 *
 * Era só o nome, e o nome não basta: "Geral" existe em todo servidor. Com o nome, trocar
 * de servidor deixava a barra lateral acender a sala errada e o clique na sala certa não
 * fazer nada ("você já está aí"). O id é único; o nome é para ler.
 */
export type SalaDaVoz = { id: number; nome: string; servidorId: number; servidorNome: string };

let audioRoot: HTMLDivElement | null = null;
function getAudioRoot() {
  if (!audioRoot) {
    audioRoot = document.createElement('div');
    audioRoot.id = 'audio-root';
    document.body.appendChild(audioRoot);
  }
  return audioRoot;
}

// O bitrate acompanha resolução e quadros: dobrar os quadros sem subir o teto só trocaria
// travamento por borrão. Quem alcança cada uma é decidido em qualidades.ts.
export const QUALIDADES = {
  '720p30':  new VideoPreset(1280, 720, 2_500_000, 30, 'medium'),
  '1080p30': new VideoPreset(1920, 1080, 5_000_000, 30, 'medium'),
  '720p60':  new VideoPreset(1280, 720, 4_000_000, 60, 'medium'),
  '1080p60': new VideoPreset(1920, 1080, 8_000_000, 60, 'medium'),
} as const;

const CHAVE_QUALIDADE = 'cantinho.qualidade';

/** O que está guardado, sem julgar: quem decide o que vale é qualidadeValida. */
export function lerQualidadeGuardada(): unknown {
  try { return localStorage.getItem(CHAVE_QUALIDADE); } catch { return null; }
}

export function guardarQualidade(q: Qualidade) {
  try { localStorage.setItem(CHAVE_QUALIDADE, q); } catch { /* sem storage */ }
}

// O prefixo antigo fica: renomear chave desloga e zera ajuste de todo mundo de uma vez.
const CHAVE_VOLUME_DO_SOUNDBOARD = 'cantinho.volumeSoundboard';

/** Quanto ALTO os sons chegam para você. É seu e deste computador, como a qualidade. */
export function lerVolumeDoSoundboard(): number {
  try { return volumeGuardado(localStorage.getItem(CHAVE_VOLUME_DO_SOUNDBOARD)); } catch { return 1; }
}

function guardarVolumeDoSoundboard(v: number) {
  try { localStorage.setItem(CHAVE_VOLUME_DO_SOUNDBOARD, String(v)); } catch { /* sem storage */ }
}

/**
 * O volume do bot de música, de quem OUVE — como o do soundboard, e pelo mesmo motivo: música
 * não é voz, e abaixá-la não pode abaixar quem fala junto. Nasce na metade, e não em 100%: o
 * áudio do YouTube vem masterizado bem mais alto que uma voz de microfone.
 */
const CHAVE_VOLUME_DA_MUSICA = 'cantinho.volumeMusica';
export function lerVolumeDaMusica(): number {
  try {
    const guardado = localStorage.getItem(CHAVE_VOLUME_DA_MUSICA);
    return guardado === null ? 0.5 : volumeGuardado(guardado);
  } catch { return 0.5; }
}

/** O nome com que o tocador publica a música (`useMusica`). É por ele que ela tem volume próprio. */
export const NOME_DA_FAIXA_DE_MUSICA = 'musica';

/**
 * O volume de cada pessoa e o de cada live, deste computador, como o do soundboard. Viviam só na
 * memória: fechar a Saga devolvia todo mundo a 100% (ver `volumesGuardados`).
 */
const CHAVE_DOS_VOLUMES = 'cantinho.volumes';
const CHAVE_DOS_VOLUMES_DA_TELA = 'cantinho.volumesDaTela';
function lerVolumes(chave: string): Map<string, number> {
  try { return volumesGuardados(localStorage.getItem(chave)); } catch { return new Map(); }
}
function guardarVolumes(chave: string, volumes: Map<string, number>) {
  try { localStorage.setItem(chave, textoDosVolumes(volumes)); } catch { /* sem storage, vale até fechar */ }
}

// Quanto esperar o servidor de voz antes de desistir. Sem um limite, uma rede que
// engole a porta 7880 deixa o app em "conectando" para sempre: as salas ficam
// desabilitadas e nada é dito, que por fora parece o clique não ter funcionado.
const LIMITE_DE_CONEXAO = 20_000;

/** Recebe se a pessoa é Berserk porque a qualidade de transmissão depende disso. */
/**
 * `aoChegarAlguem` é chamado quando alguém entra na sala em que você está — é dali que
 * sai o aviso na tela. Vem de fora porque quem desenha aviso é o App, não este gancho.
 */
/**
 * O "confira" que o servidor manda pela call quando há uma ordem para esta pessoa (hoje, "você
 * foi movido"). NÃO se confia no que vem pela call: medido em 23/09/2026, uma mensagem forjada
 * por alguém da call chegou sem remetente, igual à do servidor. Por isso ela é só o gatilho —
 * o app pergunta ao servidor, com a própria sessão, e é a resposta de lá que vale.
 */
export type OrdemDoServidor = { tipo: 'mover'; sala: number; salaNome: string; servidorId: number; por: string };

export function useRoom(souBerserk = false, aoChegarAlguem?: (nome: string) => void, aoReceberOrdem?: () => void) {
  const aoReceberOrdemRef = useRef(aoReceberOrdem);
  aoReceberOrdemRef.current = aoReceberOrdem;
  const roomRef = useRef<Room | null>(null);
  const [, bump] = useReducer((x: number) => x + 1, 0);
  /** Quem está falando agora, medido do som e não perguntado ao servidor — ver niveis.ts. */
  const [falandoAgora, setFalandoAgora] = useState<Set<string>>(new Set());
  const medidores = useRef(new Map<string, { an: AnalyserNode; buf: Float32Array<ArrayBuffer>; pico: number; faixa: MediaStreamTrack }>());
  const ctxDosNiveis = useRef<AudioContext | null>(null);
  const [status, setStatus] = useState<Status>('idle');
  /**
   * O navegador não deixou a call tocar som. O app instalado nunca chega aqui (o Electron
   * libera o som da janela), mas o navegador do celular só toca áudio depois de um TOQUE —
   * e entrar na voz termina depois de esperar a rede, longe do toque que o pediu. Aí o
   * `startAudio` do fim do `join` é recusado em silêncio, e a call conecta muda. Quem
   * destrava é `liberarSom`, chamado de dentro de um toque.
   */
  const [somTravado, setSomTravado] = useState(false);
  const [salaDaVoz, setSalaDaVoz] = useState<SalaDaVoz | null>(null);
  /**
   * A call que caiu sem eu ter desligado, para o app poder voltar sozinho.
   *
   * Desligar é decisão; cair é acidente, e a diferença tem de ficar guardada em algum
   * lugar — senão o app volta a pôr a pessoa numa sala de que ela acabou de sair. Quem
   * sabe voltar é o App, que é quem pede o passe; aqui só se anota o que caiu e como
   * estava o microfone, para voltar do mesmo jeito e não com o microfone aberto.
   */
  const [caiuDaCall, setCaiuDaCall] = useState<{ sala: SalaDaVoz; comMicrofone: boolean } | null>(null);
  const desligueiDeProposito = useRef(false);
  // O handler do LiveKit é registrado uma vez: sem a referência ele leria a sala de quando
  // foi criado, que é `null`, e nunca saberia de onde a pessoa caiu.
  const salaDaVozRef = useRef<SalaDaVoz | null>(null);
  const [deafened, setDeafenedState] = useState(false);
  const [error, setErrorCru] = useState<string | null>(null);
  // Nem tudo que a sala tem a dizer é falha: "compartilhando sem o áudio do sistema" é
  // aviso, e pintá-lo de vermelho faz parecer que o compartilhamento não funcionou.
  const [tipoDoAviso, setTipoDoAviso] = useState<TipoDeAviso>('erro');
  const setError = useCallback((texto: string | null) => {
    setTipoDoAviso('erro');
    setErrorCru(texto);
  }, []);
  const avisar = useCallback((tipo: TipoDeAviso, texto: string) => {
    setTipoDoAviso(tipo);
    setErrorCru(texto);
  }, []);
  const deafenedRef = useRef(false);
  /**
   * Se VOCÊ quer o microfone aberto — escolha sua, e não da sala. O microfone da call era a
   * única memória disso, e ela morre a cada sala: trocar de sala, ou voltar depois de uma
   * queda, religava o microfone de quem tinha se mutado — "eu muto e às vezes eles voltam a
   * me ouvir" (o dono, 22/09/2026). Como no Discord, o mudo acompanha você. A surdez não
   * mexe aqui: desligar o fone cala o microfone, e religá-lo devolve o que você tinha
   * escolhido — inclusive quando ensurdeceu fora da call, que antes caía num "estava ligado"
   * inventado.
   */
  const querFalar = useRef(true);
  /** Ver o efeito principal: é ele quem ouve o microfone que o LiveKit mutou sozinho, e chama isto (`microfoneCaido.ts`). */
  const aoMutarOMicrofone = useRef<() => void>(() => undefined);

  // Soundboard. O som vai para a sala numa faixa própria, e não misturado ao microfone:
  // assim tocar não depende de estar com o microfone ligado, e mutar alguém não muta os
  // sons dele. A faixa é publicada uma vez e reaproveitada.
  const audio = useRef<AudioContext | null>(null);
  // O que está tocando agora, e quantos já foram nesta entrada na sala. Ver tocarSom.
  const fonteDoSom = useRef<AudioBufferSourceNode | null>(null);
  const [somTocando, setSomTocando] = useState<string | null>(null);
  const sonsTocados = useRef(0);
  const destinoDoSom = useRef<MediaStreamAudioDestinationNode | null>(null);
  const faixaDoSom = useRef<MediaStreamTrack | null>(null);
  const buffers = useRef(new Map<string, AudioBuffer>());

  /**
   * O volume com que os sons chegam AQUI — os dos outros e os seus.
   *
   * É um só, e não um por pessoa: som de soundboard não é voz, é efeito, e o que incomoda
   * é o tranco do som em cima da conversa, venha de quem vier.
   *
   * O ganho vale só para quem ouve: o que sai para a sala é pego ANTES dele, em
   * `destinoDoSom` — baixar o seu volume não pode baixar o som dos outros, senão a chave
   * mexeria na call inteira sem ninguém ter pedido.
   */
  const [volumeDoSoundboard, setVolumeDoSoundboardState] = useState(lerVolumeDoSoundboard);
  const volumeDoSoundboardRef = useRef(volumeDoSoundboard);
  const [volumeDaMusica, setVolumeDaMusicaState] = useState(lerVolumeDaMusica);
  const volumeDaMusicaRef = useRef(volumeDaMusica);
  const ganhoDoSoundboard = useRef<GainNode | null>(null);

  // Volume por pessoa. Aplicado nos elementos de áudio que nós mesmos criamos, e não pelo
  // setVolume do LiveKit: aquele só alcança microfone e áudio de tela, e deixaria o
  // soundboard de fora, que anda numa faixa própria.
  const volumes = useRef(lerVolumes(CHAVE_DOS_VOLUMES));

  /**
   * Qual transmissão esta pessoa escolheu assistir. Uma, ou nenhuma.
   *
   * Não é só o que aparece grande: é a única que fica INSCRITA. As outras não chegam —
   * nem vídeo, nem som. Esconder gastaria a banda do mesmo jeito, e com três pessoas
   * transmitindo o servidor mandaria três vídeos para quem só olha um.
   *
   * Cada um escolhe a sua; a escolha é deste app, não do servidor, e ninguém precisa
   * combinar nada com ninguém.
   */
  const [assistindo, setAssistindoState] = useState<string | null>(null);
  // Espelho em ref: os tratadores do LiveKit rodam fora do ciclo do React, e uma
  // transmissão que começa logo depois do clique seria julgada pelo valor velho.
  const assistindoRef = useRef<string | null>(null);

  // Faixa do plano B do áudio da transmissão, publicada por fora do LiveKit.
  const faixaDeMixagem = useRef<MediaStreamTrack | null>(null);

  // Medições agendadas do que está saindo. Guardadas para poder cancelar: sem isso, uma
  // transmissão que acabou ainda anotaria no registro depois de encerrada.
  const medicoes = useRef<ReturnType<typeof setTimeout>[]>([]);

  // Volume de cada transmissão, separado da voz e separado entre si: dá para baixar o
  // filme de um sem mexer no de outro, nem em quem está comentando.
  const volumesDaTela = useRef(lerVolumes(CHAVE_DOS_VOLUMES_DA_TELA));
  const [, redesenharVolumes] = useReducer((x: number) => x + 1, 0);


  /**
   * Decide volume e mudo de cada elemento de áudio. Um lugar só: antes, cada ajuste
   * (surdez, volume da pessoa, foco) mexia num pedaço e eles se atropelavam.
   */
  const aplicarAudio = useCallback(() => {
    const decidir = (identity: string, fonte: string | undefined, nome: string | undefined) => {
      const ehLive = fonte === Track.Source.ScreenShareAudio;
      // O soundboard tem volume próprio, e global: não é a voz da pessoa, e abaixar o
      // efeito não pode abaixar quem está falando junto dele.
      // A música do bot também é publicada como `unknown`: quem separa as duas é o nome.
      const guardado = nome === NOME_DA_FAIXA_DE_MUSICA
        ? volumeDaMusicaRef.current
        : fonte === FONTE_DO_SOUNDBOARD
          ? volumeDoSoundboardRef.current
          : (ehLive ? volumesDaTela : volumes).current.get(identity) ?? 1;
      const calado = mudo({ ehLive, identity }, {
        surdo: deafenedRef.current,
        liveNoPalco: assistindoRef.current,
      });
      return { calado, volume: calado ? 0 : VOLUME(guardado) };
    };

    // No iPhone a call toca pela Web Audio (ver altoFalante.ts): o LiveKit deixa os <audio>
    // MUDOS de propósito e o som sai de um ganho por faixa. O volume vai na faixa; mexer no
    // `muted` dos elementos tocaria tudo em dobro, pelo fone do celular.
    const sala = roomRef.current;
    if (sala?.options.webAudioMix) {
      sala.remoteParticipants.forEach((p) => p.audioTrackPublications.forEach((pub) => {
        try {
          const faixa = pub.track as RemoteAudioTrack | undefined;
          faixa?.setVolume(decidir(p.identity, pub.source, pub.trackName).volume);
        } catch (e) {
          anotar('erro', 'audio', e);
        }
      }));
      return;
    }

    getAudioRoot().querySelectorAll<HTMLMediaElement>('audio').forEach((el) => {
      // Um elemento problemático não pode derrubar a tela inteira. Já derrubou: um volume
      // acima de 1 lançava exceção aqui dentro de um efeito do React, e a janela ficava
      // cinza. Ajustar áudio é acessório; ficar sem o app, não.
      try {
        const { calado, volume } = decidir(el.dataset.identity ?? '', el.dataset.source, el.dataset.nome);
        // Calado é `muted` E volume zero. O `muted` sozinho não segurava: o LiveKit o escreve
        // por conta própria — o `room.startAudio()` põe `muted = false` em TODO elemento de
        // áudio, e era assim que quem entrava numa sala de fone desligado ouvia quem já
        // estava lá. Medido numa bancada com duas Saga de verdade (22/09/2026). No volume o
        // LiveKit não mexe.
        el.volume = volume;
        el.muted = calado;
      } catch (e) {
        anotar('erro', 'audio', e);
      }
    });
  }, []);

  /**
   * O contexto que toca a call no iPhone. É da Saga, e não do LiveKit, para ela poder acordá-lo
   * quando a pessoa volta de outro app — o LiveKit só retoma o `suspended` (ver acordarSom.ts).
   * Dado por nós, o LiveKit também não o fecha ao sair da sala.
   */
  const somDaCall = useRef<AudioContext | null>(null);
  const room = useMemo(() => {
    somDaCall.current = tocarNoAltoFalante() ? new AudioContext({ latencyHint: 'interactive' }) : null;
    const r = new Room({
      adaptiveStream: true,
      dynacast: true,
      // No iPhone, a call pela Web Audio, que o Safari manda para o alto-falante mesmo com o
      // microfone aberto — ver altoFalante.ts. Em todo o resto, os <audio> de sempre.
      webAudioMix: somDaCall.current ? { audioContext: somDaCall.current } : false,
      videoCaptureDefaults: { resolution: VideoPresets.h720.resolution },
      audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    roomRef.current = r;
    return r;
  }, []);

  /**
   * Som da tela que ficou no ar sem a imagem. Sem imagem no ar, todo som de tela é sobra.
   *
   * Quando a CAPTURA acaba sozinha — a janela transmitida fechou, o "Parar de compartilhar"
   * do sistema —, o livekit-client tira só a faixa que acabou (`handleTrackEnded` trata cada
   * uma por si), e o som continua publicado, capturando o computador. Na live seguinte saía
   * um segundo: visto na produção em 08/10/2026, `tela-som:opus tela-som:opus` no mesmo
   * participante, e quem assistia ouvia o computador dele dobrado. O
   * `setScreenShareEnabled(false)` recolhe UM som só, então o que sobrava ficava até sair
   * da sala.
   */
  const recolherSomDaTela = useCallback(async (quando: string) => {
    const lp = room.localParticipant;
    if (lp.isScreenShareEnabled) return;
    const sobras = [...lp.trackPublications.values()]
      .filter((p) => p.source === Track.Source.ScreenShareAudio && p.track);
    faixaDeMixagem.current = null;
    if (!sobras.length) return;
    anotar('aviso', 'tela', `som da tela no ar sem a imagem (${quando}): recolhendo ${sobras.length}`);
    for (const p of sobras) await lp.unpublishTrack(p.track!, true).catch(() => undefined);
  }, [room]);

  // Supressão de ruído e sensibilidade. Os eventos da sala que ele precisa chegam pelo
  // efeito de baixo, pela referência — ver o comentário de `aoPublicar` em useMicrofone.
  const microfone = useMicrofone(room);
  const microfoneRef = useRef(microfone);
  microfoneRef.current = microfone;

  /** Falhar o microfone avisa na tela e fica no registro: só na tela, sumia com o aviso. */
  const falhouOMicrofone = useCallback((e: Error) => {
    anotar('erro', 'microfone', e);
    setError(`Microfone: ${e.message}`);
  }, [setError]);

  /**
   * Põe o microfone no aparelho certo — o escolhido na Saga, se estiver conectado, ou o padrão
   * do sistema, seguindo o sistema quando ele troca (ver `decidirMicrofone`). Roda ao abrir a
   * Saga, ao entrar na call, ao abrir o microfone e sempre que um aparelho chega ou sai. Antes,
   * a escolha era só da tela: fechar a Saga a esquecia, e no Mac o padrão do sistema não era
   * seguido.
   */
  const conferirMicrofone = useCallback(async () => {
    let texto: string | null = null;
    try { texto = localStorage.getItem(CHAVE_DOS_APARELHOS); } catch { /* sem storage, sem escolha */ }
    let disponiveis: MediaDeviceInfo[];
    try {
      disponiveis = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
    } catch { return; }
    const faixa = room.localParticipant.getTrackPublication(Track.Source.Microphone)?.track as LocalAudioTrack | undefined;
    const decisao = decidirMicrofone({
      escolhido: escolhasGuardadas(texto).audioinput,
      ativo: room.getActiveDevice('audioinput'),
      disponiveis,
      grupoDaFaixa: faixa?.getSourceTrackSettings().groupId ?? null,
    });
    if (!decisao) return;
    try {
      if ('trocarPara' in decisao) await trocarAparelho(room, 'audioinput', decisao.trocarPara);
      else await faixa?.restartTrack();
    } catch (e) {
      anotar('erro', 'microfone', e);
    }
  }, [room]);
  useEffect(() => { conferirMicrofone(); }, [conferirMicrofone]);

  /**
   * A saída de som e a câmera escolhidas, de volta: só o microfone era lembrado, e quem ouvia no
   * fone voltava a ouvir na caixa a cada vez que abria a Saga. Roda nos mesmos momentos do
   * microfone. Escolha que não está conectada fica guardada e vale quando o aparelho voltar.
   */
  const conferirSaidaECamera = useCallback(async () => {
    let texto: string | null = null;
    try { texto = localStorage.getItem(CHAVE_DOS_APARELHOS); } catch { /* sem storage, sem escolha */ }
    const escolhas = escolhasGuardadas(texto);
    if (!escolhas.audiooutput && !escolhas.videoinput) return;
    let aparelhos: MediaDeviceInfo[];
    try { aparelhos = await navigator.mediaDevices.enumerateDevices(); } catch { return; }
    for (const tipo of ['audiooutput', 'videoinput'] as const) {
      const id = escolhaParaVoltar({
        escolhido: escolhas[tipo], ativo: room.getActiveDevice(tipo), disponiveis: aparelhos.filter((d) => d.kind === tipo),
      });
      if (!id) continue;
      try { await room.switchActiveDevice(tipo, id, true); } catch (e) { anotar('erro', 'aparelhos', e); }
    }
  }, [room]);
  useEffect(() => { conferirSaidaECamera(); }, [conferirSaidaECamera]);

  // Um por sala, criado uma vez: é ele que guarda quando cada aviso tocou pela última vez.
  const tocarAviso = useMemo(() => criarAvisos(ARQUIVOS, undefined,
    (qual, e) => anotar('erro', 'som', `o aviso "${qual}" não tocou: ${(e as Error)?.message ?? e}`)), []);

  // Uma vez no registro basta: sem o crachá novo isso falharia a cada clique.
  const jaContei = useRef(false);

  /**
   * Conta à sala o que só este app sabe de mim: que transmissão estou assistindo, se
   * desliguei o fone e se consigo tocar o bot de música.
   *
   * Nenhuma delas dá para deduzir de fora. O LiveKit não conta a quem publica quem se
   * inscreveu na faixa dele, e surdez não é faixa nenhuma — é decisão local. O atributo é
   * do participante, então o servidor guarda e entrega até para quem chegar depois.
   *
   * Manda sempre TODAS, mesmo quando só uma mudou: assim nada depende de o servidor
   * juntar o que veio agora com o que veio antes.
   *
   * Falhar aqui não pode atrapalhar quem só quer conversar: crachá velho, emitido antes
   * de o servidor passar a permitir o anúncio, faz o pedido ser recusado — e o que se
   * perde são as marcas, mais nada.
   */
  const anunciar = useCallback(() => {
    if (room.state !== 'connected') return;
    room.localParticipant.setAttributes({
      [ASSISTINDO]: assistindoRef.current ?? '',
      [SURDO]: deafenedRef.current ? '1' : '',
      [TOCA_MUSICA]: window.desktop.musica?.disponivel ? '1' : '',
    }).catch((e: Error) => {
      if (jaContei.current) return;
      jaContei.current = true;
      anotar('aviso', 'live', `não deu para contar o que estou assistindo: ${e.message}`);
    });
  }, [room]);

  useEffect(() => {
    const onSubscribed = (track: Track, pub: RemoteTrackPublication, participante: Participant) => {
      // Entrar numa sala onde alguém JÁ estava transmitindo inscrevia a transmissão
      // sozinho — o `TrackPublished` só fala das que começam depois de você chegar, e
      // era por isso que as duas vinham rodando até você clicar numa.
      if (ehDaLive(track.source) && participante.identity !== assistindoRef.current) {
        pub.setSubscribed(false);
        return;
      }
      if (track.kind === Track.Kind.Audio) {
        const el = track.attach() as HTMLMediaElement;
        el.dataset.identity = participante.identity;
        el.dataset.source = track.source;
        el.dataset.nome = pub.trackName;
        // A faixa é quem identifica o elemento na hora de tirá-lo; ver onUnsubscribed.
        el.dataset.sid = track.sid ?? '';
        getAudioRoot().appendChild(el);
        aplicarAudio();
      }
      bump();
    };
    const onUnsubscribed = (track: Track) => {
      // O `detach` sozinho não basta: medido, no momento do TrackUnsubscribed ele devolve
      // ZERO elementos — o LiveKit já esqueceu quais eram —, então o `<audio>` ficava na
      // página para sempre. Voltar a assistir criava outro, e a cada ida e volta sobrava
      // mais um. Por isso o elemento carrega o sid da faixa: é assim que se acha o dono.
      track.detach().forEach((el) => el.remove());
      if (track.sid) {
        getAudioRoot()
          .querySelectorAll(`audio[data-sid="${CSS.escape(track.sid)}"]`)
          .forEach((el) => el.remove());
      }
      bump();
    };
    const onDisconnected = (motivo?: number) => {
      /*
       * Caiu, ou foi TIRADO? O LiveKit avisa a saída com um evento só, e o motivo é o que
       * separa uma coisa da outra: voltar sozinho depois de um moderador te desconectar
       * desfaria a moderação em segundos. A lista está em `queda.ts`, testada.
       *
       * O LiveKit só chega aqui depois de tentar reconectar por conta dele — então isto
       * já é "a tentativa dele desistiu", e não o primeiro soluço da rede.
       */
      if (!desligueiDeProposito.current && salaDaVozRef.current && deveVoltarParaACall(motivo)) {
        // Pela escolha da pessoa, e não pelo microfone da sala: quando este evento chega, o
        // LiveKit já tirou as faixas, e `isMicrophoneEnabled` dava sempre falso — quem caía
        // voltava mutado, contra o "volta como estava" (achado na revisão de 23/09/2026).
        setCaiuDaCall({ sala: salaDaVozRef.current, comMicrofone: querFalar.current });
      }
      desligueiDeProposito.current = false;
      // A publicação morre junto com a sala; a próxima entrada publica de novo.
      try { fonteDoSom.current?.stop(); } catch { /* já tinha acabado */ }
      fonteDoSom.current = null;
      setSomTocando(null);
      assistindoRef.current = null;
      setAssistindoState(null);
      medicoes.current.forEach(clearTimeout);
      medicoes.current = [];
      faixaDoSom.current = null;
      // A sala ENCERRA as faixas locais ao sair — a do soundboard também. O destino velho
      // devolveria a mesma faixa morta, e publicá-la de novo não dá erro nenhum: os sons só
      // chegavam mudos aos outros depois da primeira troca de sala (achado na revisão de
      // 23/09/2026). O próximo som faz um destino novo.
      destinoDoSom.current = null;
      getAudioRoot().innerHTML = '';
      setStatus('idle');
      setSalaDaVoz(null);
      salaDaVozRef.current = null;
      bump();
    };
    const onError = (e: Error) => setError(e.message);

    room
      .on(RoomEvent.TrackSubscribed, onSubscribed)
      .on(RoomEvent.TrackUnsubscribed, onUnsubscribed)
      .on(RoomEvent.Disconnected, onDisconnected)
      .on(RoomEvent.Reconnecting, () => setStatus('reconnecting'))
      .on(RoomEvent.Reconnected, () => {
        setStatus('connected');
        // Reconectar é sessão nova para o servidor; o anúncio vai de novo em vez de
        // torcer para ter sobrevivido.
        anunciar();
      })
      // Alguém trocou o que está assistindo: a lista de espectadores é redesenhada.
      .on(RoomEvent.ParticipantAttributesChanged, bump)
      .on(RoomEvent.ParticipantConnected, (p: Participant) => {
        tocarAviso('entrou', deafenedRef.current);
        aoChegarAlguem?.(p.name || p.identity);
        bump();
      })
      .on(RoomEvent.ParticipantDisconnected, () => { tocarAviso('saiu', deafenedRef.current); bump(); })
      .on(RoomEvent.TrackMuted, (pub: TrackPublication, quem: Participant) => {
        microfoneRef.current.eventos.reavaliar();
        bump();
        if (quem === room.localParticipant && pub.source === Track.Source.Microphone) aoMutarOMicrofone.current();
      })
      .on(RoomEvent.TrackUnmuted, () => { microfoneRef.current.eventos.reavaliar(); bump(); })
      .on(RoomEvent.ActiveDeviceChanged, (tipo: MediaDeviceKind, id: string) => {
        microfoneRef.current.eventos.trocouDeMicrofone();
        // quem mostra o aparelho em uso é a tela de configurações, lendo a sala
        bump();
        if (tipo !== 'audioinput') return;
        navigator.mediaDevices.enumerateDevices()
          .then((ds) => ds.find((d) => d.kind === 'audioinput' && d.deviceId === id)?.label || id)
          .catch(() => id)
          .then((nome) => anotar('info', 'microfone', `em uso: ${nome}`));
      })
      // Aparelho que chega ou sai: a lista muda, e a escolha guardada pode voltar a valer.
      // Aparelho que chega também é a deixa do microfone que caiu: quem ficou fora mais que as
      // tentativas de `aoMutarOMicrofone` volta a falar quando ele é conectado de novo, sem prazo.
      .on(RoomEvent.MediaDevicesChanged, () => {
        conferirMicrofone().finally(() => aoMutarOMicrofone.current());
        conferirSaidaECamera();
        bump();
      })
      .on(RoomEvent.TrackPublished, (pub: RemoteTrackPublication, quem: Participant) => {
        if (pub.source === Track.Source.ScreenShare) tocarAviso('live', deafenedRef.current);
        // Transmissão que começa não entra sozinha: ela aparece apagada na lista, e só
        // baixa se você clicar. Sem isto, três pessoas transmitindo enchem a banda de
        // todo mundo sem ninguém ter pedido.
        if (ehDaLive(pub.source) && quem.identity !== assistindoRef.current) pub.setSubscribed(false);
        bump();
      })
      .on(RoomEvent.TrackUnpublished, bump)
      .on(RoomEvent.LocalTrackPublished, (pub: LocalTrackPublication) => {
        microfoneRef.current.eventos.aoPublicar(pub);
        // Aberto o microfone, a lista de aparelhos já vem com os ids: a escolha guardada vale agora.
        if (pub.source === Track.Source.Microphone) conferirMicrofone();
        bump();
      })
      .on(RoomEvent.LocalTrackUnpublished, (pub: LocalTrackPublication) => {
        microfoneRef.current.eventos.reavaliar();
        // A imagem saiu e o som dela não pode ficar. Um segundo depois, para não disputar
        // com o `setScreenShareEnabled(false)`, que recolhe o primeiro som por conta própria
        // — quando foi ele, não sobra nada e nada se anota.
        if (pub.source === Track.Source.ScreenShare) {
          setTimeout(() => { recolherSomDaTela('a imagem acabou'); }, 1000);
        }
        bump();
      })
      .on(RoomEvent.ConnectionQualityChanged, bump)
      // Só o gatilho: o que vale é o que o servidor responde (ver OrdemDoServidor).
      .on(RoomEvent.DataReceived, (_dados: Uint8Array, _quem?: Participant, _tipo?: unknown, topico?: string) => {
        if (topico === 'saga') aoReceberOrdemRef.current?.();
      })
      .on(RoomEvent.MediaDevicesError, (e: Error) => { anotar('erro', 'aparelhos', e); onError(e); })
      .on(RoomEvent.AudioPlaybackStatusChanged, () => setSomTravado(!room.canPlaybackAudio));

    return () => {
      room.removeAllListeners();
    };
  }, [room, aplicarAudio, tocarAviso, aoChegarAlguem, anunciar, conferirMicrofone, conferirSaidaECamera, recolherSomDaTela]);

  const join = useCallback(async (url: string, token: string, sala: SalaDaVoz, comMicrofone = true) => {
    setError(null);
    if (room.state !== 'disconnected') await room.disconnect();
    setStatus('connecting');
    try {
      await comLimite(
        room.connect(url, token),
        LIMITE_DE_CONEXAO,
        `O servidor de voz (${url}) não respondeu em ${LIMITE_DE_CONEXAO / 1000}s. ` +
          'A rede pode estar bloqueando essa porta — tente por outra rede, por exemplo o 4G do celular.',
      );
      setSalaDaVoz(sala);
      salaDaVozRef.current = sala;
      setCaiuDaCall(null);
      setStatus('connected');
      sonsTocados.current = 0;   // a conta do soundboard é por entrada na sala
      // Quem entra também ouve: é o retorno de que a sala pegou de verdade.
      tocarAviso('entrou', deafenedRef.current);
      await room.startAudio().catch(() => undefined);
      setSomTravado(!room.canPlaybackAudio);
      // O `startAudio` desmuta todo elemento de áudio — inclusive os que a surdez calou.
      aplicarAudio();
      // Quem entra na sala já de fone desligado precisa aparecer assim desde o começo: o
      // anúncio nasce vazio a cada sala nova, e sem isto a marca só apareceria se a
      // pessoa mexesse no fone de novo.
      anunciar();
      await conferirSaidaECamera();
      // `comMicrofone` só vem quando é uma VOLTA depois de queda: aí o microfone volta
      // como estava, e quem tinha se mutado não reaparece falando sem saber.
      if (!deafenedRef.current && comMicrofone && querFalar.current) {
        await conferirMicrofone();
        await room.localParticipant.setMicrophoneEnabled(true).catch(falhouOMicrofone);
      }
    } catch (e) {
      // Se o tempo estourou, a tentativa pode continuar viva por baixo; derruba antes
      // de voltar para 'idle', senão a próxima entrada encontra a sala num estado sujo.
      await room.disconnect().catch(() => undefined);
      setStatus('idle');
      setError(`Não conectou: ${(e as Error).message}`);
      throw e;
    }
  }, [room, tocarAviso, anunciar, aplicarAudio, conferirMicrofone, conferirSaidaECamera, falhouOMicrofone]);

  const leave = useCallback(async () => {
    desligueiDeProposito.current = true;
    setCaiuDaCall(null);
    tocarAviso('saiu', deafenedRef.current);
    await room.disconnect();
  }, [room, tocarAviso]);

  const lp = (): LocalParticipant => room.localParticipant;

  const toggleMic = useCallback(async () => {
    if (deafenedRef.current) return;
    const ligando = !lp().isMicrophoneEnabled;
    querFalar.current = ligando;
    await lp().setMicrophoneEnabled(ligando).catch(falhouOMicrofone);
    // O som sai do que o microfone FICOU, e não do que foi pedido: falhar em adquirir o
    // dispositivo — headset ocupado, permissão negada — deixaria um "ligou" mentindo.
    // Claro ao ligar, escuro ao mutar, como na live.
    tocarAviso(lp().isMicrophoneEnabled ? 'micLigou' : 'micMutou', deafenedRef.current);
    bump();
  }, [room, tocarAviso, falhouOMicrofone]);

  /**
   * O microfone que CAIU volta sozinho, e ninguém fica mudo sem ter pedido. Quem decide se é
   * queda é `microfoneCaido.ts`; aqui moram as tentativas. Cada uma pede o microfone de
   * volta (o LiveKit reabre a faixa que terminou) e, falhando, passa ao padrão do sistema
   * para a próxima. Antes de cada uma, confere de novo: quem se mutou, desligou o fone ou
   * saiu nesse meio-tempo decidiu, e isso não se desfaz.
   */
  const reabrindoMicrofone = useRef(false);
  aoMutarOMicrofone.current = async () => {
    // A faixa CRUA. Com o filtro de voz, o `mediaStreamTrack` da faixa da call é a saída dele,
    // que nunca termina: o microfone caía, a conta dava "viva", e isto nunca reabria nada.
    // Achado lendo o livekit-client 2.22 (19/10/2026), e conferido rodando o getter dele.
    const crua = microfoneRef.current.eventos.faixaCrua()
      ?? lp().getTrackPublication(Track.Source.Microphone)?.track?.mediaStreamTrack;
    const caiu = deveReabrirMicrofone({
      querFalar: querFalar.current, surdo: deafenedRef.current, conectado: room.state === 'connected',
      faixaAcabou: crua?.readyState === 'ended',
    });
    if (!caiu || reabrindoMicrofone.current) return;
    reabrindoMicrofone.current = true;
    anotar('aviso', 'microfone', 'o microfone caiu e o LiveKit o mutou; tentando reabrir');
    try {
      for (const espera of ESPERAS_PARA_REABRIR_MS) {
        await new Promise((r) => setTimeout(r, espera));
        if (!querFalar.current || deafenedRef.current || room.state !== 'connected') return;
        if (lp().isMicrophoneEnabled) return;
        try {
          await lp().setMicrophoneEnabled(true);
          if (lp().isMicrophoneEnabled) {
            anotar('info', 'microfone', `reaberto sozinho, ${espera} ms depois de cair`);
            return;
          }
        } catch (e) {
          anotar('erro', 'microfone', e);
          await trocarAparelho(room, 'audioinput', '').catch(() => undefined);
        }
      }
      falhouOMicrofone(new Error('ele parou. Quando ele for conectado de novo, a Saga o religa sozinha.'));
    } finally {
      reabrindoMicrofone.current = false;
      bump();
    }
  };

  const toggleCam = useCallback(async () => {
    await lp().setCameraEnabled(!lp().isCameraEnabled).catch((e: Error) => setError(`Câmera: ${e.message}`));
    bump();
  }, [room]);

  // sourceId nulo = o macOS vai perguntar qual janela; não há fonte para reservar.
  /**
   * Plano B do áudio da transmissão. Publica como ScreenShareAudio, então do outro lado é
   * indistinguível do caminho normal — inclusive no volume e no foco.
   */
  const tentarMixagemDoSistema = useCallback(async (): Promise<boolean> => {
    try {
      const ds = await navigator.mediaDevices.enumerateDevices();
      const entradas = ds.filter((d) => d.kind === 'audioinput');
      anotar('info', 'tela', `entradas de áudio: ${entradas.map((d) => d.label || '(sem nome)').join(' | ') || 'nenhuma'}`);

      const mixagem = entradas.find((d) => pareceMixagemDoSistema(d.label));
      if (!mixagem) {
        anotar('info', 'tela', 'nenhuma entrada de mixagem do sistema nesta máquina');
        return false;
      }

      const fluxo = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: { exact: mixagem.deviceId },
          // Processamento de voz estragaria música e efeito: isto não é um microfone.
          echoCancellation: false, noiseSuppression: false, autoGainControl: false,
        },
      });
      const faixa = fluxo.getAudioTracks()[0];
      if (!faixa) return false;

      await lp().publishTrack(faixa, { source: Track.Source.ScreenShareAudio, dtx: false });
      faixaDeMixagem.current = faixa;
      anotar('info', 'tela', `áudio da transmissão indo pela entrada "${mixagem.label}"`);
      return true;
    } catch (e) {
      anotar('erro', 'tela', `mixagem do sistema falhou: ${(e as Error).message}`);
      return false;
    }
  }, [room]);

  /**
   * Anota o que o codificador está mandando DE VERDADE, alguns segundos depois de começar.
   *
   * A resolução que sai não é a que se pediu: quando a cena pesa, o codificador entrega
   * menos do que o menu prometeu, e em silêncio. Sem esta linha no registro, "a imagem
   * está ruim" não tem como ser respondido — foi preciso montar uma sala de teste no
   * servidor de verdade para descobrir que saíam 960x540. Agora o registro de quem
   * transmite diz sozinho.
   *
   * Duas amostras: uma cedo, quando a banda ainda está subindo, e outra em regime.
   */
  const anotarComoEstaSaindo = useCallback((segundos: number) => {
    medicoes.current.push(setTimeout(() => {
      const faixa = lp().getTrackPublication(Track.Source.ScreenShare)?.videoTrack;
      const sender = (faixa as { sender?: RTCRtpSender } | undefined)?.sender;
      if (!sender) return;
      sender.getStats().then((stats) => {
        stats.forEach((s) => {
          const o = s as RTCStats & {
            kind?: string; frameWidth?: number; frameHeight?: number;
            framesPerSecond?: number; targetBitrate?: number; qualityLimitationReason?: string;
          };
          if (o.type !== 'outbound-rtp' || o.kind !== 'video') return;
          const cedendo = o.qualityLimitationReason && o.qualityLimitationReason !== 'none'
            ? `, cedendo por ${o.qualityLimitationReason}` : '';
          anotar('info', 'tela',
            `aos ${segundos}s saindo ${o.frameWidth ?? '?'}x${o.frameHeight ?? '?'} a `
            + `${Math.round(o.framesPerSecond ?? 0)} quadros, `
            + `${Math.round((o.targetBitrate ?? 0) / 1000)} kbps${cedendo}`);
        });
      }).catch(() => undefined);
    }, segundos * 1000));
  }, [room]);

  const pararMedicoes = useCallback(() => {
    medicoes.current.forEach(clearTimeout);
    medicoes.current = [];
  }, []);

  /**
   * O áudio da tela é SOM, não voz.
   *
   * Sem dizer isso, o Chromium entrega a captura com o processamento de microfone ligado:
   * ganho automático, cancelamento de eco e supressão de ruído, e ainda em mono. Medido
   * aqui: `{autoGainControl: true, echoCancellation: true, noiseSuppression: true,
   * channelCount: 1}`. Num filme, o ganho automático é justamente o que "estoura" — ele
   * empurra as partes altas para cima e bombeia. Era a queixa de som de cinema estourado.
   */
  const startScreen = useCallback(async (sourceId: string | null, audio: boolean) => {
    setError(null);
    await recolherSomDaTela('antes de começar outra');
    const qualidade = qualidadeValida(lerQualidadeGuardada(), souBerserk);
    const preset = QUALIDADES[qualidade];

    // Quando a cena aperta, alguma coisa cede — e quem diz o quê é a escolha da pessoa.
    // Ver prioridadeDe, em qualidades.ts, para o que foi medido. Em resumo: 'motion'
    // deixa o codificador jogar fora resolução para segurar os quadros (era a imagem de
    // 360p), e 'detail' põe o codificador em modo de tela, onde a resolução é intocável
    // e os quadros é que cedem. A degradationPreference diz o mesmo pela porta da frente:
    // no modo de tela ela é ignorada, mas em 'motion' é ela que manda.
    const prioridade = prioridadeDe(qualidade);
    const captura: ScreenShareCaptureOptions = {
      resolution: preset.resolution,
      contentHint: prioridade === 'fluidez' ? 'motion' : 'detail',
    };
    const publicacao: TrackPublishOptions = {
      // 128 kbps em estéreo, em vez dos 48 kbps mono do preset de voz que vem por padrão.
      audioPreset: AudioPresets.musicHighQualityStereo,
      forceStereo: true,
      // DTX corta o que julga silêncio; em música isso vira bombeamento. RED repete
      // pedaços para aguentar perda, o que faz sentido em fala e atrapalha aqui.
      dtx: false,
      red: false,
      screenShareEncoding: preset.encoding,
      degradationPreference: prioridade === 'fluidez' ? 'maintain-framerate' : 'maintain-resolution',
      // Sem simulcast. Com ele, o LiveKit publica versões menores da tela, e o
      // adaptiveStream de quem assiste escolhe a menor sempre que a janela do vídeo é
      // menor que a tela transmitida — o que é quase sempre. Era essa a imagem borrada.
      simulcast: false,
    };

    // A ordem é a do melhor para o que ainda serve.
    //
    // 'loopbackWithoutChrome' vem primeiro porque é o único que não devolve a nossa
    // própria voz: ele captura a saída do sistema menos o que este app está tocando. Sem
    // ele, quem transmite manda de volta as vozes da call — e não é eco de microfone, é
    // cópia digital do mix, então fone de ouvido não muda nada. Ele exige Windows 11 ou
    // macOS 14.2; onde não houver, ou falha (e caímos no seguinte) ou vem sem faixa
    // nenhuma — e faixa que não veio é justamente o que a conferência abaixo pega.
    //
    // Depois dele, o caminho de sempre: 'loopback', e no Windows o 'loopbackWithMute' para
    // quando a placa de som recusa o primeiro. Ver o comentário de ModoDeAudio no main.
    //
    // No navegador é UMA tentativa só: cada `setScreenShareEnabled` abre o seletor dele de
    // novo, e cair de modo em modo faria a pessoa escolher a tela três vezes. O som lá é a
    // caixinha "compartilhar áudio" do próprio seletor; o modo não muda nada.
    const naWeb = window.desktop.platform === 'web';
    // No Linux o Chromium não captura o som do sistema pelo loopback (só Windows e Mac): lá
    // se vai direto à tela sem som e, em seguida, à entrada de "monitor" do PulseAudio/PipeWire
    // (`tentarMixagemDoSistema`). Tentar os loopbacks antes só gastaria tentativas — e no
    // Wayland cada uma pode reabrir o seletor de tela do sistema.
    const noLinux = window.desktop.platform === 'linux';
    const modos: ModoDeAudio[] = !audio || noLinux ? ['nao']
      : naWeb ? ['loopback']
      : sourceId && window.desktop.platform === 'win32'
        ? ['loopbackWithoutChrome', 'loopback', 'loopbackWithMute', 'nao']
        : ['loopbackWithoutChrome', 'loopback', 'nao'];
    // A própria aba da Saga fica fora do seletor: transmiti-la seria um espelho dentro do espelho.
    if (naWeb) Object.assign(captura, { selfBrowserSurface: 'exclude', systemAudio: 'include', surfaceSwitching: 'include' });

    let ultimoMotivo = '';
    for (const modo of modos) {
      try {
        if (sourceId) await window.desktop.chooseSource(sourceId, modo);
        await lp().setScreenShareEnabled(
          true,
          { ...captura, audio: modo !== 'nao' ? SOM_DE_VERDADE : false },
          publicacao,
        );

        // Áudio recusado não lança erro: vira uma faixa morta, calada. É o que deixou o Mac
        // transmitindo mudo sem nada no registro. Quem sabe se veio ou não é a publicação.
        const veioAudio = !!lp().getTrackPublication(Track.Source.ScreenShareAudio);

        // Aceito e mudo é a cara da falha do 'loopbackWithoutChrome' em máquina velha
        // demais para captura por processo: nada lança, e vem faixa nenhuma. Aí não dá
        // para parar aqui — sem cair para o modo seguinte, trocaríamos "todo mundo se
        // ouve" por "ninguém ouve nada", que é pior. Só desfaz e tenta o próximo.
        //
        // Só este modo cai. Faixa muda no 'loopback' continua como sempre foi: avisa e
        // fica assim. Cair dali para o 'loopbackWithMute' silenciaria a máquina inteira de
        // quem transmite, que é remédio pior que a doença.
        if (audio && !veioAudio && modo === 'loopbackWithoutChrome') {
          anotar('aviso', 'tela', `modo "${modo}" foi aceito mas veio mudo; tentando o próximo`);
          await lp().setScreenShareEnabled(false).catch(() => undefined);
          continue;
        }

        if (audio && modo !== 'nao' && !veioAudio) {
          anotar('aviso', 'tela', `modo "${modo}" foi aceito, mas nenhuma faixa de áudio foi publicada`);
          avisar('aviso', explicarTelaMuda(window.desktop.platform));
        } else if (audio && veioAudio) {
          // O modo PEDIDO não conta a história toda: o `loopbackWithoutChrome` é aceito no
          // Mac sem excluir coisa nenhuma, e foi assim que o retorno passou despercebido —
          // o registro dizia o modo certo em toda transmissão. O que vale é o que a faixa
          // RESPONDE, então é isso que fica escrito.
          const faixa = lp().getTrackPublication(Track.Source.ScreenShareAudio)?.track;
          const restrito = (faixa?.mediaStreamTrack?.getSettings() as
            { restrictOwnAudio?: boolean } | undefined)?.restrictOwnAudio;
          anotar('info', 'tela', `áudio da tela publicado no modo "${modo}"`
            + ` | sem a nossa voz: ${restrito === undefined ? 'a máquina não respondeu' : restrito ? 'sim' : 'NÃO'}`);
          if (restrito === false) {
            anotar('aviso', 'tela',
              'a captura está levando o áudio da própria Saga: quem estiver na call vai se ouvir de volta');
          }
        }

        if (modo === 'loopbackWithMute') {
          anotar('info', 'tela', 'áudio do sistema só passou no modo com silenciamento local');
          avisar('aviso', 'Compartilhando com o áudio, mas o Windows exigiu silenciar o som aqui no seu PC — os outros ouvem, você não. Foi o único jeito que sua placa de som aceitou.');
        } else if (modo === 'nao' && audio) {
          // O loopback do Chromium foi recusado. Tenta a porta dos fundos: capturar o
          // áudio da saída pela entrada "Mixagem estéreo", quando a máquina tiver uma.
          const pelaMixagem = await tentarMixagemDoSistema();
          // No Linux o monitor É o caminho normal: avisar só quando ele não existe.
          if (noLinux) {
            if (!pelaMixagem) avisar('aviso', explicarFalhaDeAudioNoLinux());
          } else {
            avisar('aviso', pelaMixagem
              ? 'Compartilhando com o áudio pela "Mixagem estéreo", já que o caminho normal foi recusado por este computador.'
              : explicarFalhaDeAudio(ultimoMotivo));
          }
        }
        pararMedicoes();
        anotarComoEstaSaindo(10);
        anotarComoEstaSaindo(45);
        // O mesmo som que os outros ouvem quando você entra no ar. Ele chega a eles pelo
        // `TrackPublished`, que só fala das publicações dos OUTROS — então quem transmitia
        // não ouvia nada, e não tinha a confirmação de que a live começou. Sai só depois de
        // publicar: tocar no clique afirmaria uma live que ainda pode ser recusada.
        tocarAviso('live', deafenedRef.current);
        bump();
        return;
      } catch (e) {
        ultimoMotivo = (e as Error).message || String(e);
        // No navegador, fechar o seletor sem escolher é desistir, não falha.
        if (naWeb && (e as Error).name === 'NotAllowedError') {
          anotar('info', 'tela', 'o seletor do navegador foi fechado sem escolher');
          bump();
          return;
        }
        // O modo que exclui o próprio app não existe em Windows 10 nem em macOS antigo, e
        // falhar ali é o esperado, não defeito: fica como informação para não encher o
        // registro de vermelho em máquina que nunca teve como aceitar.
        anotar(modo === 'loopbackWithoutChrome' ? 'info' : 'erro', 'tela',
          `modo "${modo}" falhou: ${ultimoMotivo}`);

        // A lista de saídas explica a maioria das recusas de áudio; sem áudio, não ajuda.
        if (modo === 'loopback') {
          navigator.mediaDevices.enumerateDevices()
            .then((ds) => {
              const saidas = ds.filter((d) => d.kind === 'audiooutput');
              anotar('info', 'tela', saidas.length
                ? `saídas de áudio: ${saidas.map((d) => `${d.deviceId === 'default' ? '[padrão] ' : ''}${d.label || '(sem nome)'}`).join(' | ')}`
                : 'nenhuma saída de áudio encontrada nesta máquina');
            })
            .catch(() => undefined);
        }
      }
    }

    // Nem sem áudio funcionou: aí o problema não era o áudio.
    setError(`Não consegui compartilhar: ${ultimoMotivo}`);
    throw new Error(ultimoMotivo);
  }, [room, souBerserk, avisar, anotarComoEstaSaindo, pararMedicoes, tocarAviso, recolherSomDaTela]);

  const stopScreen = useCallback(async () => {
    pararMedicoes();
    // A faixa de mixagem é nossa, publicada à parte: o LiveKit não a recolhe sozinho.
    if (faixaDeMixagem.current) {
      await lp().unpublishTrack(faixaDeMixagem.current, true).catch(() => undefined);
      faixaDeMixagem.current = null;
    }
    await lp().setScreenShareEnabled(false);
    // Ele recolhe um som só; o que tiver sobrado de uma captura que acabou sozinha vai aqui.
    await recolherSomDaTela('ao parar');
    bump();
  }, [room, pararMedicoes, recolherSomDaTela]);

  const toggleDeafen = useCallback(async () => {
    const next = !deafenedRef.current;
    deafenedRef.current = next;
    setDeafenedState(next);
    aplicarAudio();
    if (room.state === 'connected') {
      // O anúncio vem ANTES do microfone, e não depende dele. Sem a marca, de fora só se
      // via o microfone mudo — que é consequência, e diz a coisa errada: "ele não fala",
      // quando o que houve foi "ele não te ouve".
      //
      // A ordem importa porque religar o fone pode falhar ao readquirir o microfone:
      // headset ocupado (o caso Logitech), permissão negada, dispositivo sumido. Com o
      // anúncio depois de um `await` que lança, a sua tela dizia que você voltou e todo
      // mundo continuava te vendo de fone desligado. E o `catch` é o mesmo que `join` e
      // `toggleMic` já usam: falhar o microfone avisa, não derruba.
      anunciar();
      if (next) {
        await lp().setMicrophoneEnabled(false).catch(falhouOMicrofone);
      } else if (querFalar.current) {
        await lp().setMicrophoneEnabled(true).catch(falhouOMicrofone);
      }
    }
    bump();
  }, [room, aplicarAudio, anunciar, falhouOMicrofone]);

  /** Toca um som para todo mundo da sala, e também nos alto-falantes de quem tocou. */
  /**
   * Um som por vez, e cinco por entrada na sala para quem não é Berserk.
   *
   * Dava para segurar o botão e empilhar som em cima de som, o que não é soundboard, é
   * ruído — e ninguém na sala tem como se defender disso. Duas travas, e as duas do lado
   * do app: publicar áudio é do app, e o servidor não tem como cercar quem alterar o
   * próprio programa. Como a régua de 1080p, é regra de conduta, não cerca.
   *
   * A primeira é a fila de um: enquanto um som toca, nenhum outro começa. Quem tocou
   * corta o dele quando quiser, e aí o próximo já pode ir — é o contrário de esperar
   * calado.
   *
   * A segunda é a conta: cinco por entrada na sala. Zera ao entrar, porque o incômodo é
   * dentro da conversa, e é lá que ele se resolve. Sem limite é o que o Berserk destrava.
   */
  const LIMITE_SEM_BERSERK = 5;

  const pararSom = useCallback(() => {
    // O `onended` é quem limpa: parar e acabar sozinho têm de deixar o mesmo estado.
    try { fonteDoSom.current?.stop(); } catch { /* já tinha acabado */ }
  }, []);

  const tocarSom = useCallback(async (url: string) => {
    if (room.state !== 'connected') {
      avisar('aviso', 'Entre numa sala antes de tocar um som.');
      return;
    }
    if (fonteDoSom.current) {
      avisar('aviso', 'Um som por vez. Pare o que está tocando para soltar outro.');
      return;
    }
    if (!souBerserk && sonsTocados.current >= LIMITE_SEM_BERSERK) {
      avisar('turbo', `São ${LIMITE_SEM_BERSERK} sons por entrada na sala. Soltar à vontade é do Berserk.`);
      return;
    }
    try {
      if (!audio.current) audio.current = new AudioContext();
      // O navegador começa o contexto suspenso até haver um gesto do usuário.
      if (audio.current.state === 'suspended') await audio.current.resume();
      if (!destinoDoSom.current) destinoDoSom.current = audio.current.createMediaStreamDestination();

      if (!faixaDoSom.current) {
        const faixa = destinoDoSom.current.stream.getAudioTracks()[0];
        // dtx cortaria o silêncio e, com ele, o comecinho de cada som.
        await room.localParticipant.publishTrack(faixa, {
          source: Track.Source.Unknown, name: 'soundboard', dtx: false,
        });
        faixaDoSom.current = faixa;
      }

      let buffer = buffers.current.get(url);
      if (!buffer) {
        const resposta = await fetch(url);
        if (!resposta.ok) throw new Error(`não consegui baixar o som (${resposta.status})`);
        buffer = await audio.current.decodeAudioData(await resposta.arrayBuffer());
        buffers.current.set(url, buffer);   // o nome do arquivo é o hash: nunca desatualiza
      }

      const fonte = audio.current.createBufferSource();
      fonte.buffer = buffer;
      if (!ganhoDoSoundboard.current) {
        ganhoDoSoundboard.current = audio.current.createGain();
        ganhoDoSoundboard.current.connect(audio.current.destination);
      }
      ganhoDoSoundboard.current.gain.value = VOLUME(volumeDoSoundboardRef.current);
      // A sala recebe o som inteiro, tirado ANTES do ganho: o volume é de quem ouve.
      fonte.connect(destinoDoSom.current);       // para a sala
      fonte.connect(ganhoDoSoundboard.current);  // e para quem tocou, no volume dele
      fonte.onended = () => {
        // Vale para os dois fins: o natural e o `stop()`.
        if (fonteDoSom.current === fonte) { fonteDoSom.current = null; setSomTocando(null); }
      };
      fonte.start();
      fonteDoSom.current = fonte;
      setSomTocando(url);
      sonsTocados.current += 1;
    } catch (e) {
      fonteDoSom.current = null;
      setSomTocando(null);
      setError(`Som: ${(e as Error).message}`);
    }
  }, [room, avisar, souBerserk]);

  /**
   * Escolhe a transmissão que vai para o palco. `null` é nenhuma.
   *
   * Só a escolhida é inscrita — imagem e som. As outras não chegam: continuam na lista
   * de baixo, apagadas e com o nome de quem transmite, esperando o clique. Isto é o
   * ponto, e eu errei nos dois sentidos antes de acertar: cortar a lista inteira deixa a
   * escolha às cegas; deixar todas rodando é o que a pessoa não quer, porque são três
   * vídeos descendo para quem assiste um.
   *
   * Quem desenha o cartão apagado é o Stage, a partir de `lives` — que sai da publicação
   * e por isso continua listando quem não está sendo recebido.
   */
  const assistir = useCallback((identity: string | null) => {
    // Entrar numa live é claro; sair, escuro. Trocar de uma live para outra é entrar —
    // e clicar de novo na mesma não toca nada, porque nada mudou.
    const antes = assistindoRef.current;
    if (identity !== antes) tocarAviso(identity ? 'liveEntrou' : 'liveSaiu', deafenedRef.current);
    assistindoRef.current = identity;
    setAssistindoState(identity);
    anunciar();
    for (const p of room.remoteParticipants.values()) {
      const querVer = p.identity === identity;
      for (const pub of p.trackPublications.values()) {
        if (ehDaLive(pub.source) && 'setSubscribed' in pub) {
          (pub as { setSubscribed(v: boolean): void }).setSubscribed(querVer);
        }
      }
    }
    aplicarAudio();
    bump();
  }, [room, aplicarAudio, anunciar, tocarAviso]);

  const volumeDe = useCallback((identity: string) => volumes.current.get(identity) ?? 1, []);

  const definirVolume = useCallback((identity: string, valor: number) => {
    volumes.current.set(identity, VOLUME(valor));
    guardarVolumes(CHAVE_DOS_VOLUMES, volumes.current);
    aplicarAudio();
    bump();
  }, [aplicarAudio]);

  /** Vale na hora, inclusive no som que já está tocando: é ajustar ouvindo. */
  const definirVolumeDoSoundboard = useCallback((valor: number) => {
    const v = VOLUME(valor);
    volumeDoSoundboardRef.current = v;
    setVolumeDoSoundboardState(v);
    guardarVolumeDoSoundboard(v);
    if (ganhoDoSoundboard.current) ganhoDoSoundboard.current.gain.value = v;
    aplicarAudio();
  }, [aplicarAudio]);

  const definirVolumeDaMusica = useCallback((valor: number) => {
    const v = VOLUME(valor);
    volumeDaMusicaRef.current = v;
    setVolumeDaMusicaState(v);
    try { localStorage.setItem(CHAVE_VOLUME_DA_MUSICA, String(v)); } catch { /* sem storage, vale até fechar */ }
    aplicarAudio();
  }, [aplicarAudio]);

  const volumeDaTelaDe = useCallback((identity: string) => volumesDaTela.current.get(identity) ?? 1, []);

  const definirVolumeDaTela = useCallback((identity: string, valor: number) => {
    volumesDaTela.current.set(identity, VOLUME(valor));
    guardarVolumes(CHAVE_DOS_VOLUMES_DA_TELA, volumesDaTela.current);
    aplicarAudio();
    redesenharVolumes();
  }, [aplicarAudio]);

  const participants: Participant[] = status === 'idle' ? [] : [room.localParticipant, ...room.remoteParticipants.values()];

  /**
   * Enquanto se está na call, a voz que sai não perde o processador para o jogo. O filtro, o
   * corte e a codificação rodam AQUI, na tela; com um jogo em tela cheia na frente, o Windows
   * dava a vez a ele e a voz travava — o Faro, no WoW. Quem sobe a prioridade é o processo
   * principal (`main/voz.ts`); a tela só diz quando entra e quando sai.
   */
  const emCall = status !== 'idle';
  useEffect(() => {
    window.desktop.vozEmCall?.(emCall)?.catch((e: Error) => {
      void window.desktop.registrar('aviso', 'voz', `não deu para avisar que ${emCall ? 'entrei na' : 'saí da'} call: ${e.message}`);
    });
  }, [emCall]);

  /**
   * A lista de quem assiste se conserta sozinha a cada volta.
   *
   * O evento não basta, e isso é medido: com o livekit-client deste projeto contra um
   * LiveKit de verdade, LIGAR o `assistindo` não emitiu `ParticipantAttributesChanged`
   * em quem já estava na sala — duas mudanças renderam um evento só. O evento continua
   * ligado, porque quando ele vem é imediato; mas quem garante é a volta, como no medidor
   * de quem está falando: comparar o que existe com o que está desenhado é barato e não
   * tem ordem de evento para errar.
   *
   * Só o dos outros: o meu sai do estado daqui e já redesenha sozinho.
   */
  const comoEstavamOsEspectadores = useRef('');
  useEffect(() => {
    if (status === 'idle') return;
    const id = setInterval(() => {
      const agora = [...room.remoteParticipants.values()]
        .map((p) => `${p.identity}:${JSON.stringify(p.attributes ?? {})}`)
        .sort()
        .join('|');
      if (agora === comoEstavamOsEspectadores.current) return;
      comoEstavamOsEspectadores.current = agora;
      bump();
    }, 1500);
    return () => clearInterval(id);
  }, [room, status]);

  /**
   * Live que não foi escolhida não chega — e isso também se confere a cada volta.
   *
   * Em 07/10/2026, das 22:31 às 22:53, a produção recebeu 9–11 Mbit/s da tela do Blankito,
   * com o único outro na sala sem assisti-la (sem `assistindo`) e quase nada descendo
   * dela. O servidor sabe parar quem transmite para ninguém: medido no LiveKit da produção
   * (1.9.12) e no 1.13.9, quem transmite sozinho, quem chega e corta na hora e quem
   * republica com o outro na sala caem todos a 0 kbps em ~10 s. Então alguém continuava
   * INSCRITO sem ter escolhido, e quem transmite gastou 20 minutos da própria internet —
   * a voz e o ping dele junto. Qual evento faltou não se descobriu; a volta conserta
   * qualquer um, e o registro diz quando precisou.
   */
  const inscricoesCorrigidas = useRef(new Set<string>());
  useEffect(() => {
    if (status === 'idle') return;
    const id = setInterval(() => {
      for (const p of room.remoteParticipants.values()) {
        if (p.identity === assistindoRef.current) continue;
        for (const pub of p.trackPublications.values()) {
          if (!ehDaLive(pub.source) || !(pub.isDesired || pub.isSubscribed)) continue;
          pub.setSubscribed(false);
          if (inscricoesCorrigidas.current.has(pub.trackSid)) continue;
          inscricoesCorrigidas.current.add(pub.trackSid);
          anotar('aviso', 'live', `recebendo ${pub.source} de ${p.identity} sem ter escolhido: cortei`);
        }
      }
    }, 3000);
    return () => clearInterval(id);
  }, [room, status]);

  // Quem está falando sai do SOM, não do servidor. Medido: 30 ms para mim e 178 ms para
  // o outro, contra 294 ms esperando o LiveKit avisar — ver niveis.ts.
  //
  // O laço se conserta sozinho a cada volta em vez de acompanhar eventos de faixa: com
  // oito pessoas entrando, saindo, mutando e trocando de dispositivo, um medidor perdido
  // deixaria alguém aceso para sempre. Comparar o que existe com o que está medido é
  // barato e não tem ordem de eventos para errar.
  useEffect(() => {
    if (status === 'idle') {
      medidores.current.clear();
      setFalandoAgora((antes) => (antes.size ? new Set() : antes));
      return;
    }
    const sala = roomRef.current;
    if (!sala) return;
    if (!ctxDosNiveis.current) ctxDosNiveis.current = new AudioContext();
    const ctx = ctxDosNiveis.current;
    // Contexto suspenso lê zero em tudo, e aí ninguém acende NUNCA — falha silenciosa,
    // porque não lança nada. Entrar na call é sempre um clique, então o retomar passa.
    if (ctx.state === 'suspended') ctx.resume().catch((e) => anotar('erro', 'niveis', e));

    const id = setInterval(() => {
      const vivos = new Set<string>();
      const agora = Date.now();
      const acesos = new Set<string>();

      for (const p of [sala.localParticipant, ...sala.remoteParticipants.values()]) {
        vivos.add(p.identity);
        // A MINHA voz se mede depois do corte: é o que os outros ouvem. Medindo o cru, o
        // anel acenderia com a TV de casa que o corte acabou de tirar da call.
        const minha = p === sala.localParticipant
          ? (p.getTrackPublication(Track.Source.Microphone)?.track as LocalAudioTrack | undefined)?.getProcessor()?.processedTrack
          : undefined;
        const faixa = minha ?? p.getTrackPublication(Track.Source.Microphone)?.track?.mediaStreamTrack;
        // Microfone desligado é silêncio, e silêncio não acende: quem está mutado não
        // pode aparecer falando por causa da sustentação do último pico.
        if (!faixa || !p.isMicrophoneEnabled) { medidores.current.delete(p.identity); continue; }

        let m = medidores.current.get(p.identity);
        // Faixa trocada (outro microfone, o corte montado depois) é medidor novo: o velho
        // ficaria lendo uma faixa que já não vai para lugar nenhum.
        if (!m || m.an.context.state === 'closed' || m.faixa !== faixa) {
          // Isto só funciona porque `onSubscribed` prende um <audio> em toda faixa que
          // chega: no Chromium a faixa remota não entrega amostra nenhuma se ninguém a
          // estiver consumindo. Medido — sem o <audio>, o medidor lê zero PARA SEMPRE, e
          // sem erro nenhum: o anel simplesmente nunca acende para os outros.
          const fonte = ctx.createMediaStreamSource(new MediaStream([faixa]));
          const an = ctx.createAnalyser();
          an.fftSize = 512;
          fonte.connect(an);
          m = { an, buf: new Float32Array(an.fftSize), pico: 0, faixa };
          medidores.current.set(p.identity, m);
        }
        m.an.getFloatTimeDomainData(m.buf);
        if (nivelDe(m.buf) > LIMIAR) m.pico = agora;
        if (falando(0, m.pico, agora)) acesos.add(p.identity);
      }

      for (const quem of medidores.current.keys()) if (!vivos.has(quem)) medidores.current.delete(quem);

      setFalandoAgora((antes) => {
        if (antes.size === acesos.size && [...acesos].every((x) => antes.has(x))) return antes;
        return acesos;
      });
    }, 60);

    return () => clearInterval(id);
  }, [status]);

  const tiles: Tile[] = [];
  for (const p of participants) {
    for (const pub of p.trackPublications.values()) {
      if (pub.kind !== Track.Kind.Video || !pub.track || pub.isMuted) continue;
      tiles.push({ key: pub.trackSid, participant: p, track: pub.track, source: pub.source, local: p === room.localParticipant });
    }
  }

  // O hub de lives sai da PUBLICAÇÃO, não da faixa: quem você cortou não tem faixa
  // nenhuma, e mesmo assim precisa continuar aparecendo — é por ali que se volta a ver.
  const lives: Live[] = [];
  for (const p of participants) {
    if (!p.getTrackPublication(Track.Source.ScreenShare)) continue;
    lives.push({
      identity: p.identity,
      nome: p.name || p.identity,
      local: p === room.localParticipant,
      assistindo: p.identity === assistindo,
    });
  }

  /**
   * Quem assiste a quem, para cada transmissão da sala.
   *
   * O meu sai do estado daqui, e não do atributo: eu sei o que escolhi, e não faz sentido
   * a minha própria tela depender de um anúncio que pode ter sido recusado. O dos outros
   * vem do que eles anunciaram.
   */
  const espectadores = porTransmissao(participants.map((p) => ({
    identity: p.identity,
    nome: p.name || p.identity,
    assistindo: p === room.localParticipant ? assistindo : (p.attributes?.[ASSISTINDO] || null),
  })));

  /**
   * O apito de quem transmite: alguém começou a assistir à SUA live (pedido do dono em
   * 20/10/2026). Sai da mesma conta de cima — a lista de quem assiste, que já se conserta
   * sozinha a cada 1,5 s —, e a regra de quem apita é `quemChegou`, pura e testada. O som é da
   * Saga, e por isso não vai para a live (ver `restrictOwnAudio`, em main/CLAUDE.md).
   */
  const noAr = status !== 'idle' && room.localParticipant.isScreenShareEnabled;
  const minhaPlateia = noAr
    ? (espectadores.get(room.localParticipant.identity) ?? []).map((e) => e.identity).join('|')
    : '';
  const plateiaDeAntes = useRef<Set<string>>(new Set());
  const apitosDados = useRef<Map<string, number>>(new Map());
  useEffect(() => {
    const agora = minhaPlateia ? minhaPlateia.split('|') : [];
    const { chegaram, anunciados } = quemChegou(plateiaDeAntes.current, agora, apitosDados.current, Date.now());
    plateiaDeAntes.current = new Set(agora);
    apitosDados.current = anunciados;
    if (chegaram.length) tocarAviso('plateia', deafenedRef.current);
  }, [minhaPlateia, tocarAviso]);

  /**
   * Quem está sem ouvir ninguém. O meu sai do estado daqui — eu sei se desliguei o fone —,
   * e o dos outros, do que eles anunciaram.
   */
  const surdos = new Set<string>();
  for (const p of participants) {
    const ehSurdo = p === room.localParticipant ? deafened : p.attributes?.[SURDO] === '1';
    if (ehSurdo) surdos.add(p.identity);
  }

  /**
   * A transmissão que está no palco — a que você escolheu ver.
   *
   * Ela nasce aqui, e não na tela, porque hoje TRÊS lugares perguntam a mesma coisa: o
   * palco, o quadro flutuante e o overlay por cima do jogo. A mesma consulta nascendo em
   * cada um é o defeito que o cartão de perfil já teve — e aqui daria pior: cada lugar
   * podia acabar mostrando uma live diferente.
   */
  const liveNoPalco = tiles.find(
    (t) => t.source === Track.Source.ScreenShare && t.participant.identity === assistindo,
  ) ?? null;

  /** Todo contexto de áudio que a call usa agora: microfone, som da call no iPhone, anel, soundboard. */
  const contextosDaCall = useCallback(() => [
    microfoneRef.current.eventos.contexto(), somDaCall.current, ctxDosNiveis.current, audio.current,
  ].filter((c): c is AudioContext => c !== null), []);
  /** `true` se todos voltaram a tocar. */
  const acordarOSom = useCallback(async () =>
    (await Promise.all(contextosDaCall().map((c) => acordarContexto(c)))).every(Boolean), [contextosDaCall]);

  /**
   * Voltar para a Saga depois de outro app: a call volta sozinha.
   *
   * Com a Saga atrás, o iPhone para o microfone e o som (ver acordarSom.ts) — e na volta nada
   * os religava: o contexto do microfone ficava `interrupted`, e os outros não ouviam mais
   * quem voltou. Aqui, a cada volta: acorda os contextos, destrava o som da call se o LiveKit
   * o deu por travado, e confere de novo o microfone que caiu — as tentativas de
   * `aoMutarOMicrofone` podem ter se esgotado com a página atrás, sem microfone para achar. O
   * que só um toque destrava acende o "Toque aqui", que acorda tudo junto.
   *
   * No computador isto roda a cada foco da janela, e sem efeito: lá tudo já está tocando.
   */
  useEffect(() => {
    if (status === 'idle') return;
    let vivo = true;
    const voltou = async () => {
      if (document.visibilityState !== 'visible') return;
      const acordou = await acordarOSom();
      if (!vivo) return;
      if (!room.canPlaybackAudio) {
        await room.startAudio().catch(() => undefined);
        // O `startAudio` desmuta todo elemento de áudio — inclusive os que a surdez calou.
        aplicarAudio();
      }
      if (!vivo) return;
      setSomTravado(!room.canPlaybackAudio || !acordou);
      aoMutarOMicrofone.current();
    };
    const pararDeDespertar = aoDespertar(() => { void voltou(); });
    return () => { vivo = false; pararDeDespertar(); };
  }, [room, status, acordarOSom, aplicarAudio]);

  /** Destrava o som da call. Só funciona chamado de dentro de um toque — ver `somTravado`. */
  const liberarSom = useCallback(async () => {
    // Os contextos primeiro: o iPhone só aceita retomar no instante do toque.
    const acordando = acordarOSom();
    await room.startAudio().catch(() => undefined);
    aplicarAudio();
    const acordou = await acordando;
    setSomTravado(!room.canPlaybackAudio || !acordou);
  }, [room, aplicarAudio, acordarOSom]);

  return {
    room, status, salaDaVoz, error, tipoDoAviso, setError, avisar, participants, tiles, deafened, surdos,
    somTravado: status !== 'idle' && somTravado, liberarSom,
    liveNoPalco,
    falando: falandoAgora,
    micOn: status !== 'idle' && room.localParticipant.isMicrophoneEnabled,
    camOn: status !== 'idle' && room.localParticipant.isCameraEnabled,
    screenOn: status !== 'idle' && room.localParticipant.isScreenShareEnabled,
    join, leave, toggleMic, toggleCam, startScreen, stopScreen, toggleDeafen, volumeDe, definirVolume,
    tocarSom, pararSom, somTocando, volumeDoSoundboard, definirVolumeDoSoundboard,
    volumeDaMusica, definirVolumeDaMusica,
    sonsRestantes: souBerserk ? null : Math.max(0, LIMITE_SEM_BERSERK - sonsTocados.current),
    lives, assistir, assistindo, espectadores, caiuDaCall,
    volumeDaTelaDe, definirVolumeDaTela,
    microfone,
  };
}
