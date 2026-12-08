// Worker "cervantes-turn" (Cloudflare). Cópia do que está publicado no painel da Cloudflare.
// 1) POST /         entrega ao jogo uma senha temporária do TURN da Cloudflare (a chave nunca fica no site).
// 2) GET  /discord  volta do login do Discord: troca o código pelo usuário do Discord e prepara para o jogo
//                   um custom token do Firebase (modo login) ou grava o vínculo com a conta atual (modo vincular).
//    GET  /discord/resultado?n=<nonce>  o jogo busca o resultado (fica 5 min no KV e some depois de lido).
// Configuração no painel (Settings → Variables and Secrets / Bindings):
//   TURN_TOKEN            (secreto) API token do app TURN "cervantes-fc"
//   DISCORD_CLIENT_SECRET (secreto) Client Secret do app "Cervantes F.C." no Discord
//   FIREBASE_SA           (secreto) JSON inteiro da conta de serviço do Firebase (Contas de serviço → Gerar nova chave)
//   COTA                  (KV)      contador de senhas do TURN por mês e resultados do Discord (chaves d:<nonce>)
//   LIMITE                (texto, opcional) máximo de senhas do TURN por mês; padrão 3000
// 3) POST /loja     pontos da loja de skins: { token, acao: 'saldo' | 'comprar' | 'lendario', cat, id }.
//                   O saldo é calculado aqui a partir de partidas/ (só Ranqueada), lendario/{uid} e compras/{uid};
//                   só o Worker grava lendario/ e compras/ (as regras do banco não deixam o jogo ler nem gravar).
// Nenhum segredo vai para o repositório.
const ORIGENS = ['https://hipolito16.github.io'];
const TURN_KEY_ID = 'eb5d1987b6ee7bcfc72d7c6194448f99'; // id público do app TURN (não é segredo)
const DISCORD_CLIENT_ID = '1578396179820060742'; // id público do app do Discord
const DB = 'https://cervantes-fc-default-rtdb.firebaseio.com';
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const origemOk = o => ORIGENS.includes(o) || LOCAL.test(o);

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/discord') return discord(url, env);
    if (url.pathname === '/discord/resultado') return resultado(req, url, env);
    if (url.pathname === '/loja') return loja(req, env);
    return turn(req, env);
  },
};

async function turn(req, env) {
  const origin = req.headers.get('Origin') || '';
  const ok = origemOk(origin);
  const cors = { 'Access-Control-Allow-Origin': ok ? origin : 'null', Vary: 'Origin', 'Cache-Control': 'no-store' };
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (!ok) return new Response('origem não permitida', { status: 403, headers: cors });

  // cota mensal: passou do limite, o jogo segue sem a ponte (só conexão direta)
  const mes = new Date().toISOString().slice(0, 7);
  const n = Number(await env.COTA.get(mes)) || 0;
  if (n >= (Number(env.LIMITE) || 3000)) return new Response('cota do mês esgotada', { status: 429, headers: cors });
  await env.COTA.put(mes, String(n + 1), { expirationTtl: 40 * 86400 });

  const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${TURN_KEY_ID}/credentials/generate-ice-servers`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.TURN_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ttl: 7200 }), // vale 2 h: dá para uma sessão de jogo
  });
  if (!r.ok) return new Response('falha no TURN (' + r.status + ')', { status: 502, headers: cors });
  return new Response(await r.text(), { headers: { ...cors, 'Content-Type': 'application/json' } });
}

// ---------- Login e vínculo do Discord ----------
// state = "<nonce>~<l|v>". O resultado fica no KV para o jogo buscar; a janela só mostra "pode fechar".
// vinculos/{idDiscord} = uid da conta (Discord vinculado a uma conta Google); discords/{uid} = idDiscord
// pedidos/{nonce} = { u: uid, t }: o jogo grava antes de abrir o Discord no modo vincular (prova de quem pediu)
async function discord(url, env) {
  const [nonce = '', modo = ''] = (url.searchParams.get('state') || '').split('~');
  if (!/^[a-z0-9]{10,20}$/.test(nonce)) return new Response('pedido inválido', { status: 400 });
  const fim = async dados => { await env.COTA.put('d:' + nonce, JSON.stringify(dados), { expirationTtl: 300 }); return pagina(!!dados.ok); };
  const code = url.searchParams.get('code');
  if (!code) return fim({ erro: 'cancelado' });
  try {
    const tk = await fetch('https://discord.com/api/oauth2/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET, grant_type: 'authorization_code', code, redirect_uri: url.origin + '/discord' }),
    }).then(r => r.json());
    if (!tk.access_token) return fim({ erro: 'discord' });
    const du = await fetch('https://discord.com/api/users/@me', { headers: { Authorization: 'Bearer ' + tk.access_token } }).then(r => r.json());
    if (!du || !/^[0-9]{5,25}$/.test(du.id)) return fim({ erro: 'discord' });
    const sa = JSON.parse(env.FIREBASE_SA), adm = await adminToken(sa);
    const db = (path, method = 'GET', body) => fetch(`${DB}/${path}.json?access_token=${adm}`, { method, body: body === undefined ? undefined : JSON.stringify(body) }).then(r => r.json());
    const dono = await db('vinculos/' + du.id);
    if (modo === 'v') {
      const p = await db('pedidos/' + nonce);
      if (!p || typeof p.u !== 'string' || Date.now() - p.t > 10 * 60000) return fim({ erro: 'pedido' });
      await db('pedidos/' + nonce, 'DELETE');
      if (dono && dono !== p.u) return fim({ erro: 'ja' });
      if (!dono && (await db('perfis/discord:' + du.id))) return fim({ erro: 'ja' }); // esse Discord já tem perfil próprio
      await db('', 'PATCH', { ['vinculos/' + du.id]: p.u, ['discords/' + p.u]: du.id });
      return fim({ ok: true });
    }
    const uid = typeof dono === 'string' ? dono : 'discord:' + du.id, now = Math.floor(Date.now() / 1000);
    const token = await jwt(sa, { iss: sa.client_email, sub: sa.client_email, aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit', iat: now, exp: now + 3600, uid });
    const foto = du.avatar ? `https://cdn.discordapp.com/avatars/${du.id}/${du.avatar}.png?size=256` : '';
    return fim({ ok: true, token, nome: String(du.global_name || du.username || '').slice(0, 64), foto });
  } catch (e) { return fim({ erro: 'falha' }); }
}
function pagina(ok) {
  return new Response(`<!DOCTYPE html><meta charset="utf-8"><title>Cervantes F.C.</title><body style="background:#111;color:#fff;font:20px sans-serif;text-align:center;padding-top:60px">${ok ? 'Pronto! Pode voltar para o jogo.' : 'Não deu certo. Volte para o jogo e tente de novo.'}<script>setTimeout(()=>close(),800)</script>`,
    { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
async function resultado(req, url, env) {
  const origin = req.headers.get('Origin') || '', n = url.searchParams.get('n') || '';
  const cors = { 'Access-Control-Allow-Origin': origemOk(origin) ? origin : 'null', Vary: 'Origin', 'Cache-Control': 'no-store' };
  if (!origemOk(origin) || !/^[a-z0-9]{10,20}$/.test(n)) return new Response('pedido inválido', { status: 403, headers: cors });
  const v = await env.COTA.get('d:' + n);
  if (!v) return new Response(null, { status: 204, headers: cors });
  await env.COTA.delete('d:' + n);
  return new Response(v, { headers: { ...cors, 'Content-Type': 'application/json' } });
}
// ---------- Pontos da loja ----------
// Preços: cópia de SHOP_ITEMS do index.html (mudou lá, muda aqui).
const PRECOS = { 'aura:brilho': 300, 'aura:coracoes': 400, 'aura:chamas': 800, 'aura:raios': 800, 'aura:galaxia': 2000, 'gol:confete': 300, 'gol:baloes': 500, 'gol:fogos': 900, 'gol:raio': 900, 'gol:holofote': 2500, 'pulo:fumaca': 250, 'pulo:estrelas': 400, 'pulo:mola': 400, 'pulo:foguete': 800, 'pulo:asas': 2000, 'chuteira:neon': 250, 'chuteira:chinelo': 300, 'chuteira:fogo': 800, 'chuteira:gelo': 800, 'chuteira:cristal': 1800, 'cabeca:faixa': 200, 'cabeca:festa': 300, 'cabeca:fone': 400, 'cabeca:aureola': 900, 'cabeca:coroa': 2000, 'bola:praia': 300, 'bola:volei': 300, 'bola:arcoiris': 800, 'bola:fogo': 900, 'bola:ouro': 2200, 'provoca:pulinhos': 250, 'provoca:cambalhota': 300, 'provoca:danca': 400, 'provoca:tonto': 500, 'provoca:choro': 900, 'perfil:prata': 200, 'perfil:neon': 300, 'perfil:fogo': 700, 'perfil:arcoiris': 900, 'perfil:diamante': 2000 };
const BRT = 3 * 3600e3, DAY = 864e5, TETO_DIA = 150, MESMO_RIVAL = 3, LENDARIO = 150;
const PREMIO_V = [600, 400, 300, 150, 150, 150, 150, 150, 150, 150], PREMIO_G = [400, 250, 200, 100, 100, 100, 100, 100, 100, 100];
const diaBR = t => Math.floor((t - BRT) / DAY);
// início da semana (segunda 00:00 de Brasília) que contém t; igual a weekRange do jogo
function semanaIni(t) {
  const d = new Date(t - BRT), day = (d.getUTCDay() + 6) % 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day) + BRT;
}
// igual a rankings() do jogo (copiar de lá quando mudar)
// Ranking da semana (a partir de 14/12 = RANK_NOVO): Pontos no lugar de Vitórias. Todos começam em 0 e pode negativar.
// Vitória vale 32 × a chance que o vencedor tinha de perder (conta do Elo, 400 de diferença = 10 para 1); quem perde, perde o mesmo.
// Contra o mesmo adversário no mesmo dia: 1ª 100%, 2ª 75%, 3ª 50%, depois 25% (mínimo 1). Empate não muda os pontos.
// Artilheiro: só os gols das 3 primeiras partidas do dia contra o mesmo adversário. Lanterna: igual a antes.
// Semanas antigas (s < RANK_NOVO): ranking de Vitórias e todos os gols.
const RANK_NOVO = Date.UTC(2026, 11, 14) + BRT, REPETE = [1, 0.75, 0.5, 0.25];
function rankings(all, s = 0) {
  const novo = s >= RANK_NOVO, P = {}, vs = {}, get = u => P[u] || (P[u] = { u, n: 0, v: 0, d: 0, gf: 0, gs: 0, ga: 0, vt: 0, pt: 0, pv: 0 });
  for (const p of all.filter(p => p && p.q === 'r' && typeof p.t === 'number').sort((a, b) => a.t - b.t)) {
    const k = Math.floor((p.t - BRT) / DAY) + '|' + [p.u1, p.u2].sort().join('|'), rep = vs[k] = (vs[k] || 0) + 1;
    const A = get(p.u1), B = get(p.u2);
    if (novo && p.a !== p.b) {
      const [w, l] = p.a > p.b ? [A, B] : [B, A], perde = 1 - 1 / (1 + Math.pow(10, (l.pt - w.pt) / 400));
      const val = Math.max(1, Math.round(32 * perde * REPETE[Math.min(rep, 4) - 1]));
      w.pt += val; l.pt -= val; w.pv = l.pv = p.t;
    }
    for (const [x, gf, gs] of [[A, p.a, p.b], [B, p.b, p.a]]) {
      x.n++; x.gf += gf; x.gs += gs; if (!novo || rep <= 3) x.ga += gf;
      if (gf > gs) { x.v++; x.vt = p.t; } else if (gf < gs) x.d++;
    }
  }
  const L = Object.values(P), sd = x => x.gf - x.gs, top = (f, c) => L.filter(f).sort(c).slice(0, 10);
  return {
    novo,
    v: novo ? top(() => true, (a, b) => b.pt - a.pt || sd(b) - sd(a) || a.pv - b.pv) : top(x => x.v > 0, (a, b) => b.v - a.v || sd(b) - sd(a) || a.vt - b.vt),
    g: top(x => x.ga > 0, (a, b) => b.ga - a.ga || a.n - b.n),
    l: top(x => x.d > 0, (a, b) => b.d - a.d || sd(a) - sd(b)),
  };
}
// pontos ganhos: Ranqueada (vitória 30, ou 20 a partir de 14/12; derrota 10, +2 por gol; até 150 por dia; só as 3 primeiras contra o mesmo rival no dia),
// prêmios das semanas já terminadas (top 10 de Vitórias, ou de Pontos desde 14/12, e Artilheiro) e 150 por dia com campeonato Lendário vencido
function ganhos(partidas, lend, uid, now) {
  const R = partidas.filter(p => p && p.q === 'r' && typeof p.t === 'number' && typeof p.a === 'number' && typeof p.b === 'number').sort((a, b) => a.t - b.t);
  const dia = {}, vs = {}, semanas = {};
  let ranq = 0, sem = 0;
  for (const p of R) {
    const s = semanaIni(p.t); if (s + 7 * DAY <= now) (semanas[s] = semanas[s] || []).push(p);
    if (p.u1 !== uid && p.u2 !== uid) continue;
    const l = p.u1 === uid, gf = l ? p.a : p.b, gs = l ? p.b : p.a, d = diaBR(p.t), k = d + '|' + (l ? p.u2 : p.u1);
    if ((vs[k] = (vs[k] || 0) + 1) > MESMO_RIVAL) continue;
    const add = Math.min((gf > gs ? (p.t >= RANK_NOVO ? 20 : 30) : 10) + 2 * gf, TETO_DIA - (dia[d] || 0));
    if (add > 0) { dia[d] = (dia[d] || 0) + add; ranq += add; }
  }
  for (const s in semanas) {
    const r = rankings(semanas[s], Number(s));
    r.v.forEach((x, i) => { if (x.u === uid) sem += PREMIO_V[i]; });
    r.g.forEach((x, i) => { if (x.u === uid) sem += PREMIO_G[i]; });
  }
  const dias = Object.keys(lend && typeof lend === 'object' ? lend : {}), hoje = diaBR(now);
  return { ranq, sem, lend: dias.length * LENDARIO, ganho: ranq + sem + dias.length * LENDARIO, hoje: dia[hoje] || 0, lendHoje: dias.includes(String(hoje)) };
}
async function loja(req, env) {
  const origin = req.headers.get('Origin') || '', ok = origemOk(origin);
  const cors = { 'Access-Control-Allow-Origin': ok ? origin : 'null', Vary: 'Origin', 'Cache-Control': 'no-store' };
  const resp = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (!ok || req.method !== 'POST') return resp({ erro: 'origem' }, 403);
  try {
    const b = await req.json(), token = String(b.token || '');
    const base = env.DB_URL || DB, ns = env.DB_NS || '';
    // quem é: o uid do token, confirmado pelo próprio banco (sessoes/{uid} só abre para o dono)
    let uid = '';
    try { uid = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).user_id; } catch (e) { /* token ruim */ }
    if (typeof uid !== 'string' || !/^[A-Za-z0-9:_-]{1,128}$/.test(uid)) return resp({ erro: 'login' }, 401);
    const eu = await fetch(`${base}/sessoes/${encodeURIComponent(uid)}.json?auth=${encodeURIComponent(token)}${ns}`);
    if (!eu.ok) return resp({ erro: 'login' }, 401);
    const adm = env.TEST_ADMIN || await adminToken(JSON.parse(env.FIREBASE_SA));
    const db = (path, opt) => fetch(`${base}/${path}.json?access_token=${adm}${ns}`, opt);
    const now = Date.now(), me = encodeURIComponent(uid);
    if (b.acao === 'lendario') { const w = await db(`lendario/${me}/${diaBR(now)}`, { method: 'PUT', body: JSON.stringify(now) }); if (!w.ok) throw 0; }
    // shortcut: baixa todas as partidas a cada pedido; se ficar pesado, guardar o total de cada jogador
    const [P, L, rc] = await Promise.all([db('partidas').then(r => r.json()), db('lendario/' + me).then(r => r.json()), db('compras/' + me, { headers: { 'X-Firebase-ETag': 'true' } })]);
    let C = (await rc.json()) || {}, erro = '';
    const g = ganhos(Object.values(P || {}), L, uid, now);
    let gasto = Object.values(C).reduce((s, c) => s + (Number(c && c.p) || 0), 0);
    if (b.acao === 'comprar') {
      const k = String(b.cat) + ':' + String(b.id), preco = PRECOS[k];
      if (!preco) erro = 'item';
      else if (!C[k]) {
        if (g.ganho - gasto < preco) erro = 'saldo';
        else {
          // grava só se compras/ não mudou desde a leitura (duas compras ao mesmo tempo não gastam o mesmo ponto)
          const C2 = Object.assign({}, C, { [k]: { p: preco, t: now } });
          const w = await db('compras/' + me, { method: 'PUT', headers: { 'if-match': rc.headers.get('ETag') || '' }, body: JSON.stringify(C2) });
          if (w.status === 412) erro = 'tente';
          else if (!w.ok) throw 0;
          else { C = C2; gasto += preco; }
        }
      }
    }
    return resp(Object.assign({ pontos: g.ganho - gasto, gasto, itens: Object.keys(C), erro }, g));
  } catch (e) { return resp({ erro: 'falha' }, 500); }
}
// token de administrador do banco (a conta de serviço passa por cima das regras)
async function adminToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  const assertion = await jwt(sa, { iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 });
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }) }).then(r => r.json());
  if (!r.access_token) throw new Error('token');
  return r.access_token;
}
const b64u = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function jwt(sa, claims) {
  const enc = s => b64u(new TextEncoder().encode(JSON.stringify(s)));
  const data = enc({ alg: 'RS256', typ: 'JWT' }) + '.' + enc(claims);
  const der = Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----|\s/g, '')), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  return data + '.' + b64u(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(data)));
}
