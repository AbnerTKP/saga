# Privacidade da Saga

Atualizada em 8 de dezembro de 2026. Vale para o app Saga, inclusive a versão da Microsoft
Store, chamada **Saga Chat**.

A Saga é um app de voz, vídeo e chat feito por um grupo de amigos, para um grupo de amigos.
Não tem anúncio, não vende dado de ninguém e não usa ferramenta de rastreamento ou de
estatística.

## O que fica guardado no servidor da Saga

- **Sua conta:** apelido e senha. Da senha, guardamos só um resumo criptográfico (hash), nunca
  a senha em si. Se você puser, também a foto e o banner do perfil, o status e quando você foi
  visto pela última vez.
- **O que você manda:** mensagens, imagens, arquivos e GIFs, nas salas de texto e nas
  conversas privadas, e os sons que você subir para o soundboard.
- **Os servidores de que você participa:** cargo, nome exibido, identificador e, se acontecer,
  castigo ou banimento.
- **Amizades:** quem é seu amigo e os pedidos de amizade.
- **Jogos:** o que é preciso para a partida acontecer. A Urna saiu da Saga em 26/10/2026, e os
  votos dela continuam guardados como sempre foram: o total de cada opção e quantas vezes cada
  pessoa votou, nunca em quem ela votou.
- **Relatos:** quando você usa o botão Relatar, vai o texto que você escreveu, a versão do app,
  o sistema e a tela em que você estava. O registro de erros do seu computador só vai se você
  marcar para anexá-lo.

A Saga não pede o seu e-mail.

## Voz, vídeo e tela

Passam ao vivo pelo servidor de mídia da própria Saga, só para quem está na mesma sala, e
**não são gravados**.

## O que fica só no seu computador

O app guarda na pasta dele a sua sessão (para não pedir a senha toda vez), as suas preferências
e um registro de erros. Senhas e chaves são tiradas do registro antes de ele ser escrito. Ele
só sai do seu computador se você o anexar a um relato.

## Com quem a Saga fala além do próprio servidor

- **Giphy**, quando você procura um GIF: a busca é feita pelo servidor da Saga, que manda ao
  Giphy só o termo pesquisado. As prévias dos resultados vêm direto do Giphy, que por isso vê o
  endereço de internet do seu computador, mas nada da sua conta. O GIF que você escolhe é
  baixado pelo servidor da Saga e fica guardado lá.
- **GitHub**, onde o app é publicado: a versão baixada daqui consulta o GitHub para saber se há
  atualização. A versão da Microsoft Store é atualizada pela própria Store.

## Onde fica e por quanto tempo

Num servidor contratado pela Saga na Hostinger. O que é seu fica guardado enquanto a sua conta
existir. Quando uma mensagem é apagada, ela some da conversa para todo mundo e o texto dela é
apagado do servidor: fica só a marca de que ali houve uma mensagem.

## Apagar a sua conta

> Peça ao dono da Saga, o **TKP**, dentro do app, ou abra um pedido em
> [github.com/AbnerTKP/saga/issues](https://github.com/AbnerTKP/saga/issues). A conta é apagada
> à mão, com a foto, o banner, as amizades e os vínculos com os servidores. As mensagens que
> você mandou ficam nas conversas sem o seu nome, a não ser que você peça para apagá-las também.

## Menores de idade

A Saga não é feita para menores de 13 anos.

## Mudanças

Quando algo aqui mudar, esta página muda junto, com a data no alto.

---

Dúvidas: [github.com/AbnerTKP/saga/issues](https://github.com/AbnerTKP/saga/issues) ·
[Baixar a Saga](https://github.com/AbnerTKP/saga/releases/latest)
