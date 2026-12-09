# Cervantes F.C. — guia para o Claude

Futebol 1x1 de cabeções no navegador. O jogo inteiro é o `index.html` (HTML, CSS e JavaScript puro em canvas), publicado pelo GitHub Pages em https://hipolito16.github.io/cervantes-fc/ a partir da branch `main`.

## Conversa
- Tudo que o usuário lê vai em português (pt-BR): respostas, perguntas, frases curtas entre ferramentas, descrições de comandos, listas de tarefas e mensagens de commit. Código e identificadores seguem o padrão do arquivo.

## Publicar
- Publicar só por commit e push neste repositório. Nada de artifact ou outro site.
- Terminada uma mudança pedida, publicar direto (versão, Novidades, tag e push) e avisar depois, sem perguntar (pedido do usuário em 06/12/2026). Exceções: o que ele mandar deixar só local, craque novo antes de ele aprovar a prévia e qualquer coisa que mexa no banco de produção.
- Antes de enviar, checar a sintaxe: extrair o `<script>` do `index.html` e rodar `node --check`.
- Não testar no navegador nem conferir o site depois do push, a não ser que o usuário peça.
- Às vezes o usuário apaga o repositório no GitHub para limpar o histórico. Aí recriar com `gh repo create hipolito16/cervantes-fc --public`, um único commit `vX.Y`, só a tag da versão atual, e religar o Pages:
  `gh api -X POST repos/hipolito16/cervantes-fc/pages -f "source[branch]=main" -f "source[path]=/"`.
- Fotos nunca entram no repositório.

## Versões e tela Novidades
Toda atualização publicada:
1. sobe `const VERSION` (x.y+1 para novidade ou ajuste; x+1.0 para mudança grande);
2. ganha uma entrada no TOPO de `const CHANGELOG` (`{ v, data: 'dd/mm', titulo, itens: [] }`);
3. ganha a tag git `vX.Y`, enviada com `git push origin vX.Y`.

Textos de Novidades:
- Linguagem de quem só joga, sem termos técnicos e sem explicá-los (nada de cache, servidor, Cloudflare, processador, repositório).
- Craque novo: título "Novo craque" (ou "Novos craques") e item "Novo craque: Nome (Time)". Nada de títulos com apelido ou característica física.
- Corrigir ou reescrever textos antigos de Novidades não vira versão nem é citado em entrada nova.

## Craques (caricaturas)
- Desenhados por código no estilo do jogo, nunca com a foto. A foto de referência fica fora do repositório.
- Todo objeto em `CHARACTERS` tem `pron: 'ele'` ou `pron: 'ela'` logo depois de `time:` (o narrador usa para "gol do Pedrão" / "gol da Naty"). Perguntar ao usuário; não deduzir pelo nome ou pela foto.
- Mostrar uma prévia ao usuário antes de adicionar e publicar.

## Online
- Rede com rollback (classe `Rollback`): os dois PCs simulam a partida; o anfitrião confere um resumo do estado e corrige se divergir. Sorteios que mudam o jogo usam `srand` (semente compartilhada); `rand` é só visual.
- Conexão direta entre navegadores via PeerJS. Quando a direta não passa, usa o TURN da Cloudflare. O Worker `cervantes-turn` (código em `turn-worker.js`) entrega senhas temporárias e só atende este site e localhost.
  - O API token do TURN fica só como secret `TURN_TOKEN` no painel da Cloudflare. Nunca colocar no repositório nem digitar em campos.
- Contas (desde a v3.13): login Google pelo SDK do Firebase Auth (carregado do gstatic, objeto `Account`). O banco continua sendo usado via REST (`FB`) com o token da conta. Perfis em `perfis/`, nomes únicos em `nomes/`, sessão única em `sessoes/` (vaga liberada após 15 s sem sinal).
- Gols (desde a v3.35): quem gravou a partida grava também `gols/{mid}`, uma string com um caractere por gol, em ordem: o lugar de quem tocou por último na bola (0 = u1, 1 = u2, 2 = u3, 3 = u4) ou `x` se ninguém tocou. Gol contra = o lugar é do lado que levou o gol. Fica separado de `partidas/` para não travar o resultado; a regra confere participante e quantidade (a + b). Ainda não aparece em nenhuma tela.
- Resultados (desde a v3.14): no começo da partida cada navegador grava `relatos/{código_id}/{uid}` (u1, u2, fila); no fim grava o placar. A partida só entra em `partidas/` se os dois relatos baterem; no W.O., só o de quem ficou na frente (`Results`). A Ranqueada usa `RANKED_RULES` à força nos dois lados. "Meus números" (`Stats`, `statsOf`) e o ranking semanal (`Rank`, `rankings`, `weekRange` em horário de Brasília) são calculados no navegador a partir de `partidas/`.
- Discord (desde a v3.15): o jogo abre o Discord numa janela; o Worker (`/discord`) troca o código pelo usuário, cria um custom token do Firebase (uid `discord:<id>`, ou o uid da conta Google vinculada em `vinculos/{idDiscord}`) e guarda o resultado 5 min no KV; o jogo busca em `/discord/resultado`. Vincular Discord: o jogo grava `pedidos/{nonce}` com o próprio uid e o Worker grava `vinculos/` e `discords/{uid}`. Vincular Google: `linkWithPopup` do Firebase.
  - Secrets do Worker (só no painel da Cloudflare, nunca no repositório nem no chat): `DISCORD_CLIENT_SECRET` e `FIREBASE_SA` (JSON da conta de serviço). O Client ID do Discord é público e está no código.
- O login anônimo do Firebase está desligado: o banco só aceita contas Google e Discord.
- **2x2 (desde a v3.28):** tipo "2x2" na criação da sala (`Net.queue = 'd'`, `Net.duo`). O anfitrião aceita até 3 convidados (`acc4`), guarda os lados em `presence.tm` e repassa os comandos de todos (`PeerRoom` com `setRelay`). Lugares na partida: 0 e 2 esquerda, 1 e 3 direita (`Net.slot`, `mm.sl`); os parceiros ficam em `game.mates`. O `Rollback` aceita N jogadores (`d.sl` diz quem mandou). Resultado (desde a v3.29): `relatos2/{mid}/{uid}` e `duplas/{mid}` (u1 e u3 na esquerda, u2 e u4 na direita); só grava se os 4 relatos baterem (no W.O., o de quem ficou na frente). Aparece na aba 2x2 de "Meus números" e fica fora do ranking.
- Lista de salas no Firebase Realtime Database (projeto `cervantes-fc`). Regras publicadas no console; a cópia está em `database.rules.json`. A senha da sala é conferida pelo anfitrião e nunca vai ao Firebase.
- Queda: pausa "Reconectando…" por até 15 s, depois W.O. O replay dos gols é sincronizado entre os dois e repete até os dois apertarem uma tecla ou clicarem (no máximo 30 s). Desde a v3.26 o replay é sempre ligado em todos os modos, sem opção para desligar.
- **Produção com dados reais (desde 04/12/2026):** o banco e as contas do Firebase têm partidas reais. Nunca apagar dados nem criar contas ou partidas de teste nele. Mudanças nas regras do banco ou no Worker valem na hora para todo mundo: conferir com cuidado.
- **Testes locais com o emulador do Firebase:** no localhost o jogo usa sozinho o emulador (`FB_EMU`): projeto `demo-cervantes-fc`, banco em 127.0.0.1:9000 e login em 127.0.0.1:9099, com as regras de `database.rules.json` (config em `firebase.json`). Projeto "demo" nunca acessa a produção. `?prod` no endereço local força a produção (evitar). No emulador o Discord fica desligado, porque o Worker grava no banco real; o "Entrar com Google" abre contas falsas do emulador. Os dados somem quando o emulador é desligado. O emulador exige Java 21 ou mais novo.
- Configurações de conta, pagamento e alertas de cobrança (Cloudflare, Firebase) são decisão do usuário.

## Campeonato
6 partidas. A dificuldade inicial é escolhida antes da 1ª (`champCpu`): Fácil termina no Médio, Médio no Difícil, Difícil tem a final contra a Lendária. Na Lendária, todas as rodadas são lendárias e o adversário ganha velocidade e pulo: 100%, 101,5%, 103%, 104,5%, 106% e 107,5% (`CHAMP_LEGEND_BUFF`; até a v3.33 eram 100%, 102,5%, 105%, 107,5%, 110% e 120%). Perdeu ou desistiu, o campeonato acaba: é preciso vencer as 6 seguidas (desde a v3.22).

## Regras da partida
Desde a v3.27 não há tela de regras: toda partida (CPU, 2 jogadores e online) vai até 7 gols, com poderes e sem bola maluca (`RANKED_RULES`). Contra a CPU só se escolhe a dificuldade. A única exceção é o campeonato.

## Campo
Desde a v3.22 todas as partidas são no campo clássico, sem escolha de campo.

## Loja de skins e pontos (desde a v3.30)
- A loja (`Shop`, `SHOP_ITEMS`) fica sempre no menu. As skins são só visuais e valem para o meu craque. No online, elas viajam junto com o craque (`charPayload` → `sk`), e o outro lado aplica com `Shop.clean`. A bola veste a skin de quem tocou por último.
- **Pontos:** calculados pelo Worker (`POST /loja`, função `ganhos` em `turn-worker.js`) a partir de `partidas/` (só Ranqueada, desde 04/12, retroativo), `lendario/{uid}/{dia}` e `compras/{uid}/{cat:id}` = `{p, t}`. Só o Worker lê e grava `lendario/` e `compras/` (sem regra no banco = o jogo não acessa). O Worker confere o token lendo `sessoes/{uid}` com o token do jogador.
  - Ranqueada: vitória 30 (20 a partir de 14/12/2026, `RANK_NOVO`), derrota 10, +2 por gol; teto de 150 por dia; contra o mesmo adversário só as 3 primeiras partidas do dia valem.
  - Campeonato vencido na Lendária: 150 (era 100 até a v3.31), uma vez por dia (o jogo chama `/loja` com `acao: 'lendario'`; não dá para conferir, partida contra a CPU).
  - Prêmio das semanas terminadas, top 10: Vitórias (Pontos a partir de 14/12) 600/400/300/150; Artilheiro 400/250/200/100. Lanterna não ganha.
  - 1x1, 2x2, Jogar vs CPU e 2 jogadores não valem pontos. "Dia" = 00:00–23:59 de Brasília.
- **Preços:** em `SHOP_ITEMS` e copiados em `PRECOS` no `turn-worker.js`. Mudou um, muda o outro e republica o Worker.
- Compra com escrita condicional (ETag) em `compras/{uid}`: duas compras ao mesmo tempo não gastam o mesmo ponto.
- Teste local: `LOJA_URL` aponta para `127.0.0.1:8787/loja` no localhost (Worker rodando no Node com `DB_URL`, `DB_NS` e `TEST_ADMIN=owner` contra o emulador).
- Só usa skin quem comprou; item não comprado sai ao abrir o jogo (`Shop.load`).
- Provar antes de comprar (desde a v3.31): o 1º toque num item trancado só mostra na prévia (`Menu.lojaProva`, `lojaSkin`); o 2º toque ou o botão Comprar abre a compra. A prova nunca vai para `Shop.eq`.
- O ranking semanal mostra medalhas para o 1º, 2º e 3º de Vitórias e Artilheiro (`drawMedal`).

## Plano: contas no online (decidido em 04/12/2026)
- Conta obrigatória para o online, com login pelo Google (Firebase Auth) ou pelo Discord (o Worker troca o login do Discord por um custom token do Firebase). O login fica salvo até a pessoa clicar em "Sair".
- Uma conta só pode estar no online em um lugar por vez: a segunda é barrada. Não detectar "mesmo PC", porque o pessoal da empresa usa o mesmo Wi-Fi e notebooks iguais.
- Perfil no menu principal:
  - nome único de 3 a 32 caracteres e foto 128×128 guardada no Realtime DB, os dois editáveis;
  - vincular Google e Discord;
  - Sair e Excluir conta;
  - histórico das últimas 20 partidas.
- O nome e a foto aparecem na lista de salas, na sala, no placar e no fim da partida.
- Filas:
  - **Ranqueada:** primeiro a 7 gols, campo clássico, gol normal, poderes ligados, sem bola maluca, com replay (desde a v3.26).
  - **1x1** (antigo Amistoso; no banco continua `q: 'a'`): mesmas regras da Ranqueada, mas não vale para o ranking. As duas entram no histórico.
- Resultado: cada navegador envia o placar, e só grava se os dois baterem, sem o jogador ver nada. No W.O. vale o placar de quem ficou, se essa pessoa estiver na frente; empate ou quem saiu na frente não conta.
- Esc: só "Desistir", sem 3x0. No online, desistir perdendo dá a vitória ao outro.
- Números do perfil, separados em abas Ranqueada e Amistoso:
  - partidas, vitórias, empates e derrotas;
  - aproveitamento (%);
  - gols feitos, gols sofridos e gols por partida;
  - "gols por gol sofrido" (feitos ÷ sofridos; 0 sofrido conta como 1);
  - maior sequência de vitórias.
- **Ranking de Pontos (a partir de 14/12/2026, `RANK_NOVO`; v3.33):** a coluna Vitórias vira Pontos. Toda semana começa em 0 e pode negativar; só aparece quem jogou. Vitória vale 32 × a chance que o vencedor tinha de perder (Elo, 400 de diferença = 10 para 1), mínimo 1; quem perde, perde o mesmo; empate não muda. Contra o mesmo adversário no mesmo dia: 100%, 75%, 50% e depois 25%. Artilheiro só conta os gols das 3 primeiras partidas do dia contra o mesmo adversário. Desempate: saldo de gols, depois quem chegou primeiro. A função `rankings(all, s)` é a mesma no jogo e no `turn-worker.js` (prêmio da loja): mudou uma, copia na outra.
- Rankings semanais, só da Ranqueada:
  - A semana vai de segunda 00:00 a domingo 23:59, horário de Brasília.
  - Cada ranking mostra só o top 10.
  - **Vitórias:** desempata pelo saldo de gols, depois por quem chegou primeiro.
  - **Artilheiro:** desempata por menos partidas.
  - **Lanterna da semana:** mais derrotas, com pelo menos 1; desempata pelo pior saldo.
  - Fica num botão "Ranking" na tela de salas, com setas ◀ ▶ para ver as semanas anteriores.
- Fases:
  1. Desistir.
  2. Google, perfil e sessão única.
  3. Discord e vínculo (v3.15).
  4. Ranqueada/Amistoso, histórico e números do perfil (v3.14).
  5. Rankings semanais (v3.14).

## Ideias adiadas
- Dificuldade "GOD": o usuário disse "agora não".
