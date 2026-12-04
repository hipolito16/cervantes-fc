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
