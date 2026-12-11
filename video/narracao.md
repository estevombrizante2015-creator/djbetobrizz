# Narração — vídeo promocional DJ BetoBrizz (20 s, 9:16)

## Texto para colar na ElevenLabs

Versão com pausas (modelo **Eleven Multilingual v2**, que aceita a tag `<break>`). A grafia "Didjêi / Vidjêi / Beto Brizz" é proposital: faz a voz pronunciar como se fala no Brasil.

```text
Aumenta o som... <break time="0.5s" /> Chegou o Didjêi Beto Brizz! <break time="0.7s" /> Música. <break time="0.4s" /> Imagem. <break time="0.35s" /> Energia. <break time="0.3s" /> Uma experiência inesquecível. <break time="0.4s" /> Didjêi e Vidjêi: o som ganha vida no telão. <break time="0.3s" /> Festas, corporativos, flashback... <break time="0.3s" /> Verifique a sua data em um toque. <break time="1.3s" /> Didjêi Beto Brizz.
```

Versão sem tags (para o modelo v3 ou se as pausas deixarem a voz instável):

```text
Aumenta o som... Chegou o Didjêi Beto Brizz! Música. Imagem. Energia. Uma experiência inesquecível. Didjêi e Vidjêi: o som ganha vida no telão. Festas, corporativos, flashback... Verifique a sua data em um toque. Didjêi Beto Brizz.
```

Se a ElevenLabs já pronunciar "DJ" certo, pode escrever "DJ", "VJ" e "BetoBrizz" normalmente.

## Onde cada fala entra no vídeo

| Início | Cena | Fala | O que aparece na tela |
| --- | --- | --- | --- |
| 0,2 s | 1 · Abertura | "Aumenta o som..." | faísca vermelha vira onda sonora |
| 1,9 s | 2 · Marca | "Chegou o DJ BetoBrizz!" | BETO BRIZZ batendo letra a letra, vinil no "O" |
| 4,2 s | 3 · Tipografia | "Música." | MÚSICA |
| 5,2 s | 3 · Tipografia | "Imagem." | IMAGEM no visor de câmera |
| 6,1 s | 3 · Tipografia | "Energia." | ENERGIA com barras de equalizador |
| 7,0 s | 3 · Tipografia | "Uma experiência inesquecível." | retrato + "inesquecível" escrito à mão |
| 9,4 s | 4 · DJ + VJ | "DJ e VJ: o som ganha vida no telão." | pista de cubos pulsando na batida |
| 12,2 s | 5 · Eventos | "Festas, corporativos, flashback..." | fotos reais + lista de eventos |
| 14,5 s | 6 · O site | "Verifique a sua data em um toque." | celular com o site, toque em "Verificar disponibilidade", WhatsApp |
| 17,8 s | 7 · Final | "DJ BetoBrizz." | logo, slogan, djbetobrizz.club |

A fala inteira dura cerca de 16 s e cabe nos 20 s do vídeo.

## Ajustes sugeridos na ElevenLabs

- **Voz:** masculina, português do Brasil, estilo locutor de festa/rádio, animada mas sem gritar.
- **Stability:** 35–45% (mais expressiva) · **Similarity:** ~75% · **Style:** 30–40% · **Speaker boost:** ligado · **Velocidade:** 1,0.
- Baixe em **MP3 44,1 kHz** (ou WAV). Não precisa de música nem de efeitos: a trilha já está no vídeo.

## Juntar a voz ao vídeo

1. Salve o arquivo como `video/narracao.mp3`.
2. Para ouvir antes de renderizar: abra `video/promo.html` no navegador, carregue o mp3 em "Narração (opcional)" e dê play. Na prévia o arquivo toca inteiro a partir de 0 s; o encaixe fala por fala acontece só no render.
3. Renderize com a voz:

```bash
node video/render.mjs video/promo.html video/out/betobrizz-promo-narrado.mp4 60 8 8 --voz video/narracao.mp3
```

O render separa a narração nas pausas, coloca cada uma das 10 falas no início da sua cena (tabela acima) e abaixa a música enquanto a voz fala. Ele mostra onde cada fala entrou e avisa se alguma atrasou ou se a voz passou dos 20 s. Por isso as pausas do texto não precisam ser exatas: basta ter uma pausa curta entre as frases.

Para usar o arquivo inteiro sem cortar, a partir de um tempo fixo: acrescente `--voz-inicio 0.2`.

O render precisa do ffmpeg. Se ele não estiver no PATH, instale com `npx --yes ffmpeg-static` (mostra o caminho do executável) e passe o caminho em `FFMPEG`, como já é feito no `npm run audio`.
