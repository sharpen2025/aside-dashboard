/* 업무 관제실 - Aside 루틴·업무 대시보드 (맥미니 + 맥북 통합)
   데이터: 비공개 GitHub 저장소(aside-dashboard-data)
     status/<기기>.json      각 컴퓨터 수집기가 올리는 실시간 상태
     logs/<기기>/<날짜>.json  끝난 작업 기록 (자동)
     commands/<id>.json      업무지시 (이 화면에서 만들고, 각 컴퓨터가 처리)
     schedules.json          프로젝트별 일정
     projects.json           프로젝트 구분 규칙
*/
'use strict';

const DEFAULT_CFG = { owner: 'sharpen2025', repo: 'aside-dashboard-data', branch: 'main' };
const MACHINES = [{ id: 'mini', label: '맥미니' }, { id: 'macbook', label: '맥북' }];
const KST = 9 * 3600e3, DAY = 86400e3, MIN = 60e3;
const ORDER_KW = '업무지시함';

const DEFAULT_PROJECTS = {
  version: 1,
  list: [
    { id: 'trail', name: '트레일러너들', color: '#2f855a', kw: ['트레일러너들', '트레일', 'trail', '대회', 'UTMB', 'GPX', '함께봐요', '입상순위', '인덱스표시', '매거진', '뉴스룸', 'K-ULTRA', '트레일화', '포털', 'fieldtest'] },
    { id: 'sharpen', name: '샤픈', color: '#1f5fbf', kw: ['샤픈', 'SHARPEN', '인블로그', '업계 소식', 'mysharpen'] },
    { id: 'edge', name: '엣지마케팅', color: '#7c3aed', kw: ['엣지마케팅', '엣지', 'beautiful_ghost', 'azaaza', '병원마케팅J'] },
    { id: 'bicc', name: 'BICC·글로벌에듀메이트', color: '#b4232c', kw: ['BICC', '글로벌에듀메이트', '에듀메이트', '스토니브룩', 'jrhyme', 'SMEAG'] },
    { id: 'junghan', name: '정한수학', color: '#a16207', kw: ['정한수학', 'cajunghanmath'] },
    { id: 'ubody', name: '삼성유바디외과', color: '#db2777', kw: ['유바디', 'ubody', 'cherymee'] },
    { id: 'bonsin', name: '본신경외과', color: '#0e7490', kw: ['본신경외과'] },
    { id: 'runkm', name: '달리기한의원', color: '#4d7c0f', kw: ['달리기한의원', 'romanticcouple'] },
    { id: 'dental', name: '치과 고객', color: '#0891b2', kw: ['치과', '불당교정', '교정과', 'orthoguide', '바른이'] },
    { id: 'paxs', name: '팍스신통의원', color: '#9333ea', kw: ['팍스신통', 'psstclinic'] },
    { id: 'caceo', name: '천안아산상인회', color: '#c2410c', kw: ['상인회', 'caceokr', 'canofix21'] },
    { id: 'clients', name: '기타 고객', color: '#475569', kw: ['희망쉼터', '무주', '새로나', '미라클안과', '예쁨주의쁨', '메디체크', 'medicheck', '리본', 'MPM', '북툴', '아스닐', '스스로톡', '장준무닷컴'] },
    { id: 'ops', name: '루틴 관리', color: '#334155', kw: ['루틴 점검', '루틴 체크', '결과 보고', '대시보드', '업무지시', '업무 관제', '텔레그램'] },
    { id: 'etc', name: '기타', color: '#8a94a6', kw: [] },
  ],
  assign: {},
};
const PALETTE = ['#2f855a', '#1f5fbf', '#7c3aed', '#b4232c', '#a16207', '#db2777', '#0e7490', '#4d7c0f', '#0891b2', '#9333ea', '#c2410c', '#475569', '#334155', '#be123c', '#15803d', '#1d4ed8'];

// ---------- 작은 도구 ----------
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const kd = (ms) => new Date(ms + KST);
const pad = (n) => String(n).padStart(2, '0');
const ymd = (ms) => { const d = kd(ms); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
const hm = (ms) => { const d = kd(ms); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
const WDK = ['일', '월', '화', '수', '목', '금', '토'];
const fmtDate = (ms) => { const d = kd(ms); return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 (${WDK[d.getUTCDay()]})`; };
const fmtDateYmd = (s) => { const [y, m, d] = s.split('-').map(Number); const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); return `${m}월 ${d}일 (${WDK[w]})`; };
const wallMs = (dateStr, timeStr) => { const [y, m, d] = dateStr.split('-').map(Number); const [h, mi] = (timeStr || '00:00').split(':').map(Number); return Date.UTC(y, m - 1, d, h, mi) - KST; };
function fmtDur(ms) {
  if (ms == null || ms < 0) return '';
  const m = Math.floor(ms / MIN);
  if (m < 1) return '1분 미만';
  if (m < 60) return `${m}분`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}시간${m % 60 ? ' ' + (m % 60) + '분' : ''}`;
  return `${Math.floor(h / 24)}일${h % 24 ? ' ' + (h % 24) + '시간' : ''}`;
}
function fmtAgo(ms) {
  if (!ms) return '';
  const d = Date.now() - ms;
  if (d < 45e3) return '방금';
  if (d < 3600e3) return `${Math.max(1, Math.round(d / MIN))}분 전`;
  if (ymd(ms) === ymd(Date.now())) return `오늘 ${hm(ms)}`;
  if (ymd(ms) === ymd(Date.now() - DAY)) return `어제 ${hm(ms)}`;
  const x = kd(ms); return `${x.getUTCMonth() + 1}/${x.getUTCDate()} ${hm(ms)}`;
}
function fmtWhen(ms) {
  if (!ms) return '';
  if (ymd(ms) === ymd(Date.now())) return `오늘 ${hm(ms)}`;
  if (ymd(ms) === ymd(Date.now() + DAY)) return `내일 ${hm(ms)}`;
  if (ymd(ms) === ymd(Date.now() - DAY)) return `어제 ${hm(ms)}`;
  const x = kd(ms); return `${x.getUTCMonth() + 1}/${x.getUTCDate()} ${hm(ms)}`;
}
const toMs = (v) => (v == null || v === '' ? null : typeof v === 'number' ? v : Date.parse(v));
const uid = (p) => { const d = kd(Date.now()); return `${p}${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}-${Math.random().toString(36).slice(2, 6)}`; };
function b64encode(str) { const bytes = new TextEncoder().encode(str); let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(bin); }
function b64decode(b64) { const bin = atob(b64.replace(/\s/g, '')); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); return new TextDecoder().decode(bytes); }
function toast(msg, err) { const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), err ? 6000 : 3200); }
function softColor(hex, a = 0.12) { const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; }

// ---------- 반복 일정(RRULE) 풀이 ----------
const WD = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
function parseRule(str) {
  const r = {};
  for (const line of String(str || '').split(/\r?\n/)) {
    if (line.startsWith('DTSTART')) {
      const v = line.split(':').pop();
      const m = v.match(/(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)/);
      if (m) { r.dt = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]); if (m[7] === 'Z') r.dt += KST; }
    } else if (line.startsWith('RRULE:')) {
      for (const kv of line.slice(6).split(';')) { const [k, v] = kv.split('='); r[k] = v; }
    }
  }
  return r;
}
function ruleParts(r) {
  const dt = new Date(r.dt);
  const hours = r.BYHOUR ? r.BYHOUR.split(',').map(Number) : [dt.getUTCHours()];
  const mins = r.BYMINUTE ? r.BYMINUTE.split(',').map(Number) : [dt.getUTCMinutes()];
  const times = []; for (const h of hours) for (const m of mins) times.push(h * 60 + m);
  times.sort((a, b) => a - b);
  const byday = r.BYDAY ? r.BYDAY.split(',').map((s) => { const m = s.match(/^([+-]?\d+)?(MO|TU|WE|TH|FR|SA|SU)$/); return m ? { n: m[1] ? +m[1] : 0, wd: WD[m[2]] } : null; }).filter(Boolean) : null;
  const bymd = r.BYMONTHDAY ? r.BYMONTHDAY.split(',').map(Number) : null;
  const setpos = r.BYSETPOS ? r.BYSETPOS.split(',').map(Number) : null;
  let until = null;
  if (r.UNTIL) { const m = r.UNTIL.match(/(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2}))?(Z?)/); if (m) { until = Date.UTC(+m[1], m[2] - 1, +m[3], +(m[4] || 23), +(m[5] || 59), +(m[6] || 59)); if (m[7] === 'Z') until += KST; } }
  return { dt, times, byday, bymd, setpos, until, freq: r.FREQ || 'DAILY', iv: +(r.INTERVAL || 1), count: r.COUNT ? +r.COUNT : null };
}
function applySetpos(c, setpos) {
  if (!setpos) return c;
  const out = setpos.map((i) => (i > 0 ? c[i - 1] : c[c.length + i])).filter((x) => x !== undefined);
  return [...new Set(out)].sort((a, b) => a - b);
}
// 결과: 실제 시각(ms) 배열. from~to 사이만.
function occurrences(rule, from, to, max = 400) {
  const r = parseRule(rule);
  if (r.dt == null) return [];
  if (!r.FREQ) { const t = r.dt - KST; return t >= from && t <= to ? [t] : []; }
  const P = ruleParts(r);
  const fromW = from + KST, toW = to + KST;
  const day0 = Date.UTC(P.dt.getUTCFullYear(), P.dt.getUTCMonth(), P.dt.getUTCDate());
  const res = [];
  let n = 0;
  let p0 = 0;
  if (!P.count) {
    if (P.freq === 'DAILY') p0 = Math.max(0, Math.floor((fromW - day0) / (P.iv * DAY)) - 1);
    else if (P.freq === 'WEEKLY') p0 = Math.max(0, Math.floor((fromW - day0) / (P.iv * 7 * DAY)) - 1);
    else if (P.freq === 'MONTHLY') { const f = new Date(fromW); p0 = Math.max(0, Math.floor(((f.getUTCFullYear() - P.dt.getUTCFullYear()) * 12 + f.getUTCMonth() - P.dt.getUTCMonth()) / P.iv) - 1); }
  }
  const mondayOf = (ms) => { const w = new Date(ms).getUTCDay(); return ms - ((w + 6) % 7) * DAY; };
  const week0 = mondayOf(day0);
  for (let p = p0; p < p0 + 3000; p++) {
    let days = [];
    let periodStart;
    if (P.freq === 'DAILY') {
      const d = day0 + p * P.iv * DAY; periodStart = d;
      if (!P.byday || P.byday.some((b) => b.wd === new Date(d).getUTCDay())) days = [d];
    } else if (P.freq === 'WEEKLY') {
      const ws = week0 + p * P.iv * 7 * DAY; periodStart = ws;
      const wds = P.byday ? P.byday.map((b) => b.wd) : [P.dt.getUTCDay()];
      days = wds.map((wd) => ws + ((wd + 6) % 7) * DAY).sort((a, b) => a - b);
    } else if (P.freq === 'MONTHLY') {
      const mi = P.dt.getUTCMonth() + p * P.iv;
      const y = P.dt.getUTCFullYear() + Math.floor(mi / 12), mo = ((mi % 12) + 12) % 12;
      periodStart = Date.UTC(y, mo, 1);
      const dim = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
      if (P.bymd) days = P.bymd.map((x) => (x > 0 ? x : dim + 1 + x)).filter((x) => x >= 1 && x <= dim).map((x) => Date.UTC(y, mo, x));
      else if (P.byday) {
        for (const b of P.byday) {
          const all = []; for (let d = 1; d <= dim; d++) if (new Date(Date.UTC(y, mo, d)).getUTCDay() === b.wd) all.push(Date.UTC(y, mo, d));
          if (!b.n) days.push(...all); else { const pick = b.n > 0 ? all[b.n - 1] : all[all.length + b.n]; if (pick) days.push(pick); }
        }
      } else if (P.dt.getUTCDate() <= dim) days = [Date.UTC(y, mo, P.dt.getUTCDate())];
      days.sort((a, b) => a - b);
    } else return res;
    if (periodStart > toW + 2 * DAY) break;
    let cands = []; for (const d of days) for (const t of P.times) cands.push(d + t * MIN);
    cands = applySetpos(cands.sort((a, b) => a - b), P.setpos);
    for (const c of cands) {
      if (c < r.dt) continue;
      n++;
      if (P.count && n > P.count) return res;
      if (P.until && c > P.until) return res;
      if (c > toW) return res;
      if (c >= fromW) { res.push(c - KST); if (res.length >= max) return res; }
    }
  }
  return res;
}
function describeRule(rule) {
  const r = parseRule(rule);
  if (r.dt == null) return '';
  const dtx = new Date(r.dt);
  const one = `${dtx.getUTCMonth() + 1}/${dtx.getUTCDate()} ${pad(dtx.getUTCHours())}:${pad(dtx.getUTCMinutes())}`;
  if (!r.FREQ) return `한 번 · ${one}`;
  const P = ruleParts(r);
  if (P.count === 1) return `한 번 · ${one}`;
  let times = P.times.map((t) => P.dt.valueOf() * 0 + t);
  if (P.freq === 'DAILY' && P.setpos) times = applySetpos(times, P.setpos);
  let ts = times.map((t) => `${pad(Math.floor(t / 60))}:${pad(t % 60)}`).join("·");
  if (times.length > 6) {
    const mins = [...new Set(times.map((t) => t % 60))].sort((x, y) => x - y);
    const hrs = [...new Set(times.map((t) => Math.floor(t / 60)))].sort((x, y) => x - y);
    const gap = 60 / mins.length;
    if (Number.isInteger(gap) && mins.every((m, i) => m === mins[0] + i * gap)) {
      const rg = []; let s = hrs[0], p = hrs[0];
      for (const h of hrs.slice(1).concat([null])) { if (h === p + 1) { p = h; continue; } rg.push(s === p ? `${s}시` : `${s}~${p}시`); s = p = h; }
      ts = `${gap}분마다 (${rg.join(", ")})`;
    }
  }
  let base = '';
  if (P.freq === 'DAILY') base = P.iv > 1 ? `${P.iv}일마다` : '매일';
  else if (P.freq === 'WEEKLY') base = `${P.iv > 1 ? P.iv + '주마다' : '매주'} ${(P.byday || [{ wd: P.dt.getUTCDay() }]).map((b) => WDK[b.wd]).join('·')}`;
  else if (P.freq === 'MONTHLY') {
    if (P.bymd) base = '매월 ' + P.bymd.map((d) => (d === -1 ? '말일' : d + '일')).join('·');
    else if (P.byday) base = '매월 ' + P.byday.map((b) => (b.n === -1 ? '마지막 ' : b.n > 0 ? b.n + '번째 ' : '') + WDK[b.wd] + '요일').join('·');
    else base = `매월 ${P.dt.getUTCDate()}일`;
  }
  let s = `${base} ${ts}`;
  if (P.count) s += ` (${P.count}회)`;
  return s;
}

// ---------- 데이터 연결 ----------
function loadCfg() {
  try { return Object.assign({}, DEFAULT_CFG, JSON.parse(localStorage.getItem('adash.cfg') || '{}')); } catch { return { ...DEFAULT_CFG }; }
}
function saveCfg(c) { localStorage.setItem('adash.cfg', JSON.stringify(c)); }

class GitHubSource {
  constructor(cfg) { this.cfg = cfg; this.blobs = new Map(); }
  get base() { return `https://api.github.com/repos/${this.cfg.owner}/${this.cfg.repo}`; }
  async api(method, path, body) {
    const res = await fetch(this.base + path, {
      method,
      cache: 'no-cache',
      headers: { Authorization: 'Bearer ' + this.cfg.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    let json = null; try { json = await res.json(); } catch {}
    return { status: res.status, json };
  }
  async check() {
    const r = await this.api('GET', '');
    if (r.status === 200) return { ok: true, private: r.json.private, name: r.json.full_name };
    return { ok: false, status: r.status };
  }
  async tree() {
    const r = await this.api('GET', `/git/trees/${this.cfg.branch}?recursive=1`);
    if (r.status === 409 || r.status === 404) return {};
    if (r.status === 401) throw Object.assign(new Error('토큰이 맞지 않거나 만료됐어요.'), { code: 401 });
    if (r.status !== 200) throw new Error('불러오기 실패 (' + r.status + ')');
    const map = {};
    for (const it of r.json.tree || []) if (it.type === 'blob') map[it.path] = it.sha;
    return map;
  }
  async read(path, sha) {
    if (this.blobs.has(sha)) return this.blobs.get(sha);
    const r = await this.api('GET', `/git/blobs/${sha}`);
    if (r.status !== 200) throw new Error('파일 읽기 실패 ' + path);
    const text = b64decode(r.json.content || '');
    this.blobs.set(sha, text);
    return text;
  }
  async write(path, text, message, sha) {
    // 2026-12-11: 맥미니·맥북 수집기와 이 화면이 같은 저장소에 동시에 쓰면 GitHub가 409(브랜치가 그새 바뀜)·500을 돌려준다.
    // 브랜치 경합·서버 오류는 잠깐 쉬었다 같은 내용으로 다시 시도하고, 파일 자체가 그새 바뀐 경우만 409로 넘겨 위에서 새로 읽고 다시 적용한다.
    const body = { message, content: b64encode(text), branch: this.cfg.branch };
    if (sha) body.sha = sha;
    const url = `/contents/${path.split('/').map(encodeURIComponent).join('/')}`;
    let last = null;
    for (let i = 0; i < 7; i++) {
      let r;
      try { r = await this.api('PUT', url, body); } catch (e) { r = { status: 0, json: null }; }
      if (r.status === 200 || r.status === 201) {
        const newSha = r.json.content.sha;
        this.blobs.set(newSha, text);
        return newSha;
      }
      last = r;
      const msg = (r.json && r.json.message) || '';
      const branchRace = r.status === 409 && /but expected/i.test(msg);
      const retryable = branchRace || r.status === 0 || r.status === 500 || r.status === 502 || r.status === 503 || r.status === 504 || r.status === 429;
      if (r.status === 401) throw Object.assign(new Error('토큰이 맞지 않거나 만료됐어요.'), { code: 401 });
      if (!retryable && (r.status === 409 || r.status === 422)) throw Object.assign(new Error('다른 곳에서 먼저 바뀌었어요. 다시 불러와 적용할게요.'), { code: 409 });
      if (!retryable) break;
      await new Promise((res) => setTimeout(res, Math.min(8000, 700 * 2 ** i) + Math.random() * 900));
    }
    throw new Error('저장 실패 (' + (last ? last.status : '?') + '). 잠시 뒤 다시 눌러 주세요.');
  }
}

// 점검용: ?dev=1 이면 같은 폴더의 devdata/ 를 읽고, 저장은 이 브라우저 안에서만
class DevSource {
  constructor() { this.mem = {}; this.base = './devdata/'; }
  async check() { return { ok: true, private: true, name: '점검용 자료' }; }
  async tree() {
    const r = await fetch(this.base + 'tree.json', { cache: 'no-cache' });
    const map = r.ok ? await r.json() : {};
    for (const [p, v] of Object.entries(this.mem)) map[p] = v.sha;
    return map;
  }
  async read(path, sha) {
    if (this.mem[path] && this.mem[path].sha === sha) return this.mem[path].text;
    const r = await fetch(this.base + path, { cache: 'no-cache' });
    return r.text();
  }
  async write(path, text) { const sha = 'm' + Date.now() + Math.random(); this.mem[path] = { sha, text }; return sha; }
}

// ---------- 상태 ----------
const S = {
  cfg: loadCfg(),
  src: null,
  tree: {},
  loaded: {}, // path -> sha
  status: {}, // machine -> status
  projects: null,
  projectsSha: null,
  schedules: { items: [] },
  schedulesSha: null,
  links: { routines: {} },
  linksSha: null,
  commands: {}, // path -> cmd
  logs: {}, // path -> entries
  logDaysShown: 3,
  syncing: false,
  lastSync: 0,
  error: null,
  ui: { logFilter: { pj: '', m: '', kind: '', bad: false, sub: false, q: '' }, orderFilter: '', calMonth: null, calSel: null, calPj: '', blk: { range: '3d', chat: false }, clean: { f: 'cand', sel: new Set() } },
};

function projectsList() { return (S.projects || DEFAULT_PROJECTS).list; }
function projectById(id) { return projectsList().find((p) => p.id === id) || projectsList().find((p) => p.id === 'etc') || { id: 'etc', name: '기타', color: '#8a94a6', kw: [] }; }
function classify(name, id) {
  const P = S.projects || DEFAULT_PROJECTS;
  if (id && P.assign && P.assign[id]) return projectById(P.assign[id]);
  const low = String(name || '').toLowerCase();
  let best = null;
  for (const p of P.list) for (const k of p.kw || []) {
    if (k && low.includes(k.toLowerCase()) && (!best || k.length > best.len)) best = { p, len: k.length };
  }
  return best ? best.p : projectById('etc');
}
function classifyLog(e) {
  const P = S.projects || DEFAULT_PROJECTS;
  const id = e.rid || e.sid;
  if (id && P.assign && P.assign[id]) return projectById(P.assign[id]);
  const first = classify(e.title + " " + (e.parent || ""), null);
  if (first.id !== "etc" || e.rid) return first;
  const second = classify(e.req || "", null);
  if (second.id !== "etc") return second;
  return classify((e.sum || "").slice(0, 300), null);
}
function pjBadge(p) { return `<span class="pj" style="background:${softColor(p.color, 0.12)};color:${p.color}"><i style="background:${p.color}"></i>${esc(p.name)}</span>`; }
const machineLabel = (m) => (S.status[m] && S.status[m].label) || (MACHINES.find((x) => x.id === m) || {}).label || m;
function mtag(m) { return `<span class="mtag">${esc(machineLabel(m))}</span>`; }

const ST_LABEL = { running: ['실행 중', 'b-run'], waiting: ['확인 필요', 'b-wait'], ok: ['완료', 'b-ok'], error: ['오류', 'b-err'], aborted: ['중단', 'b-err'], unknown: ['알 수 없음', 'b-gray'] };
const stBadge = (st) => { const [t, c] = ST_LABEL[st] || ST_LABEL.unknown; return `<span class="badge ${c}">${t}</span>`; };
const CMD_LABEL = { pending: ['대기', 'b-wait'], running: ['처리 중', 'b-run'], done: ['완료', 'b-ok'], failed: ['실패', 'b-err'], cancelled: ['취소', 'b-gray'] };
const cmdBadge = (st) => { const [t, c] = CMD_LABEL[st] || ['?', 'b-gray']; return `<span class="badge ${c}">${t}</span>`; };
const KIND_LABEL = { routine: '루틴', chat: '대화', telegram: '텔레그램', subagent: '하위 작업', command: '업무지시' };

// 모든 기기 합치기
function allRoutines() {
  const out = [];
  for (const [m, st] of Object.entries(S.status)) for (const r of st.routines || []) out.push({ ...r, m, key: m + ':' + r.id, pj: classify(r.name, r.id) });
  return out;
}
function allActive() {
  const out = [];
  for (const [m, st] of Object.entries(S.status)) {
    const rmap = new Map((st.routines || []).map((r) => [r.id, r]));
    for (const a of st.active || []) {
      const name = a.rid && rmap.get(a.rid) ? rmap.get(a.rid).name : a.title;
      out.push({ ...a, m, name, pj: classify(name + ' ' + (a.parent || ''), a.rid || a.sid) });
    }
  }
  return out;
}
function entryKind(e) { return e.kind === 'routine' && String(e.title).includes(ORDER_KW) ? 'command' : e.kind; }
function allLogs() {
  const out = [];
  for (const [p, list] of Object.entries(S.logs)) {
    const m = p.split('/')[1];
    for (const e of list) out.push({ ...e, m, k: entryKind(e), pj: classifyLog(e) });
  }
  out.sort((a, b) => b.t - a.t);
  return out;
}
function commandsList() { return Object.values(S.commands).sort((a, b) => (toMs(b.createdAt) || 0) - (toMs(a.createdAt) || 0)); }

// ---------- 게시 계정 바로가기 ----------
// links.json: { "routines": { "<루틴ID>": ["@인스타아이디", "blog:네이버블로그아이디", "https://주소"] } }
const IG_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.2" cy="6.8" r="1.2" fill="currentColor"/></svg>';
const BLOG_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M5 4h14v12H9l-4 4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M9 9h6M9 12h4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
function parseLink(spec) {
  const s = String(spec || '').trim();
  if (!s) return null;
  let m;
  if ((m = s.match(/^@([A-Za-z0-9_.]{1,30})$/)) || (m = s.match(/^(?:ig|insta|인스타)\s*[:：]\s*@?([A-Za-z0-9_.]{1,30})$/i)) || (m = s.match(/instagram\.com\/([A-Za-z0-9_.]{1,30})/i))) return { t: 'ig', id: m[1], label: '@' + m[1], url: `https://www.instagram.com/${m[1]}/` };
  if ((m = s.match(/^(?:blog|블로그)\s*[:：]\s*([A-Za-z0-9_-]{2,40})$/i)) || (m = s.match(/blog\.naver\.com\/([A-Za-z0-9_-]{2,40})/i))) return { t: 'blog', id: m[1], label: m[1], url: `https://blog.naver.com/${m[1]}` };
  if (/^https?:\/\/\S+$/i.test(s)) { let host = s; try { host = new URL(s).host.replace(/^www\./, ''); } catch {} return { t: 'web', id: host, label: host, url: s }; }
  return null;
}
const linkSpecs = (r) => (S.links && S.links.routines && S.links.routines[r.id]) || [];
function linksOf(r) { return linkSpecs(r).map(parseLink).filter(Boolean); }
function linkChip(l) { return `<a class="acc acc-${l.t}" href="${esc(l.url)}" target="_blank" rel="noopener" title="${esc(l.url)}">${l.t === 'ig' ? IG_SVG : BLOG_SVG}<span>${esc(l.label)}</span></a>`; }
function linkChips(r) { const ls = linksOf(r); return ls.length ? `<div class="accs">${ls.map(linkChip).join('')}</div>` : ''; }
function accountsCard(rs) {
  const map = new Map();
  for (const r of rs) for (const l of linksOf(r)) { if (!map.has(l.url)) map.set(l.url, { l, rs: [] }); map.get(l.url).rs.push(r); }
  const g = [...map.values()];
  if (!g.length) return '';
  const part = (ig, title) => {
    const xs = g.filter((x) => (x.l.t === 'ig') === ig).sort((a, b) => a.rs[0].pj.name.localeCompare(b.rs[0].pj.name) || a.l.label.localeCompare(b.l.label));
    if (!xs.length) return '';
    return `<div class="accg"><div class="accg-h">${ig ? IG_SVG : BLOG_SVG}${title} <span>${xs.length}</span></div>${xs.map((x) => {
      const on = x.rs.filter((r) => r.status === 'active').length;
      return `<a class="accrow" href="${esc(x.l.url)}" target="_blank" rel="noopener" title="${esc(x.rs.map((r) => r.name).join('\n'))}"><b>${esc(x.l.label)}</b>${pjBadge(x.rs[0].pj)}<span class="small muted rc">${on ? `켜진 루틴 ${on}개` : '켜진 루틴 없음'}</span><span class="go">열기 ›</span></a>`;
    }).join('')}</div>`;
  };
  return `<div class="card accbox">${part(true, '인스타그램')}${part(false, '블로그')}</div>`;
}
async function mutateLinks(fn, message) {
  for (let i = 0; i < 4; i++) {
    const cur = JSON.parse(JSON.stringify(S.links || { routines: {} }));
    cur.routines = cur.routines || {};
    fn(cur);
    try { S.linksSha = await saveJson('links.json', cur, message, S.linksSha); S.links = cur; return; }
    catch (e) { if (e.code === 409 && i < 3) { await waitSync(); continue; } throw e; }
  }
}

// ---------- 루틴 삭제 요청 ----------
const isOrderRoutine = (r) => String(r.name).includes(ORDER_KW);
// 루틴에 걸린 처리 대기 중인 지시(삭제·옮기기·합치기·끄기). 걸린 루틴은 다시 고를 수 없게 한다.
const OP_LABEL = { 'routine-delete': '삭제 대기', 'routine-move': '옮기기 대기', 'routine-import': '옮기는 중', 'routine-move-cleanup': '옮기는 중', 'routine-merge': '합치기 대기', 'routine-pause': '끄기 대기' };
function pendingOps() {
  const map = new Map();
  for (const c of commandsList()) if (OP_LABEL[c.kind] && (c.status === 'pending' || c.status === 'running')) for (const x of c.routines || []) { const k = (x.m || c.source || c.target) + ':' + x.id; if (!map.has(k)) map.set(k, c); }
  return map;
}
const pendingDeletes = pendingOps;
const opBadge = (c, extra = '') => `<span class="badge b-wait ${extra}">${esc((c && OP_LABEL[c.kind]) || '처리 대기')}</span>`;
const R_STATUS = (r) => (r.status === 'active' ? (r.next ? ['켜짐', 'b-ok'] : ['켜짐(예정 없음)', 'b-wait']) : r.status === 'paused' ? ['꺼짐', 'b-gray'] : r.status === 'completed' ? ['끝남(1회)', 'b-gray'] : [r.status, 'b-gray']);
const rStatusBadge = (r) => { const [t, c] = R_STATUS(r); return `<span class="badge ${c}">${esc(t)}</span>`; };
const isCleanCand = (r) => !isOrderRoutine(r) && (r.status === 'completed' || r.status === 'paused' || (r.status === 'active' && !r.next));
function deleteText(list, label) {
  return `[루틴 삭제 요청] 사용자가 업무 관제실에서 루틴을 직접 골라 확인창까지 거쳐 보낸 삭제 요청이에요. 아래 루틴을 이 컴퓨터(${label})에서 삭제해 주세요.\n`
    + list.map((r) => `- ${r.name} (ID ${r.id})`).join('\n')
    + `\n\n처리 방법\n1) 루틴마다 aside.routines.get(ID) 결과를 dash.mjs가 있는 폴더의 deleted_routines/<ID>.json 에 백업해요(나중에 되살릴 때 씀).\n2) routine_update 도구로 삭제해요. 이 세션에 그 도구가 없으면 notify_parent로 부모 세션에 ID 목록과 이 지시 ID를 넘겨 삭제를 맡기고, 부모가 삭제를 확인한 뒤 dash.mjs finish 로 끝내요.\n3) 목록에 없는 루틴과 '업무지시함 확인' 루틴은 건드리지 않아요.`;
}
function modalDelete(keys) {
  const pend = pendingDeletes();
  const rs = keys.map((k) => allRoutines().find((r) => r.key === k)).filter((r) => r && !isOrderRoutine(r) && !pend.has(r.key));
  if (!rs.length) return toast('지울 수 있는 루틴이 없어요 (이미 삭제 대기 중이거나 업무지시함 루틴이에요)', true);
  openModal(`<h3>루틴 ${rs.length}개 삭제</h3>
    <div class="card list" style="max-height:320px;overflow:auto">${rs.map((r) => `<div class="item"><div class="main"><div class="ttl">${esc(r.name)}</div><div class="desc">${rStatusBadge(r)} ${pjBadge(r.pj)} ${mtag(r.m)}</div></div></div>`).join('')}</div>
    <div class="notice">삭제하면 다시 켤 수 없어요. 혹시 몰라 루틴 설정(지시문·시간)은 그 컴퓨터에 백업해 둬요. 그 컴퓨터의 업무지시함 확인(15분마다) 때 지워지고, 지워지면 목록에서 사라져요.</div>
    <div class="foot"><button class="btn" data-act="close">취소</button><button class="btn pri del" data-act="routine-del-go" data-keys="${esc(rs.map((r) => r.key).join(','))}">${rs.length}개 삭제 요청 보내기</button></div>`);
}
async function sendDeletes(keys) {
  const rs = keys.map((k) => allRoutines().find((r) => r.key === k)).filter(Boolean);
  const byM = new Map();
  for (const r of rs) { if (!byM.has(r.m)) byM.set(r.m, []); byM.get(r.m).push(r); }
  for (const [m, list] of byM) {
    const pjs = [...new Set(list.map((r) => r.pj.id))];
    await createCommand({ projectId: pjs.length === 1 ? pjs[0] : 'ops', target: m, text: deleteText(list, machineLabel(m)), extra: { kind: 'routine-delete', routines: list.map((r) => ({ id: r.id, name: r.name, m })) } });
  }
  for (const k of keys) S.ui.clean.sel.delete(k);
}

// ---------- 겹치는·비슷한 루틴 찾기 ----------
const DUP_STOP = new Set(['매일', '한', '번', '하루', '1개', '1회', '개', '자동', '게시', '예약', '다음', '날', '준비', '점검', '확인', '루틴', '및', '그날', '새', '매주', '매월', '말일', '3일치', '2일치', '1주일치', '오늘', '건', '세', '편', '3편', '유지', '항상', '읽기만', '중지', '합침', '대체됨', '다시', '켜지', '말', '것']);
function normName(n) {
  return String(n || '').toLowerCase()
    .replace(/\[[^\]]*\]/g, ' ').replace(/\([^)]*\)/g, ' ').replace(/（[^）]*）/g, ' ')
    .replace(/^\s*\d+(?:[_\s]\d+)?[_\s]+/, ' ')
    .replace(/\d{1,2}[:/.-]\d{1,2}/g, ' ').replace(/[,·+→\-–|_/:()]+/g, ' ').replace(/\s+/g, ' ').trim();
}
function nameToks(n, pj) {
  const own = new Set([pj && pj.name, pj && pj.kw && pj.kw[0]].filter(Boolean).map((x) => String(x).toLowerCase()));
  return new Set(normName(n).split(' ').filter((t) => t && !DUP_STOP.has(t) && !/^\d+$/.test(t) && !own.has(t)));
}
function bigr(s) { s = String(s || '').toLowerCase().replace(/\s+/g, ''); const o = new Set(); for (let i = 0; i < s.length - 1; i++) o.add(s.slice(i, i + 2)); return o; }
function dice(a, b) { if (!a.size || !b.size) return 0; let n = 0; for (const x of a) if (b.has(x)) n++; return (2 * n) / (a.size + b.size); }
function routineSim(a, b) {
  const na = normName(a.name), nb = normName(b.name);
  if (na && na === nb) return 1;
  if (a.pv && a.pv.length > 60 && a.pv === b.pv) return 0.95;
  const ta = nameToks(a.name, a.pj), tb = nameToks(b.name, b.pj);
  let inter = 0; for (const t of ta) if (tb.has(t)) inter++;
  const tok = inter / Math.max(1, Math.min(ta.size, tb.size));
  let s = Math.max(dice(bigr([...ta].join('')), bigr([...tb].join(''))), tok * 0.85 * (inter >= 2 ? 1 : 0.6));
  const la = linksOf(a).map((l) => l.url), lb = linksOf(b).map((l) => l.url);
  if (la.length && lb.length && !la.some((u) => lb.includes(u))) s *= 0.6; // 서로 다른 계정에 올리는 루틴
  return s;
}
const DUP_TYPE = {
  dup: { t: '중복 실행 중', c: 'b-err', why: '이름이 같은 루틴이 모두 켜져 있어요. 같은 일을 두 번 할 수 있어요.' },
  overlap: { t: '겹치는 작업', c: 'b-wait', why: '이름과 하는 일이 많이 겹쳐요. 하나만 남기거나 하나로 합칠 수 있어요.' },
  similar: { t: '비슷한 루틴', c: 'b-gray', why: '비슷한 일을 하는 루틴이에요. 한 루틴으로 묶을 수 있는지 보세요.' },
  copy: { t: '꺼진 복사본', c: 'b-gray', why: '켜진 루틴과 같은 일을 하던 꺼진 루틴이에요. 지워도 돼요.' },
};
function dupGroups() {
  const rs = allRoutines().filter((r) => r.status !== 'completed' && !isOrderRoutine(r) && !/COUNT=/.test(r.rrule || ''));
  const par = rs.map((_, i) => i);
  const find = (i) => (par[i] === i ? i : (par[i] = find(par[i])));
  const sims = [];
  for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
    if (rs[i].pj.id !== rs[j].pj.id) continue;
    if (rs[i].status !== 'active' && rs[j].status !== 'active') continue;
    const s = routineSim(rs[i], rs[j]);
    if (s >= 0.42) { sims.push([i, j, s]); par[find(i)] = find(j); }
  }
  const groups = new Map();
  rs.forEach((r, i) => { const g = find(i); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(i); });
  const out = [];
  for (const idx of groups.values()) {
    if (idx.length < 2) continue;
    const set = new Set(idx);
    const my = sims.filter(([i, j]) => set.has(i) && set.has(j));
    const act = (i) => rs[i].status === 'active';
    const maxAct = Math.max(0, ...my.filter(([i, j]) => act(i) && act(j)).map((x) => x[2]));
    const maxAny = Math.max(0, ...my.map((x) => x[2]));
    const members = idx.map((i) => rs[i]).sort((a, b) => (a.status === b.status ? a.name.localeCompare(b.name, 'ko') : a.status === 'active' ? -1 : 1));
    let type = maxAct >= 1 ? 'dup' : maxAct >= 0.55 ? 'overlap' : maxAct >= 0.42 ? 'similar' : 'copy';
    if (type === 'copy' && maxAny < 0.55) continue;
    out.push({ type, members, score: maxAct || maxAny, pj: members[0].pj, key: members.map((r) => r.key).sort().join('|') });
  }
  const ord = { dup: 0, overlap: 1, similar: 2, copy: 3 };
  return out.sort((a, b) => ord[a.type] - ord[b.type] || b.score - a.score);
}

// ---------- 루틴 옮기기·합치기·하나만 남기기 ----------
const findR = (k) => allRoutines().find((r) => r.key === k);
const otherMachines = (m) => MACHINES.map((x) => x.id).filter((id) => id !== m && S.status[id]);
const agentVer = (m) => (S.status[m] && S.status[m].version) || '0';
const verOk = (m) => { const [a, b] = agentVer(m).split('.').map(Number); return a > 1 || (a === 1 && (b || 0) >= 1); };
const AGENT_URL = 'https://raw.githubusercontent.com/sharpen2025/aside-dashboard/main/agent/dash.mjs';
const pendingUpdate = (m) => commandsList().find((c) => c.kind === 'agent-update' && c.target === m && (c.status === 'pending' || c.status === 'running'));
function updateText(m) {
  return `[수집기 업데이트] 업무 관제실 수집기(dash.mjs)를 최신본으로 바꿔 주세요. 루틴 옮기기·합치기에 필요해요(사용자가 업무 관제실에서 보냄).\n`
    + `1) dash.mjs가 있는 폴더(${machineLabel(m)} 업무지시함 확인 루틴이 쓰는 폴더)에서 dash.mjs 를 dash.mjs.prev 로 복사해 두어요.\n`
    + `2) ${AGENT_URL} 를 dash.mjs.new 로 받아 node --check 로 문법을 확인한 뒤 dash.mjs 로 바꿔요. config.json과 token 은 건드리지 않아요.\n`
    + `3) node dash.mjs check 와 node dash.mjs collect 로 확인하고, 결과에 바뀜 버전(1.1.0 이상)을 적어요. 이번 회차의 나머지 지시는 다음 회차에 새 버전으로 처리해요.`;
}
async function sendUpdate(m) { if (pendingUpdate(m)) return; await createCommand({ projectId: 'ops', target: m, text: updateText(m), extra: { kind: 'agent-update' } }); }
function verWarn(ms) {
  const old = [...new Set(ms)].filter((m) => !verOk(m));
  if (!old.length) return '';
  return `<div class="notice">${old.map((m) => `${esc(machineLabel(m))} 수집기가 옛 버전(${esc(agentVer(m))})이에요.`).join(' ')} 옮기기·합치기는 1.1.0부터 돼요. ${old.map((m) => pendingUpdate(m) ? `<span class="badge b-wait">${esc(machineLabel(m))} 업데이트 지시 대기 중</span>` : `<button class="btn sm" data-act="agent-update" data-m="${esc(m)}">${esc(machineLabel(m))} 업데이트 지시 보내기</button>`).join(' ')}</div>`;
}
function routineRowsMini(rs, extra) {
  return `<div class="card list" style="max-height:300px;overflow:auto">${rs.map((r) => `<div class="item"><div class="main"><div class="ttl">${esc(r.name)}</div><div class="desc">${rStatusBadge(r)} ${pjBadge(r.pj)} ${mtag(r.m)} ${extra ? extra(r) : ''}</div></div></div>`).join('')}</div>`;
}
function pickable(keys) {
  const pend = pendingOps();
  return keys.map(findR).filter((r) => r && !isOrderRoutine(r) && !pend.has(r.key));
}

function moveText(list, src, dst) {
  return `[루틴 옮기기] 사용자가 업무 관제실에서 확인창을 거쳐 보낸 요청이에요. 아래 루틴을 이 컴퓨터(${machineLabel(src)})에서 ${machineLabel(dst)}(으)로 옮겨 주세요.\n`
    + list.map((r) => `- ${r.name} (ID ${r.id})`).join('\n')
    + `\n\n처리 순서 (dash.mjs가 있는 폴더에서)\n`
    + `1) node dash.mjs export-move <이 지시 ID> 를 실행해요. 루틴마다 설정·지시문·루틴 기억을 moved_routines/ 에 백업하고, ${machineLabel(dst)}에 '루틴 받기' 지시와 이 컴퓨터에 '마무리' 지시를 만들어요. dash.mjs가 export-move 를 모르면 먼저 ${AGENT_URL} 최신본으로 바꾸고(config.json·token은 그대로) 다시 실행해요.\n`
    + `2) 같은 일이 두 번 돌지 않게 위 루틴을 이 컴퓨터에서 꺼요(일시정지, 삭제 아님). 지금 도는 회차가 있으면 그 회차는 그대로 두어요. routine_update 도구가 없으면 notify_parent로 부모 세션에 루틴 ID 목록과 이 지시 ID를 넘겨 끄기를 맡기고, 부모가 끈 것을 확인한 뒤 dash.mjs finish 로 끝내요.\n`
    + `3) 이 지시가 끝나야 ${machineLabel(dst)}가 '루틴 받기'를 시작해요. 결과에 백업 경로와 만들어진 두 지시 ID를 적어요.`;
}
function modalMove(keys) {
  const rs = pickable(keys);
  if (!rs.length) return toast('옮길 수 있는 루틴이 없어요 (이미 처리 대기 중이거나 업무지시함 루틴이에요)', true);
  const bad = rs.filter((r) => !otherMachines(r.m).length);
  if (bad.length) return toast('옮길 수 있는 다른 컴퓨터가 아직 연결돼 있지 않아요', true);
  const need = rs.flatMap((r) => [r.m, otherMachines(r.m)[0]]);
  const w = verWarn(need);
  openModal(`<h3>루틴 ${rs.length}개 다른 컴퓨터로 옮기기</h3>
    ${routineRowsMini(rs, (r) => `<b class="small">→ ${esc(machineLabel(otherMachines(r.m)[0]))}</b>`)}
    <div class="notice info">순서: ① 원래 컴퓨터가 루틴 설정·지시문·기억을 백업하고 루틴을 꺼요 → ② 옮길 컴퓨터가 같은 이름·시간으로 새로 만들어요(파일 경로는 그 컴퓨터에 맞게) → ③ 다 만들어지면 원래 루틴을 지워요. 실패하면 원래 루틴을 다시 켜요. 단계마다 업무지시함 확인(15분마다) 때 처리돼서 보통 30분~1시간 걸려요.</div>
    <div class="notice">옮긴 컴퓨터의 브라우저가 글을 올릴 사이트(인스타·네이버 등)에 로그인돼 있어야 해요. 작업 폴더나 로그인이 없으면 루틴을 꺼 둔 채로 만들고 '확인 필요'로 알려 줘요.</div>${w}
    <div class="foot"><button class="btn" data-act="close">취소</button><button class="btn pri" data-act="move-go" data-keys="${esc(rs.map((r) => r.key).join(','))}" ${w ? 'disabled' : ''}>${rs.length}개 옮기기 요청 보내기</button></div>`);
}
async function sendMoves(keys) {
  const rs = keys.map(findR).filter(Boolean);
  const byM = new Map();
  for (const r of rs) { if (!byM.has(r.m)) byM.set(r.m, []); byM.get(r.m).push(r); }
  for (const [m, list] of byM) {
    const to = otherMachines(m)[0];
    const pjs = [...new Set(list.map((r) => r.pj.id))];
    await createCommand({ projectId: pjs.length === 1 ? pjs[0] : 'ops', target: m, text: moveText(list, m, to), extra: { kind: 'routine-move', to, routines: list.map((r) => ({ id: r.id, name: r.name, m })) } });
  }
  for (const k of keys) S.ui.clean.sel.delete(k);
}

function mergeText(list, m, name) {
  return `[루틴 합치기] 사용자가 업무 관제실에서 확인창을 거쳐 보낸 요청이에요. 이 컴퓨터(${machineLabel(m)})의 아래 루틴 ${list.length}개를 한 루틴으로 합쳐 주세요.\n`
    + list.map((r) => `- ${r.name} (ID ${r.id}, ${describeRule(r.rrule)}, ${r.status === 'active' ? '켜짐' : '꺼짐'})`).join('\n')
    + `\n새 루틴 이름: ${name || '(비어 있음: 하는 일이 보이게 알맞게 지어요)'}\n\n처리 순서 (dash.mjs가 있는 폴더에서)\n`
    + `1) 루틴마다 node dash.mjs spec <루틴ID> 를 merged_routines/<이 지시 ID>/<루틴ID>.json 에 백업하고, 지시문·루틴 기억·지시문이 읽는 지시 파일을 끝까지 읽어요.\n`
    + `2) 하나의 지시문으로 합쳐요. 원래 루틴들의 규칙(게시 계정, 공용 잠금 파일, 게시 전 확인, 금지 표현, 보고 방식)은 하나도 빼지 않아요. 원래 돌던 시각은 모두 유지하고(주기를 합친 rrule), 회차마다 그 시각에 맞는 일만 하게 나눠 적어요. 두 루틴이 같은 일을 겁쳐 하던 부분은 한 번만 하게 정리해요.\n`
    + `3) 합친 지시문을 merged_routines/<이 지시 ID>/prompt.md 에 저장하고 새 루틴을 만든 뒤, 원래 루틴들은 꺼요(일시정지, 삭제 아님. 대시보드 '정리 후보'에 남아 사용자가 나중에 지워요). 새 루틴의 모델·권한은 원래 루틴 중 높은 쪽을 따라요. routine_update 도구가 없으면 notify_parent로 부모 세션에 이 지시 ID와 prompt.md 경로를 넘겨 맡기고, 부모가 확인한 뒤 dash.mjs finish 로 끝내요.\n`
    + `4) 루틴 기억은 합쳐서 새 루틴 기억(memory/routines/<새ID>/MEMORY.md)으로 적어요.\n`
    + `5) 합치면 위험하거나(같은 시각에 다른 계정 로그인이 필요한 경우 등) 합칠 이유가 없으면 만들지 말고 결과에 '확인 필요: 이유'를 적어요.\n`
    + `결과에 새 루틴 이름·ID, 꺼 둔 원래 루틴, 합친 지시문 경로를 적어요.`;
}
function modalMerge(keys) {
  const rs = pickable(keys);
  if (rs.length < 2) return toast('합치려면 루틴을 2개 이상 골라 주세요 (처리 대기 중인 루틴은 빼요)', true);
  const ms = [...new Set(rs.map((r) => r.m))];
  if (ms.length > 1) {
    return openModal(`<h3>두 컴퓨터에 나뉘어 있어요</h3>${routineRowsMini(rs)}
      <div class="notice">합치기는 같은 컴퓨터의 루틴끼리만 돼요. 같은 일을 하는 루틴이면 '하나만 남기기'로 나머지를 끄거나, 먼저 한쪽으로 옮긴 뒤 합치세요.</div>
      <div class="foot"><button class="btn" data-act="close">닫기</button><button class="btn" data-act="keep-open" data-keys="${esc(rs.map((r) => r.key).join(','))}">하나만 남기기</button></div>`);
  }
  const w = verWarn(ms);
  openModal(`<h3>루틴 ${rs.length}개 하나로 합치기</h3>${routineRowsMini(rs, (r) => `<span class="small muted">${esc(describeRule(r.rrule))}</span>`)}
    <label class="f" style="display:block;margin-top:12px">새 루틴 이름 (선택)<input class="in" name="mergeName" placeholder="비워 두면 하는 일이 보이게 지어요"></label>
    <div class="notice info">${esc(machineLabel(ms[0]))}의 업무지시함 확인 때 지시문을 하나로 합친 새 루틴을 만들어요. 원래 돌던 시각은 모두 유지하고, 원래 루틴은 지우지 않고 꺼 둬요. 새 루틴이 잘 도는 걸 보고 '정리 후보'에서 지우면 돼요.</div>${w}
    <div class="foot"><button class="btn" data-act="close">취소</button><button class="btn pri" data-act="merge-go" data-keys="${esc(rs.map((r) => r.key).join(','))}" ${w ? 'disabled' : ''}>합치기 요청 보내기</button></div>`);
}
async function sendMerge(keys, name) {
  const rs = keys.map(findR).filter(Boolean);
  const m = rs[0].m;
  const pjs = [...new Set(rs.map((r) => r.pj.id))];
  await createCommand({ projectId: pjs.length === 1 ? pjs[0] : 'ops', target: m, text: mergeText(rs, m, name), extra: { kind: 'routine-merge', name: name || '', routines: rs.map((r) => ({ id: r.id, name: r.name, m })) } });
  for (const k of keys) S.ui.clean.sel.delete(k);
}

function pauseText(list, m, keep) {
  return `[루틴 끄기] 사용자가 업무 관제실의 '하나만 남기기'로 확인창을 거쳐 보낸 요청이에요. 같은 일을 하는 루틴 중 '${keep.name}'(${machineLabel(keep.m)})만 남기고, 이 컴퓨터(${machineLabel(m)})의 아래 루틴을 꺼 주세요(일시정지, 삭제 아님).\n`
    + list.map((r) => `- ${r.name} (ID ${r.id})`).join('\n')
    + `\n\n지금 도는 회차가 있으면 그 회차는 그대로 두어요. routine_update 도구가 없으면 notify_parent로 부모 세션에 루틴 ID 목록과 이 지시 ID를 넘겨 맡기고, 부모가 확인한 뒤 dash.mjs finish 로 끝내요. 목록에 없는 루틴은 건드리지 않아요.`;
}
function modalKeep(keys) {
  const all = keys.map(findR).filter(Boolean);
  const pend = pendingOps();
  if (all.length < 2) return toast('루틴을 2개 이상 골라 주세요', true);
  const best = all.slice().sort((a, b) => (b.status === 'active') - (a.status === 'active') || ((b.last && b.last.st === 'ok') - (a.last && a.last.st === 'ok')) || (b.runs7 - a.runs7))[0];
  openModal(`<h3>하나만 남기기</h3><p class="small muted" style="margin:0 0 8px">남길 루틴 하나를 고르세요. 나머지는 아래에서 고른 대로 처리해요.</p>
    <div class="card list keep-list">${all.map((r) => `<label class="item ${pend.has(r.key) ? 'locked' : ''}"><input type="radio" name="keep" value="${esc(r.key)}" ${r.key === best.key ? 'checked' : ''}><div class="main"><div class="ttl">${esc(r.name)}</div><div class="desc">${pend.has(r.key) ? opBadge(pend.get(r.key)) + ' ' : ''}${rStatusBadge(r)} ${mtag(r.m)} <span class="small muted">${esc(describeRule(r.rrule))} · ${r.last ? '마지막 실행 ' + esc(fmtAgo(r.last.end || r.last.start)) : '실행 기록 없음'} · 7일 ${r.runs7}회</span></div></div></label>`).join('')}</div>
    <label class="f" style="display:block;margin-top:12px">나머지는<select class="in" name="keepMode"><option value="pause">끄기 (나중에 다시 켤 수 있음)</option><option value="delete">삭제 (설정은 백업해 둠)</option></select></label>
    <div class="notice info">각 루틴이 있는 컴퓨터의 업무지시함 확인(15분마다) 때 처리돼요. 이미 꺼진 루틴은 '끄기'를 고르면 그대로 둬요.</div>
    <div class="foot"><button class="btn" data-act="close">취소</button><button class="btn pri" data-act="keep-go" data-keys="${esc(all.map((r) => r.key).join(','))}">보내기</button></div>`);
}
async function sendKeep(keys, keepKey, mode) {
  const pend = pendingOps();
  const keep = findR(keepKey);
  const rest = keys.filter((k) => k !== keepKey).map(findR).filter((r) => r && !isOrderRoutine(r) && !pend.has(r.key) && (mode === 'delete' || r.status === 'active'));
  if (!rest.length) return 0;
  if (mode === 'delete') { await sendDeletes(rest.map((r) => r.key)); return rest.length; }
  const byM = new Map();
  for (const r of rest) { if (!byM.has(r.m)) byM.set(r.m, []); byM.get(r.m).push(r); }
  for (const [m, list] of byM) {
    await createCommand({ projectId: keep.pj.id, target: m, text: pauseText(list, m, keep), extra: { kind: 'routine-pause', keep: { id: keep.id, m: keep.m }, routines: list.map((r) => ({ id: r.id, name: r.name, m })) } });
  }
  return rest.length;
}
function dupCard(g) {
  const T = DUP_TYPE[g.type];
  const pend = pendingOps();
  const keys = g.members.map((r) => r.key);
  const free = g.members.filter((r) => !pend.has(r.key) && !isOrderRoutine(r));
  const act = free.filter((r) => r.status === 'active');
  const off = free.filter((r) => r.status !== 'active');
  const oneM = new Set(free.map((r) => r.m)).size === 1;
  const btns = [];
  if (g.type !== 'copy' && free.length >= 2) btns.push(`<button class="btn sm pri" data-act="keep-open" data-keys="${esc(keys.join(','))}">하나만 남기기</button>`);
  if (g.type !== 'copy' && act.length >= 2 && oneM) btns.push(`<button class="btn sm" data-act="merge-open" data-keys="${esc(act.map((r) => r.key).join(','))}">하나로 합치기</button>`);
  if (off.length) btns.push(`<button class="btn sm danger" data-act="dup-del-off" data-keys="${esc(off.map((r) => r.key).join(','))}">꺼진 ${off.length}개 삭제</button>`);
  return `<div class="card dupg dup-${g.type}"><div class="dupg-h"><span class="badge ${T.c}">${T.t}</span>${pjBadge(g.pj)}<span class="small muted">${esc(T.why)}</span></div>
    <div class="list">${g.members.map((r) => `<div class="item"><div class="main"><div class="ttl"><a href="#" data-act="routine" data-key="${esc(r.key)}">${esc(r.name)}</a></div><div class="desc">${pend.has(r.key) ? opBadge(pend.get(r.key)) + ' ' : ''}${rStatusBadge(r)} ${mtag(r.m)} <span class="small muted">${esc(describeRule(r.rrule))} · ${r.last ? '마지막 실행 ' + esc(fmtAgo(r.last.end || r.last.start)) : '실행 기록 없음'}</span></div>${linkChips(r)}</div></div>`).join('')}</div>
    ${btns.length ? `<div class="dupg-f">${btns.join('')}</div>` : ''}</div>`;
}
function viewDup() {
  const gs = dupGroups();
  const cnt = (t) => gs.filter((g) => g.type === t).length;
  let h = `<p class="hint" style="margin:-4px 0 12px">이름·하는 일·게시 계정을 비교해 같은 프로젝트 안에서 겹치는 루틴을 묶었어요. 한 번만 도는 루틴과 업무지시함 루틴은 빼요. 자동으로 찾은 것이라 틀릴 수 있으니 보고 골라 주세요.</p>`;
  h += `<div class="chips" style="margin-bottom:12px">${Object.entries(DUP_TYPE).map(([k, v]) => `<span class="badge ${v.c}">${v.t} ${cnt(k)}</span>`).join(' ')}</div>`;
  if (!gs.length) return h + '<div class="empty">겹치거나 비슷한 루틴을 찾지 못했어요</div>';
  return h + gs.map(dupCard).join('');
}

function upcoming(from, to, pjId) {
  const out = [];
  for (const r of allRoutines()) {
    if (r.status !== 'active') continue;
    if (pjId && r.pj.id !== pjId) continue;
    for (const t of occurrences(r.rrule, from, to, 200)) out.push({ t, r });
  }
  return out.sort((a, b) => a.t - b.t);
}
function orderCheckerAny(m) {
  const st = S.status[m];
  if (!st) return null;
  return (st.routines || []).find((r) => r.name.includes(ORDER_KW) && r.status !== "completed") || null;
}
function orderChecker(m) {
  const st = S.status[m];
  if (!st) return null;
  return (st.routines || []).find((r) => r.status === 'active' && r.name.includes(ORDER_KW)) || null;
}
function machineState(m) {
  const st = S.status[m];
  if (!st) return { cls: '', text: '연결 전' };
  const age = Date.now() - st.generatedAt;
  if (age < 20 * MIN) return { cls: 'm-live', text: fmtAgo(st.generatedAt) + ' 갱신' };
  if (age < 3 * 3600e3) return { cls: 'm-slow', text: fmtAgo(st.generatedAt) + ' 갱신' };
  return { cls: 'm-off', text: '연결 끊김 · ' + fmtAgo(st.generatedAt) };
}

// ---------- 불러오기 ----------
async function readJsonPath(path) {
  const sha = S.tree[path];
  if (!sha) return null;
  const text = await S.src.read(path, sha);
  try { return JSON.parse(text); } catch { return null; }
}
function logDates() {
  const set = new Set();
  for (const p of Object.keys(S.tree)) { const m = p.match(/^logs\/[^/]+\/(\d{4}-\d{2}-\d{2})\.json$/); if (m) set.add(m[1]); }
  return [...set].sort().reverse();
}
function wantedLogPaths() {
  const dates = logDates().slice(0, S.logDaysShown);
  const today = ymd(Date.now()), yest = ymd(Date.now() - DAY);
  const want = new Set([today, yest, ...dates]);
  const r = route();
  if (r.tab === 'calendar') { const mon = /^\d{4}-\d{2}$/.test(r.a) ? r.a : today.slice(0, 7); for (const d of logDates()) if (d.startsWith(mon)) want.add(d); }
  return Object.keys(S.tree).filter((p) => { const m = p.match(/^logs\/[^/]+\/(\d{4}-\d{2}-\d{2})\.json$/); return m && want.has(m[1]); });
}
async function sync(force) {
  if (S.syncing) return;
  S.syncing = true;
  $('#refreshBtn').classList.add('spin');
  let changed = false;
  try {
    const tree = await S.src.tree();
    S.tree = tree;
    const need = [];
    for (const p of Object.keys(tree)) {
      if (/^status\/[^/]+\.json$/.test(p) || p === 'projects.json' || p === 'schedules.json' || p === 'links.json' || p === 'resolved.json' || /^commands\/[^/]+\.json$/.test(p)) need.push(p);
    }
    need.push(...wantedLogPaths());
    const todo = need.filter((p) => S.loaded[p] !== tree[p]);
    // 사라진 지시 정리
    for (const p of Object.keys(S.commands)) if (!tree[p]) { delete S.commands[p]; changed = true; }
    await Promise.all(todo.map(async (p) => {
      const data = await readJsonPath(p);
      S.loaded[p] = tree[p];
      changed = true;
      if (p.startsWith('status/')) { if (data) S.status[data.machine || p.slice(7, -5)] = data; }
      else if (p === 'projects.json') { if (data && Array.isArray(data.list)) { S.projects = data; S.projectsSha = tree[p]; } }
      else if (p === 'schedules.json') { if (data) { S.schedules = Object.assign({ items: [] }, data); S.schedulesSha = tree[p]; } }
      else if (p === 'links.json') { if (data) { S.links = Object.assign({ routines: {} }, data); S.linksSha = tree[p]; } }
      else if (p === 'resolved.json') { if (data) { S.resolved = Object.assign({ items: {} }, data); S.resolvedSha = tree[p]; } }
      else if (p.startsWith('commands/')) { if (data) S.commands[p] = data; }
      else if (p.startsWith('logs/')) { if (data) S.logs[p] = data.entries || []; }
    }));
    if (!tree['projects.json']) S.projectsSha = null;
    if (!tree['schedules.json']) S.schedulesSha = null;
    if (!tree['links.json']) S.linksSha = null;
    if (!tree['resolved.json']) S.resolvedSha = null;
    S.error = null;
    S.lastSync = Date.now();
  } catch (e) {
    S.error = e;
    if (e.code === 401) { renderConnect('저장된 토큰으로 열리지 않아요. 토큰을 다시 넣어 주세요.'); S.syncing = false; return; }
    changed = true;
  } finally {
    S.syncing = false;
    $('#refreshBtn').classList.remove('spin');
  }
  renderMachines();
  if (changed || force) render();
}

// ---------- 쓰기 ----------
async function saveJson(path, obj, message, sha) {
  const text = JSON.stringify(obj, null, 1) + '\n';
  const newSha = await S.src.write(path, text, message, sha);
  S.tree[path] = newSha; S.loaded[path] = newSha;
  return newSha;
}
async function mutateSchedules(fn, message) {
  for (let i = 0; i < 4; i++) {
    const cur = JSON.parse(JSON.stringify(S.schedules || { items: [] }));
    cur.items = cur.items || [];
    fn(cur);
    try { S.schedulesSha = await saveJson('schedules.json', cur, message, S.schedulesSha); S.schedules = cur; return; }
    catch (e) { if (e.code === 409 && i < 3) { await waitSync(); continue; } throw e; }
  }
}
async function mutateProjects(fn, message) {
  for (let i = 0; i < 4; i++) {
    const cur = JSON.parse(JSON.stringify(S.projects || DEFAULT_PROJECTS));
    cur.assign = cur.assign || {};
    fn(cur);
    try { S.projectsSha = await saveJson('projects.json', cur, message, S.projectsSha); S.projects = cur; return; }
    catch (e) { if (e.code === 409 && i < 3) { await waitSync(); continue; } throw e; }
  }
}
async function createCommand({ projectId, target, runAt, text, scheduleId, extra }) {
  const id = uid('c');
  const pj = projectById(projectId);
  const cmd = { id, createdAt: new Date().toISOString(), projectId: pj.id, projectName: pj.name, target: target || 'any', runAt: runAt ? new Date(runAt).toISOString() : null, text: text.trim(), status: 'pending', from: 'dashboard', ...(extra || {}) };
  if (scheduleId) cmd.scheduleId = scheduleId;
  const path = `commands/${id}.json`;
  await saveJson(path, cmd, `업무지시 ${pj.name}`);
  S.commands[path] = cmd;
  return cmd;
}
async function setCommandStatus(cmd, status) {
  const path = `commands/${cmd.id}.json`;
  for (let i = 0; i < 4; i++) {
    const base = S.commands[path] || cmd;
    const next = { ...base, status, ...(status === 'cancelled' ? { finishedAt: new Date().toISOString(), result: '대시보드에서 취소함' } : {}) };
    try { await saveJson(path, next, `업무지시 ${status} ${cmd.id}`, S.tree[path]); S.commands[path] = next; return; }
    catch (e) { if (e.code === 409 && i < 3) { await waitSync(); continue; } throw e; }
  }
}
// 다른 동기화가 돌고 있으면 끝날 때까지 기다렸다가 새로 불러온다(sync()는 진행 중이면 그냥 돌아가 버려서 옛 sha로 다시 쓰는 문제가 있었다).
async function waitSync() {
  for (let k = 0; k < 40 && S.syncing; k++) await new Promise((r) => setTimeout(r, 250));
  await sync();
}

// ---------- 화면 ----------
function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [tab, a, b] = h.split('/');
  return { tab: tab || 'home', a: a ? decodeURIComponent(a) : '', b: b ? decodeURIComponent(b) : '' };
}
function render() {
  if (!S.cfg.token && !S.dev) return renderConnect();
  const r = route();
  document.querySelectorAll('#tabs a').forEach((x) => x.classList.toggle('on', x.dataset.tab === r.tab));
  const pend = commandsList().filter((c) => c.status === 'pending' || c.status === 'running').length;
  const ot = document.querySelector('#tabs a[data-tab="orders"]');
  const icon = (a) => (a.querySelector('svg.ti') ? a.querySelector('svg.ti').outerHTML : '');
  ot.innerHTML = icon(ot) + '<span class="tl">업무지시</span><span class="ts">지시</span>' + (pend ? `<span class="cnt">${pend}</span>` : '');
  const bk = document.querySelector('#tabs a[data-tab="blocked"]');
  if (bk) { const nb = openBlocked(blockedRows('1d', false)).length; bk.innerHTML = icon(bk) + '<span class="tl">막힌 곳</span><span class="ts">막힌 곳</span>' + (nb ? `<span class="cnt err">${nb}</span>` : ''); }
  const app = $('#app');
  const y = window.scrollY;
  let html = '';
  if (!Object.keys(S.status).length && !S.lastSync) html = '<div class="loading">불러오는 중…</div>';
  else if (r.tab === 'home') html = viewHome();
  else if (r.tab === 'blocked') html = viewBlocked();
  else if (r.tab === 'project') html = viewProject(r.a);
  else if (r.tab === 'calendar') html = viewCalendar(r.a, r.b);
  else if (r.tab === 'orders') html = viewOrders();
  else if (r.tab === 'logs') html = viewLogs();
  else if (r.tab === 'settings') html = viewSettings();
  else if (r.tab === 'routines') html = viewRoutines();
  else html = viewHome();
  if (S.error && S.error.code !== 401) html = `<div class="notice">최근 새로고침이 실패했어요: ${esc(S.error.message)} (잠시 뒤 다시 시도해요)</div>` + html;
  // 입력 중인 내용 보존
  const keep = {};
  app.querySelectorAll('[data-keep]').forEach((el) => (keep[el.dataset.keep] = el.value));
  app.innerHTML = html;
  for (const [k, v] of Object.entries(keep)) { const el = app.querySelector(`[data-keep="${k}"]`); if (el && v) el.value = v; }
  window.scrollTo(0, y);
}
function renderMachines() {
  const el = $('#machines');
  el.innerHTML = MACHINES.map((m) => { const s = machineState(m.id); return `<span class="mchip ${s.cls}" title="${esc(m.label)}: ${esc(s.text)}"><span class="dot"></span>${esc(machineLabel(m.id))}<small>${esc(s.text)}</small></span>`; }).join('');
}

function liveRow(a) {
  const elapsed = a.start ? Date.now() - a.start : null;
  const ring = a.st === 'waiting' ? '<span class="wait-ring">?</span>' : '<span class="spin-ring"></span>';
  return `<div class="lrow">${ring}<div class="body">
    <div class="t">${esc(a.name)}</div>
    <div class="meta">${pjBadge(a.pj)} ${mtag(a.m)} <span>${esc(KIND_LABEL[a.kind] || '')}</span>${a.parent ? `<span>· ${esc(a.parent)}의 하위 작업</span>` : ''}${a.stale ? '<span class="badge b-gray">오래 멈춤</span>' : ''}</div>
    ${a.st === 'waiting' && a.wait ? `<div class="q">${a.wait.kind === 'question' ? '질문: ' : ''}${esc(a.wait.text)}<br><span class="small">Aside 앱에서 답해 주세요 · ${esc(fmtAgo(a.wait.since))}부터 기다리는 중</span></div>` : a.step ? `<div class="step">지금 단계: ${esc(a.step)}</div>` : ''}
  </div><div class="elapsed" data-since="${a.start || ''}">${a.st === 'waiting' ? '대기' : esc(fmtDur(elapsed)) + '째'}</div></div>`;
}

function viewHome() {
  const act = allActive();
  const running = act.filter((a) => a.st === 'running' && !(a.kind === 'subagent'));
  const subs = act.filter((a) => a.st === 'running' && a.kind === 'subagent');
  const waiting = act.filter((a) => a.st === 'waiting');
  const today = ymd(Date.now());
  const logs = allLogs();
  const tlogs = logs.filter((e) => ymd(e.t) === today && e.k !== 'subagent');
  const bad = tlogs.filter((e) => e.st !== 'ok');
  const cmds = commandsList();
  const pend = cmds.filter((c) => c.status === 'pending' || c.status === 'running');
  const sched = (S.schedules.items || []).filter((s) => s.date === today && !s.done);
  const now = Date.now();
  const up = upcoming(now, now + 12 * 3600e3);
  const routines = allRoutines();
  const blk24 = openBlocked(blockedRows('1d', false));

  let h = `<h1 class="page">${esc(fmtDate(now))}</h1><p class="sub">맥미니와 맥북의 자동 작업을 한곳에서 봐요. 20초마다 새로 불러와요.</p>`;
  const dgH = dupGroups().filter((g) => g.type === 'dup' || g.type === 'overlap');
  if (dgH.length) h += `<div class="notice"><b>같은 일을 하는 루틴이 두 개 이상 켜져 있어요 (${dgH.length}건)</b>: ${dgH.slice(0, 3).map((g) => esc(g.members.filter((r) => r.status === 'active').map((r) => `${r.name.replace(/\s*\(.*$/, '')} (${machineLabel(r.m)})`).join(' / '))).join(', ')}${dgH.length > 3 ? ' …' : ''} <a href="#/routines/dup" style="margin-left:6px;font-weight:700">겹침 정리하기 ›</a></div>`;
  h += `<div class="grid g6 stats">
    <a class="card stat ${running.length ? 't-run' : ''}" href="#/home"><div class="k">지금 실행 중</div><div class="v">${running.length}<small>건${subs.length ? ` · 하위 ${subs.length}` : ''}</small></div></a>
    <div class="card stat ${waiting.length ? 't-wait' : ''}"><div class="k">내 확인 필요</div><div class="v">${waiting.length}<small>건</small></div></div>
    <a class="card stat ${bad.length ? 't-err' : ''}" href="#/logs"><div class="k">오늘 끝난 작업</div><div class="v">${tlogs.length}<small>건${bad.length ? ` · 문제 ${bad.length}` : ''}</small></div></a>
    <a class="card stat" href="#/orders"><div class="k">처리 대기 업무지시</div><div class="v">${pend.length}<small>건</small></div></a>
    <a class="card stat" href="#/calendar"><div class="k">오늘 일정</div><div class="v">${sched.length}<small>건</small></div></a>
    <a class="card stat ${blk24.length ? 't-err' : ''}" href="#/blocked"><div class="k">막힌 곳 (24시간)</div><div class="v">${blk24.length}<small>건</small></div></a>
  </div>`;
  if (blk24.length) h += `<div class="sec"><h2>막힌 곳</h2><span class="muted small">최근 24시간</span><a class="more" href="#/blocked">전체 보기 ›</a></div>` + blockedTable(blk24.slice(0, 5));

  h += `<div class="sec"><h2>지금 일하는 중</h2></div>`;
  if (running.length) h += `<div class="card live">${running.map(liveRow).join('')}</div>`;
  else h += `<div class="empty">지금 실행 중인 작업이 없어요.${up[0] ? ` 다음 실행은 <b>${esc(hm(up[0].t))}</b> ${esc(up[0].r.name)}` : ''}</div>`;
  if (subs.length) h += `<details class="card" style="margin-top:10px"><summary class="pad small muted" style="cursor:pointer">하위 작업 ${subs.length}건 보기</summary>${subs.map(liveRow).join('')}</details>`;
  if (waiting.length && !blk24.length) {
    h += `<div class="sec"><h2>내 확인이 필요해요</h2><span class="muted small">Aside 앱에서 답하거나 승인하면 이어서 진행돼요</span></div>`;
    h += `<div class="card live">${waiting.map(liveRow).join('')}</div>`;
  }

  // 프로젝트 카드
  const cards = projectsList().map((p) => {
    const rs = routines.filter((r) => r.pj.id === p.id);
    const on = rs.filter((r) => r.status === 'active').length;
    const tl = tlogs.filter((e) => e.pj.id === p.id);
    const probs = tl.filter((e) => e.st !== 'ok').length + rs.filter((r) => r.status === 'active' && r.last && r.last.st === 'error').length;
    const run = act.filter((a) => a.pj.id === p.id && a.st === 'running').length;
    const wt = act.filter((a) => a.pj.id === p.id && a.st === 'waiting').length;
    const nx = up.find((u) => u.r.pj.id === p.id) || upcoming(now, now + 7 * DAY, p.id)[0];
    const ns = (S.schedules.items || []).filter((s) => s.projectId === p.id && !s.done && s.date >= today).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')))[0];
    const pc = cmds.filter((c) => c.projectId === p.id && (c.status === 'pending' || c.status === 'running')).length;
    const has = rs.length || tl.length || ns || pc || logs.some((e) => e.pj.id === p.id);
    if (!has) return '';
    const badge = run ? '<span class="badge b-run">실행 중</span>' : wt ? '<span class="badge b-wait">확인 필요</span>' : probs ? '<span class="badge b-err">문제 ' + probs + '</span>' : '';
    return `<a class="card pcard" href="#/project/${esc(p.id)}">
      <div class="hd"><span class="sw" style="background:${softColor(p.color, 0.14)};color:${p.color}">${esc(p.name.slice(0, 1))}</span><span class="nm">${esc(p.name)}</span>${badge}</div>
      <div class="nums"><div><b>${on}</b>켜진 루틴</div><div><b>${tl.length}</b>오늘 작업</div><div><b class="${probs ? 'err' : ''}">${probs}</b>문제</div>${pc ? `<div><b>${pc}</b>지시 대기</div>` : ''}</div>
      <div class="nx">${nx ? `<span>다음 실행</span> ${esc(fmtWhen(nx.t))} · ${esc(nx.r.name)}` : '<span>예정된 루틴 없음</span>'}${ns ? `<br><span>일정</span> ${esc(fmtDateYmd(ns.date))}${ns.time ? ' ' + esc(ns.time) : ''} · ${esc(ns.title)}` : ''}</div>
    </a>`;
  }).join('');
  h += `<div class="sec"><h2>프로젝트</h2><a class="more" href="#/settings">프로젝트 구분 바꾸기</a></div><div class="grid g4">${cards || '<div class="empty">아직 자료가 없어요</div>'}</div>`;
  const accs = accountsCard(routines.filter((r) => r.status !== 'completed'));
  if (accs) h += `<div class="sec"><h2>게시 계정 바로가기</h2><span class="muted small">루틴이 글을 올리는 인스타·블로그 계정 화면으로 열려요</span><a class="more" href="#/routines">루틴 정리 ›</a></div>${accs}`;

  // 다음 12시간 + 최근 기록
  const upItems = [];
  for (const u of up.slice(0, 40)) upItems.push({ t: u.t, html: `<div class="item"><div class="time">${esc(hm(u.t))}</div><div class="main"><div class="ttl">${esc(u.r.name)}</div><div class="desc">${pjBadge(u.r.pj)} ${mtag(u.r.m)}</div></div></div>` });
  for (const s of (S.schedules.items || []).filter((s) => !s.done && s.time)) {
    const t = wallMs(s.date, s.time);
    if (t >= now && t <= now + 12 * 3600e3) upItems.push({ t, html: `<div class="item"><div class="time">${esc(s.time)}</div><div class="main"><div class="ttl">${esc(s.title)}</div><div class="desc">${pjBadge(projectById(s.projectId))} <span class="badge b-gray">일정</span></div></div></div>` });
  }
  upItems.sort((a, b) => a.t - b.t);
  const recent = logs.filter((e) => e.k !== 'subagent').slice(0, 10);
  h += `<div class="grid g2" style="margin-top:8px">
    <div><div class="sec"><h2>앞으로 12시간</h2><a class="more" href="#/calendar">달력 보기</a></div>
      <div class="card list">${upItems.length ? upItems.map((x) => x.html).join('') : '<div class="item muted">예정된 작업이 없어요</div>'}</div></div>
    <div><div class="sec"><h2>최근 작업 기록</h2><a class="more" href="#/logs">모두 보기</a></div>
      <div class="card list">${recent.length ? recent.map(logItem).join('') : '<div class="item muted">기록이 아직 없어요</div>'}</div></div>
  </div>`;
  return h;
}

function logItem(e) {
  const dur = e.s && e.t ? fmtDur(e.t - e.s) : '';
  const text = e.req && e.k !== 'routine' ? `요청: ${e.req}\n${e.sum || ''}` : e.sum || '';
  return `<div class="item click" data-act="log" data-id="${esc(e.id)}"><div class="time">${esc(hm(e.t))}</div><div class="main">
    <div class="ttl">${esc(e.title)}</div>
    <div class="desc clamp">${esc(text) || '<span class="muted">(요약 없음)</span>'}</div>
    <div class="meta small muted" style="margin-top:5px;display:flex;gap:6px;flex-wrap:wrap;align-items:center">${pjBadge(e.pj)} ${mtag(e.m)} <span>${esc(KIND_LABEL[e.k] || '')}</span>${dur ? `<span>· ${esc(dur)} 걸림</span>` : ''}</div>
  </div><div class="side">${stBadge(e.st)}</div></div>`;
}


// ---------- 막힌 곳 (2026-12-11) ----------
// 오류·중단으로 끝난 작업, 요약 앞부분에 '막힘' 말이 있는 작업, 내 답을 기다리는 작업, 실패한 업무지시를 한 표로.
const BLK_RE = /(막힌 단계[:：]|막혔|막혀서|막혀 있|로그인 필요|로그인(을|이)? ?(못|안 돼|안 됨|풀려|실패)|인증(이|을)? ?(필요|막|대기|안 돼|안 됨)|파일 없음|지침 파일 (없|읽기 실패)|못 올렸|못 했어요|못 했습니다|못 했어|못 만들었|못 걸었|못 넣었|올리지 못|하지 못|실패했|실패\(|게시 실패|예약 실패|멈췄어요|멈췄습니다|멈춰 있|권한(이|을)? ?(없|필요)|승인(을|이)? ?(기다리|필요|대기)|402|429|Insufficient|복귀 실패|접속(이|을)? ?(안|못))/;
const BLK_NEG = /(막힌 (단계|곳)[은는이가]?\s*(없|0)|막힘 없|실패[한는]?\s*(건|것|곳)?[은이가]?\s*(없|0)|문제[는가]?\s*없|이상 없|없습니다\.?$|없어요\.?$|없음\.?$|없었(어요|습니다))/;
function firstLineOf(s) { return String(s || '').split('\n').map((x) => x.trim()).filter(Boolean)[0] || ''; }
function blockOf(e) {
  if (e.st === 'error') return { type: 'err', why: firstLineOf(e.sum) || '오류로 끝났어요' };
  if (e.st === 'aborted') return { type: 'err', why: firstLineOf(e.sum) || '중간에 멈췄어요' };
  const lines = String(e.sum || '').split(/\n+/).map((x) => x.replace(/^[·\-*\s\d.)]+/, '').trim()).filter(Boolean).slice(0, 6);
  for (const l of lines) if (BLK_RE.test(l) && !BLK_NEG.test(l)) return { type: 'block', why: l };
  return null;
}
// 처리 표시 (2026-12-12): resolved.json { items: { "<줄 키>": { st: "done"|"doing", note, at, by } } }
// 손으로 표시한 것이 우선이고, 없으면 자동으로 판단한다.
//  - 하루 4번 이상 도는 루틴: 오류 뒤에 같은 루틴이 정상으로 끝난 적이 있으면 처리됨 (빠진 일이 다음 회차에 채워지는 종류)
//  - 멈춘 대화: 같은 대화에서 뒤에 정상으로 끝난 답이 있으면 처리됨
function runsPerDay(rr) {
  const s = String(rr || '');
  const f = (s.match(/FREQ=(\w+)/) || [])[1] || '';
  if (f === 'MINUTELY' || f === 'HOURLY') return 24;
  const n = (k) => { const m = s.match(new RegExp(k + '=([\\d,]+)')); return m ? m[1].split(',').length : 1; };
  if (f === 'DAILY') return n('BYHOUR') * n('BYMINUTE');
  return 1;
}
function autoResolve(e) {
  if (e.rid) {
    const r = allRoutines().find((x) => x.id === e.rid && x.m === e.m);
    if (!r || runsPerDay(r.rrule) < 4) return null;
    const later = allLogs().filter((x) => x.rid === e.rid && x.m === e.m && x.t > e.t && x.st === 'ok' && !blockOf(x)).sort((p, q) => p.t - q.t)[0];
    const lt = later ? later.t : r.last && r.last.st === 'ok' && r.last.start > e.t ? r.last.start : 0;
    if (lt) return { st: 'done', note: `다음 회차(${blkWhen(lt)})에 정상으로 돌았어요`, auto: true };
    return null;
  }
  if ((e.k === 'chat' || e.k === 'telegram') && e.st === 'aborted' && e.sid) {
    const later = allLogs().find((x) => x.sid === e.sid && x.t > e.t && x.st === 'ok');
    if (later) return { st: 'done', note: `같은 대화에서 이어서 끝났어요(${blkWhen(later.t)})`, auto: true };
  }
  return null;
}
function resolveOf(key, e) {
  const m = S.resolved && S.resolved.items && S.resolved.items[key];
  if (m) return m;
  return e ? autoResolve(e) : null;
}
async function mutateResolved(fn, message) {
  for (let i = 0; i < 4; i++) {
    const cur = JSON.parse(JSON.stringify(S.resolved || { items: {} }));
    cur.items = cur.items || {};
    fn(cur.items);
    try { S.resolvedSha = await saveJson('resolved.json', cur, message, S.resolvedSha); S.resolved = cur; return; }
    catch (err) { if (err.code === 409 && i < 3) { await waitSync(); continue; } throw err; }
  }
}
const openBlocked = (rows) => rows.filter((r) => !r.res || r.res.st !== 'done');

function blockedRows(range, withChat) {
  const now = Date.now();
  const from = range === 'today' ? new Date(ymd(now) + 'T00:00:00+09:00').getTime() : range === '1d' ? now - DAY : now - 3 * DAY;
  const rows = [];
  for (const a of allActive()) if (a.st === 'waiting') rows.push({ t: a.wait && a.wait.since ? a.wait.since : a.start || now, title: a.name, pj: a.pj, m: a.m, type: 'wait', why: a.wait ? a.wait.text : 'Aside 앱에서 답이나 승인을 기다려요', k: a.kind });
  for (const e of allLogs()) {
    if (e.t < from || e.k === 'subagent') continue;
    if (/(결과 보고|루틴 점검)/.test(e.title || '')) continue; // 다른 작업 결과를 모아 알려 주는 보고는 원래 작업과 겹치므로 뺌
    if (!withChat && (e.k === 'chat' || e.k === 'telegram') && e.st === 'ok') continue;
    const b = blockOf(e);
    if (b) rows.push({ t: e.t, title: e.title, pj: e.pj, m: e.m, type: b.type, why: b.why, id: e.id, k: e.k, key: e.id, res: resolveOf(e.id, e) });
  }
  for (const c of commandsList()) {
    const t = toMs(c.finishedAt) || toMs(c.createdAt) || 0;
    if (c.status === 'failed' && t >= from) rows.push({ t, title: '업무지시: ' + c.text.split('\n')[0].slice(0, 40), pj: projectById(c.projectId), m: c.claimedBy || c.target || '', type: 'err', why: firstLineOf(c.result) || '실패', k: 'command', key: 'cmd:' + c.id, res: resolveOf('cmd:' + c.id) });
  }
  rows.sort((a, b) => b.t - a.t);
  return rows;
}
const BLK_LABEL = { err: ['오류', 'b-err'], block: ['막힘', 'b-wait'], wait: ['내 답 필요', 'b-run'], done: ['처리됨', 'b-ok'], doing: ['처리 중', 'b-run'] };
function blkWhen(t) { const d = ymd(t) === ymd(Date.now()) ? '오늘' : ymd(t) === ymd(Date.now() - DAY) ? '어제' : fmtDateYmd(ymd(t)).replace(/\s*\(.+\)/, ''); return `${d} ${hm(t)}`; }
function blockedTable(rows) {
  if (!rows.length) return '<div class="empty">막힌 곳이 없어요.</div>';
  return `<div class="card tbl-wrap"><table class="rt bt"><thead><tr><th>언제</th><th>작업</th><th>상태</th><th>막힌 내용</th></tr></thead><tbody>${rows.map((r) => {
    const rs = r.res && r.res.st;
    const [lt, lc] = BLK_LABEL[rs || r.type];
    const btn = !r.key ? '' : rs && !r.res.auto ? `<button class="btn sm ghost" data-act="res-clear" data-key="${esc(r.key)}">표시 지우기</button>` : rs === 'done' ? '' : `<button class="btn sm" data-act="res-done" data-key="${esc(r.key)}">처리됨으로 표시</button>`;
    const note = r.res && r.res.note ? `<div class="res-note">${rs === 'done' ? '처리: ' : '진행: '}${esc(r.res.note)}</div>` : '';
    return `<tr class="${r.id ? 'click' : ''}${rs === 'done' ? ' res-done' : ''}"${r.id ? ` data-act="log" data-id="${esc(r.id)}"` : ''}>
      <td class="when">${esc(blkWhen(r.t))}</td>
      <td class="job"><div class="nm">${esc(r.title)}</div><div class="small muted bt-meta">${esc(r.pj.name)}${r.m ? ' · ' + esc(machineLabel(r.m)) : ''}${r.k ? ' · ' + esc(KIND_LABEL[r.k] || '') : ''}</div></td>
      <td class="st"><span class="badge ${lc}">${lt}</span>${rs ? `<div class="small muted was">원래 ${BLK_LABEL[r.type][0]}</div>` : ''}</td>
      <td class="why">${esc(r.why)}${note}${btn ? `<div class="res-act">${btn}</div>` : ''}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}
function viewBlocked() {
  S.ui.blk.hideDone = !!S.ui.blk.hideDone;
  const B = S.ui.blk;
  const all = blockedRows(B.range, B.chat);
  const rows = B.hideDone ? openBlocked(all) : all;
  const open = openBlocked(all);
  const n = (t) => open.filter((r) => r.type === t && !(r.res && r.res.st === 'doing')).length;
  const nDoing = all.filter((r) => r.res && r.res.st === 'doing').length;
  const nDone = all.length - open.length;
  let h = `<h1 class="page">막힌 곳</h1><p class="sub">오류로 끝났거나, 결과 보고에 '못 했다·로그인 필요·승인 대기'처럼 막힌 내용이 있는 작업만 모았어요. 줄을 누르면 전체 보고가 보여요. 다시 돌려서 해결된 것은 '처리됨'으로 표시돼요. 자주 도는 루틴이 다음 회차에 정상으로 돌았거나 멈춘 대화가 이어서 끝났으면 자동으로, 나머지는 '처리됨으로 표시'를 눌러요.</p>`;
  h += `<div class="blk-bar"><div class="seg">${[['today', '오늘'], ['1d', '24시간'], ['3d', '최근 3일']].map(([k, l]) => `<button data-act="blk-range" data-k="${k}" class="${B.range === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-act="blk-chat" ${B.chat ? 'checked' : ''}>대화·텔레그램 답도 보기</label>
    <label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-act="blk-hide" ${B.hideDone ? 'checked' : ''}>처리된 것 숨기기</label>
    <span class="small muted" style="margin-left:auto">남은 것: 오류 ${n('err')} · 막힘 ${n('block')} · 내 답 필요 ${n('wait')}${nDoing ? ` · 처리 중 ${nDoing}` : ''} / 처리됨 ${nDone}</span></div>`;
  h += blockedTable(rows);
  return h;
}

function viewProject(pid) {
  const list = projectsList();
  const routines = allRoutines();
  const act = allActive();
  if (!pid) {
    const withData = list.find((p) => routines.some((r) => r.pj.id === p.id));
    pid = (withData || list[0]).id;
  }
  const p = projectById(pid);
  const now = Date.now();
  const today = ymd(now);
  const rs = routines.filter((r) => r.pj.id === p.id).sort((a, b) => (a.status === b.status ? (a.next || 9e15) - (b.next || 9e15) : a.status === 'active' ? -1 : 1));
  const pa = act.filter((a) => a.pj.id === p.id);
  const logs = allLogs().filter((e) => e.pj.id === p.id && e.k !== 'subagent');
  const cmds = commandsList().filter((c) => c.projectId === p.id);
  const sch = (S.schedules.items || []).filter((s) => s.projectId === p.id);
  const futureS = sch.filter((s) => s.date >= today).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
  const pastS = sch.filter((s) => s.date < today).sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || ''))).slice(0, 10);
  const counts = (q) => routines.filter((r) => r.pj.id === q.id && r.status === 'active').length;

  let nav = `<nav class="card pj-nav">${list.map((q) => `<a href="#/project/${esc(q.id)}" class="${q.id === p.id ? 'on' : ''}"><i style="background:${q.color}"></i>${esc(q.name)}<span class="c">${counts(q) || ''}</span></a>`).join('')}</nav>`;
  let h = `<div class="pj-head"><span class="sw" style="background:${softColor(p.color, 0.14)};color:${p.color}">${esc(p.name.slice(0, 1))}</span><div><h1>${esc(p.name)}</h1><div class="muted small">켜진 루틴 ${rs.filter((r) => r.status === 'active').length}개 · 오늘 작업 ${logs.filter((e) => ymd(e.t) === today).length}건</div></div>
    <div class="acts"><button class="btn" data-act="sched-new" data-pj="${esc(p.id)}">일정 추가</button><button class="btn pri" data-act="order-new" data-pj="${esc(p.id)}">업무지시</button></div></div>`;

  if (pa.length) h += `<div class="sec"><h2>지금 진행 중</h2></div><div class="card live">${pa.map(liveRow).join('')}</div>`;

  h += `<div class="grid g2" style="margin-top:6px">`;
  // 일정
  h += `<div><div class="sec"><h2>일정</h2><a class="more" href="#/calendar">달력</a></div><div class="card list">${futureS.length ? futureS.map(schedItem).join('') : '<div class="item muted">다가오는 일정이 없어요</div>'}</div>
    ${pastS.length ? `<details style="margin-top:8px"><summary class="small muted" style="cursor:pointer">지난 일정 ${pastS.length}개</summary><div class="card list" style="margin-top:8px">${pastS.map(schedItem).join('')}</div></details>` : ''}</div>`;
  // 업무지시
  h += `<div><div class="sec"><h2>업무지시</h2><a class="more" href="#/orders">전체</a></div><div class="card">${cmds.length ? cmds.slice(0, 6).map(orderItem).join('') : '<div class="pad muted">아직 보낸 지시가 없어요</div>'}</div></div>`;
  h += `</div>`;

  // 게시 계정
  const pacc = accountsCard(rs);
  if (pacc) h += `<div class="sec"><h2>게시 계정 바로가기</h2></div>${pacc}`;
  // 루틴
  const pend = pendingDeletes();
  h += `<div class="sec"><h2>루틴</h2><span class="muted small">${rs.length}개</span><a class="more" href="#/routines">루틴 정리(한꺼번에 삭제) ›</a></div>`;
  if (rs.length) {
    h += `<div class="card tbl-wrap"><table class="rt"><thead><tr><th>이름</th><th>다음 실행</th><th>최근 결과</th><th class="hide-m">7일</th><th class="hide-m">컴퓨터</th><th></th></tr></thead><tbody>${rs.map((r) => `
      <tr class="click" data-act="routine" data-key="${esc(r.key)}">
        <td><div class="nm">${esc(r.name)}</div><div class="small muted">${esc(describeRule(r.rrule))}${r.status !== 'active' ? ` · <span class="badge b-gray">${r.status === 'paused' ? '꺼짐' : r.status === 'completed' ? '끝남' : esc(r.status)}</span>` : ''}</div>${linkChips(r)}</td>
        <td style="white-space:nowrap">${r.status === 'active' && r.next ? esc(fmtWhen(r.next)) : '<span class="muted">-</span>'}</td>
        <td>${r.last ? `${stBadge(r.last.st)}<div class="small muted" style="margin-top:3px">${esc(fmtAgo(r.last.end || r.last.start))}</div>` : '<span class="muted small">실행 기록 없음</span>'}</td>
        <td class="hide-m small">${r.runs7}회${r.err7 ? ` · <span style="color:var(--red)">오류 ${r.err7}</span>` : ''}</td>
        <td class="hide-m">${mtag(r.m)}</td>
        <td class="rdel">${pend.has(r.key) ? '<span class="badge b-wait">삭제 대기</span>' : isOrderRoutine(r) ? '' : `<button class="btn sm danger" data-act="routine-del" data-key="${esc(r.key)}">삭제</button>`}</td>
      </tr>`).join('')}</tbody></table></div>`;
  } else h += `<div class="empty">이 프로젝트로 분류된 루틴이 없어요. 설정에서 구분 단어를 넣으면 자동으로 모여요.</div>`;

  // 기록
  h += `<div class="sec"><h2>최근 작업 기록</h2><a class="more" href="#/logs/${esc(p.id)}">더 보기</a></div><div class="card list">${logs.length ? logs.slice(0, 12).map(logItem).join('') : '<div class="item muted">최근 기록이 없어요</div>'}</div>`;
  return `<div class="pj-layout">${nav}<div>${h}</div></div>`;
}

function schedItem(s) {
  const p = projectById(s.projectId);
  const cmd = s.commandId ? S.commands[`commands/${s.commandId}.json`] : null;
  return `<div class="item click" data-act="sched-edit" data-id="${esc(s.id)}">
    <div class="time" style="width:auto;min-width:86px">${esc(fmtDateYmd(s.date).replace(/^\d+월 /, (m) => m))}<div class="small muted">${esc(s.time || '하루 종일')}</div></div>
    <div class="main"><div class="ttl" style="${s.done ? 'text-decoration:line-through;color:var(--ink3)' : ''}">${esc(s.title)}</div>
    ${s.note ? `<div class="desc clamp">${esc(s.note)}</div>` : ''}
    <div class="small" style="margin-top:4px;display:flex;gap:6px;flex-wrap:wrap">${pjBadge(p)}${cmd ? ` <span class="badge b-gray">Aside 할 일</span> ${cmdBadge(cmd.status)}` : ''}</div></div>
    <div class="side"><button class="btn sm" data-act="sched-done" data-id="${esc(s.id)}">${s.done ? '되돌리기' : '완료'}</button></div></div>`;
}

function orderItem(c) {
  const p = projectById(c.projectId);
  const tgt = c.target === 'any' || !c.target ? '먼저 확인하는 컴퓨터' : machineLabel(c.target);
  const who = c.claimedLabel ? ` · ${esc(c.claimedLabel)}에서 처리` : '';
  const when = c.runAt ? `예약 ${esc(fmtWhen(toMs(c.runAt)))}` : `보냄 ${esc(fmtAgo(toMs(c.createdAt)))}`;
  let eta = '';
  if (c.status === 'pending' && c.after) {
    const prev = commandsList().find((x) => x.id === c.after);
    eta = `<div class="small muted" style="margin-top:6px">앞 단계(${esc(c.after)}${prev ? ', ' + esc((CMD_LABEL[prev.status] || [prev.status])[0]) : ''})가 끝나면 처리돼요</div>`;
  } else if (c.status === 'pending') {
    const ms = c.target && c.target !== 'any' ? [c.target] : MACHINES.map((m) => m.id);
    const checks = ms.map((m) => ({ m, r: orderChecker(m) })).filter((x) => x.r);
    if (!checks.length) { const paused = ms.some((m) => orderCheckerAny(m)); eta = `<div class="notice" style="margin:8px 0 0">${esc(ms.map(machineLabel).join('·'))}의 업무지시함 확인 자동 작업이 ${paused ? '꺼져 있어서 아직 가져가지 못해요. Aside에서 그 자동 작업을 켜면 바로 처리돼요.' : '아직 없어요. 설정 화면을 봐 주세요.'}</div>`; }
    else { const nx = checks.map((x) => x.r.next).filter(Boolean).sort((a, b) => a - b)[0]; if (nx) eta = `<div class="small muted" style="margin-top:6px">다음 확인 ${esc(fmtWhen(Math.max(nx, toMs(c.runAt) || 0)))}</div>`; }
  }
  return `<div class="order"><div class="top">${cmdBadge(c.status)} ${pjBadge(p)} <span class="mtag">${esc(tgt)}</span><span class="when">${when}${who}</span></div>
    <div class="txt">${esc(c.text.length > 1500 ? c.text.slice(0, 700) + `\n… (길어서 줄임, 전체 ${c.text.length.toLocaleString()}자${c.kind === 'routine-import' ? ': 루틴 지시문·기억 포함' : ''})` : c.text)}</div>${eta}
    ${c.result ? `<div class="res ${c.status === 'failed' ? 'fail' : ''}">${esc(c.result)}</div>` : ''}
    ${c.status === 'pending' ? `<div style="margin-top:8px;display:flex;gap:6px"><button class="btn sm danger" data-act="order-cancel" data-id="${esc(c.id)}">취소</button></div>` : ''}
    ${c.status === 'failed' || c.status === 'cancelled' ? `<div style="margin-top:8px"><button class="btn sm" data-act="order-retry" data-id="${esc(c.id)}">다시 보내기</button></div>` : ''}
  </div>`;
}

function projectOptions(sel, withNone) {
  return (withNone ? '<option value="etc">프로젝트 미지정</option>' : '') + projectsList().filter((p) => !withNone || p.id !== 'etc').map((p) => `<option value="${esc(p.id)}" ${p.id === sel ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
}
function machineOptions(sel) {
  return `<option value="any" ${!sel || sel === 'any' ? 'selected' : ''}>먼저 확인하는 컴퓨터</option>` + MACHINES.map((m) => `<option value="${m.id}" ${sel === m.id ? 'selected' : ''}>${esc(machineLabel(m.id))}</option>`).join('');
}
const TEMPLATES = ['오늘 루틴 결과를 정리해서 알려줘', '실패하거나 멈춘 루틴이 있으면 원인을 보고 다시 돌려줘', '이번 주 일정과 마감을 정리해줘', '어제 올라간 글들이 제대로 공개됐는지 확인해줘'];

function orderForm(pj) {
  const checks = MACHINES.map((m) => ({ m, r: orderChecker(m.id) }));
  const info = checks.map((x) => x.r ? `${esc(machineLabel(x.m.id))}: ${esc(describeRule(x.r.rrule))}, 다음 확인 ${esc(fmtWhen(x.r.next))}` : orderCheckerAny(x.m.id) ? `${esc(machineLabel(x.m.id))}: 업무지시함 확인 작업이 꺼져 있음` : `${esc(machineLabel(x.m.id))}: 아직 연결 안 됨`).join('<br>');
  return `<form class="form" data-form="order">
    <div class="row">
      <label class="f">프로젝트<select class="in" name="projectId" data-keep="o-pj">${projectOptions(pj || 'etc', true)}</select></label>
      <label class="f">어느 컴퓨터에서<select class="in" name="target" data-keep="o-tg">${machineOptions('any')}</select></label>
      <label class="f">언제<input class="in" type="datetime-local" name="runAt" data-keep="o-at"><span class="hint">비우면 바로 처리해요</span></label>
    </div>
    <label class="f">지시 내용<textarea class="in" name="text" data-keep="o-tx" placeholder="채팅에서 말하듯이 적어 주세요. 예) 본신경외과 블로그 이번 주 예약 글 제목 정리해서 알려줘" required></textarea></label>
    <div class="chips">${TEMPLATES.map((t) => `<button type="button" class="chip" data-act="tpl" data-t="${esc(t)}">${esc(t)}</button>`).join('')}</div>
    <div class="row" style="align-items:center"><div class="hint" style="flex:2 1 300px">각 컴퓨터의 '업무지시함 확인' 자동 작업이 가져가서 처리하고, 결과를 이 화면에 적어요.<br>${info}</div>
    <div style="flex:0 0 auto"><button class="btn pri" type="submit">업무지시 보내기</button></div></div>
  </form>`;
}

function viewOrders() {
  const f = S.ui.orderFilter;
  const all = commandsList();
  const list = all.filter((c) => !f || (f === 'open' ? c.status === 'pending' || c.status === 'running' : c.status === f));
  const n = (st) => all.filter((c) => c.status === st).length;
  let h = `<h1 class="page">업무지시</h1><p class="sub">여기서 보낸 지시는 맥미니·맥북의 Aside가 가져가서 처리하고 결과를 남겨요.</p>`;
  h += `<div class="card pad">${orderForm()}</div>`;
  h += `<div class="sec"><h2>보낸 지시</h2></div><div class="filters"><div class="seg">
    ${[['', '전체 ' + all.length], ['open', '대기·처리 중 ' + (n('pending') + n('running'))], ['done', '완료 ' + n('done')], ['failed', '실패 ' + n('failed')], ['cancelled', '취소 ' + n('cancelled')]].map(([k, t]) => `<button data-act="ofilter" data-v="${k}" class="${f === k ? 'on' : ''}">${t}</button>`).join('')}
  </div></div>`;
  h += `<div class="card">${list.length ? list.map(orderItem).join('') : '<div class="pad muted">해당하는 지시가 없어요</div>'}</div>`;
  return h;
}

function viewLogs(pre) {
  const r = route();
  const F = S.ui.logFilter;
  if (r.a && F._pre !== r.a) { F.pj = r.a; F._pre = r.a; }
  const all = allLogs();
  const list = all.filter((e) => (!F.pj || e.pj.id === F.pj) && (!F.m || e.m === F.m) && (!F.kind || e.k === F.kind) && (!F.bad || e.st !== 'ok') && (F.sub || F.kind === 'subagent' || e.k !== 'subagent') &&
    (!F.q || (e.title + ' ' + (e.sum || '') + ' ' + (e.req || '')).toLowerCase().includes(F.q.toLowerCase())));
  const dates = logDates();
  let h = `<h1 class="page">작업 기록</h1><p class="sub">루틴, 대화, 업무지시가 끝날 때마다 자동으로 쌓여요. (맥미니 ${dates.length ? '기록 ' + dates[dates.length - 1] + '부터' : ''})</p>`;
  h += `<div class="filters">
    <select class="in" data-act="lf" data-k="pj"><option value="">모든 프로젝트</option>${projectsList().map((p) => `<option value="${esc(p.id)}" ${F.pj === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
    <select class="in" data-act="lf" data-k="m"><option value="">모든 컴퓨터</option>${MACHINES.map((m) => `<option value="${m.id}" ${F.m === m.id ? 'selected' : ''}>${esc(machineLabel(m.id))}</option>`).join('')}</select>
    <select class="in" data-act="lf" data-k="kind"><option value="">모든 종류</option>${Object.entries(KIND_LABEL).map(([k, t]) => `<option value="${k}" ${F.kind === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
    <input class="in" data-act="lfq" placeholder="찾을 말" value="${esc(F.q)}" style="flex:1 1 180px">
    <label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-act="lfb" ${F.bad ? 'checked' : ''}>문제만</label>
    <label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-act="lfs" ${F.sub ? 'checked' : ''}>하위 작업 포함</label>
  </div>`;
  const byDay = new Map();
  for (const e of list) { const d = ymd(e.t); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(e); }
  if (!list.length) h += `<div class="empty">조건에 맞는 기록이 없어요</div>`;
  for (const [d, items] of byDay) {
    const bad = items.filter((e) => e.st !== 'ok').length;
    h += `<div class="dayhead">${esc(fmtDateYmd(d))} <span>${items.length}건${bad ? ` · 문제 ${bad}` : ''}</span></div><div class="card list">${items.map(logItem).join('')}</div>`;
  }
  const loadedDays = new Set(Object.keys(S.logs).map((p) => p.match(/(\d{4}-\d{2}-\d{2})/)[1]));
  const more = dates.filter((d) => !loadedDays.has(d)).length;
  if (more) h += `<div style="text-align:center;margin-top:16px"><button class="btn" data-act="logmore">이전 기록 더 보기 (${more}일 남음)</button></div>`;
  return h;
}

function viewCalendar(monthStr, selStr) {
  const now = Date.now();
  const today = ymd(now);
  const month = monthStr && /^\d{4}-\d{2}$/.test(monthStr) ? monthStr : today.slice(0, 7);
  const sel = selStr || (month === today.slice(0, 7) ? today : month + '-01');
  const [y, m] = month.split('-').map(Number);
  const first = Date.UTC(y, m - 1, 1);
  const startW = new Date(first).getUTCDay();
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const gridStart = first - startW * DAY;
  const cells = Math.ceil((startW + dim) / 7) * 7;
  const pjF = S.ui.calPj;
  const items = (S.schedules.items || []).filter((s) => !pjF || s.projectId === pjF);
  const rangeFrom = gridStart - KST, rangeTo = gridStart + cells * DAY - KST;
  const occ = upcoming(Math.max(rangeFrom, now - 5 * MIN), rangeTo, pjF || null);
  const occByDay = new Map();
  for (const o of occ) { const d = ymd(o.t); occByDay.set(d, (occByDay.get(d) || 0) + 1); }
  const logCountByDay = new Map();
  for (const e of allLogs()) { if (e.k === 'subagent' || (pjF && e.pj.id !== pjF)) continue; const d = ymd(e.t); logCountByDay.set(d, (logCountByDay.get(d) || 0) + 1); }
  const prev = m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`;
  const next = m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`;
  let h = `<div class="cal-head"><h2>${y}년 ${m}월</h2>
    <button class="btn sm" onclick="location.hash='#/calendar/${prev}'">이전 달</button>
    <button class="btn sm" onclick="location.hash='#/calendar/${today.slice(0, 7)}/${today}'">오늘</button>
    <button class="btn sm" onclick="location.hash='#/calendar/${next}'">다음 달</button>
    <select class="in" data-act="calpj" style="width:auto;margin-left:auto"><option value="">모든 프로젝트</option>${projectsList().map((p) => `<option value="${esc(p.id)}" ${pjF === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
    <button class="btn pri" data-act="sched-new" data-date="${esc(sel)}" data-pj="${esc(pjF)}">일정 추가</button></div>`;
  h += `<div class="cal-layout"><div class="card cal">${WDK.map((w, i) => `<div class="dw ${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}">${w}</div>`).join('')}`;
  for (let i = 0; i < cells; i++) {
    const dms = gridStart + i * DAY;
    const dd = new Date(dms);
    const ds = `${dd.getUTCFullYear()}-${pad(dd.getUTCMonth() + 1)}-${pad(dd.getUTCDate())}`;
    const evs = items.filter((s) => s.date === ds).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
    const rc = occByDay.get(ds) || 0;
    const lc = ds < today ? (logCountByDay.get(ds) || 0) : 0;
    h += `<div class="cell ${dd.getUTCMonth() !== m - 1 ? 'out' : ''} ${ds === today ? 'today' : ''} ${ds === sel ? 'sel' : ''}" data-act="calsel" data-d="${ds}" data-month="${month}">
      <div class="dn"><b>${dd.getUTCDate()}</b></div>
      ${evs.slice(0, 3).map((s) => { const p = projectById(s.projectId); return `<div class="ev ${s.done ? 'done' : ''}" style="background:${softColor(p.color, 0.14)};color:${p.color}">${s.time ? esc(s.time) + ' ' : ''}${esc(s.title)}</div>`; }).join('')}
      ${evs.length > 3 ? `<div class="rc">+${evs.length - 3}개 더</div>` : ''}
      ${rc ? `<div class="rc">루틴 ${rc}회</div>` : ''}${lc ? `<div class="rc">한 일 ${lc}건</div>` : ''}
    </div>`;
  }
  h += `</div>`;
  // 선택한 날
  const dayItems = items.filter((s) => s.date === sel).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  const dayFrom = wallMs(sel, '00:00'), dayTo = dayFrom + DAY - 1;
  const dayOcc = upcoming(Math.max(dayFrom, now - 5 * MIN), dayTo, pjF || null);
  const dayLogs = allLogs().filter((e) => ymd(e.t) === sel && e.k !== 'subagent' && (!pjF || e.pj.id === pjF));
  h += `<div><div class="card"><div class="pad" style="display:flex;align-items:center;gap:8px"><b style="font-size:16px">${esc(fmtDateYmd(sel))}</b><button class="btn sm" style="margin-left:auto" data-act="sched-new" data-date="${esc(sel)}" data-pj="${esc(pjF)}">+ 일정</button></div>
    <div class="list" style="border-top:1px solid var(--line2)">${dayItems.length ? dayItems.map(schedItem).join('') : '<div class="item muted small">등록한 일정이 없어요</div>'}</div></div>`;
  if (dayOcc.length) h += `<div class="sec"><h2 style="font-size:15px">예정된 루틴 ${dayOcc.length}회</h2></div><div class="card list">${dayOcc.map((o) => `<div class="item"><div class="time">${esc(hm(o.t))}</div><div class="main"><div class="ttl" style="font-weight:500">${esc(o.r.name)}</div><div class="desc">${pjBadge(o.r.pj)} ${mtag(o.r.m)}</div></div></div>`).join('')}</div>`;
  if (dayLogs.length) h += `<div class="sec"><h2 style="font-size:15px">이날 한 일 ${dayLogs.length}건</h2></div><div class="card list">${dayLogs.slice(0, 30).map(logItem).join('')}</div>`;
  else if (sel < today) h += `<div class="sec"><h2 style="font-size:15px">이날 한 일</h2></div><div class="empty small">불러온 기록이 없어요. 작업 기록 화면에서 이전 기록을 더 불러올 수 있어요.</div>`;
  h += `</div></div>`;
  return h;
}

function viewSettings() {
  const cfg = S.cfg;
  let h = `<h1 class="page">설정</h1><p class="sub">연결, 컴퓨터, 프로젝트 구분을 관리해요.</p>`;
  // 컴퓨터
  h += `<div class="sec"><h2>컴퓨터</h2></div><div class="grid g2">`;
  for (const m of MACHINES) {
    const st = S.status[m.id];
    const s = machineState(m.id);
    const oc = orderChecker(m.id);
    h += `<div class="card pad"><div style="display:flex;align-items:center;gap:8px"><b style="font-size:16px">${esc(machineLabel(m.id))}</b><span class="mchip ${s.cls}" style="margin-left:auto"><span class="dot"></span>${esc(s.text)}</span></div>`;
    if (st) {
      h += `<dl class="kv" style="margin-top:12px"><dt>컴퓨터 이름</dt><dd>${esc(st.host || '-')}</dd><dt>루틴</dt><dd>${(st.routines || []).length}개 (켜짐 ${(st.routines || []).filter((r) => r.status === 'active').length})</dd><dt>업무지시 확인</dt><dd>${oc ? esc(describeRule(oc.rrule)) + ' · 다음 ' + esc(fmtWhen(oc.next)) : orderCheckerAny(m.id) ? '<span style="color:var(--amber)">만들어 둠, 꺼져 있음</span>' : '<span style="color:var(--amber)">아직 없음</span>'}</dd><dt>수집기 버전</dt><dd>${esc(st.version || '-')}</dd></dl>`;
    } else {
      h += `<p class="muted small" style="margin:10px 0">아직 이 컴퓨터의 자료가 올라오지 않았어요.</p>${m.id === 'macbook' ? '<button class="btn pri" data-act="macbook">맥북 연결하는 방법</button>' : ''}`;
    }
    h += `</div>`;
  }
  h += `</div>`;
  // 연결
  h += `<div class="sec"><h2>이 브라우저 연결</h2></div><div class="card pad">
    <dl class="kv"><dt>자료 저장소</dt><dd>${esc(cfg.owner)}/${esc(cfg.repo)} (비공개)</dd><dt>열쇠(토큰)</dt><dd>${S.dev ? '점검용 화면' : cfg.token ? '저장됨 · 이 브라우저에만 있어요' : '없음'}</dd><dt>마지막 새로고침</dt><dd>${esc(fmtAgo(S.lastSync))}</dd></dl>
    <div class="row" style="margin-top:14px;flex-wrap:wrap;gap:8px">
      <button class="btn" data-act="copylink">휴대폰·다른 컴퓨터 연결 링크 복사</button>
      <button class="btn" data-act="macbook">맥북 연결 문구</button>
      <button class="btn danger" data-act="logout">이 브라우저에서 연결 끊기</button>
    </div>
    <p class="hint" style="margin-top:10px">연결 링크에는 열쇠가 들어 있어요. 본인 기기에서만 여세요.</p></div>`;
  // 루틴 정리
  h += `<div class="sec"><h2>루틴 정리</h2></div><div class="card pad" style="display:flex;align-items:center;gap:12px;flex-wrap:wrap"><div style="flex:1 1 240px">필요 없는 루틴을 골라 한꺼번에 지워요. 지금 정리 후보 <b>${allRoutines().filter(isCleanCand).length}</b>개</div><a class="btn pri" href="#/routines">루틴 정리 열기</a></div>`;
  // 프로젝트
  h += `<div class="sec"><h2>프로젝트 구분</h2><button class="btn sm" data-act="pj-new" style="margin-left:auto">프로젝트 추가</button></div>
    <p class="hint" style="margin:-4px 0 10px">루틴·작업 이름에 '구분 단어'가 들어 있으면 그 프로젝트로 모여요. 여러 개가 맞으면 더 긴 단어가 이겨요.</p>
    <div class="card tbl-wrap"><table class="rt"><thead><tr><th>프로젝트</th><th>구분 단어</th><th class="hide-m">루틴</th><th></th></tr></thead><tbody>
    ${projectsList().map((p) => `<tr><td>${pjBadge(p)}</td><td class="small">${esc((p.kw || []).join(', ')) || '<span class="muted">(나머지 전부)</span>'}</td><td class="hide-m small">${allRoutines().filter((r) => r.pj.id === p.id).length}</td><td style="text-align:right"><button class="btn sm" data-act="pj-edit" data-id="${esc(p.id)}">고치기</button></td></tr>`).join('')}
    </tbody></table></div>`;
  return h;
}

function viewRoutines() {
  const C = S.ui.clean;
  const ra = route().a;
  if (ra && ['cand', 'on', 'all', 'dup'].includes(ra)) C.f = ra;
  const all = allRoutines();
  const pend = pendingOps();
  const cand = all.filter(isCleanCand);
  const dg = dupGroups();
  const dgBad = dg.filter((g) => g.type === 'dup' || g.type === 'overlap').length;
  let h = `<h1 class="page">루틴 정리</h1><p class="sub">루틴을 골라 지우거나, 다른 컴퓨터로 옮기거나, 하나로 합쳐요. 요청은 그 루틴이 있는 컴퓨터의 업무지시함 확인(15분마다) 때 처리돼요.</p>`;
  h += `<div class="chips" style="margin-bottom:12px">
    <button class="chip ${C.f === 'cand' ? 'on' : ''}" data-act="cf" data-v="cand">정리 후보 ${cand.length}</button>
    <button class="chip ${C.f === 'dup' ? 'on' : ''}" data-act="cf" data-v="dup">겹침·비슷 ${dg.length}${dgBad ? ` <span class="cnt err">${dgBad}</span>` : ''}</button>
    <button class="chip ${C.f === 'on' ? 'on' : ''}" data-act="cf" data-v="on">켜진 루틴 ${all.filter((r) => r.status === 'active').length}</button>
    <button class="chip ${C.f === 'all' ? 'on' : ''}" data-act="cf" data-v="all">전체 ${all.length}</button></div>`;
  if (pend.size) {
    const byK = {};
    for (const c of pend.values()) byK[OP_LABEL[c.kind]] = (byK[OP_LABEL[c.kind]] || 0) + 1;
    h += `<div class="notice info">처리 기다리는 루틴: ${Object.entries(byK).map(([k, v]) => `${esc(k)} ${v}개`).join(', ')}. 다음 업무지시함 확인 때 처리돼요. 마음이 바뀌면 업무지시 탭에서 '대기' 상태인 지시를 취소하면 돼요.</div>`;
  }
  if (C.f === 'dup') return h + viewDup();
  const pool = C.f === 'cand' ? cand : C.f === 'on' ? all.filter((r) => r.status === 'active') : all;
  const rs = pool.slice().sort((a, b) => (a.m.localeCompare(b.m)) || (a.status === b.status ? a.name.localeCompare(b.name, 'ko') : a.status === 'active' ? 1 : -1));
  for (const k of [...C.sel]) if (!all.some((r) => r.key === k) || pend.has(k)) C.sel.delete(k);
  const selectable = rs.filter((r) => !isOrderRoutine(r) && !pend.has(r.key));
  const allOn = selectable.length && selectable.every((r) => C.sel.has(r.key));
  const n = C.sel.size;
  const selMs = new Set([...C.sel].map((k) => k.split(':')[0]));
  if (C.f === 'cand') h += `<p class="hint" style="margin:-4px 0 10px">정리 후보: 한 번 돌고 끝난 루틴, 꺼 둔 루틴, 켜져 있지만 다음 실행이 없는 루틴</p>`;
  h += `<div class="clean-bar card"><label class="small" style="display:flex;gap:8px;align-items:center"><input type="checkbox" data-act="csel-all" ${allOn ? 'checked' : ''} ${selectable.length ? '' : 'disabled'}>보이는 것 모두 선택</label><span class="small muted">${n}개 선택</span>
    <span class="cb-btns"><button class="btn" data-act="csel-move" ${n ? '' : 'disabled'} title="맥미니 ↔ 맥북">다른 컴퓨터로 옮기기</button><button class="btn" data-act="csel-merge" ${n >= 2 && selMs.size === 1 ? '' : 'disabled'} title="${n >= 2 && selMs.size > 1 ? '같은 컴퓨터의 루틴끼리만 합칠 수 있어요' : '2개 이상 고르세요'}">하나로 합치기</button><button class="btn pri del" data-act="csel-del" ${n ? '' : 'disabled'}>삭제</button></span></div>`;
  if (!rs.length) return h + '<div class="empty">해당하는 루틴이 없어요</div>';
  h += `<div class="card list clean-list">${rs.map((r) => {
    const locked = isOrderRoutine(r) || pend.has(r.key);
    const last = r.last ? `마지막 실행 ${fmtAgo(r.last.end || r.last.start)}` : '실행 기록 없음';
    return `<label class="item ${locked ? 'locked' : ''}"><input type="checkbox" data-act="csel" data-key="${esc(r.key)}" ${C.sel.has(r.key) ? 'checked' : ''} ${locked ? 'disabled' : ''}><div class="main"><div class="ttl">${esc(r.name)}</div><div class="desc">${pend.has(r.key) ? opBadge(pend.get(r.key)) + ' ' : ''}${rStatusBadge(r)} ${pjBadge(r.pj)} ${mtag(r.m)} <span class="small muted">${esc(describeRule(r.rrule))} · ${esc(last)} · 7일 ${r.runs7}회</span>${isOrderRoutine(r) ? ' <span class="small muted">(업무지시함 루틴은 여기서 못 바꿔요)</span>' : ''}</div>${linkChips(r)}</div><button type="button" class="btn sm" data-act="routine" data-key="${esc(r.key)}">보기</button></label>`;
  }).join('')}</div>`;
  return h;
}

function renderConnect(msg) {
  document.querySelectorAll('#tabs a').forEach((x) => x.classList.remove('on'));
  $('#app').innerHTML = `<div class="connect card pad" style="padding:28px">
    <h1>업무 관제실 연결</h1>
    <p class="muted">맥미니·맥북의 루틴 상태와 작업 기록은 비공개 저장소에 있어요. 이 브라우저에서 한 번만 열쇠(토큰)를 넣으면 계속 열려요.</p>
    ${msg ? `<div class="notice">${esc(msg)}</div>` : ''}
    <form class="form" data-form="connect" style="margin-top:14px">
      <label class="f">열쇠(토큰) 또는 연결 링크<input class="in" name="token" type="password" autocomplete="off" placeholder="연결 링크를 그대로 붙여 넣어도 돼요" required></label>
      <details><summary class="small muted" style="cursor:pointer">저장소 바꾸기</summary><div class="row" style="margin-top:8px"><label class="f">계정<input class="in" name="owner" value="${esc(S.cfg.owner)}"></label><label class="f">저장소<input class="in" name="repo" value="${esc(S.cfg.repo)}"></label></div></details>
      <div><button class="btn pri" type="submit">연결하기</button></div>
    </form>
    <p class="hint" style="margin-top:18px">이미 연결된 기기의 설정 화면에서 '연결 링크 복사'를 눌러 이 기기에서 열면 입력 없이 연결돼요.</p>
  </div>`;
}

// ---------- 모달 ----------
function openModal(html, wide) {
  const m = $('#modal');
  m.innerHTML = `<div class="box ${wide ? 'wide' : ''}">${html}</div>`;
  m.hidden = false;
  const f = m.querySelector('input:not([type=hidden]),textarea,select');
  if (f && !('ontouchstart' in window)) f.focus();
}
function closeModal() { const m = $('#modal'); m.hidden = true; m.innerHTML = ''; }

function modalOrder(pj, text) {
  openModal(`<h3>업무지시 보내기</h3>${orderForm(pj)}<div class="foot"><button class="btn" data-act="close">닫기</button></div>`);
  if (text) $('#modal textarea[name=text]').value = text;
}
function modalSchedule(s, preset = {}) {
  const isNew = !s;
  s = s || { id: '', projectId: preset.pj || 'etc', title: '', date: preset.date || ymd(Date.now()), time: '', note: '' };
  const cmd = s.commandId ? S.commands[`commands/${s.commandId}.json`] : null;
  openModal(`<h3>${isNew ? '일정 추가' : '일정 고치기'}</h3>
    <form class="form" data-form="sched" data-id="${esc(s.id)}">
      <div class="row"><label class="f">프로젝트<select class="in" name="projectId">${projectOptions(s.projectId, true)}</select></label>
      <label class="f">날짜<input class="in" type="date" name="date" value="${esc(s.date)}" required></label>
      <label class="f">시간<input class="in" type="time" name="time" value="${esc(s.time || '')}"><span class="hint">비우면 하루 종일</span></label></div>
      <label class="f">제목<input class="in" name="title" value="${esc(s.title)}" required placeholder="예) 본신경외과 12월 보고서 전달"></label>
      <label class="f">메모<textarea class="in" name="note" style="min-height:70px">${esc(s.note || '')}</textarea></label>
      ${cmd ? `<div class="notice info">이 일정에 Aside 할 일이 걸려 있어요: ${esc(cmd.text)} · ${CMD_LABEL[cmd.status] ? CMD_LABEL[cmd.status][0] : ''}</div>` : `
      <label class="small" style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="withTask" data-act="withtask"> 이 시간에 Aside에게 일 맡기기</label>
      <div data-task hidden class="form"><label class="f">맡길 일<textarea class="in" name="task" style="min-height:80px" placeholder="예) 이 시간에 본신경외과 12월 보고서 PDF를 만들어 다운로드 폴더에 저장해줘"></textarea></label>
      <label class="f">어느 컴퓨터에서<select class="in" name="target">${machineOptions('any')}</select></label><span class="hint">시간을 꼭 넣어 주세요. 그 시각 이후 첫 확인 때 처리돼요.</span></div>`}
      <div class="foot">${isNew ? '' : '<button type="button" class="btn danger l" data-act="sched-del" data-id="' + esc(s.id) + '">삭제</button>'}<button type="button" class="btn" data-act="close">취소</button><button class="btn pri" type="submit">저장</button></div>
    </form>`);
}
function modalRoutine(key) {
  const r = allRoutines().find((x) => x.key === key);
  if (!r) return;
  const logs = allLogs().filter((e) => e.rid === r.id && e.m === r.m).slice(0, 8);
  const P = S.projects || DEFAULT_PROJECTS;
  openModal(`<h3>${esc(r.name)}</h3>
    <dl class="kv"><dt>프로젝트</dt><dd><select class="in" data-act="assign" data-id="${esc(r.id)}" style="padding:6px 10px">${projectsList().map((p) => `<option value="${esc(p.id)}" ${p.id === r.pj.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>${P.assign && P.assign[r.id] ? '<div class="hint">직접 지정함</div>' : '<div class="hint">이름으로 자동 분류됨</div>'}</dd>
    <dt>상태</dt><dd>${r.status === 'active' ? '<span class="badge b-ok">켜짐</span>' : r.status === 'paused' ? '<span class="badge b-gray">꺼짐</span>' : '<span class="badge b-gray">끝남</span>'}</dd>
    <dt>주기</dt><dd>${esc(describeRule(r.rrule))}</dd>
    <dt>다음 실행</dt><dd>${r.status === 'active' && r.next ? esc(fmtWhen(r.next)) : '-'}</dd>
    <dt>컴퓨터</dt><dd>${esc(machineLabel(r.m))}</dd>
    <dt>최근 7일</dt><dd>${r.runs7}회 실행${r.err7 ? `, 오류 ${r.err7}회` : ''}</dd>
    <dt>권한·모델</dt><dd class="small">${esc(r.perm || '-')} · ${esc(r.model || '-')}</dd>
    <dt>게시 계정</dt><dd>${linkChips(r) || '<span class="muted small">없음</span>'}
      <form class="form links-form" data-form="links" data-id="${esc(r.id)}"><div class="row" style="gap:6px;align-items:center"><input class="in" name="links" value="${esc(linkSpecs(r).join(', '))}" placeholder="@인스타아이디, blog:블로그아이디" style="flex:1 1 200px;padding:7px 10px"><button class="btn sm" type="submit">저장</button></div><span class="hint">인스타는 @아이디, 네이버 블로그는 blog:아이디, 그 밖의 블로그는 https://주소. 쉼표로 여러 개.</span></form></dd></dl>
    ${r.last ? `<div class="sec"><h2 style="font-size:15px">최근 결과</h2>${stBadge(r.last.st)}<span class="muted small">${esc(fmtAgo(r.last.end || r.last.start))}</span></div><div class="pre">${esc(r.last.sum || '(요약 없음)')}</div>` : ''}
    ${logs.length ? `<div class="sec"><h2 style="font-size:15px">지난 실행</h2></div><div class="card list">${logs.map(logItem).join('')}</div>` : ''}
    <div class="foot">${pendingOps().has(r.key) ? opBadge(pendingOps().get(r.key), 'l') : isOrderRoutine(r) ? '' : `<button class="btn danger l" data-act="routine-del" data-key="${esc(r.key)}">이 루틴 삭제</button>${otherMachines(r.m).length ? `<button class="btn" data-act="routine-move" data-key="${esc(r.key)}">${esc(machineLabel(otherMachines(r.m)[0]))}(으)로 옮기기</button>` : ''}`}<button class="btn" data-act="order-about" data-key="${esc(r.key)}">이 루틴에 대해 업무지시</button><button class="btn pri" data-act="close">닫기</button></div>`, true);
}
function modalLog(id) {
  const e = allLogs().find((x) => x.id === id);
  if (!e) return;
  openModal(`<h3>${esc(e.title)}</h3>
    <dl class="kv"><dt>결과</dt><dd>${stBadge(e.st)}${e.why ? ` <span class="small muted">${esc(e.why)}</span>` : ''}</dd><dt>프로젝트</dt><dd>${pjBadge(e.pj)}</dd><dt>종류</dt><dd>${esc(KIND_LABEL[e.k] || e.k)}${e.parent ? ` · ${esc(e.parent)}` : ''}</dd>
    <dt>시간</dt><dd>${esc(fmtWhen(e.s))} → ${esc(hm(e.t))} (${esc(fmtDur(e.t - e.s))})</dd><dt>컴퓨터</dt><dd>${esc(machineLabel(e.m))}</dd>${e.tok ? `<dt>사용량</dt><dd>${Math.round(e.tok / 1000).toLocaleString()}천 토큰</dd>` : ''}</dl>
    ${e.req ? `<div class="sec"><h2 style="font-size:15px">요청</h2></div><div class="pre">${esc(e.req)}</div>` : ''}
    <div class="sec"><h2 style="font-size:15px">결과 요약</h2></div><div class="pre">${esc(e.sum || '(요약 없음)')}</div>
    <div class="foot"><button class="btn pri" data-act="close">닫기</button></div>`, true);
}
function modalProject(p) {
  const isNew = !p;
  p = p || { id: '', name: '', color: PALETTE[projectsList().length % PALETTE.length], kw: [] };
  openModal(`<h3>${isNew ? '프로젝트 추가' : '프로젝트 고치기'}</h3>
    <form class="form" data-form="project" data-id="${esc(p.id)}">
      <div class="row"><label class="f" style="flex:3 1 200px">이름<input class="in" name="name" value="${esc(p.name)}" required></label><label class="f" style="flex:1 1 90px">색<input class="in" type="color" name="color" value="${esc(p.color)}" style="height:44px;padding:4px"></label></div>
      <label class="f">구분 단어 (쉼표로 나눔)<textarea class="in" name="kw" style="min-height:80px">${esc((p.kw || []).join(', '))}</textarea><span class="hint">예) 본신경외과, bonsin</span></label>
      <div class="foot">${!isNew && p.id !== 'etc' ? `<button type="button" class="btn danger l" data-act="pj-del" data-id="${esc(p.id)}">삭제</button>` : ''}<button type="button" class="btn" data-act="close">취소</button><button class="btn pri" type="submit">저장</button></div>
    </form>`);
}
function connectLink() {
  const payload = btoa(unescape(encodeURIComponent(JSON.stringify({ t: S.cfg.token, o: S.cfg.owner, r: S.cfg.repo })))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${location.origin}${location.pathname}#connect=${payload}`;
}
function macbookText() {
  const base = 'https://raw.githubusercontent.com/sharpen2025/aside-dashboard/main/agent/';
  return `[업무 관제실 맥북 연결]
이 맥북의 Aside 루틴과 작업 기록을 업무 관제실(${location.origin}${location.pathname})에 함께 보이게 설정해 줘.
설정 방법은 이 문서를 그대로 따라 줘: ${base}SETUP_MACBOOK.md
이 컴퓨터 이름은 "macbook", 표시 이름은 "맥북"으로 해 줘.
자료 저장소 열쇠(토큰)는 아래 한 줄이야. 파일(token, 권한 600)에만 저장하고 화면이나 기록에는 적지 마.
${S.cfg.token || '(이 브라우저에 열쇠가 없어요)'}`;
}
function modalMacbook() {
  openModal(`<h3>맥북 연결하기</h3>
    <ol class="small" style="padding-left:18px;line-height:1.8;margin:0 0 12px">
      <li>아래 '연결 문구 복사'를 눌러요.</li>
      <li>맥북에서 Aside(어사이드2) 새 채팅을 열고 붙여 넣어 보내요.</li>
      <li>맥북 Aside가 수집기와 '업무지시함 확인' 자동 작업을 만들어요. 몇 분 안에 위쪽 '맥북' 표시가 초록색으로 바뀌어요.</li>
      <li>1분마다 바로바로 보이게 하려면, 맥북 Aside가 알려 주는 터미널 명령 한 줄을 한 번 실행해요.</li>
    </ol>
    <div class="notice">문구 안에 자료 저장소 열쇠가 들어 있어요. 본인 맥북에만 붙여 넣으세요.</div>
    <div class="foot"><button class="btn" data-act="close">닫기</button><button class="btn pri" data-act="copymac">연결 문구 복사</button></div>`);
}
async function copyText(t, okMsg) {
  try { await navigator.clipboard.writeText(t); toast(okMsg); }
  catch { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); toast(okMsg); }
}

// ---------- 이벤트 ----------
document.addEventListener('click', async (ev) => {
  if (ev.target.closest('a.acc, a.accrow')) return; // 계정 링크는 그대로 새 창으로
  if (ev.target.closest('.links-form')) return;
  const el = ev.target.closest('[data-act]');
  if (!el) { if (ev.target.id === 'modal') closeModal(); return; }
  const act = el.dataset.act;
  try {
    if (act === 'close') closeModal();
    else if (act === 'log') modalLog(el.dataset.id);
    else if (act === 'blk-range') { S.ui.blk.range = el.dataset.k; render(); }
    else if (act === 'res-done' || act === 'res-clear') {
      ev.stopPropagation();
      const key = el.dataset.key;
      let note = '';
      if (act === 'res-done') { note = prompt('어떻게 처리됐는지 짧게 적어 주세요 (비워도 돼요)', '') ; if (note === null) return; }
      el.disabled = true;
      await mutateResolved((it) => { if (act === 'res-done') it[key] = { st: 'done', note: note.trim() || '사용자가 처리됨으로 표시', at: new Date().toISOString(), by: 'dashboard' }; else delete it[key]; }, act === 'res-done' ? '막힌 곳 처리됨 표시' : '막힌 곳 처리 표시 지움');
      toast(act === 'res-done' ? '처리됨으로 표시했어요' : '표시를 지웠어요'); render();
    }
    else if (act === 'routine') { ev.preventDefault(); modalRoutine(el.dataset.key); }
    else if (act === 'routine-del') { ev.stopPropagation(); closeModal(); modalDelete([el.dataset.key]); }
    else if (act === 'routine-del-go') { el.disabled = true; const keys = el.dataset.keys.split(',').filter(Boolean); await sendDeletes(keys); closeModal(); toast(`삭제 요청을 보냈어요 (${keys.length}개). 15분 안에 처리돼요`); render(); }
    else if (act === 'cf') { S.ui.clean.f = el.dataset.v; if (location.hash !== `#/routines/${el.dataset.v}`) location.hash = `#/routines/${el.dataset.v}`; else render(); }
    else if (act === 'csel-del') { modalDelete([...S.ui.clean.sel]); }
    else if (act === 'csel-move') { modalMove([...S.ui.clean.sel]); }
    else if (act === 'csel-merge') { modalMerge([...S.ui.clean.sel]); }
    else if (act === 'routine-move') { ev.stopPropagation(); closeModal(); modalMove([el.dataset.key]); }
    else if (act === 'merge-open') { modalMerge(el.dataset.keys.split(',')); }
    else if (act === 'keep-open') { closeModal(); modalKeep(el.dataset.keys.split(',')); }
    else if (act === 'dup-del-off') { modalDelete(el.dataset.keys.split(',')); }
    else if (act === 'agent-update') { el.disabled = true; await sendUpdate(el.dataset.m); toast(`${machineLabel(el.dataset.m)}에 수집기 업데이트 지시를 보냈어요. 15분 안에 처리돼요`); closeModal(); render(); }
    else if (act === 'move-go') { el.disabled = true; const keys = el.dataset.keys.split(',').filter(Boolean); await sendMoves(keys); closeModal(); toast(`옮기기 요청을 보냈어요 (${keys.length}개). 단계별로 업무지시 탭에서 볼 수 있어요`); render(); }
    else if (act === 'merge-go') { el.disabled = true; const keys = el.dataset.keys.split(',').filter(Boolean); const nm = (($('#modal input[name=mergeName]') || {}).value || '').trim(); await sendMerge(keys, nm); closeModal(); toast('합치기 요청을 보냈어요. 15분 안에 처리돼요'); render(); }
    else if (act === 'keep-go') { const keys = el.dataset.keys.split(',').filter(Boolean); const kp = $('#modal input[name=keep]:checked'); if (!kp) return toast('남길 루틴을 골라 주세요', true); const mode = $('#modal select[name=keepMode]').value; el.disabled = true; const n = await sendKeep(keys, kp.value, mode); closeModal(); toast(n ? `${n}개 ${mode === 'delete' ? '삭제' : '끄기'} 요청을 보냈어요` : '처리할 루틴이 없어요 (나머지는 이미 꺼져 있거나 대기 중)'); render(); }
    else if (act === 'order-new') modalOrder(el.dataset.pj);
    else if (act === 'order-about') { const r = allRoutines().find((x) => x.key === el.dataset.key); closeModal(); modalOrder(r.pj.id, `'${r.name}' 루틴 관련: `); }
    else if (act === 'tpl') { const ta = el.closest('form').querySelector('textarea[name=text]'); ta.value = el.dataset.t; ta.focus(); }
    else if (act === 'order-cancel') { const c = commandsList().find((x) => x.id === el.dataset.id); if (c && confirm('이 지시를 취소할까요?')) { await setCommandStatus(c, 'cancelled'); toast('취소했어요'); render(); } }
    else if (act === 'order-retry') { const c = commandsList().find((x) => x.id === el.dataset.id); if (c) { await createCommand({ projectId: c.projectId, target: c.target, text: c.text }); toast('다시 보냈어요'); render(); } }
    else if (act === 'ofilter') { S.ui.orderFilter = el.dataset.v; render(); }
    else if (act === 'sched-new') { ev.stopPropagation(); modalSchedule(null, { pj: el.dataset.pj, date: el.dataset.date }); }
    else if (act === 'sched-edit') { if (ev.target.closest('[data-act="sched-done"]')) return; const s = (S.schedules.items || []).find((x) => x.id === el.dataset.id); if (s) modalSchedule(s); }
    else if (act === 'sched-done') { ev.stopPropagation(); const id = el.dataset.id; el.disabled = true; await mutateSchedules((d) => { const s = d.items.find((x) => x.id === id); if (s) s.done = !s.done; }, '일정 완료 표시'); render(); }
    else if (act === 'sched-del') { const id = el.dataset.id; if (!confirm('이 일정을 지울까요?')) return; await mutateSchedules((d) => { d.items = d.items.filter((x) => x.id !== id); }, '일정 삭제'); closeModal(); toast('지웠어요'); render(); }
    else if (act === 'withtask') { const box = el.closest('form').querySelector('[data-task]'); box.hidden = !el.checked; }
    else if (act === 'calsel') { const d = el.dataset.d; location.hash = `#/calendar/${d.slice(0, 7)}/${d}`; }
    else if (act === 'logmore') { S.logDaysShown += 5; await sync(true); }
    else if (act === 'pj-new') modalProject(null);
    else if (act === 'pj-edit') modalProject(projectsList().find((p) => p.id === el.dataset.id));
    else if (act === 'pj-del') { const id = el.dataset.id; if (!confirm('이 프로젝트를 지울까요? 루틴은 다른 프로젝트나 기타로 다시 분류돼요.')) return; await mutateProjects((d) => { d.list = d.list.filter((p) => p.id !== id); for (const k of Object.keys(d.assign || {})) if (d.assign[k] === id) delete d.assign[k]; }, '프로젝트 삭제'); closeModal(); render(); }
    else if (act === 'copylink') { if (!S.cfg.token) return toast('이 브라우저에 열쇠가 없어요', true); await copyText(connectLink(), '연결 링크를 복사했어요. 본인 기기에서만 여세요.'); }
    else if (act === 'macbook') modalMacbook();
    else if (act === 'copymac') await copyText(macbookText(), '맥북 연결 문구를 복사했어요');
    else if (act === 'logout') { if (!confirm('이 브라우저에서 열쇠를 지울까요?')) return; S.cfg.token = ''; saveCfg(S.cfg); location.reload(); }
  } catch (e) { toast(e.message || String(e), true); }
});
document.addEventListener('change', async (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  try {
    if (act === 'lf') { S.ui.logFilter[el.dataset.k] = el.value; if (el.dataset.k === 'pj') S.ui.logFilter._pre = route().a; render(); }
    else if (act === 'lfb') { S.ui.logFilter.bad = el.checked; render(); }
    else if (act === 'blk-chat') { S.ui.blk.chat = el.checked; render(); }
    else if (act === 'blk-hide') { S.ui.blk.hideDone = el.checked; render(); }
    else if (act === 'lfs') { S.ui.logFilter.sub = el.checked; render(); }
    else if (act === 'calpj') { S.ui.calPj = el.value; render(); }
    else if (act === 'csel') { if (el.checked) S.ui.clean.sel.add(el.dataset.key); else S.ui.clean.sel.delete(el.dataset.key); render(); }
    else if (act === 'csel-all') { document.querySelectorAll('input[data-act="csel"]:not(:disabled)').forEach((x) => { if (el.checked) S.ui.clean.sel.add(x.dataset.key); else S.ui.clean.sel.delete(x.dataset.key); }); render(); }
    else if (act === 'assign') { const id = el.dataset.id, v = el.value; await mutateProjects((d) => { d.assign = d.assign || {}; d.assign[id] = v; }, '루틴 프로젝트 지정'); toast('프로젝트를 바꿨어요'); render(); modalRoutine(allRoutines().find((r) => r.id === id).key); }
  } catch (e) { toast(e.message || String(e), true); }
});
let qTimer;
document.addEventListener('input', (ev) => {
  if (ev.target.dataset && ev.target.dataset.act === 'lfq') {
    clearTimeout(qTimer);
    const v = ev.target.value;
    qTimer = setTimeout(() => { S.ui.logFilter.q = v; render(); const i = document.querySelector('[data-act="lfq"]'); if (i) { i.focus(); i.setSelectionRange(v.length, v.length); } }, 300);
  }
});
document.addEventListener('submit', async (ev) => {
  const f = ev.target;
  if (!f.dataset.form) return;
  ev.preventDefault();
  const fd = Object.fromEntries(new FormData(f).entries());
  const btn = f.querySelector('button[type=submit]');
  if (btn) btn.disabled = true;
  try {
    if (f.dataset.form === 'connect') {
      let tk = fd.token.trim(), ow = (fd.owner || S.cfg.owner).trim(), rp = (fd.repo || S.cfg.repo).trim();
      const lm = tk.match(/#connect=([A-Za-z0-9_-]+)/);
      if (lm) { try { const j = JSON.parse(decodeURIComponent(escape(atob(lm[1].replace(/-/g, "+").replace(/_/g, "/"))))); tk = j.t; ow = j.o || ow; rp = j.r || rp; } catch { throw new Error("연결 링크가 잘렸어요. 다시 복사해 주세요"); } }
      tk = tk.replace(/\s+/g, "");
      const cfg = { ...S.cfg, token: tk, owner: ow, repo: rp };
      const src = new GitHubSource(cfg);
      const c = await src.check();
      if (!c.ok) throw new Error(c.status === 401 ? '열쇠가 맞지 않아요' : c.status === 404 ? '저장소를 찾지 못했어요 (열쇠 권한을 확인해 주세요)' : '연결 실패 ' + c.status);
      S.cfg = cfg; saveCfg(cfg); S.src = src;
      toast('연결됐어요');
      location.hash = '#/home';
      await sync(true);
    } else if (f.dataset.form === 'order') {
      if (!fd.text || !fd.text.trim()) throw new Error('지시 내용을 적어 주세요');
      const runAt = fd.runAt ? wallMs(fd.runAt.slice(0, 10), fd.runAt.slice(11, 16)) : null;
      await createCommand({ projectId: fd.projectId, target: fd.target, runAt, text: fd.text });
      f.reset();
      document.querySelectorAll('[data-keep^="o-"]').forEach((x) => (x.value = x.tagName === 'SELECT' ? x.options[0].value : ''));
      closeModal();
      toast('업무지시를 보냈어요');
      render();
    } else if (f.dataset.form === 'sched') {
      const id = f.dataset.id;
      const item = { projectId: fd.projectId, title: fd.title.trim(), date: fd.date, time: fd.time || '', note: (fd.note || '').trim() };
      let cmdId = null;
      if (fd.withTask && (fd.task || '').trim()) {
        if (!fd.time) throw new Error('Aside에게 맡기려면 시간을 넣어 주세요');
        const newId = id || uid('s');
        const cmd = await createCommand({ projectId: fd.projectId, target: fd.target, runAt: wallMs(fd.date, fd.time), text: `[일정: ${item.title}] ${fd.task.trim()}`, scheduleId: newId });
        cmdId = cmd.id;
        item.id = newId;
      }
      await mutateSchedules((d) => {
        if (id) { const s = d.items.find((x) => x.id === id); if (s) Object.assign(s, item, cmdId ? { commandId: cmdId } : {}); }
        else d.items.push({ id: item.id || uid('s'), ...item, done: false, createdAt: new Date().toISOString(), ...(cmdId ? { commandId: cmdId } : {}) });
      }, id ? '일정 고침' : '일정 추가');
      closeModal();
      toast('저장했어요');
      render();
    } else if (f.dataset.form === 'links') {
      const id = f.dataset.id;
      const specs = String(fd.links || '').split(/[,\n\s]+/).map((s) => s.trim()).filter(Boolean);
      const bad = specs.filter((s) => !parseLink(s));
      if (bad.length) throw new Error('알아볼 수 없는 계정: ' + bad.join(', ') + ' (@아이디, blog:아이디, https://주소)');
      await mutateLinks((d) => { if (specs.length) d.routines[id] = specs; else delete d.routines[id]; }, '게시 계정 링크');
      toast('게시 계정을 저장했어요');
      render();
      const rr = allRoutines().find((r) => r.id === id); if (rr) modalRoutine(rr.key);
    } else if (f.dataset.form === 'project') {
      const id = f.dataset.id;
      const kw = fd.kw.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
      await mutateProjects((d) => {
        if (id) { const p = d.list.find((x) => x.id === id); Object.assign(p, { name: fd.name.trim(), color: fd.color, kw }); }
        else { const etcIdx = d.list.findIndex((p) => p.id === 'etc'); const np = { id: 'p' + Date.now().toString(36), name: fd.name.trim(), color: fd.color, kw }; if (etcIdx >= 0) d.list.splice(etcIdx, 0, np); else d.list.push(np); }
      }, '프로젝트 저장');
      closeModal();
      toast('저장했어요');
      render();
    }
  } catch (e) { toast(e.message || String(e), true); }
  finally { if (btn) btn.disabled = false; }
});
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') closeModal(); });
window.addEventListener('hashchange', () => { closeModal(); render(); window.scrollTo(0, 0); if (route().tab === 'calendar') sync(); });
$('#refreshBtn').addEventListener('click', () => sync(true));

// 경과 시간만 가볍게 갱신
setInterval(() => {
  document.querySelectorAll('[data-since]').forEach((el) => { const s = +el.dataset.since; if (s && !el.textContent.includes('대기')) el.textContent = fmtDur(Date.now() - s) + '째'; });
  renderMachines();
}, 15000);

// ---------- 시작 ----------
(function start() {
  const h = location.hash;
  const m = h.match(/#connect=([A-Za-z0-9_-]+)/);
  if (m) {
    try {
      const j = JSON.parse(decodeURIComponent(escape(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')))));
      S.cfg = { ...S.cfg, token: j.t, owner: j.o || S.cfg.owner, repo: j.r || S.cfg.repo };
      saveCfg(S.cfg);
    } catch {}
    history.replaceState(null, '', location.pathname + '#/home');
  }
  S.dev = new URLSearchParams(location.search).get('dev') === '1';
  S.src = S.dev ? new DevSource() : new GitHubSource(S.cfg);
  renderMachines();
  if (!S.cfg.token && !S.dev) return renderConnect();
  sync(true);
  let timer = setInterval(() => sync(), 20000);
  document.addEventListener('visibilitychange', () => {
    clearInterval(timer);
    if (document.hidden) timer = setInterval(() => sync(), 120000);
    else { sync(); timer = setInterval(() => sync(), 20000); }
  });
})();
