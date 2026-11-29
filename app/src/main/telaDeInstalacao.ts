import { spawn } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * A tela da Saga enquanto a atualização se instala, no Windows (29/11/2026).
 *
 * A instalação é calada (`quitAndInstall(true, true)`, ver update.ts) — e calada quer dizer que
 * entre a Saga fechar e a nova abrir passavam 10 a 20 segundos com NADA na tela. O dono: "eu
 * queria a do próprio Saga, agora não aparece nada". A Saga não pode ficar aberta nesse meio
 * tempo: é justamente o programa dela que o instalador está trocando. O Discord resolve com um
 * programa à parte (o Update.exe), e aqui é a mesma ideia, com o que todo Windows já tem: uma
 * janela WPF aberta por um PowerShell escondido, fora da pasta da Saga, desenhada como a tela de
 * partida (`TelaDeAtualizacao`, aprovada pelo dono) — fundo escuro, "Saga", a frase e a barra.
 *
 * Ela se fecha sozinha quando aparece a janela de uma Saga aberta DEPOIS dela (a nova, que o
 * `--force-run` do instalador abre), ou em 2 minutos, para nunca ficar órfã na tela.
 */
const SCRIPT = String.raw`param([string]$Versao = '', [string]$Pronto = '', [string]$Foto = '', [int]$Limite = 120)
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase
$inicio = Get-Date
[xml]$xaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Saga" Width="420" Height="220" WindowStyle="None" AllowsTransparency="True"
        Background="Transparent" ResizeMode="NoResize" Topmost="True" ShowInTaskbar="True"
        WindowStartupLocation="CenterScreen" UseLayoutRounding="True">
  <Border CornerRadius="16" BorderBrush="#272C36" BorderThickness="1">
    <Border.Background>
      <LinearGradientBrush StartPoint="0,0" EndPoint="1,1">
        <GradientStop Color="#181B21" Offset="0"/>
        <GradientStop Color="#0F1115" Offset="1"/>
      </LinearGradientBrush>
    </Border.Background>
    <StackPanel VerticalAlignment="Center" HorizontalAlignment="Center" Width="320">
      <TextBlock Text="Saga" FontFamily="Segoe UI" FontSize="22" FontWeight="Bold" Foreground="#F4F7FB"
                 HorizontalAlignment="Center" Margin="0,0,0,10"/>
      <TextBlock x:Name="Frase" FontFamily="Segoe UI" FontSize="14" Foreground="#99A1B0"
                 HorizontalAlignment="Center" TextAlignment="Center" Margin="0,0,0,12"/>
      <Border CornerRadius="3" Background="#0F1115" Height="6" ClipToBounds="True">
        <ProgressBar IsIndeterminate="True" Height="6" Foreground="#3F7FE0" Background="#0F1115" BorderThickness="0"/>
      </Border>
      <TextBlock Text="A Saga abre de novo sozinha quando terminar." FontFamily="Segoe UI" FontSize="12"
                 Foreground="#838B9B" HorizontalAlignment="Center" Margin="0,12,0,0"/>
    </StackPanel>
  </Border>
</Window>
'@
$janela = [Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader $xaml))
$janela.FindName('Frase').Text = if ($Versao) { "Atualizando para a versão $Versao…" } else { 'Atualizando a Saga…' }

$relogio = New-Object Windows.Threading.DispatcherTimer
$relogio.Interval = [TimeSpan]::FromMilliseconds(400)
$relogio.Add_Tick({
  $nova = Get-Process -Name Saga -ErrorAction SilentlyContinue |
    Where-Object { $_.StartTime -gt $inicio -and $_.MainWindowHandle -ne 0 }
  if ($nova -or ((Get-Date) - $inicio).TotalSeconds -gt $Limite) { $janela.Close() }
})
$janela.Add_ContentRendered({
  if ($Foto) {
    $bmp = New-Object Windows.Media.Imaging.RenderTargetBitmap([int]$janela.ActualWidth, [int]$janela.ActualHeight, 96, 96, [Windows.Media.PixelFormats]::Pbgra32)
    $bmp.Render($janela.Content)
    $png = New-Object Windows.Media.Imaging.PngBitmapEncoder
    $png.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($bmp))
    $f = [IO.File]::Create($Foto); $png.Save($f); $f.Close()
  }
  if ($Pronto) { Set-Content -Path $Pronto -Value 'ok' }
  $relogio.Start()
})
[void]$janela.ShowDialog()
`;

/**
 * Quanto se espera a tela aparecer antes de fechar a Saga mesmo assim. Medido neste Windows:
 * de 2,4 a 7,9 s entre abrir o PowerShell e a janela desenhada — é ele carregando, e varia de
 * uma vez para outra. Nesse meio tempo a Saga mostra o "Reiniciando…" dela, então esperar
 * não deixa a tela vazia; fechar antes deixaria.
 */
const ESPERA_PELA_TELA = 10_000;

/**
 * Abre a tela e espera ela aparecer (até 4 s), para a Saga não sumir antes dela. Falhando
 * qualquer coisa, segue sem a tela: atualizar sem ela é melhor que não atualizar.
 */
export async function mostrarTelaDeInstalacao(versao: string): Promise<void> {
  if (process.platform !== 'win32') return;
  const script = join(tmpdir(), 'saga-atualizando.ps1');
  const pronto = join(tmpdir(), `saga-atualizando-${process.pid}.ok`);
  try {
    rmSync(pronto, { force: true });
    // Com BOM: sem ele, o PowerShell 5.1 lê o arquivo como ANSI e estraga o "versão" e o "…".
    writeFileSync(script, `﻿${SCRIPT}`, 'utf8');
    // NÃO é `detached`: medido, com ele o PowerShell nasce sem console e fecha em meio segundo
    // sem abrir janela nenhuma. Sem ele, o filho continua vivo quando a Saga fecha (no Windows o
    // pai sair não leva o filho), e o `windowsHide` esconde só o console — a janela WPF ficou
    // visível nas medidas (título "Saga", com handle). O `-WindowStyle Hidden` também funcionava,
    // mas cria o console e só depois o esconde: pisca.
    const filho = spawn('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-STA',
      '-File', script, '-Versao', versao, '-Pronto', pronto,
    ], { stdio: 'ignore', windowsHide: true });
    filho.on('error', () => undefined);
    filho.unref();
    const ate = Date.now() + ESPERA_PELA_TELA;
    while (Date.now() < ate && !existsSync(pronto)) await new Promise((r) => setTimeout(r, 100));
  } catch { /* sem a tela, instala do mesmo jeito */ }
}

/** Só para a bancada: o texto do script, para rodar e fotografar fora do app. */
export const SCRIPT_DA_TELA = SCRIPT;
