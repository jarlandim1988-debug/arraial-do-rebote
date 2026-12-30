# Arraial do Rebote

![Arraial do Rebote: quatro bichos em carrinhos de rolimã defendem seus gols numa festa junina](docs/icones/capa.jpg)

Jogo de arena em 3D com clima de festa junina, direto no navegador, no computador ou no celular.

**Jogar: https://jarlandim1988-debug.github.io/arraial-do-rebote/**

## Como se joga

Quatro bichos em carrinhos de rolimã, um em cada lado da arena. Os tambores dos cantos disparam laranjas, e cada um defende o seu gol. Quem deixa passar dez sai da roda. O último que sobrar vence a rodada, e quem ganhar duas leva a partida.

| | Mover | Chutar |
|---|---|---|
| Computador | `←` `→`, `A` `D` ou o mouse | `espaço` ou clique |
| Celular | botões de seta, ou arrastar o dedo | botão, ou toque rápido na arena |
| Dois no mesmo teclado | `A` `D` e `←` `→` | `W` e `↑` |

São três arenas: **Terreiro**, **Fogueira** (laranja em brasa tira duas vidas) e **Ventania** (o vento entorta as laranjas).

## Salas online

- **Pública:** aparece na lista e qualquer pessoa entra com um toque. Cada um ganha um apelido de festa.
- **Privada:** fica fora da lista. Só entra quem tiver o código de 5 letras e números, ou o link do convite.

Cabem quatro pessoas por sala, e o computador joga nos lugares livres. Dá para entrar com a partida andando. Quem cai tem 45 segundos para voltar ao mesmo lugar.

## Rodar no seu computador

Precisa do [Node.js](https://nodejs.org) 20 ou mais novo.

```
npm install
npm start
```

Abra `http://localhost:3000`. Quem estiver na mesma rede entra pelo endereço do seu computador, na porta 3000. Os testes rodam com `npm test`.

## O que tem em cada pasta

| Pasta | O que é |
|---|---|
| `docs/` | A página do jogo. Tem esse nome porque é a pasta que o GitHub Pages publica. |
| `servidor/` | As salas e a partida online. É o servidor quem decide gol, vida e vitória. |
| `testes/` | Testes das regras, das salas e da conexão, com internet lenta simulada. |
| `modelos/` | Os quatro personagens em Blender (`bichos.blend`) e o script que os gera. |

`docs/regras.js` é usado dos dois lados: no servidor, que manda, e no aparelho, que adianta o jogo para esconder o atraso da internet.

## Hospedar

A página fica no GitHub Pages e o servidor das salas em qualquer lugar que rode Node.js e aceite WebSocket. O `render.yaml` já traz a configuração para o plano gratuito do Render.

1. Em *Settings → Pages*, publique o ramo `main`, pasta `/docs`.
2. Suba o servidor.
3. Em `docs/index.html`, escreva o endereço dele em `<meta name="salas" content="wss://SEU-SERVIDOR/salas">`.

| Variável do servidor | Para que serve |
|---|---|
| `PORT` | Porta. Sem ela, 3000. |
| `PAGINA` | Endereço da página. Com ela, o servidor cuida só das salas, manda para lá quem abrir o endereço dele e recusa cópias do jogo em outros sites. |
| `TRAFEGO_MB` e `TRAFEGO_MB_POR_DIA` | Teto de tráfego: quanto pode gastar de uma vez e quanto recupera por dia. Fica na memória, então recomeça quando o servidor dorme ou reinicia. Sem elas, não há teto. |
| `ATRAS_DE_PROXY` | Use `1` se houver um proxy na frente, para os limites valerem por pessoa. No Render já é automático. |

Mudou algo em `servidor/`, `docs/regras.js` ou `docs/pacote.js`? Suba o servidor de novo (no Render, *Manual Deploy*): a página e o servidor precisam usar as mesmas regras.

No plano gratuito o servidor dorme depois de 15 minutos sem ninguém, e a primeira pessoa espera cerca de 1 minuto. O limite de salas ao mesmo tempo fica no começo de `servidor/salas.js`.

## Privacidade

Não há conta, anúncio nem rastreamento. O servidor guarda as salas só na memória e esquece tudo quando elas fecham. Os nomes digitados aparecem apenas para quem está na mesma sala privada. O endereço de internet de cada conexão é usado só para limitar abusos e não é gravado.

## Créditos

Jogo, personagens, arena, música e efeitos são originais deste projeto. Usa [three.js](https://threejs.org) e [ws](https://github.com/websockets/ws) (licença MIT) e as fontes Chango e Baloo 2 (licença OFL). As licenças acompanham os arquivos em `docs/lib` e `docs/fontes`.
