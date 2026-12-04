# Cervantes F.C.

Futebol 1x1 de cabeções para o navegador: um único `index.html` (HTML + CSS + JavaScript puro, canvas).

**Jogar:** https://hipolito16.github.io/cervantes-fc/

- Contra a CPU (3 dificuldades), 2 jogadores no mesmo teclado e campeonato de 6 partidas.
- Partidas por tempo, primeiro a N gols ou gol de ouro; gol normal, grande ou pequeno; campos com obstáculos.
- **Online sem login:** "Jogar online" → um cria a sala e passa o código de 4 números; o outro entra com o código.
  A conexão é direta entre os navegadores (WebRTC via [PeerJS](https://peerjs.com/)). Em algumas redes (empresa, alguns 4G) a conexão direta pode falhar.

## Controles

| | Jogador 1 | Jogador 2 |
|---|---|---|
| Andar | A D | ← → |
| Pular | W | ↑ |
| Chutar | Espaço | P |
| Pausar | Esc | Esc |

Contra a CPU, o Jogador 1 pode usar WASD ou as setas, e chutar com Espaço ou P.

Congelado por um poder? Alterne esquerda e direita para quebrar o gelo mais rápido (dá para quebrar até 40%; o resto tem que aguentar).

## Personalizar

O comentário no topo de `index.html` explica como adicionar personagens com foto, trocar os sons e ajustar a física.
